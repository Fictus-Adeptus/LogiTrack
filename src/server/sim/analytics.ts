import type { Analytics, Cause, Mode } from "../../shared/contracts"
import { readSettings } from "../settings"
import { DAY, deliveryCost, type World } from "./world"

export function computeAnalytics(world: World, threshold = readSettings().delayThreshold): Analytics {
  const current = world.deliveries.filter((delivery) => delivery.at >= world.clock - 30 * DAY)
  const late = current.filter((delivery) => delivery.delay >= threshold)
  const rate = (rows: typeof current) => rows.length ? rows.filter((row) => row.delay < threshold).length / rows.length : 0
  const causeCount = (["Traffic", "Weather", "Others"] as Cause[]).map((cause) => ({ cause, count: late.filter((delivery) => delivery.cause === cause).length }))
  const byMode = (["Sea", "Air", "Road"] as Mode[]).map((mode) => {
    const deliveries = current.filter((item) => item.mode === mode)
    return { mode, onTimeRate: rate(deliveries), deliveries: deliveries.length }
  })
  const performance = Array.from({ length: 14 }, (_, index) => {
    const start = world.clock - (14 - index) * DAY
    return {
      date: new Date(start + DAY).toISOString().slice(0, 10),
      thisMonth: rate(world.deliveries.filter((item) => item.at > start && item.at <= start + DAY)),
      lastMonth: rate(world.deliveries.filter((item) => item.at > start - 30 * DAY && item.at <= start - 29 * DAY)),
    }
  })
  const groups = new Map<string, Analytics["corridors"][number]>()
  let costOfDelay = 0
  for (const delivery of late) {
    const cost = deliveryCost(delivery.mode, delivery.delay, threshold)
    const corridor = groups.get(delivery.laneId) ?? { name: delivery.corridor, mode: delivery.mode, delays: 0, cost: 0 }
    corridor.cost += cost
    corridor.delays++
    groups.set(delivery.laneId, corridor)
    costOfDelay += cost
  }
  const modelError = current.length ? current.reduce((sum, delivery) => sum + Math.abs(delivery.delay - delivery.previous), 0) / current.length : 0
  return {
    onTimeRate: rate(current), deliveries: current.length, lateDeliveries: late.length, costOfDelay,
    costPerLateDelivery: late.length ? Math.round(costOfDelay / late.length) : 0, modelError, performance, causes: causeCount, byMode,
    corridors: [...groups.values()].sort((a, b) => b.cost - a.cost).slice(0, 10),
  }
}
