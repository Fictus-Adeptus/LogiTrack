import { json } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"
export function GET() {
  const current = world()
  current.advance()
  return json(current.state())
}
