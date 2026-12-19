import { checkedId, json, problem, shipmentId } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = checkedId((await params).id, shipmentId)
  if (id instanceof Response) return id
  const shipment = world().getShipment(id)
  return shipment ? json(shipment) : problem("Shipment not found", 404)
}
