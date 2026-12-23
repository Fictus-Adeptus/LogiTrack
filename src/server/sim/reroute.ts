import type { Hub, Lane, RerouteOption, Settings, Shipment } from "../../shared/contracts"
import { distanceBetween } from "./catalog"
import { MINUTE, type World } from "./world"

const actions = [
  { id: "hold-course", name: "Hold course", description: "Keep the current routing and standard service commitments.", fraction: 0, capacity: 0, cost: 0, pros: ["No change fees", "Preserves existing capacity"], cons: ["Current delay remains"] },
  { id: "expedite", name: "Expedite", description: "Activate expedited handling and prioritize available capacity.", fraction: 0.29, capacity: 86, cost: 650, pros: ["Earlier handoff", "Preserves destination hub"], cons: ["Premium handling charge"] },
  { id: "priority-berth", name: "Priority berth and discharge", description: "Book the next priority terminal slot and move cargo through the discharge queue.", fraction: 0.43, capacity: 121, cost: 1320, pros: ["Reduces terminal dwell", "Keeps the primary corridor"], cons: ["Depends on terminal slot availability"] },
  { id: "alternative-gateway", name: "Alternative gateway", description: "Bypass the constrained hub through a nearby gateway with an onward connection.", fraction: 0.63, capacity: 174, cost: 2330, pros: ["Avoids the main terminal queue", "Lowers SLA exposure"], cons: ["Adds an onward transfer"] },
  { id: "alternative-corridor", name: "Alternative corridor", description: "Rebook onto a more reliable corridor and bypass the active disruption.", fraction: 0.76, capacity: 215, cost: 3480, pros: ["Largest potential recovery", "Avoids the disrupted leg"], cons: ["Highest rebooking cost", "Requires coordination with a receiving gateway"] },
]

export function rerouteOptions(shipment: Shipment, lanes: Lane[], hubs: Hub[], settings: Settings, clock: number): RerouteOption[] {
  if (shipment.status === "Delivered" || shipment.residualLock !== undefined) return []
  const baseline = shipment.delay
  const minimumResidual = Math.max(0, Math.ceil((clock - Date.parse(shipment.plannedArrival)) / MINUTE))
  if (minimumResidual > baseline) return []
  const options = actions.map((action) => {
    const gateway = alternativeLane(shipment, action.id, lanes, hubs)
    const structuralAdjustment = gateway ? Math.round((0.4 - gateway.traffic) * 19) : 0
    const recovery = Math.min(baseline - minimumResidual, Math.max(0, Math.round(Math.min(action.capacity, baseline * action.fraction) + structuralAdjustment)))
    const residualDelay = baseline - recovery
    // The 20-minute logistic scale is a simulation assumption.
    const probability = recovery === 0 ? shipment.probability :
      Math.min(shipment.probability, 1 / (1 + Math.exp((settings.delayThreshold - residualDelay) / 20)))
    const time = residualDelay
    const risk = probability * 100
    const cost = Math.round(action.cost * ({ Air: 1.25, Sea: 1, Road: 0.63 })[shipment.mode])
    const priority = settings.optimizationPriority
    const rank = priority === "cost" ? cost : priority === "risk" ? risk + cost / 5000 : time + cost / 650
    const eligible = recovery >= 15 && recovery >= baseline * 0.1
    const priorityHandling = action.id === "priority-berth" && shipment.mode !== "Sea" ? {
      name: shipment.mode === "Air" ? "Priority ground handling" : "Priority dock appointment",
      description: "Reserve the next cargo handling slot on the current route.",
      pros: ["Reduces hub dwell", "Keeps the primary corridor"],
    } : {}
    return { ...action, ...priorityHandling, route: gateway?.name ?? shipment.corridor, cost, arrivalDelta: -recovery, residualDelay, probability, recommended: false, rank, eligible }
  })
  options.sort((a, b) => a.rank - b.rank || a.residualDelay - b.residualDelay)
  const recommended = options.find((option) => option.eligible)
  return options.map(({ id, name, description, route, arrivalDelta, cost, residualDelay, probability, pros, cons }) => ({
    id, name, description, route, arrivalDelta, cost, residualDelay, probability, pros, cons, recommended: id === recommended?.id,
  }))
}

function alternativeLane(shipment: Shipment, optionId: string, lanes: Lane[], hubs: Hub[]) {
  if (optionId !== "alternative-gateway" && optionId !== "alternative-corridor") return
  const current = hubs.find((hub) => hub.id === shipment.destinationId)!
  const origin = hubs.find((hub) => hub.id === shipment.originId)!
  const available = new Set(lanes.filter((lane) => lane.mode === shipment.mode).flatMap((lane) => [lane.originId, lane.destinationId]))
  const candidates = hubs.filter((hub) => hub.id !== current.id && hub.id !== origin.id && available.has(hub.id))
  const ranks = candidates.map((hub) => ({
    hub,
    rank: (distanceBetween(origin, hub) + distanceBetween(hub, current) - distanceBetween(origin, current)) * (optionId === "alternative-gateway" ? 1 : 0.48) + hub.congestion * 1700 + hub.weatherImpact * 2100,
  })).sort((a, b) => a.rank - b.rank)
  const replacement = ranks[0]?.hub
  if (!replacement) return
  return {
    id: `${shipment.mode.toLowerCase()}-${origin.code.toLowerCase()}-${replacement.code.toLowerCase()}-${optionId}`,
    originId: origin.id, destinationId: current.id, viaId: replacement.id, mode: shipment.mode,
    name: `${origin.name} → ${replacement.name} → ${current.name}`,
    distance: Math.round(distanceBetween(origin, replacement) + distanceBetween(replacement, current)),
    traffic: replacement.congestion,
  }
}

export function applyReroute(world: World, shipmentId: string, optionId: string, settings: Settings, expectedResidualDelay?: number) {
  const shipment = world.getShipment(shipmentId, settings)
  if (!shipment) return { error: "Shipment not found", status: 404 } as const
  if (shipment.status === "Delivered" || shipment.residualLock !== undefined || Date.parse(shipment.predictedArrival) < world.clock) {
    return { error: "Shipment no longer accepts routing changes", status: 409 } as const
  }
  const option = shipment.reroutes.find((item) => item.id === optionId)
  if (!option) return { error: "Reroute option not found", status: 404 } as const
  if (expectedResidualDelay !== undefined && option.residualDelay !== expectedResidualDelay) {
    return { error: "The reroute quote changed. Refresh and review the latest residual delay.", status: 409 } as const
  }
  const lane = alternativeLane(shipment, optionId, world.lanes, world.hubs)
  return { shipment: world.applyLock(shipmentId, option, settings, lane) } as const
}
