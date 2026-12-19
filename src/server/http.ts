import { z } from "zod"

export const noStore = { "Cache-Control": "no-store" }
export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: noStore })
}
export function problem(message: string, status: number) {
  return json({ error: message }, status)
}

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  try {
    const parsed = schema.safeParse(await request.json())
    if (parsed.success) return parsed.data
    return json({ error: "Invalid request", details: z.flattenError(parsed.error) }, 400)
  } catch {
    return problem("Expected a JSON request body", 400)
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
