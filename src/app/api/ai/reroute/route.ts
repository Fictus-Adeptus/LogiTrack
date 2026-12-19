import { z } from "zod"
import { rerouteSummary } from "@/server/ai/engine"
import { aiResponse, optionId, parseBody, problem, shipmentId } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const input = await parseBody(request, z.strictObject({ shipmentId, optionId: optionId.optional() }))
  if (input instanceof Response) return input
  const shipment = world().getShipment(input.shipmentId)
  if (!shipment) return problem("Shipment not found", 404)
  return aiResponse(() => rerouteSummary(shipment, input.optionId))
}
