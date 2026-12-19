import { z } from "zod"
import { alertId, checkedId, json, parseBody, problem } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

const change = z.strictObject({ status: z.enum(["Acknowledged", "Resolved"]) })
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = checkedId((await params).id, alertId)
  if (id instanceof Response) return id
  const input = await parseBody(request, change)
  if (input instanceof Response) return input
  const alert = world().patchAlert(id, input.status)
  return alert ? json(alert) : problem("Alert not found", 404)
}
