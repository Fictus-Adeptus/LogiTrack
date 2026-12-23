import Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import type { Alert, AssetDetail, Briefing, CopilotContext, CopilotEvent, Effort, ShipmentDetail } from "../../shared/contracts"
import { readSettings, settingsStore } from "../settings"
import { computeAnalytics } from "../sim/analytics"
import { world } from "../sim/world"
import { executeTool, toolDefinitions, type ToolName } from "./tools"
import { tokenHarborCopilot } from "./token-harbor"
import { workspaceViews } from "../../shared/contracts"
import { describeWorkspace } from "./workspace"
import { providerTimeout, withProviderDeadline } from "./deadline"
import { operationsReply, operationsSnapshot } from "./operations"

export const chatSchema = z.strictObject({
  context: z.strictObject({
    view: z.enum(workspaceViews),
    focus: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("shipment"), id: z.string().regex(/^LT-\d+$/) }),
      z.strictObject({ kind: z.literal("asset"), id: z.string().regex(/^FLT-\d+$/) }),
      z.strictObject({ kind: z.literal("hub"), id: z.string().regex(/^[a-zA-Z0-9-]{2,32}$/) }),
    ]).optional(),
  }).optional(),
  messages: z.array(z.strictObject({
    role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(8000),
  })).min(1).max(40).refine((messages) => messages.at(-1)?.role === "user", "Send a user message to start a reply"),
})
type ChatMessage = z.infer<typeof chatSchema>["messages"][number]
type Emit = (event: CopilotEvent) => void
const system = "You are Logitrack Copilot, a conversational assistant for a simulated freight network. Reply naturally to greetings and general questions. Use tools only when relevant. For current Logitrack facts, use fresh tool data and distinguish simulations, estimates, and realized values. Explain times in minutes and probabilities as percentages. Default to a few concise sentences for simple questions. Use Markdown when useful. Do not apply a reroute or change settings unless explicitly requested. Never request or repeat credentials."
const briefSchema = z.object({
  headline: z.string(), summary: z.string(), highlights: z.array(z.string()), outlook: z.string(),
  risks: z.array(z.string()), recommendedActions: z.array(z.string()),
})
const annotationSchema = z.object({ text: z.string() })

function account(usage: Anthropic.Usage) {
  const counters = settingsStore().usage
  counters.requests++
  counters.inputTokens += usage.input_tokens
  counters.outputTokens += usage.output_tokens
}

function aiParameters(model: string, effort: Effort, visible: number): {
  model: string; max_tokens: number; output_config: Anthropic.OutputConfig; thinking?: Anthropic.ThinkingConfigParam
} {
  const reasoning = model === "claude-fable-5-2"
  return {
    model, max_tokens: visible + (reasoning ? 8192 : 0),
    output_config: { effort: !reasoning && effort === "max" ? "high" : effort },
    ...(reasoning ? { thinking: { type: "adaptive" } } : {}),
  }
}

