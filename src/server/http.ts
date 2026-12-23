import { z } from "zod"

export const noStore = { "Cache-Control": "no-store" }
export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: noStore })
}
export function problem(message: string, status: number) {
  return json({ error: message }, status)
}

export const maxJsonBodyBytes = 2 * 1024 * 1024

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  if (Number(request.headers.get("content-length")) > maxJsonBodyBytes) {
    return problem("Request body is too large", 413)
  }
  if (!request.body) return problem("Expected a JSON request body", 400)

  const reader = request.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0
  let body = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxJsonBodyBytes) {
        await reader.cancel().catch(() => {})
        return problem("Request body is too large", 413)
      }
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
    const parsed = schema.safeParse(JSON.parse(body))
    if (parsed.success) return parsed.data
    return json({ error: "Invalid request", details: z.flattenError(parsed.error) }, 400)
  } catch {
    return problem("Expected a JSON request body", 400)
  } finally {
    reader.releaseLock()
  }
}

export const shipmentId = z.string().regex(/^LT-\d+$/)
export const assetId = z.string().regex(/^FLT-\d+$/)
export const alertId = z.string().regex(/^ALT-\d+$/)
export const optionId = z.enum(["hold-course", "expedite", "priority-berth", "alternative-gateway", "alternative-corridor"])
export const rerouteInput = z.strictObject({ shipmentId, optionId, expectedResidualDelay: z.number().int().nonnegative().optional() })
export function checkedId(value: string, schema: z.ZodType<string>) {
  const parsed = schema.safeParse(value)
  return parsed.success ? parsed.data : problem("Invalid identifier", 400)
}

export async function aiResponse(run: () => Promise<unknown>) {
  try {
    return json(await run())
  } catch {
    return problem("The AI provider could not complete the response.", 502)
  }
}
