import { chatSchema, copilot } from "@/server/ai/engine"
import { readSettings } from "@/server/settings"
import { tokenHarborModel } from "@/server/ai/token-harbor"
import { json, noStore, parseBody } from "@/server/http"
import type { CopilotEvent, CopilotStatus } from "@/shared/contracts"

export const dynamic = "force-dynamic"

function status(): CopilotStatus {
  const settings = readSettings()
  if (!settings.aiEnabled) return { mode: "simulation", reason: "ai-disabled" }
  if (settings.hasTokenHarborKey) return { mode: "token-harbor", model: tokenHarborModel }
  if (settings.hasApiKey) return { mode: "claude", model: settings.reasoningModel }
  return { mode: "simulation", reason: "missing-key" }
}

export function GET() { return json(status()) }

export async function POST(request: Request) {
  const input = await parseBody(request, chatSchema)
  if (input instanceof Response) return input
  const encoder = new TextEncoder()
  const cancellation = new AbortController()
  const signal = AbortSignal.any([request.signal, cancellation.signal])
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: CopilotEvent) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
      }
      try {
        await copilot(input.messages, emit, signal, input.context)
        emit({ type: "done" })
      } catch (error) {
        emit({ type: "error", message: error instanceof Error ? error.message : "Copilot response failed" })
      } finally {
        if (!cancellation.signal.aborted) controller.close()
      }
    },
    cancel() { cancellation.abort() },
  })
  return new Response(stream, {
    headers: { ...noStore, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" },
  })
}
