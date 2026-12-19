import { z } from "zod"
import { json, parseBody, problem } from "@/server/http"
import { readSettings, settingsStore } from "@/server/settings"

export const dynamic = "force-dynamic"

const providers = z.enum(["anthropic", "token-harbor"])

export async function PUT(request: Request) {
  const input = await parseBody(request, z.strictObject({ key: z.string().trim().min(1).max(512), provider: providers.default("anthropic") }))
  if (input instanceof Response) return input
  if (input.provider === "token-harbor") settingsStore().tokenHarborKey = input.key
  else settingsStore().key = input.key
  return json(readSettings())
}

export function DELETE(request: Request) {
  const provider = providers.safeParse(new URL(request.url).searchParams.get("provider") ?? "anthropic")
  if (!provider.success) return problem("Unknown key provider", 400)
  if (provider.data === "token-harbor") settingsStore().tokenHarborKey = undefined
  else settingsStore().key = undefined
  return json(readSettings())
}
