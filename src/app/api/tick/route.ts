import { z } from "zod"
import { json, problem } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

const version = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative())
export function GET(request: Request) {
  const input = new URL(request.url).searchParams.get("alertsVersion")
  const parsed = version.optional().safeParse(input ?? undefined)
  if (!parsed.success) return problem("Invalid alertsVersion", 400)
  const current = world()
  current.advance()
  return json(current.state(parsed.data))
}
