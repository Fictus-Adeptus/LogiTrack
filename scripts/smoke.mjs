import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createServer } from "node:net"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const probe = createServer()
probe.listen(0, "127.0.0.1")
await once(probe, "listening")
const { port } = probe.address()
await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()))
const base = "http://127.0.0.1:" + port
const env = { ...process.env, ANTHROPIC_API_KEY: "", TOKEN_HARBOR_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1" }
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: root, env, stdio: "inherit",
})
const exited = once(server, "exit")
async function call(path, method = "GET", body, expected = 200) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
  assert.equal(response.status, expected, method + " " + path)
  return response
}

try {
  let healthy = false
  for (let attempt = 0; attempt < 60 && server.exitCode === null; attempt++) {
    try {
      const health = await (await call("/api/health")).json()
      healthy = health.status === "ok" && health.service === "Logitrack"
      if (healthy) break
    } catch {}
    await delay(500)
  }
  assert(healthy, "Production health check failed")
  const page = await call("/")
  assert.match(await page.text(), /Logitrack/i)
  const world = await (await call("/api/simulation/reset", "POST")).json()
  assert(world.shipments.length && world.assets.length && world.hubs.length && world.lanes.length)
  console.log("Network:", world.shipments.length, "shipments,", world.assets.length, "assets")
  const shipment = await (await call("/api/shipments/" + world.shipments[0].id)).json()
  assert.equal(shipment.id, world.shipments[0].id)
  assert(Array.isArray(shipment.reroutes))
  const asset = await (await call("/api/fleet/" + world.assets[0].id)).json()
  assert.equal(asset.id, world.assets[0].id)
  await call("/api/analytics")
  const disrupted = await (await call("/api/simulation/disrupt", "POST")).json()
  const state = await (await call("/api/state")).json()
  const alert = state.alerts.find(item => item.shipmentId === disrupted.id && item.status === "Open")
  assert(alert, "Disruption should create an open shipment alert")
  const updated = await (await call("/api/alerts/" + alert.id, "PATCH", { status: "Acknowledged" })).json()
  assert.equal(updated.status, "Acknowledged")
  const resolved = await (await call("/api/alerts/" + alert.id, "PATCH", { status: "Resolved" })).json()
  assert.equal(resolved.status, "Resolved")
  await call("/api/simulation/reset", "POST")
  const rerouteDisruption = await (await call("/api/simulation/disrupt", "POST")).json()
  const affected = await (await call("/api/shipments/" + rerouteDisruption.id)).json()
  const option = affected.reroutes.find(item => item.recommended)
  assert(option, "Disrupted shipment should have a recommended reroute")
  const rerouted = await (await call("/api/reroute", "POST", {
    shipmentId: affected.id, optionId: option.id, expectedResidualDelay: option.residualDelay,
  })).json()
  assert.equal(rerouted.id, affected.id)
  const afterDecision = await (await call("/api/state")).json()
  assert(afterDecision.decisions.some(item => item.shipmentId === affected.id))
  const config = await (await call("/api/settings")).json()
  assert.equal(config.hasApiKey, false)
  assert.equal(config.hasTokenHarborKey, false)
  const copilotStatus = await (await call("/api/ai/copilot")).json()
  assert.equal(copilotStatus.mode, "simulation")
  const stream = await call("/api/ai/copilot", "POST", { messages: [{ role: "user", content: "Give me an ops update" }] })
  const events = (await stream.text()).trim().split("\n").map(line => JSON.parse(line))
  assert(events.some(event => event.type === "text" && event.text.length))
  assert.equal(events.at(-1).type, "done")
  assert(!events.some(event => event.type === "error"))
  await call("/api/ai/copilot", "POST", { messages: [] }, 400)
  console.log("PASS: production startup, dashboard, network, shipment, fleet, analytics, disruption, alert lifecycle, reroute, offline Copilot and validation.")
} finally {
  if (server.exitCode === null) server.kill()
  await exited
}
