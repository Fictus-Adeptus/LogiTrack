import { json, parseBody, problem } from "@/server/http"
import { readSettings, settingsPatch, settingsStore } from "@/server/settings"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

export function GET() { return json(readSettings()) }

export async function PATCH(request: Request) {
  const patch = await parseBody(request, settingsPatch)
  if (patch instanceof Response) return patch
  const previous = readSettings()
  const next = { ...previous, ...patch }
  if (next.atRiskProbability > next.delayedProbability) return problem("At-risk threshold must not exceed delayed threshold", 400)
  const current = world()
  current.advance(Date.now(), previous)
  Object.assign(settingsStore().values, patch)
  current.refreshPrediction(next)
  return json(next)
}
