import { json, problem } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

export function POST() {
  const current = world()
  current.advance()
  const shipment = current.disrupt()
  return shipment ? json(shipment) : problem("No eligible air shipment is available for a weather ground stop.", 409)
}
