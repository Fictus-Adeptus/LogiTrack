import { testTokenHarborConnection, tokenHarborErrorMessage, tokenHarborModel } from "@/server/ai/token-harbor"
import { json, problem } from "@/server/http"
import { settingsStore } from "@/server/settings"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  if (request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return problem("Expected a JSON request", 415)
  }
  const { values, tokenHarborKey } = settingsStore()
  if (!values.aiEnabled) return problem("Enable AI in Settings before testing the DeepSeek connection.", 409)
  if (!tokenHarborKey) return problem("Save a Token Harbor API key in Settings before testing the DeepSeek connection.", 409)

  try {
    await testTokenHarborConnection(tokenHarborKey, request.signal)
    return json({ model: tokenHarborModel })
  } catch (issue) {
    return problem(tokenHarborErrorMessage(issue), 502)
  }
}
