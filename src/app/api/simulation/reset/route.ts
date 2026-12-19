import { json } from "@/server/http"
import { resetWorld } from "@/server/sim/world"

export const dynamic = "force-dynamic"
export function POST() { return json(resetWorld().state()) }
