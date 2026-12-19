import { z } from "zod"
import type { Settings } from "../shared/contracts"

export const speedSchema = z.union([z.literal(1), z.literal(30), z.literal(120), z.literal(600)])
const aiModel = z.enum(["claude-fable-5-2", "claude-haiku-5-5"])
const effort = z.enum(["low", "medium", "high", "max"])
export const settingsPatch = z.strictObject({
  speed: speedSchema, aiEnabled: z.boolean(), reasoningModel: aiModel, fastModel: aiModel,
  copilotEffort: effort, briefingEffort: effort, telemetryEffort: effort, rerouteEffort: effort,
  maxAnswerLength: z.number().int().min(128).max(8000), fallbackToSimulation: z.boolean(),
  predictionModel: z.enum(["ensemble", "lightgbm", "xgboost"]), delayThreshold: z.number().int().min(1).max(1440),
  delayedProbability: z.number().min(0).max(1), atRiskProbability: z.number().min(0).max(1),
  optimizationPriority: z.enum(["time", "cost", "risk"]), notificationsEnabled: z.boolean(),
  minSeverity: z.enum(["low", "medium", "high", "critical"]),
}).partial()

interface SettingsStore {
  values: Omit<Settings, "hasApiKey" | "hasTokenHarborKey">; key: string | undefined; tokenHarborKey?: string
  usage: { requests: number; inputTokens: number; outputTokens: number; simulationRequests: number }
}

const globalSettings = globalThis as typeof globalThis & { logitrackSettings?: SettingsStore }
const defaults: SettingsStore["values"] = {
  speed: 30, aiEnabled: true, reasoningModel: "claude-fable-5-2", fastModel: "claude-haiku-5-5",
  copilotEffort: "high", briefingEffort: "high", telemetryEffort: "low", rerouteEffort: "medium",
  maxAnswerLength: 1200, fallbackToSimulation: true, predictionModel: "ensemble", delayThreshold: 60,
  delayedProbability: 0.65, atRiskProbability: 0.35, optimizationPriority: "time", notificationsEnabled: true, minSeverity: "medium",
}
export function settingsStore() {
  return globalSettings.logitrackSettings ??= {
    values: { ...defaults }, key: process.env.ANTHROPIC_API_KEY || undefined,
    tokenHarborKey: process.env.TOKEN_HARBOR_API_KEY || undefined,
    usage: { requests: 0, inputTokens: 0, outputTokens: 0, simulationRequests: 0 },
  }
}
export function readSettings(): Settings {
  const store = settingsStore()
  return { ...store.values, hasApiKey: Boolean(store.key), hasTokenHarborKey: Boolean(store.tokenHarborKey) }
}
