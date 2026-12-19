import { json } from "@/server/http"
import { readSettings, settingsStore } from "@/server/settings"

export const dynamic = "force-dynamic"
export function GET() {
  const { hasApiKey, aiEnabled } = readSettings()
  return json({ ...settingsStore().usage, provider: aiEnabled && hasApiKey ? "Anthropic" : "Simulation mode" })
}
