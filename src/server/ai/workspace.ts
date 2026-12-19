import type { CopilotContext, View } from "../../shared/contracts"
import type { World } from "../sim/world"

const guidance: Record<View, string> = {
  Dashboard: "The map shows simulated freight moving through global corridors. The cards summarize delivery performance, delays, and changing hub conditions.",
  Shipments: "This is the shipment list. Open a row to see its route, estimated arrival, delay drivers, and reroute options.",
  Fleet: "The map and list show vessels, aircraft, and trucks. Open an asset for its speed, fuel, and the shipments it carries.",
  Analytics: "This page summarizes delivery performance, the cost and causes of delays, and the corridors driving those costs.",
  Alerts: "This page is the exception queue. Open an alert to see which shipment it affects and what needs attention.",
  Settings: "Here you can change the simulation speed, risk thresholds, routing priorities, appearance, and Copilot settings.",
}

export function describeWorkspace(context: CopilotContext, sim: World): string {
  const focus = context.focus
  if (focus?.kind === "shipment") {
    const shipment = sim.getShipment(focus.id)
    if (shipment) return `You opened **${shipment.id}** on the ${shipment.corridor} route. It’s ${shipment.status.toLowerCase()}, about ${Math.round(shipment.progress * 100)}% through its journey, with a recorded or estimated delay of ${shipment.delay} minutes.`
  }
  if (focus?.kind === "asset") {
    const asset = sim.assets.get(focus.id)
    if (asset) return `You opened **${asset.name}**. It’s ${asset.status.toLowerCase()} at ${asset.speed} km/h and carrying ${asset.shipmentIds.length} tracked shipments.`
  }
  if (focus?.kind === "hub") {
    const hub = sim.hubs.find(({ id }) => id === focus.id)
    if (hub) return `You opened **${hub.name}**, a freight hub. Current congestion is ${Math.round(hub.congestion * 100)}%, with estimated dwell of ${hub.dwell} minutes.`
  }
  const state = sim.state()
  const open = state.alerts?.filter(({ status }) => status === "Open").length ?? 0
  const status: Partial<Record<View, string>> = {
    Dashboard: `Right now, ${state.kpis.delayed} shipments are flagged as delayed and ${open} alerts are open.`,
    Shipments: `Right now, ${state.kpis.totalShipments} shipments are tracked and ${state.kpis.delayed} are flagged as delayed.`,
    Fleet: `Right now, ${state.assets.filter(({ status }) => status === "Moving").length} of ${state.assets.length} tracked assets are moving.`,
    Alerts: `Right now, ${open} alerts are open.`,
  }
  return `You’re on **${context.view}**. ${guidance[context.view]}${status[context.view] ? ` ${status[context.view]}` : ""}`
}
