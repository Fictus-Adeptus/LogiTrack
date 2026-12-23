import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GET as getCopilotStatus } from "../src/app/api/ai/copilot/route"
import { POST as testConnection } from "../src/app/api/settings/key/test/route"
import type { CopilotEvent } from "../src/shared/contracts"
import { briefing, copilot } from "../src/server/ai/engine"
import { settingsStore } from "../src/server/settings"
import { resetWorld, world } from "../src/server/sim/world"

const initial = { ...settingsStore().values }
const initialAnthropicKey = settingsStore().key
const initialTokenHarborKey = settingsStore().tokenHarborKey
const testKey = "local-test-marker"
function sse(...frames: unknown[]) {
  return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join("") + "data: [DONE]\n\n")
}
function textFrame(content: string) {
  return { choices: [{ finish_reason: "stop", delta: { content } }] }
}
beforeEach(() => {
  settingsStore().values.aiEnabled = false
  settingsStore().key = undefined
  settingsStore().tokenHarborKey = undefined
  resetWorld()
})
afterEach(() => {
  Object.assign(settingsStore().values, initial)
  settingsStore().key = initialAnthropicKey
  settingsStore().tokenHarborKey = initialTokenHarborKey
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("Copilot provider setup", () => {
  function runConnectionTest() {
    return testConnection(new Request("http://localhost/api/settings/key/test", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    }))
  }

  it("reports disabled AI and missing credentials as distinct Simulation mode reasons", async () => {
    expect(await getCopilotStatus().json()).toEqual({ mode: "simulation", reason: "ai-disabled" })
    settingsStore().values.aiEnabled = true
    expect(await getCopilotStatus().json()).toEqual({ mode: "simulation", reason: "missing-key" })
    settingsStore().key = testKey
    expect(await getCopilotStatus().json()).toEqual({ mode: "claude", model: initial.reasoningModel })
    settingsStore().tokenHarborKey = testKey
    expect(await getCopilotStatus().json()).toEqual({ mode: "token-harbor", model: "deepseek-v4.1-flash:free" })
  })

  it("explains the connection test prerequisites without calling Token Harbor", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const disabled = await runConnectionTest()
    expect(disabled.status).toBe(409)
    expect((await disabled.json()).error).toContain("Enable AI")
    settingsStore().values.aiEnabled = true
    const missingKey = await runConnectionTest()
    expect(missingKey.status).toBe(409)
    expect((await missingKey.json()).error).toContain("Save a Token Harbor API key")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("checks the saved key against the exact DeepSeek model with a fixed prompt", async () => {
    settingsStore().values.aiEnabled = true
    settingsStore().tokenHarborKey = testKey
    const fetch = vi.fn().mockResolvedValue(sse(textFrame("OK")))
    vi.stubGlobal("fetch", fetch)
    const response = await runConnectionTest()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ model: "deepseek-v4.1-flash:free" })
    expect(fetch).toHaveBeenCalledExactlyOnceWith("https://tokenharbor.ai/v1/chat/completions", expect.objectContaining({
      method: "POST", redirect: "error", headers: expect.objectContaining({ Authorization: `Bearer ${testKey}` }),
    }))
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      model: "deepseek-v4.1-flash:free", stream: true, max_tokens: 128,
      messages: [{ role: "user", content: "Reply with OK to confirm this connection test." }],
    })
  })

  it("returns actionable failure messages without exposing provider diagnostics", async () => {
    settingsStore().values.aiEnabled = true
    settingsStore().tokenHarborKey = testKey
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(`Provider error for ${testKey}`, { status: 401 }))
      .mockRejectedValueOnce(new Error(`Token Harbor failed for ${testKey}`))
      .mockResolvedValueOnce(sse({ error: { message: `Interrupted for ${testKey}` } }))
      .mockResolvedValueOnce(sse(textFrame("")))
    vi.stubGlobal("fetch", fetch)
    for (const message of ["Check your key in Settings", "Check your connection", "interrupted the response", "empty answer"]) {
      const result = await runConnectionTest()
      expect(result.status).toBe(502)
      const { error } = await result.json()
      expect(error).toContain(message)
      expect(error).not.toContain(testKey)
    }
  })
})

async function reply(query: string, history?: string, complete = false) {
  const events: CopilotEvent[] = []
  const controller = new AbortController()
  await copilot([
    ...(history ? [{ role: "user" as const, content: history }] : []),
    { role: "user", content: query },
  ], (event) => {
    events.push(event)
    if (event.type === "text" && !complete) controller.abort()
  }, controller.signal)
  return events
}

