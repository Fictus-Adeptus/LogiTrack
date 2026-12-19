import { alertSummary } from "@/server/ai/engine"
import { aiResponse, alertId, checkedId, problem } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = checkedId((await params).id, alertId)
  if (id instanceof Response) return id
  const current = world()
  const alert = current.alertEntries.get(id)
  if (!alert) return problem("Alert not found", 404)
  return aiResponse(() => alertSummary(alert, current.getShipment(alert.shipmentId)))
}
export const GET = POST
