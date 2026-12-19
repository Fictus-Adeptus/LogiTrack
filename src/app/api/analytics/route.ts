import { json } from "@/server/http"
import { computeAnalytics } from "@/server/sim/analytics"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"
export function GET() {
  const current = world()
  current.advance()
  return json(computeAnalytics(current))
}
