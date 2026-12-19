import { json, parseBody, problem, rerouteInput } from "@/server/http"
import { readSettings } from "@/server/settings"
import { applyReroute } from "@/server/sim/reroute"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const input = await parseBody(request, rerouteInput)
  if (input instanceof Response) return input
  const result = applyReroute(world(), input.shipmentId, input.optionId, readSettings(), input.expectedResidualDelay)
  return "error" in result ? problem(result.error!, result.status!) : json(result.shipment)
}
