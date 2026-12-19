import { briefing } from "@/server/ai/engine"
import { aiResponse } from "@/server/http"

export const dynamic = "force-dynamic"
export function POST() { return aiResponse(briefing) }
export const GET = POST
