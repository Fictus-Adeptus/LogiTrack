import { describe, expect, it } from "vitest"
import type { Mode } from "../src/shared/contracts"
import fixtures from "../src/server/ml/parity.json"
import { featureNames, scoreHead, type HeadName } from "../src/server/ml/scorer"
import { readSettings } from "../src/server/settings"
import { computeAnalytics } from "../src/server/sim/analytics"
import { applyReroute, rerouteOptions } from "../src/server/sim/reroute"
import { decodeTelemetry, encodeTelemetry } from "../src/server/sim/telemetry"
import { DAY, MINUTE, World } from "../src/server/sim/world"

const settings = readSettings()
const seedTime = Date.parse("2026-06-01T00:00:00.000Z")

describe("seeded control tower", () => {
  it("opens with the same network, KPIs and all three delay causes", () => {
    const a = new World(seedTime)
    const b = new World(seedTime)
    const seeded = a.state()
    expect(a.state()).toEqual(b.state())
    expect(seeded.shipments).toHaveLength(247)
    expect(seeded.hubs).toHaveLength(75)
    expect(seeded.lanes).toHaveLength(83)
    expect(seeded.assets).toHaveLength(135)
    expect(seeded.weather).toHaveLength(6)
    expect(seeded.kpis.delayed).toBeGreaterThan(5)
    expect(seeded.kpis.onTimeRate).toBeGreaterThan(0.8)
    expect(seeded.alerts?.length).toBeGreaterThan(0)
    expect(a.state(seeded.alertsVersion)).not.toHaveProperty("alerts")
    const previousVersion = seeded.alertsVersion
    a.patchAlert(seeded.alerts![0].id, "Acknowledged")
    expect(a.state(previousVersion).alerts).toBeDefined()
    expect(computeAnalytics(a).causes.every((item) => item.count > 0)).toBe(true)
  })

  it("runs a full week, caps catch-up, tracks arrivals and renews traffic", () => {
    const world = new World(seedTime)
    const opening = world.clock
    const openingIds = [...world.trips.keys()]
    const fast = { ...settings, speed: 600 as const }
    world.advance(seedTime + DAY, fast)
    expect(world.clock - opening).toBe(3000 * MINUTE)
    let real = seedTime + DAY
    while (world.clock < opening + 7 * DAY) {
      const elapsed = Math.min(5 * MINUTE, (opening + 7 * DAY - world.clock) / fast.speed)
      real += elapsed
      world.advance(real, fast)
    }
    expect(world.clock - opening).toBe(7 * DAY)
    expect(world.trips.size).toBe(247)
    expect([...world.trips.keys()].some((id) => !openingIds.includes(id))).toBe(true)
    expect(world.weather.length).toBeLessThanOrEqual(8)
    const newDeliveries = world.deliveries.filter((delivery) => delivery.at >= opening)
    for (const mode of ["Air", "Sea", "Road"] as Mode[]) {
      const deliveries = newDeliveries.filter((delivery) => delivery.mode === mode)
      const rate = deliveries.filter((delivery) => delivery.delay >= 60).length / deliveries.length
      expect(deliveries.length).toBeGreaterThan(30)
      expect(rate).toBeGreaterThan(mode === "Air" ? 0.02 : 0.11)
      expect(rate).toBeLessThan(mode === "Air" ? 0.04 : 0.15)
    }
  })

  it("locks the selected residual through refresh, rescore and gate confirmation", () => {
    const world = new World(seedTime)
    const active = world.state().shipments.filter((row) => row.delay > 100).sort((a, b) => a.predictedArrival.localeCompare(b.predictedArrival))[0]
    const detail = world.getShipment(active.id)!
    const option = detail.reroutes.find((row) => row.recommended)!
    expect(detail.reroutes).toHaveLength(5)
    expect(-option.arrivalDelta).toBeGreaterThanOrEqual(Math.max(15, active.delay * 0.1))
    expect(applyReroute(world, active.id, option.id, settings, option.residualDelay + 1).status).toBe(409)
    const result = applyReroute(world, active.id, option.id, settings, option.residualDelay)
    expect(result.shipment?.delay).toBe(option.residualDelay)
    const fast = { ...settings, speed: 600 as const, predictionModel: "xgboost" as const }
    let now = seedTime
    for (let step = 0; step < 24 && !world.getShipment(active.id)!.deliveredAt; step++) {
      world.advance(now += 120 * MINUTE / fast.speed, fast)
      expect(world.getShipment(active.id)?.delay).toBe(option.residualDelay)
    }
    const arrived = world.getShipment(active.id)!
    expect(arrived.residualLock).toBe(option.residualDelay)
    expect(arrived.deliveredAt).toBe(arrived.predictedArrival)
    expect(Date.parse(arrived.deliveredAt!) - Date.parse(arrived.plannedArrival)).toBe(option.residualDelay * MINUTE)
    world.advance(now + 5 * MINUTE, fast)
    expect(world.trips.has(active.id)).toBe(false)
    expect(world.getShipment(active.id)?.delay).toBe(option.residualDelay)
  })

  it("caps offered recovery to timestamps at or after the simulation clock", () => {
    const world = new World(seedTime)
    const row = world.state().shipments.find((shipment) => shipment.delay >= 95)!
    const planned = Date.parse(row.plannedArrival)
    const nearArrival = planned + (row.delay - 10) * MINUTE + 1
    const options = rerouteOptions(row, world.lanes, world.hubs, settings, nearArrival)
    expect(options).toHaveLength(5)
    expect(options.every((option) => planned + option.residualDelay * MINUTE >= nearArrival)).toBe(true)
    expect(options.some((option) => option.recommended)).toBe(false)
    expect(rerouteOptions(row, world.lanes, world.hubs, settings, planned + (row.delay + 1) * MINUTE)).toEqual([])
  })

  it("computes coherent analytics totals and round-trips the raw telemetry", () => {
    const world = new World(seedTime)
    const result = computeAnalytics(world)
    expect(result.performance).toHaveLength(14)
    expect(result.causes.reduce((sum, item) => sum + item.count, 0)).toBe(result.lateDeliveries)
    expect(result.byMode.reduce((sum, item) => sum + item.deliveries, 0)).toBe(result.deliveries)
    expect(result.costPerLateDelivery).toBe(Math.round(result.costOfDelay / result.lateDeliveries))
    expect(result.modelError).toBeGreaterThan(0)
    const state = world.state()
    const asset = state.assets[0]
    const packet = decodeTelemetry(encodeTelemetry(asset, state.clock))
    expect(packet.asset).toBe(asset.id)
    expect(packet.timestamp).toBe(state.clock)
    expect(packet.fuel).toBe(asset.fuel)
    expect(packet.lat).toBeCloseTo(asset.lat, 4)
    expect(() => decodeTelemetry('{"lat":92}')).toThrow()
  })
})

describe("Python-to-TypeScript model parity", () => {
  it("matches every native LightGBM and XGBoost regression/classification fixture", () => {
    expect(fixtures).toHaveLength(32)
    for (const fixture of fixtures) {
      const vector = featureNames.map((feature) => fixture.features[feature])
      for (const [head, python] of Object.entries(fixture.expected)) {
        expect(scoreHead(head as HeadName, vector)).toBeCloseTo(python, 3)
      }
    }
  })
})