describe("simulation-mode Copilot", () => {
  it("uses the current weather intent after a shipment conversation", async () => {
    const events = await reply("How is the weather?", "Tell me about shipment LT-72001.")
    expect(events).toContainEqual({ type: "tool", name: "weather", input: {} })
    expect(events.some((event) => event.type === "tool" && event.name === "get_shipment")).toBe(false)
  })

  it("changes settings only when the requested field is explicit", async () => {
    const prior = settingsStore().values.optimizationPriority
    const informational = await reply("Update me on risk.")
    expect(informational.some((event) => event.type === "tool" && event.name === "update_settings")).toBe(false)
    expect(settingsStore().values.optimizationPriority).toBe(prior)
    const change = await reply("Please update the routing priority to risk.")
    expect(change).toContainEqual({ type: "tool", name: "update_settings", input: { optimizationPriority: "risk" } })
    expect(settingsStore().values.optimizationPriority).toBe("risk")
  })

  it("skips negated and ambiguous reroutes and applies an explicitly requested option", async () => {
    const current = world()
    const shipment = current.state().shipments.find((row) => current.getShipment(row.id)!.reroutes.some((option) => option.recommended))!
    const rejected = await reply(`Do not apply the recommended reroute for ${shipment.id}.`)
    const ambiguous = await reply("Apply the recommended reroute.", `Compare LT-72100 and ${shipment.id}.`)
    const informational = await reply(`Reroute options for ${shipment.id}?`)
    for (const events of [rejected, ambiguous, informational]) {
      expect(events.some((event) => event.type === "tool" && event.name === "apply_reroute")).toBe(false)
    }
    const accepted = await reply(`Please apply the recommended reroute for ${shipment.id}.`)
    expect(accepted.some((event) => event.type === "tool" && event.name === "apply_reroute")).toBe(true)
    expect(current.getShipment(shipment.id)?.residualLock).toBeTypeOf("number")
  })
})

