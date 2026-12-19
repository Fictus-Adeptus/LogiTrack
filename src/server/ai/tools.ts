import { z } from "zod"
import type Anthropic from "@anthropic-ai/sdk"
import { readSettings, settingsPatch, settingsStore } from "../settings"
import { computeAnalytics } from "../sim/analytics"
import { applyReroute } from "../sim/reroute"
import { world } from "../sim/world"

const noArgs = z.strictObject({})
const shipmentId = z.string().regex(/^LT-\d+$/)
const mode = z.enum(["Sea", "Air", "Road"])
const tools = {
  network_overview: {
    description: "Get the simulation clock, current network KPIs, and open alert count.",
    schema: noArgs,
    run: () => {
      const state = world().state()
      return { clock: state.clock, ...state.kpis, activeAlerts: state.alerts?.filter((alert) => alert.status === "Open").length }
    },
  },
  list_shipments: {
    description: "List up to 20 shipments ordered by their late-delivery probability, with optional mode and query filters.",
    schema: z.strictObject({ mode: mode.optional(), query: z.string().max(100).optional(), limit: z.number().int().min(1).max(20).optional() }),
    run: (args: { mode?: string; query?: string; limit?: number }) => world().state().shipments
      .filter((row) => !args.mode || row.mode === args.mode)
      .filter((row) => !args.query || [row.id, row.name, row.corridor, row.customer].some((value) => value.toLowerCase().includes(args.query!.toLowerCase())))
      .sort((a, b) => b.probability - a.probability)
      .slice(0, args.limit ?? 6)
      .map(({ id, name, corridor, mode, progress, predictedArrival, risk, probability, delay }) => ({ id, name, corridor, mode, progress, predictedArrival, risk, probability, delay })),
  },
  get_shipment: {
    description: "Get an individual shipment, delay drivers and available reroute options. Required: shipmentId.",
    schema: z.strictObject({ shipmentId }),
    run: (args: { shipmentId: string }) => world().getShipment(args.shipmentId) ?? { error: "Shipment not found" },
  },
  apply_reroute: {
    description: "Apply a named option only when the user explicitly requests a routing change. Required: shipmentId and optionId.",
    schema: z.strictObject({ shipmentId, optionId: z.string().min(1).max(50) }),
    run: (args: { shipmentId: string; optionId: string }) => applyReroute(world(), args.shipmentId, args.optionId, readSettings()),
  },
  fleet_status: {
    description: "Summarize fleet counts by status and show currently holding assets.",
    schema: z.strictObject({ mode: mode.optional() }),
    run: (args: { mode?: string }) => {
      const assets = world().state().assets.filter((asset) => !args.mode || asset.mode === args.mode)
      return {
        total: assets.length, moving: assets.filter((asset) => asset.status === "Moving").length,
        idle: assets.filter((asset) => asset.status === "Idle").length,
        holding: assets.filter((asset) => asset.status === "Holding").map(({ id, name, mode }) => ({ id, name, mode })).slice(0, 12),
      }
    },
  },
  alerts: {
    description: "Pull actionable alerts, sorted critical first.",
    schema: z.strictObject({ status: z.enum(["Open", "Acknowledged", "Resolved"]).optional() }),
    run: (args: { status?: string }) => {
      const severities = { critical: 3, high: 2, medium: 1, low: 0 }
      return [...world().alertEntries.values()].filter((alert) => alert.status === (args.status ?? "Open"))
        .sort((a, b) => severities[b.severity] - severities[a.severity]).slice(0, 12)
    },
  },
  analytics: {
    description: "Get delivery performance, model error, delay causes and cost by corridor.",
    schema: noArgs,
    run: () => computeAnalytics(world()),
  },
  weather: {
    description: "Get weather cells and hub impacts across the network.",
    schema: noArgs,
    run: () => ({
      cells: world().weather,
      affectedHubs: world().hubs.filter((hub) => hub.weatherImpact > 0.18).map(({ code, name, weatherImpact }) => ({ code, name, weatherImpact })),
    }),
  },
  model_info: {
    description: "Get the active prediction model, thresholds and current live error.",
    schema: noArgs,
    run: () => {
      const { predictionModel, delayThreshold, atRiskProbability, delayedProbability } = readSettings()
      return { predictionModel, delayThreshold, atRiskProbability, delayedProbability, modelError: computeAnalytics(world()).modelError }
    },
  },
  update_settings: {
    description: "Update clock speed, routing priority or risk thresholds, only when the user explicitly requests a change.",
    schema: settingsPatch.pick({ speed: true, optimizationPriority: true, delayThreshold: true, atRiskProbability: true, delayedProbability: true }),
    run: (args: Partial<ReturnType<typeof readSettings>>) => {
      const merged = { ...readSettings(), ...args }
      if (merged.atRiskProbability > merged.delayedProbability) return { error: "At-risk threshold must not exceed delayed threshold" }
      world().advance()
      Object.assign(settingsStore().values, args)
      world().refreshPrediction(merged)
      return merged
    },
  },
}

export type ToolName = keyof typeof tools
export const toolDefinitions: Anthropic.Tool[] = (Object.keys(tools) as ToolName[]).map((name) => ({
  name, description: tools[name].description,
  input_schema: z.toJSONSchema(tools[name].schema) as Anthropic.Tool.InputSchema,
}))

export function executeTool(name: string, args: unknown): unknown {
  if (!Object.hasOwn(tools, name)) return { error: "Unknown tool" }
  const tool = tools[name as ToolName]
  const parsed = tool.schema.safeParse(args)
  if (!parsed.success) return { error: "Invalid tool input", details: parsed.error.issues }
  return tool.run(parsed.data as never)
}
