import { z } from "zod"
import { telemetrySummary } from "@/server/ai/engine"
import { aiResponse, assetId, parseBody, problem } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const input = await parseBody(request, z.strictObject({ assetId }))
  if (input instanceof Response) return input
  const asset = world().assets.get(input.assetId)
  if (!asset) return problem("Asset not found", 404)
  return aiResponse(() => telemetrySummary(asset))
}
