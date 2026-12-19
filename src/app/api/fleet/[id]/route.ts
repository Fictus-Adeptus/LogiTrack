import { assetId, checkedId, json, problem } from "@/server/http"
import { world } from "@/server/sim/world"

export const dynamic = "force-dynamic"
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = checkedId((await params).id, assetId)
  if (id instanceof Response) return id
  const asset = world().assets.get(id)
  return asset ? json(asset) : problem("Asset not found", 404)
}