describe("conversational Copilot", () => {
  it.each(["hi", "Yo!", "Hey, Copilot", "Hello, how are you?"])("answers %s without using freight data", async (message) => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    expect(await reply(message, "Tell me about shipment LT-72001.")).toEqual([{ type: "text", text: "Hey! How can I help?" }])
    expect(fetch).not.toHaveBeenCalled()
  })

  it("keeps the network overview available when explicitly requested", async () => {
    const events = await reply("Give me an overview of the freight network.")
    expect(events).toContainEqual({ type: "tool", name: "network_overview", input: {} })
  })

  it("keeps unsupported general questions separate when no model is configured", async () => {
    settingsStore().values.aiEnabled = true
    const events = await reply("Why is the sky blue?", undefined, true)
    expect(events.every(event => event.type === "text")).toBe(true)
    expect(events.map(event => event.type === "text" ? event.text : "").join("")).toContain("For general questions")
  })

  it("answers a vague question about the open screen in simulation mode", async () => {
    const events: CopilotEvent[] = []
    const message = "what is this that is happening here"
    await copilot([{ role: "user", content: message }], event => events.push(event), new AbortController().signal, { view: "Alerts" })
    const text = events.map(event => event.type === "text" ? event.text : "").join("")
    expect(text).toContain("You’re on **Alerts**")
    expect(text).toMatch(/\d+ alerts are open/)
  })

  it("gives the language model the user's exact phrasing, conversation, and current view", async () => {
    settingsStore().values.aiEnabled = true
    settingsStore().tokenHarborKey = testKey
    const request = vi.fn().mockResolvedValue(sse(textFrame("What would you like to explore?")))
    vi.stubGlobal("fetch", request)
    const history = [
      { role: "user" as const, content: "I’m looking at today’s fleet." },
      { role: "assistant" as const, content: "I can help with that." },
      { role: "user" as const, content: "what’s the deal with what i’m seeing" },
    ]
    const events: CopilotEvent[] = []
    await copilot(history, event => events.push(event), new AbortController().signal, { view: "Fleet" })
    expect(request.mock.calls[0][0]).toBe("https://tokenharbor.ai/v1/chat/completions")
    expect(request.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${testKey}`)
    const { model, messages } = JSON.parse(request.mock.calls[0][1].body)
    expect(model).toBe("deepseek-v4.1-flash:free")
    expect(messages[0].content).toContain("Current Logitrack screen: You’re on **Fleet**")
    expect(messages[0].content).toContain(`"activeShipments":${world().state().shipments.length}`)
    expect(messages[0].content).toContain('"criticalCargoValueUsd":')
    expect(messages.slice(1)).toEqual(history)
    expect(events).toEqual([{ type: "text", text: "What would you like to explore?" }])
  })

  it("streams DeepSeek's answer after a genuine shipment lookup", async () => {
    const shipmentId = world().state().shipments[0].id
    const request = vi.fn()
      .mockResolvedValueOnce(sse(
        { choices: [{ delta: { reasoning_content: "Private reasoning", tool_calls: [{ index: 0, id: "call_1", function: { name: "get_shipment", arguments: '{"shipmentId":' } }] } }] },
        { choices: [{ finish_reason: "tool_calls", delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(shipmentId) + "}" } }] } }] },
      ))
      .mockResolvedValueOnce(sse(textFrame("I found the shipment.")))
    settingsStore().tokenHarborKey = testKey
    vi.stubGlobal("fetch", request)
    settingsStore().values.aiEnabled = true
    const events: CopilotEvent[] = []
    await copilot([{ role: "user", content: `Why is ${shipmentId} running behind?` }], event => events.push(event), new AbortController().signal)
    expect(request).toHaveBeenCalledTimes(2)
    const initialRequest = JSON.parse(request.mock.calls[0][1].body)
    expect(initialRequest.tools.map(({ function: tool }: { function: { name: string } }) => tool.name)).not.toContain("apply_reroute")
    const followUp = JSON.parse(request.mock.calls[1][1].body)
    expect(JSON.parse(followUp.messages.at(-1).content).id).toBe(shipmentId)
    expect(followUp.messages.at(-1).tool_call_id).toBe("call_1")
    expect(JSON.stringify(events)).not.toContain("Private reasoning")
    expect(events.at(-1)).toEqual({ type: "text", text: "I found the shipment." })
  })


  it.each([401, 429])("falls back on Token Harbor HTTP %i without switching remote providers", async (status) => {
    settingsStore().values.aiEnabled = true
    settingsStore().tokenHarborKey = testKey
    const request = vi.fn().mockResolvedValue(new Response(null, { status }))
    vi.stubGlobal("fetch", request)
    const events = await reply("Why is the sky blue?", undefined, true)
    expect(answer(events)).toContain("Local simulation answer")
    expect(request).toHaveBeenCalledTimes(1)
  })
})

function answer(events: CopilotEvent[]) {
  return events.map(event => event.type === "text" ? event.text : "").join("")
}

describe("executive operations prompts", () => {
  it("reports actual shipment exposure and handles an empty incident queue", async () => {
    const sim = world()
    for (const id of sim.alertEntries.keys()) sim.patchAlert(id, "Resolved")
    const delayed = sim.state().shipments.filter(row => row.status !== "Delivered" && row.risk === "Delayed")
    const cargo = delayed.reduce((total, row) => total + row.cargoValue, 0)
    const result = answer(await reply("What is the value of our delayed cargo?", undefined, true))
    expect(result).toContain(`**${delayed.length}** critical delays`)
    expect(result).toContain(`$${cargo.toLocaleString("en-US")} USD`)
    expect(result).toContain("no unresolved incidents")
  })

  it("compares the top actionable hold and includes its decision after applying the recommendation", async () => {
    const sim = world()
    const shipment = sim.state().shipments
      .filter(row => row.status === "On Hold" && sim.getShipment(row.id)?.reroutes.some(option => option.recommended))
      .sort((a, b) => b.cargoValue - a.cargoValue)[0]
    const option = sim.getShipment(shipment.id)!.reroutes.find(option => option.recommended)!
    const result = answer(await reply("Which reroute should we prioritize?", undefined, true))
    expect(result).toContain(shipment.id)
    expect(result).toContain("Hold course")
    expect(result).toContain(option.route)
    expect(result).toContain(`${-option.arrivalDelta} min earlier`)
    expect(result).toContain(`$${option.cost.toLocaleString("en-US")} fee`)
    settingsStore().values.aiEnabled = true
    settingsStore().key = testKey
    const request = vi.fn()
    vi.stubGlobal("fetch", request)
    await reply(`Please apply the recommended reroute for ${shipment.id}.`, undefined, true)
    expect(request).not.toHaveBeenCalled()
    settingsStore().values.aiEnabled = false
    const update = answer(await reply("Give leadership an operations briefing.", undefined, true))
    expect(update).toContain(`Latest applied decision: **${shipment.id}**`)
    expect(sim.state().decisions).toHaveLength(1)
  })
})

describe("provider deadlines", () => {
  it("discards partial DeepSeek output and returns the live snapshot after five seconds", async () => {
    vi.useFakeTimers()
    settingsStore().values.aiEnabled = true
    settingsStore().values.fallbackToSimulation = false
    settingsStore().tokenHarborKey = testKey
    let providerStream!: ReadableStreamDefaultController<Uint8Array>
    const request = vi.fn().mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        providerStream = controller
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(textFrame("discard this partial answer"))}\n\n`))
      },
    })))
    vi.stubGlobal("fetch", request)
    const result = reply("Critical exposure", undefined, true)
    await vi.advanceTimersByTimeAsync(5000)
    const text = answer(await result)
    expect(text).toContain("Local simulation answer")
    expect(text).toContain("critical delays")
    expect(text).not.toContain("discard this partial answer")
    expect(request.mock.calls[0][1].signal.aborted).toBe(true)
    providerStream.close()
  })

  it("bounds a stalled Claude structured request even when fetch ignores cancellation", async () => {
    vi.useFakeTimers()
    settingsStore().values.aiEnabled = true
    settingsStore().key = testKey
    const request = vi.fn().mockImplementation(() => new Promise(() => {}))
    vi.stubGlobal("fetch", request)
    const result = briefing()
    await vi.advanceTimersByTimeAsync(5000)
    expect((await result).headline).toContain("on-time delivery across the network")
    expect(request).toHaveBeenCalledTimes(1)
    const [url, init] = request.mock.calls[0]
    expect((init?.signal ?? url.signal).aborted).toBe(true)
  })
})
