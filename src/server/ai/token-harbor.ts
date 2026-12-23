import { z } from "zod"
import { withProviderDeadline } from "./deadline"
import { toolDefinitions } from "./tools"

export const tokenHarborModel = "deepseek-v4.1-flash:free"
const endpoint = "https://tokenharbor.ai/v1/chat/completions"
const readTools = toolDefinitions.filter(({ name }) => name !== "apply_reroute" && name !== "update_settings")
const allowed = new Set(readTools.map(({ name }) => name))
const tools = readTools.map(({ name, description, input_schema }) => ({
  type: "function",
  function: { name, description, parameters: input_schema },
}))
const objectArgs = z.record(z.string(), z.unknown())
const frame = z.object({
  error: z.unknown().optional(),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
  choices: z.array(z.object({
    finish_reason: z.string().nullish(),
    delta: z.object({
      content: z.string().nullish(),
      reasoning_content: z.string().nullish(),
      tool_calls: z.array(z.object({
        index: z.number().int().nonnegative(),
        id: z.string().optional(),
        function: z.object({ name: z.string().optional(), arguments: z.string().optional() }).optional(),
      })).optional(),
    }).optional(),
  })).default([]),
})

type Turn = { role: "user" | "assistant"; content: string }
type Call = { id: string; type: "function"; function: { name: string; arguments: string } }
type Message = Turn | { role: "system"; content: string } |
  { role: "assistant"; content: string; reasoning_content?: string; tool_calls: Call[] } |
  { role: "tool"; tool_call_id: string; content: string }

async function* sseFrames(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ""
  try {
    while (true) {
      const { value, done } = await reader.read()
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const lines = pending.split("\n")
      pending = done ? "" : lines.pop() ?? ""
      for (const line of lines) {
        if (!line.startsWith("data:")) continue
        const data = line.slice(5).trim()
        if (data === "[DONE]") return
        if (data) yield frame.parse(JSON.parse(data))
      }
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function statusMessage(status: number) {
  if (status === 401 || status === 403) return "Token Harbor rejected the key or model access. Check your key in Settings and confirm free DeepSeek access in Token Harbor."
  if (status === 402) return "Token Harbor requires account credit for this request. Check access to the free DeepSeek model."
  if (status === 404) return "Token Harbor could not find the free DeepSeek model. Check model availability in Token Harbor."
  if (status === 429) return "Token Harbor’s free-model limit was reached. Try again later."
  return "Token Harbor could not complete the response. Try again shortly."
}

class TokenHarborError extends Error {}

export function tokenHarborErrorMessage(issue: unknown) {
  if (issue instanceof TokenHarborError) return issue.message
  if (issue instanceof DOMException && issue.name === "TimeoutError") return "Token Harbor timed out. Try again shortly."
  return "Token Harbor is unavailable. Check your connection and try again."
}

async function* completionFrames(key: string, payload: {
  messages: Message[]; max_tokens: number; tools?: typeof tools
}, signal: AbortSignal) {
  const response = await fetch(endpoint, {
    method: "POST", cache: "no-store", redirect: "error",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ ...payload, model: tokenHarborModel, stream: true }),
    signal,
  })
  signal.throwIfAborted()
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    throw new TokenHarborError(statusMessage(response.status))
  }
  for await (const part of sseFrames(response.body)) {
    signal.throwIfAborted()
    if (part.error) throw new TokenHarborError("Token Harbor interrupted the response. Try again shortly.")
    yield part
  }
}

export async function testTokenHarborConnection(key: string, signal: AbortSignal) {
  return withProviderDeadline(async (signal) => {
    const messages: Turn[] = [{ role: "user", content: "Reply with OK to confirm this connection test." }]
    let finished = false
    let answered = false
    for await (const part of completionFrames(key, { messages, max_tokens: 128 }, signal)) {
      const choice = part.choices[0]
      finished ||= Boolean(choice?.finish_reason)
      answered ||= Boolean(choice?.delta?.content?.trim())
    }
    if (!finished) throw new TokenHarborError("Token Harbor’s response ended early. Try again.")
    if (!answered) throw new TokenHarborError("Token Harbor returned an empty answer. Try again.")
  }, signal)
}

export async function tokenHarborCopilot(options: {
  key: string; history: Turn[]; instructions: string; maxTokens: number; signal: AbortSignal;
  answer: (text: string) => void; lookup: (name: string, input: Record<string, unknown>) => unknown;
  account: (input: number, output: number) => void;
}) {
  const { key, history, instructions, maxTokens, signal, answer, lookup, account } = options
  const messages: Message[] = [{ role: "system", content: instructions }, ...history]
  for (let round = 0; round < 4; round++) {
    const calls = new Map<number, Call>()
    let text = ""
    let reasoning = ""
    let finished = false
    let used = false
    for await (const part of completionFrames(key, { messages, tools, max_tokens: maxTokens }, signal)) {
      if (part.usage) {
        account(part.usage.prompt_tokens, part.usage.completion_tokens)
        used = true
      }
      const choice = part.choices[0]
      if (!choice) continue
      finished ||= Boolean(choice.finish_reason)
      if (choice.delta?.content) {
        text += choice.delta.content
        answer(choice.delta.content)
      }
      reasoning += choice.delta?.reasoning_content ?? ""
      for (const update of choice.delta?.tool_calls ?? []) {
        const call = calls.get(update.index) ?? { id: "", type: "function", function: { name: "", arguments: "" } }
        if (update.id) call.id = update.id
        call.function.name += update.function?.name ?? ""
        call.function.arguments += update.function?.arguments ?? ""
        calls.set(update.index, call)
      }
    }
    if (!finished) throw new TokenHarborError("Token Harbor’s response ended early. Try again.")
    if (!used) account(0, 0)
    if (!calls.size) {
      if (!text.trim()) throw new TokenHarborError("Token Harbor returned an empty answer. Try again.")
      return
    }
    const toolCalls = [...calls].sort(([left], [right]) => left - right).map(([, call]) => call)
    messages.push({ role: "assistant", content: text, ...(reasoning && { reasoning_content: reasoning }), tool_calls: toolCalls })
    for (const { id, function: call } of toolCalls) {
      if (!id) throw new TokenHarborError("Token Harbor returned an incomplete lookup request.")
      let args: Record<string, unknown> | undefined
      try { args = objectArgs.parse(JSON.parse(call.arguments || "{}")) } catch {}
      const result = allowed.has(call.name) && args
        ? lookup(call.name, args)
        : { error: "Only valid, read-only freight lookups are available." }
      messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(result) })
    }
  }
  answer("\n\nI reached the lookup limit. Try narrowing your question.")
}
