import { MINUTE, type World } from "../sim/world"

const severity = { critical: 3, high: 2, medium: 1, low: 0 }

export function operationsSnapshot(sim: World) {
  const state = sim.state()
  const active = state.shipments.filter(shipment => shipment.status !== "Delivered")
  const critical = active.filter(shipment => shipment.risk === "Delayed")
  const incidents = (state.alerts ?? []).filter(alert => alert.status !== "Resolved")
    .sort((a, b) => severity[b.severity] - severity[a.severity] || b.updatedAt.localeCompare(a.updatedAt))
  const candidates = active.filter(shipment => shipment.residualLock === undefined && Date.parse(shipment.predictedArrival) >= sim.clock)
    .sort((a, b) => Number(b.status === "On Hold") - Number(a.status === "On Hold") || b.cargoValue - a.cargoValue || a.id.localeCompare(b.id))
  let recommendation
  for (const shipment of candidates) {
    const option = sim.getShipment(shipment.id)?.reroutes.find(option => option.recommended)
    if (!option) continue
    const { id, status, cargoValue, carrier, corridor, predictedArrival, plannedArrival, probability, delay } = shipment
    recommendation = {
      shipment: { id, status, cargoValue, carrier },
      baseline: { route: corridor, eta: predictedArrival, probability, delay, cost: 0 },
      recommended: {
        name: option.name, route: option.route, eta: new Date(Date.parse(plannedArrival) + option.residualDelay * MINUTE).toISOString(),
        arrivalDelta: option.arrivalDelta, residualDelay: option.residualDelay, cost: option.cost, probability: option.probability,
      },
    }
    break
  }
  return {
    clock: state.clock, activeShipments: active.length, criticalDelays: critical.length,
    criticalCargoValueUsd: critical.reduce((total, shipment) => total + shipment.cargoValue, 0),
    unresolvedIncidents: incidents.length, criticalIncidents: incidents.filter(alert => alert.severity === "critical").length,
    priorityIncidents: incidents.slice(0, 3).map(({ severity, title, shipmentId, status }) => ({ severity, title, shipmentId, status })),
    recommendation: recommendation ?? null, latestDecision: state.decisions[0] ?? null,
  }
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
const utc = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
const eta = (value: string) => `${utc.format(new Date(value))} UTC`
const risk = (value: number) => `${(value * 100).toFixed(1)}%`

export function operationsReply(message: string, snapshot: ReturnType<typeof operationsSnapshot>) {
  const query = message.toLowerCase()
  const exposure = /\b(?:exposure|cargo (?:value|at risk)|value of (?:the |our )?(?:critical|delayed|at[- ]risk)|critical delays?)\b/.test(query)
  const specific = /\blt-\d+\b/.test(query)
  const reroute = !specific && /\b(?:rerout\w*|routing (?:option|recommendation)|(?:alternate|alternative) route)\b/.test(query) &&
    /\b(?:best|recommend\w*|should|prioriti[sz]\w*|compare|worth|baseline|save|biggest|highest)\b/.test(query)
  const update = /\b(?:(?:ops|operations?|executive|leadership|shift|management) (?:status|update|summary|brief\w*|report|handoff)|(?:brief|update|summari[sz]e) (?:the )?(?:team|leadership|management|operations?)|(?:briefing|update|report|summary) for (?:the )?(?:team|leadership|management|operations?)|unresolved incidents?|open incidents?|give me an update)\b/.test(query)
  if (!exposure && !reroute && !update) return
  const { activeShipments, criticalDelays, criticalCargoValueUsd, unresolvedIncidents, criticalIncidents, priorityIncidents, recommendation, latestDecision } = snapshot
  const counts = `**${activeShipments}** active shipments · **${criticalDelays}** critical delays · **${unresolvedIncidents}** unresolved incidents (${criticalIncidents} critical).`
  const cargo = `Critical delays affect **${usd.format(criticalCargoValueUsd)} USD** in cargo value.`
  const detail = priorityIncidents.length ? `Highest-priority incident: ${priorityIncidents[0].title} (${priorityIncidents[0].shipmentId}, ${priorityIncidents[0].status.toLowerCase()}).` : "There are no unresolved incidents."
  let route = "No active shipment has an eligible recommended reroute."
  if (recommendation) {
    const { shipment, baseline, recommended } = recommendation
    route = `**${shipment.id} · ${shipment.status} · ${shipment.carrier}** carries ${usd.format(shipment.cargoValue)} USD in cargo value.\n\n- **Hold course** on ${baseline.route} · ETA ${eta(baseline.eta)} · ${baseline.delay} min delay · ${usd.format(baseline.cost)} fee · ${risk(baseline.probability)} late risk.\n- **${recommended.name}** via ${recommended.route} · ETA ${eta(recommended.eta)} · **${-recommended.arrivalDelta} min earlier** · ${recommended.residualDelay} min remaining delay · ${usd.format(recommended.cost)} fee · ${risk(recommended.probability)} late risk.`
  }
  const decision = latestDecision
    ? `Latest applied decision: **${latestDecision.shipmentId}** · ${latestDecision.option} via ${latestDecision.route} · ${latestDecision.recoveredMinutes} min projected recovery · ${usd.format(latestDecision.cost)} fee.`
    : "No routing decisions have been applied."
  if (reroute) return `**Best reroute**\n\n${route}\n\n${decision}`
  if (update) return `**Operations update**\n\n${counts}\n\n${cargo} ${detail}\n\n${decision}\n\n${route}`
  return `**Critical exposure**\n\n${counts}\n\n${cargo} ${detail}`
}