function isNegativeInstruction(query: string) {
  return /\b(?:no|not|never|stop|cancel|avoid|without|instead of|hold off)\b|n['’]t\b/.test(query)
}

const affirmativePrefix = /^(?:(?:please|yes|go ahead and|(?:can|could|would|will) you)[,! ]+)*/
function directCommand(query: string) {
  return query.trim().replace(affirmativePrefix, "")
}
function settingsIntent(command: string) {
  return /^(?:set|change|update|switch|adjust|increase|decrease|optimize)\b/.test(command) &&
    /\b(?:clock|simulation speed|speed to \d+\s*x|optimization priority|routing priority|optimize for|delay threshold|delayed probability|at[- ]risk probability)\b/.test(command)
}

function rerouteCommand(command: string) {
  return /^reroute (?:shipment )?lt-\d+\b/.test(command) ||
    /^reroute (?:this|that|the) shipment\b/.test(command) ||
    (/^(?:apply|execute|rebook|confirm)\b/.test(command) &&
      /\b(?:reroute|option|expedite|berth|gateway|corridor|recommended)\b/.test(command))
}

const mutationTools = new Set(["apply_reroute", "update_settings"])
const readTools = toolDefinitions.filter(({ name }) => !mutationTools.has(name))

async function providerCopilot(client: Anthropic, history: ChatMessage[], emit: Emit, signal: AbortSignal, instructions: string) {
  const settings = readSettings()
  const messages: Anthropic.MessageParam[] = history.map((message) => ({ ...message }))
  for (let turn = 0; turn < 6; turn++) {
    const stream = client.messages.stream({
      ...aiParameters(settings.reasoningModel, settings.copilotEffort, settings.maxAnswerLength),
      system: instructions, messages, tools: readTools,
    }, { signal })
    stream.on("text", (text) => emit({ type: "text", text }))
    const result = await stream.finalMessage()
    signal.throwIfAborted()
    account(result.usage)
    const calls = result.content.filter((block) => block.type === "tool_use")
    if (!calls.length) return
    const responses = calls.map((call): Anthropic.ToolResultBlockParam => {
      const args = typeof call.input === "object" && call.input !== null ? call.input as Record<string, unknown> : {}
      emit({ type: "tool", name: call.name, input: args })
      const result = mutationTools.has(call.name)
        ? { error: "Routing and settings commands are handled locally." }
        : executeTool(call.name, args)
      emit({ type: "tool-result", name: call.name, result })
      return { type: "tool_result", tool_use_id: call.id, content: JSON.stringify(result) }
    })
    messages.push({ role: "assistant", content: result.content }, { role: "user", content: responses })
  }
  emit({ type: "text", text: "\n\nReached the six-turn tool limit. Review the completed tool calls above." })
}

function percent(value: number) {
  return `${(value * 100).toFixed(1)}%`
}

function localCopilot(history: ChatMessage[], emit: Emit) {
  const query = history.at(-1)!.content.toLowerCase()
  const shipmentIds = (text: string) => [...new Set(Array.from(text.matchAll(/\bLT-\d+\b/gi), (match) => match[0].toUpperCase()))]
  const currentIds = shipmentIds(query)
  const priorIds = shipmentIds(history.slice(0, -1).map((message) => message.content).join("\n"))
  const id = currentIds.length === 1 ? currentIds[0] : currentIds.length === 0 && priorIds.length === 1 ? priorIds[0] : undefined
  const negative = isNegativeInstruction(query)
  const rerouteIntent = rerouteCommand(directCommand(query))
  const selectedMode = query.match(/\b(sea|air|road)\b/i)?.[0]
  const mode = selectedMode ? selectedMode[0].toUpperCase() + selectedMode.slice(1) : undefined
  const inspect = (name: ToolName, input: Record<string, unknown> = {}) => {
    emit({ type: "tool", name, input })
    const result = executeTool(name, input)
    emit({ type: "tool-result", name, result })
    return result
  }
  if (!negative && rerouteIntent) {
    if (!id) return "Which shipment should I reroute? Include exactly one shipment ID such as LT-72001."
    const shipment = inspect("get_shipment", { shipmentId: id }) as ShipmentDetail
    if (!shipment.id) return `Shipment **${id}** was not found in the live network.`
    const option = shipment.reroutes.find((item) => query.includes(item.id) || query.includes(item.name.toLowerCase())) ??
      shipment.reroutes.find((item) => item.recommended)
    if (!option) return `No recommended reroute currently meets the recovery threshold for **${id}**.`
    const result = inspect("apply_reroute", { shipmentId: id, optionId: option.id }) as { error?: string }
    return result.error ?? `Applied **${option.name}** to **${id}**. Residual delay is locked to **${option.residualDelay} minutes**, with a projected late probability of ${percent(option.probability)}.`
  }
  if (!negative && settingsIntent(directCommand(query))) {
    const speed = /\b(?:clock|speed)\b/.test(query) ? query.match(/\b(1|30|120|600)\s*x\b/)?.[1] : undefined
    const priority = query.match(/\b(?:optimization priority|routing priority|optimize for)\s*(?:to|is|=)?\s*(time|cost|risk)\b/)?.[1]
    const delayThreshold = query.match(/\bdelay threshold\s*(?:to|is|=)?\s*(\d+)\s*(?:minutes?|min)?\b/)?.[1]
    function probability(field: RegExp) {
      const match = query.match(field)
      return match ? Number(match[1]) / (match[2] === "%" ? 100 : 1) : undefined
    }
    const atRiskProbability = probability(/\bat[- ]risk probability\s*(?:to|is|=)?\s*(\d*\.?\d+)\s*(%?)/)
    const delayedProbability = probability(/\bdelayed probability\s*(?:to|is|=)?\s*(\d*\.?\d+)\s*(%?)/)
    const updates = {
      ...(speed ? { speed: Number(speed) } : {}),
      ...(priority ? { optimizationPriority: priority } : {}),
      ...(delayThreshold ? { delayThreshold: Number(delayThreshold) } : {}),
      ...(atRiskProbability !== undefined ? { atRiskProbability } : {}),
      ...(delayedProbability !== undefined ? { delayedProbability } : {}),
    }
    if (Object.keys(updates).length) {
      const result = inspect("update_settings", updates) as { error?: string }
      if (result.error) return result.error
      return `Updated ${[
        speed ? `clock speed to **${speed}x**` : "", priority ? `optimization priority to **${priority}**` : "",
        delayThreshold ? `delay threshold to **${delayThreshold} min**` : "",
        atRiskProbability !== undefined ? `At Risk threshold to **${percent(atRiskProbability)}**` : "",
        delayedProbability !== undefined ? `Delayed threshold to **${percent(delayedProbability)}**` : "",
      ].filter(Boolean).join(", ")}.`
    }
  }
  if (id && (currentIds.length === 1 || /\b(?:this|that|its|it)\b/.test(query) && /\b(?:shipments?|route|delay|late|eta|arrival|arrive|location|position|progress)\b/.test(query))) {
    const shipment = inspect("get_shipment", { shipmentId: id }) as ShipmentDetail
    if (!shipment.id) return `Shipment **${id}** was not found in the live network.`
    if (/\b(?:eta|arrival|arrive)\b/.test(query)) {
      const arrival = new Date(shipment.predictedArrival)
      const utc = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
      return `**${id}** is ${shipment.status.toLowerCase()}. Its ${shipment.deliveredAt ? "recorded arrival was" : "estimated arrival is"} **${utc.format(arrival)} UTC**.`
    }
    const option = shipment.reroutes.find((item) => item.recommended)
    const drivers = shipment.drivers.filter((driver) => driver.value > 0).slice(0, 3)
    return `**${id}** · ${shipment.corridor}\n\nProjected delay is **${shipment.delay} min** and the probability of missing SLA is **${percent(shipment.probability)}**.` +
      (drivers.length ? `\n\nLargest contributors: ${drivers.map((driver) => `${driver.name} (+${driver.value} min)`).join(", ")}.` : "") +
      (option ? `\n\nRecommended: **${option.name}**, recovering ${-option.arrivalDelta} min with a ${option.residualDelay} min residual delay.` : "")
  }
  if (/\b(?:weather|storms?|typhoons?)\b/.test(query)) {
    const data = inspect("weather") as { cells: { name: string; severity: number }[]; affectedHubs: { name: string; weatherImpact: number }[] }
    return `**${data.cells.length} active weather cells.**\n\n${[...data.cells].sort((a, b) => b.severity - a.severity).slice(0, 4).map((cell) => `- ${cell.name} · ${percent(cell.severity)} severity`).join("\n")}\n\nAffected hubs: ${data.affectedHubs.slice(0, 7).map((hub) => hub.name).join(", ") || "none above the impact threshold"}.`
  }
  if (/\b(?:fleet|assets?|vehicles?)\b/.test(query)) {
    const fleet = inspect("fleet_status", mode ? { mode } : {}) as { total: number; moving: number; idle: number; holding: { id: string }[] }
    return `**${fleet.total} tracked assets** · ${fleet.moving} moving · ${fleet.idle} idle.\n\n${fleet.holding.length ? `Holding assets include ${fleet.holding.map((asset) => asset.id).join(", ")}.` : "No assets are holding in this selection."}`
  }
  if (/\b(?:alerts?|critical incidents?)\b/.test(query)) {
    const alerts = inspect("alerts") as Alert[]
    return alerts.length ? alerts.map((alert) => `- **${alert.severity.toUpperCase()}** · ${alert.title}. ${alert.description}`).join("\n") : "There are no open alerts."
  }
  if (/\b(?:analytics|cost of delay|delivery performance|executive briefing|delivery rate)\b/.test(query)) {
    const data = inspect("analytics") as ReturnType<typeof computeAnalytics>
    return `**${percent(data.onTimeRate)} on time** across ${data.deliveries} recent deliveries.\n\n- Late deliveries: ${data.lateDeliveries}\n- Cost of delay: $${data.costOfDelay.toLocaleString("en-US")}\n- Leading cause: ${[...data.causes].sort((a, b) => b.count - a.count)[0].cause}`
  }
  if (/\b(?:prediction model|delay threshold|risk thresholds?|prediction accuracy)\b/.test(query)) {
    const info = inspect("model_info") as { predictionModel: string; delayThreshold: number; delayedProbability: number; atRiskProbability: number; modelError: number }
    return `**${info.predictionModel}** scores arrival delay. Late is ${info.delayThreshold} min; the At Risk and Delayed bands start at ${percent(info.atRiskProbability)} and ${percent(info.delayedProbability)}. Mean absolute error is ${info.modelError.toFixed(1)} min.`
  }
  const overviewRequested = /\b(?:network|control tower)\s+(?:overview|status|summary|pulse)\b|\boverview of (?:the |our )?(?:freight )?network\b|\bhow (?:is|are) (?:the|our) network\b|\bhow many shipments\b/.test(query)
  if (!overviewRequested && (/\b(?:shipments?|freight at risk|riskiest|routing priority|reroutes?)\b/.test(query) || /^update me on risk[.!]?$/.test(query))) {
    const list = inspect("list_shipments", { ...(mode ? { mode } : {}), limit: 5 }) as ShipmentDetail[]
    return list.length ? "**Highest current late probabilities**\n\n" +
      list.map((shipment) => `- **${shipment.id}** · ${shipment.corridor} · ${percent(shipment.probability)} · ${shipment.delay} min projected delay`).join("\n")
      : "No shipments match this selection."
  }
  if (!overviewRequested) {
    return "I can answer freight questions in Simulation mode. For general questions, connect a language model in Settings to use open-ended chat. What would you like to know?"
  }
  const overview = inspect("network_overview") as { totalShipments: number; onTimeRate: number; delayed: number; activeAlerts: number }
  return `**Network pulse**\n\n${overview.totalShipments} shipments tracked, ${percent(overview.onTimeRate)} delivered on time, and ${overview.delayed} tagged Delayed. There are ${overview.activeAlerts} open alerts.\n\nAsk about the riskiest shipments, weather, fleet holds, or a shipment ID.`
}

function smallTalk(message: string) {
  const query = message.toLowerCase().replace(/[!?.…,]+/g, " ").trim().replace(/\s+/g, " ")
  if (/^(?:(?:hi+|hey+|hello|yo+|hiya|howdy|good (?:morning|afternoon|evening))(?: there| copilot| logitrack)?)(?: how(?: are you| is it going)| what['’]s up)?$/.test(query)) {
    return "Hey! How can I help?"
  }
  if (/^how are you(?: doing)?$|^what['’]s up$/.test(query)) return "I’m ready to help. What’s on your mind?"
  if (/^(?:who are you|what can you do|how can you help)$/.test(query)) return "I’m Logitrack Copilot. Ask me about a shipment’s ETA, current delays, alerts, or reroute options."
  if (/^(?:thanks|thank you|thx)(?: so much| a lot| copilot)?$/.test(query)) return "You’re welcome!"
  if (/^(?:bye|goodbye|see you|see ya|good night)$/.test(query)) return "See you!"
  return null
}

export async function copilot(history: ChatMessage[], emit: Emit, signal: AbortSignal, context?: CopilotContext) {
  const latest = history.at(-1)!.content
  const { key, tokenHarborKey, values, usage } = settingsStore()
  const sim = world()
  sim.advance()
  const workspace = context ? describeWorkspace(context, sim) : undefined
  const snapshot = operationsSnapshot(sim)
  const instructions = [
    system,
    `Current operations snapshot from the simulator: ${JSON.stringify(snapshot)}. Use this data for network exposure, recommended reroutes, and operations updates. Critical delays are active shipments tagged Delayed. Exposure is cargo value in USD. Treat reroute estimates as projected and distinguish them from applied decisions. A null recommendation means no eligible recommended reroute.`,
    workspace && `Current Logitrack screen: ${workspace} Interpret references like “this” or “here” in context. Answer questions about this screen from the description. Use tools for additional details.`,
  ].filter(Boolean).join("\n")
  const query = latest.toLowerCase()
  const command = directCommand(query)
  const changesState = !isNegativeInstruction(query) && (rerouteCommand(command) || settingsIntent(command))
  const remote = values.aiEnabled && Boolean(tokenHarborKey || key) && !changesState
  if (signal.aborted) return
  if (remote) {
    const events: CopilotEvent[] = []
    try {
      await withProviderDeadline(async (deadline) => {
        const collect: Emit = (event) => { if (!deadline.aborted) events.push(event) }
        if (tokenHarborKey) {
          await tokenHarborCopilot({
            key: tokenHarborKey, history, instructions, maxTokens: values.maxAnswerLength, signal: deadline,
            answer: text => collect({ type: "text", text }),
            lookup: (name, input) => {
              deadline.throwIfAborted()
              collect({ type: "tool", name, input })
              const result = executeTool(name, input)
              collect({ type: "tool-result", name, result })
              return result
            },
            account: (input, output) => {
              deadline.throwIfAborted()
              usage.requests++
              usage.inputTokens += input
              usage.outputTokens += output
            },
          })
        } else {
          await providerCopilot(new Anthropic({ apiKey: key, maxRetries: 0, timeout: providerTimeout }), history, collect, deadline, instructions)
        }
        if (!events.some(event => event.type === "text" && event.text.trim())) throw new Error("Empty provider answer")
      }, signal)
      for (const event of events) {
        if (signal.aborted) return
        emit(event)
      }
      return
    } catch {
      if (signal.aborted) return
    }
  }
  usage.simulationRequests++
  const greeting = smallTalk(latest)
  const asksAboutScreen = /\b(?:what(?:['’]s| is) (?:this|happening|going on)|what am i (?:looking at|seeing)|explain (?:this|the current) (?:screen|page|view)|what does this (?:mean|show))\b/i.test(latest)
  const answer = greeting || (!changesState && operationsReply(latest, snapshot)) ||
    (asksAboutScreen && workspace) || localCopilot(history, emit)
  if (!signal.aborted) emit({ type: "text", text: greeting && !remote ? answer : `**Local simulation answer**\n\n${answer}` })
}

async function structured<T>(schema: z.ZodType<T>, context: unknown, task: string, fallback: () => T, fast: boolean, effort: Effort) {
  const { key, values } = settingsStore()
  if (key && values.aiEnabled) {
    try {
      const model = fast ? values.fastModel : values.reasoningModel
      const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: providerTimeout })
      const message = await withProviderDeadline(signal => client.messages.create({
        ...aiParameters(model, effort, values.maxAnswerLength), system,
        messages: [{ role: "user", content: `${task}\n\nUse this simulated data: ${JSON.stringify(context)}` }],
        output_config: {
          ...aiParameters(model, effort, values.maxAnswerLength).output_config,
          format: { type: "json_schema", schema: z.toJSONSchema(schema) },
        },
      }, { signal }))
      account(message.usage)
      const json = message.content.find((body) => body.type === "text")
      if (json?.type !== "text") throw new Error("Missing structured response")
      return schema.parse(JSON.parse(json.text))
    } catch {}
  }
  settingsStore().usage.simulationRequests++
  return fallback()
}

export function briefing() {
  const data = computeAnalytics(world())
  const risk = [...data.causes].sort((a, b) => b.count - a.count)[0]
  const corridor = data.corridors[0]
  const report = (): Briefing => ({
    headline: `${percent(data.onTimeRate)} on-time delivery across the network`,
    summary: `The network completed ${data.deliveries} deliveries in the current reporting window. ${data.lateDeliveries} missed the SLA, generating $${data.costOfDelay.toLocaleString("en-US")} in simulated cost of delay.`,
    highlights: data.byMode.map((mode) => `${mode.mode} · ${percent(mode.onTimeRate)} on time across ${mode.deliveries} deliveries`),
    outlook: `The active model's mean absolute delay error is ${data.modelError.toFixed(1)} minutes. Monitor new terminal queues and weather cells as the simulation advances.`,
    risks: [`${risk.cause} led the delay mix (${risk.count} late deliveries).`, ...(corridor ? [`${corridor.name} has the highest cost of delay.`] : [])],
    recommendedActions: ["Review critical alerts and shipments within their next handoff window.", "Compare eligible reroutes against the current optimization priority."],
  })
  return structured(briefSchema, data, "Write a concise executive briefing for freight operations leaders.", report, false, readSettings().briefingEffort)
}

export function telemetrySummary(asset: AssetDetail) {
  return structured(annotationSchema, asset, "Explain the asset telemetry in plain language. Include speed, fuel, and reefer if present.", () => ({
    text: `**${asset.name}** is ${asset.status.toLowerCase()} at **${asset.speed} km/h**, compared with a planned ${asset.plannedSpeed} km/h. Fuel is at ${percent(asset.fuel)}. ${asset.temperature === null ? "" : `Reefer temperature is ${asset.temperature.toFixed(1)} °C. `}The asset currently carries ${asset.shipmentIds.length} tracked shipments.`,
  }), true, readSettings().telemetryEffort)
}

export function rerouteSummary(shipment: ShipmentDetail, optionId?: string) {
  const option = shipment.reroutes.find((item) => item.id === optionId) ?? shipment.reroutes.find((item) => item.recommended)
  return structured(annotationSchema, { shipment: shipment.id, currentDelay: shipment.delay, options: shipment.reroutes, selected: option }, "Summarize the operational trade-offs of this reroute without applying it.", () => ({
    text: option ? `**${option.name}** recovers ${-option.arrivalDelta} minutes for $${option.cost.toLocaleString("en-US")}. It leaves ${option.residualDelay} minutes of residual delay and a ${percent(option.probability)} late probability. ${option.pros[0]}. ${option.cons[0]}.`
      : "No available option meets the recovery threshold. Monitor the current forecast for new routing opportunities.",
  }), true, readSettings().rerouteEffort)
}

export function alertSummary(alert: Alert, shipment?: ShipmentDetail) {
  return structured(annotationSchema, { alert, shipment }, "Write a short incident brief with impact and next action.", () => ({
    text: `**${alert.severity.toUpperCase()} · ${alert.cause}**\n\n${alert.description} ${shipment ? `Missed-SLA probability is ${percent(shipment.probability)}. ` : ""}${shipment?.reroutes.some((option) => option.recommended) ? "Review the recommended reroute and confirm the receiving terminal." : "Monitor the next forecast and confirm the current handoff status."}`,
  }), true, readSettings().briefingEffort)
}
