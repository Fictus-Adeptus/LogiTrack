import type { Alert, Asset, AssetDetail, Cause, Decision, Hub, Lane, Mode, RerouteOption, Settings, Shipment, ShipmentDetail, State, WeatherCell } from "../../shared/contracts"
import { explain, score, type Features } from "../ml/scorer"
import { readSettings } from "../settings"
import { distanceBetween, hubCatalog, laneCatalog, shipmentCommercials } from "./catalog"
import { clamp, namedRandom } from "./random"
import { encodeTelemetry } from "./telemetry"
import { rerouteOptions } from "./reroute"

export const MINUTE = 60_000
export const DAY = 1440 * MINUTE
const launch = Date.parse("2026-06-18T09:42:00.000Z")
const modes: Mode[] = ["Sea", "Air", "Road"]
const speed: Record<Mode, number> = { Sea: 41, Air: 840, Road: 73 }
const flagship = ["RTM", "SIN", "SHA", "LAX", "DXB", "FRA"]

interface Trip {
  row: Shipment; actualDgp: number; plannedDuration: number; slip: number; congestion: number; traffic: number;
  wx: number; weatherExposure: number; trafficExposure: number; reliability: number; corridorDelayRate: number;
  reefer: boolean; dangerousGoods: boolean; customs: boolean; queue: number; dwell: number; start: number; gateAt?: number; realizedDelay?: number;
  hold?: "anchor" | "traffic" | "customs"; holdUntil?: number; scoredAt: number; lastPrediction: number;
  groundStop?: { until: number; alertId: string };
  contributions: Record<Cause, number>; timeline: ShipmentDetail["timeline"]
}

interface Delivery {
  at: number; mode: Mode; laneId: string; corridor: string; delay: number; previous: number; cause: Cause; cost: number
}

const initialStorms: [string, number, number, number, number][] = [
  ["North Atlantic low", 48, -35, 1800, 0.72], ["Western Pacific squall", 22, 132, 1650, 0.86],
  ["Arabian Sea turbulence", 17, 63, 820, 0.63], ["South China Sea convection", 11, 113, 980, 0.68],
  ["Central European front", 49, 11, 570, 0.48], ["Gulf coastal storms", 25, -88, 980, 0.57],
]

export function iso(timestamp: number) {
  return new Date(timestamp).toISOString()
}

export class World {
  clock = launch
  lastRequest: number
  alertsVersion: number
  readonly hubs: Hub[]
  readonly lanes: Lane[]
  readonly weather: WeatherCell[]
  readonly trips = new Map<string, Trip>()
  readonly assets = new Map<string, AssetDetail>()
  private readonly archive = new Map<string, Trip>()
  private readonly assetsByOriginalLane = new Map<string, string[]>()
  readonly alertEntries = new Map<string, Alert>()
  readonly decisions: Decision[] = []
  private disruptionIndex = 0
  readonly deliveries: Delivery[] = []
  private lanesById = new Map<string, Lane>()
  private hubsById = new Map<string, Hub>()
  private streams = Object.fromEntries(["hubs", "lanes", "cargo", "dgp", "weather", "incidents", "history"].map((name) => [name, namedRandom(name)]))
  private index = 0
  private nextShock = launch + 180 * MINUTE
  private nextWeather = launch + 340 * MINUTE

  constructor(now = Date.now(), version = 0, settings = readSettings()) {
    this.lastRequest = now
    this.alertsVersion = version
    const hubsRandom = this.streams.hubs
    const lanesRandom = this.streams.lanes
    this.hubs = hubCatalog.map((hub) => ({
      ...hub, congestion: flagship.includes(hub.id) ? 0.48 + hubsRandom() * 0.31 : 0.15 + hubsRandom() * 0.48,
      dwell: Math.round(21 + hubsRandom() * 53), weatherImpact: 0, throughput: Math.round(150 + hubsRandom() * 4000),
    }))
    this.lanes = laneCatalog.map((lane) => ({ ...lane, traffic: 0.14 + lanesRandom() * 0.5 }))
    this.hubsById = new Map(this.hubs.map((hub) => [hub.id, hub]))
    this.lanesById = new Map(this.lanes.map((lane) => [lane.id, lane]))
    this.weather = initialStorms.map(([name, lat, lon, radius, severity], index) => ({ id: `WX-${index + 1}`, name, lat, lon, radius, severity }))
    this.refreshHubWeather()
    this.lanes.slice(0, 135).forEach((lane, index) => this.createAsset(lane, index))
    for (let index = this.lanes.length; index < 135; index++) this.createAsset(this.lanes[(index * 7) % this.lanes.length], index)
    for (let index = 0; index < 247; index++) this.createTrip(index)
    this.seedHistory()
    this.refresh(settings)
    const priority = this.disruptionTarget(settings)
    if (priority) priority.row.cargoValue = Math.max(...[...this.trips.values()].map(({ row }) => row.cargoValue)) + 25_000
  }

  private disruptionTarget(settings: Settings) {
    const alerted = new Set([...this.alertEntries.values()].filter((alert) => alert.status !== "Resolved").map((alert) => alert.shipmentId))
    return [...this.trips.values()].filter(({ row, gateAt }) =>
      row.mode === "Air" && row.status === "In Transit" && row.risk === "On Time" && row.delay < settings.delayThreshold
      && gateAt === undefined && row.residualLock === undefined && Date.parse(row.plannedArrival) > this.clock && !alerted.has(row.id),
    ).sort((a, b) => b.row.cargoValue - a.row.cargoValue)[0]
  }

  disrupt(settings = readSettings()): ShipmentDetail | undefined {
    const trip = this.disruptionTarget(settings)
    if (!trip) return
    const { row } = trip
    const alertId = `ALT-${900_000_000 + this.disruptionIndex++}`
    const at = iso(this.clock)
    const title = `Weather ground stop · ${row.id}`
    const description = `Severe weather at ${this.getHub(row.destinationId).name} suspended arrivals. Projected delay is 240 min.`
    trip.groundStop = { alertId, until: this.clock + 240 * MINUTE }
    trip.timeline.unshift({ at, title, description })
    this.alertEntries.set(alertId, {
      id: alertId, title, description, shipmentId: row.id, status: "Open", severity: "critical",
      cause: "Weather", createdAt: at, updatedAt: at,
    })
    this.alertsVersion++
    this.refresh(settings)
    return this.getShipment(row.id, settings)
  }

  private closeGroundStop(trip: Trip) {
    const groundStop = trip.groundStop
    if (!groundStop) return
    trip.groundStop = undefined
    this.setAlertStatus(groundStop.alertId, "Resolved")
  }

  private liftGroundStop(trip: Trip, description: string) {
    this.closeGroundStop(trip)
    trip.row.status = "In Transit"
    trip.timeline.unshift({ at: iso(this.clock), title: "Weather ground stop lifted", description })
  }

  getHub(id: string) {
    return this.hubsById.get(id)!
  }

  getLane(id: string) {
    return this.lanesById.get(id)!
  }

  addRerouteLane(lane: Lane) {
    this.lanesById.set(lane.id, lane)
    if (!this.lanes.some((existing) => existing.id === lane.id)) this.lanes.push(lane)
  }

  refreshPrediction(settings: Settings) {
    this.refresh(settings)
  }

  private createAsset(lane: Lane, index: number) {
    const id = `FLT-${String(index + 1).padStart(3, "0")}`
    const hub = this.getHub(lane.originId)
    const names = { Sea: ["Meridian", "Northern Star", "Ocean Bridge", "Blue Falcon"], Air: ["Skybridge", "Aurora", "Horizon", "Albatross"], Road: ["Terra", "Atlas", "Transit", "Continental"] }
    const name = names[lane.mode][index % names[lane.mode].length]
    const assignments = this.assetsByOriginalLane.get(lane.id) ?? []
    assignments.push(id)
    this.assetsByOriginalLane.set(lane.id, assignments)
    this.assets.set(id, {
      id, name: `${name} ${200 + index}`, mode: lane.mode, status: "Idle", laneId: lane.id, lat: hub.lat, lon: hub.lon,
      speed: 0, plannedSpeed: speed[lane.mode], fuel: 0.42 + ((index * 37) % 53) / 100,
      temperature: index % 5 === 0 ? 3.8 : null, shipmentIds: [],
      heading: 0, speedHistory: [], telemetry: "",
    })
  }

  private createTrip(openingIndex?: number) {
    const random = this.streams.cargo
    const draw = this.streams.dgp
    const index = this.index++
    const lane = this.lanes[openingIndex === undefined ? Math.floor(random() * laneCatalog.length) : openingIndex % laneCatalog.length]
    const origin = this.getHub(lane.originId)
    const destination = this.getHub(lane.destinationId)
    const plannedDuration = 60 * lane.distance / speed[lane.mode] + 90
    const progress = openingIndex === undefined ? 0 : 0.06 + random() * 0.88
    const start = this.clock - progress * plannedDuration * MINUTE
    const id = `LT-${72001 + index}`
    const assetPool = this.assetsByOriginalLane.get(lane.id)!
    const assetId = assetPool[index % assetPool.length]
    const severe = openingIndex !== undefined && (openingIndex < 9 || openingIndex % 19 === 0)
    const cause = (["Traffic", "Weather", "Others"] as Cause[])[index % 3]
    const slip = severe ? 83 + random() * 97 : random() ** 2 * 24
    const noise = (draw() + draw() + draw() - 1.5) * (lane.mode === "Air" ? 24 : 35)
    const lateTail = draw() < (lane.mode === "Air" ? 0.047 : lane.mode === "Sea" ? 0.08 : 0.096)
    const tailDelay = 75 + 80 * draw()
    const actualDgp = noise + (lateTail ? tailDelay : 0)
    const weight = Math.round(500 + random() * 28100)
    const row: Shipment = {
      id, ...shipmentCommercials(lane.mode, weight, index),
      laneId: lane.id, corridor: lane.name, mode: lane.mode, originId: origin.id, destinationId: destination.id,
      assetId, status: "In Transit", progress, departure: iso(start), plannedArrival: iso(start + plannedDuration * MINUTE),
      predictedArrival: iso(start + plannedDuration * MINUTE), delay: 0, probability: 0, risk: "On Time", cause,
      lat: origin.lat, lon: origin.lon, heading: 0, weight,
    }
    const trip: Trip = {
      row, start, plannedDuration, actualDgp, slip, congestion: destination.congestion, traffic: lane.traffic,
      wx: 0, weatherExposure: severe && cause === "Weather" ? 0.75 : 0.04,
      trafficExposure: severe && cause === "Traffic" ? 0.7 : 0.08,
      reliability: 0.76 + random() * 0.23, corridorDelayRate: 0.045 + lane.traffic * 0.24,
      reefer: index % 6 === 0, dangerousGoods: index % 13 === 0, customs: Boolean(severe && cause === "Others"),
      queue: severe ? 27 + random() * 43 : random() * 15, dwell: destination.dwell,
      scoredAt: 0, lastPrediction: 0, contributions: { Traffic: 1, Weather: 1, Others: 1 },
      timeline: [{ at: iso(start), title: "Shipment departed", description: `Dispatched from ${origin.name} on ${lane.mode.toLowerCase()} service.` }],
    }
    trip.contributions[cause] += slip
    if (severe) {
      trip.hold = cause === "Weather" ? "anchor" : cause === "Traffic" ? "traffic" : "customs"
      trip.holdUntil = this.clock + 20 * MINUTE
      trip.row.status = "On Hold"
      trip.timeline.unshift({ at: iso(this.clock), title: "Disruption reported", description: `${cause} impact is holding this shipment.` })
    }
    this.trips.set(id, trip)
  }

  private seedHistory() {
    const random = this.streams.history
    for (let day = 62; day >= 0; day--) {
      const count = Math.round(12 + random() * 16)
      for (let index = 0; index < count; index++) {
        const lane = this.lanes[Math.floor(random() * this.lanes.length)]
        const late = random() < (lane.mode === "Air" ? 0.032 : day > 30 ? 0.17 : 0.12)
        const delay = Math.round(late ? 60 + random() * 240 : random() * 36)
        const cause: Cause = random() < 0.46 ? "Traffic" : random() < 0.58 ? "Weather" : "Others"
        const at = this.clock - (day * 1440 + random() * 1439) * MINUTE
        this.deliveries.push({
          at, mode: lane.mode, laneId: lane.id, corridor: lane.name, delay,
          previous: Math.max(0, delay + (random() - 0.5) * 38), cause, cost: deliveryCost(lane.mode, delay),
        })
      }
    }
  }

  advance(now = Date.now(), settings = readSettings()) {
    const elapsed = Math.min(5 * MINUTE, Math.max(0, now - this.lastRequest))
    this.lastRequest = Math.max(now, this.lastRequest)
    let remaining = elapsed * settings.speed
    if (remaining === 0) return
    for (let step = 0; step < 360 && remaining > 0; step++) {
      const duration = Math.min(10 * MINUTE, remaining)
      this.clock += duration
      this.step(duration / MINUTE, settings)
      remaining -= duration
    }
    this.refresh(settings)
  }

  private step(minutes: number, settings: Settings) {
    if (this.clock >= this.nextShock) this.incident()
    if (this.clock >= this.nextWeather) this.moveWeather()
    for (const [id, trip] of this.trips) {
      if (trip.row.deliveredAt) {
        if (this.clock - Date.parse(trip.row.deliveredAt) > 36 * 60 * MINUTE) {
          this.trips.delete(id)
          this.archive.set(id, trip)
          if (this.archive.size > 2000) this.archive.delete(this.archive.keys().next().value!)
          this.createTrip()
        }
        continue
      }
      if (trip.groundStop) {
        if (this.clock < trip.groundStop.until) continue
        this.liftGroundStop(trip, "The destination reopened for arrivals.")
      }
      if (trip.holdUntil && this.clock < trip.holdUntil && trip.row.residualLock === undefined) continue
      if (trip.hold) {
        trip.timeline.unshift({ at: iso(this.clock), title: "Hold released", description: `Cleared from ${trip.hold} hold.` })
        trip.holdUntil = undefined
        trip.hold = undefined
        trip.row.status = "In Transit"
      }
      if (trip.row.residualLock !== undefined) {
        const elapsed = this.clock - trip.start
        const duration = Date.parse(trip.row.predictedArrival) - trip.start
        trip.row.progress = Math.max(trip.row.progress, clamp(elapsed / duration))
        if (this.clock >= Date.parse(trip.row.predictedArrival)) this.deliver(trip, settings, Date.parse(trip.row.predictedArrival))
        continue
      }
      if (trip.gateAt !== undefined) {
        trip.queue = Math.max(0, trip.gateAt - this.clock) / MINUTE
        if (this.clock >= trip.gateAt) this.deliver(trip, settings, trip.gateAt)
        continue
      }
      trip.row.progress = clamp(trip.row.progress + minutes / trip.plannedDuration)
      if (trip.row.progress >= 1) {
        this.forecast(trip, settings)
        const terminalDwell = 0.12 * trip.dwell + 0.18 * trip.queue
        const modeledDelay = trip.actualDgp + trip.slip * 0.3 + trip.wx * 9 + trip.congestion * 8 + terminalDwell
          + trip.weatherExposure * 9 + (trip.row.mode === "Air" ? -5 : 2)
        const physicalDelay = (this.clock - Date.parse(trip.row.plannedArrival)) / MINUTE - minutes + terminalDwell
        trip.realizedDelay = Math.max(0, Math.ceil(Math.max(modeledDelay, physicalDelay)))
        trip.gateAt = Date.parse(trip.row.plannedArrival) + trip.realizedDelay * MINUTE
        trip.timeline.unshift({ at: iso(this.clock), title: "At destination terminal", description: "Pending terminal dwell and gate confirmation." })
      }
    }
  }

  private incident() {
    const random = this.streams.incidents
    this.nextShock = this.clock + (120 + random() * 380) * MINUTE
    const lane = this.lanes[Math.floor(random() * this.lanes.length)]
    const hub = this.getHub(random() < 0.5 ? lane.originId : lane.destinationId)
    hub.congestion = clamp(hub.congestion * 0.76 + random() * 0.44)
    hub.dwell = Math.round(14 + 106 * hub.congestion)
    lane.traffic = clamp(lane.traffic * 0.72 + 0.31 * random())
    const affected = [...this.trips.values()].filter((trip) => !trip.row.deliveredAt && trip.row.residualLock === undefined && trip.gateAt === undefined && !trip.groundStop
      && (trip.row.laneId === lane.id || trip.row.destinationId === hub.id))
    for (const trip of affected) {
      const cause: Cause = trip.wx > 0.45 ? "Weather" : random() < 0.68 ? "Traffic" : "Others"
      const impact = 10 + random() * (random() < 0.14 ? 94 : 24)
      trip.slip += impact
      trip.contributions[cause] += impact
      trip.row.cause = cause
      trip.queue += impact * 0.35
      trip.customs = cause === "Others"
      trip.hold = cause === "Weather" ? "anchor" : cause === "Traffic" ? "traffic" : "customs"
      trip.holdUntil = this.clock + impact * 0.6 * MINUTE
      trip.row.status = "On Hold"
      trip.timeline.unshift({ at: iso(this.clock), title: `${cause} disruption`, description: `A disruption near ${hub.name} interrupted scheduled movement.` })
    }
  }

  private moveWeather() {
    const random = this.streams.weather
    this.nextWeather = this.clock + (90 + 300 * random()) * MINUTE
    for (const cell of this.weather) {
      cell.lon = ((cell.lon + 182 + random() * 6) % 360) - 180
      cell.lat = clamp(cell.lat + (random() - 0.5) * 3, -74, 74)
      cell.severity = clamp(cell.severity + (random() - 0.51) * 0.19, 0.16, 0.96)
    }
    if (this.weather.length < 8 && random() < 0.26) {
      const hub = this.hubs[Math.floor(random() * this.hubs.length)]
      this.weather.push({ id: `WX-${this.weather.length + 1}`, name: `${hub.name} weather system`, lat: hub.lat, lon: hub.lon, severity: 0.43, radius: 880 })
    }
    this.refreshHubWeather()
  }

  private weatherAt(lat: number, lon: number) {
    const point = { lat, lon }
    return Math.max(0, ...this.weather.map((cell) => cell.severity * clamp(1 - distanceBetween(point, cell) / cell.radius)))
  }

  private refreshHubWeather() {
    for (const hub of this.hubs) hub.weatherImpact = this.weatherAt(hub.lat, hub.lon)
  }

  private locate(trip: Trip) {
    const origin = this.getHub(trip.row.originId)
    const destination = this.getHub(trip.row.destinationId)
    const longitude = ((destination.lon - origin.lon + 540) % 360) - 180
    const progress = trip.row.progress
    trip.row.lat = origin.lat + (destination.lat - origin.lat) * progress + Math.sin(progress * Math.PI) * Math.min(7, Math.abs(longitude) / 8)
    trip.row.lon = ((origin.lon + longitude * progress + 540) % 360) - 180
    trip.row.heading = (Math.atan2(longitude * Math.cos(trip.row.lat * Math.PI / 180), destination.lat - origin.lat) * 180 / Math.PI + 360) % 360
  }

  private features(trip: Trip): Features {
    const lane = this.getLane(trip.row.laneId)
    const departure = new Date(trip.start)
    return {
      mode: modes.indexOf(trip.row.mode), distance: lane.distance, plannedDuration: trip.plannedDuration, progress: trip.row.progress,
      remainingTime: trip.plannedDuration * (1 - trip.row.progress), scheduleSlip: trip.slip,
      destinationCongestion: trip.congestion, weatherSeverity: trip.wx, corridorTraffic: trip.traffic,
      customsHold: Number(trip.customs), queueTime: trip.queue, carrierReliability: trip.reliability, weight: trip.row.weight,
      reefer: Number(trip.reefer), dangerousGoods: Number(trip.dangerousGoods), departureWeekday: departure.getUTCDay(),
      departureHour: departure.getUTCHours(), destinationDwell: trip.dwell, corridorDelayRate: trip.corridorDelayRate,
      weatherExposure: trip.weatherExposure, trafficExposure: trip.trafficExposure,
    }
  }

  private forecast(trip: Trip, settings: Settings) {
    this.locate(trip)
    const destination = this.getHub(trip.row.destinationId)
    const lane = this.getLane(trip.row.laneId)
    trip.wx = Math.max(this.weatherAt(trip.row.lat, trip.row.lon), destination.weatherImpact)
    trip.congestion = destination.congestion
    trip.dwell = destination.dwell
    trip.traffic = lane.traffic
    const hours = Math.max(0, this.clock - (trip.scoredAt || this.clock)) / (60 * MINUTE)
    trip.weatherExposure = clamp(trip.weatherExposure + trip.wx * hours / 32)
    trip.trafficExposure = clamp(trip.trafficExposure + trip.traffic * hours / 115)
    trip.scoredAt = this.clock
    if (trip.groundStop) {
      trip.row.status = "On Hold"
      trip.row.delay = 240
      trip.row.probability = 0.98
      trip.row.cause = "Weather"
      trip.row.predictedArrival = iso(Date.parse(trip.row.plannedArrival) + 240 * MINUTE)
    } else if (trip.row.residualLock === undefined) {
      const prediction = score(this.features(trip), settings.predictionModel)
      trip.row.delay = Math.round(prediction.delay)
      trip.row.probability = settings.delayThreshold === 60 ? prediction.probability :
        clamp(prediction.probability + (60 - settings.delayThreshold) / 150)
      trip.row.predictedArrival = iso(Date.parse(trip.row.plannedArrival) + trip.row.delay * MINUTE)
      const traffic = trip.contributions.Traffic + trip.traffic * 19
      const weather = trip.contributions.Weather + trip.wx * 38 + trip.weatherExposure * 12
      const others = trip.contributions.Others + trip.queue * 0.12 + (trip.customs ? 27 : 0)
      trip.row.cause = traffic >= weather && traffic >= others ? "Traffic" : weather >= others ? "Weather" : "Others"
    }
    trip.row.risk = riskFor(trip.row.probability, settings)
    trip.lastPrediction = trip.row.delay
  }

  private deliver(trip: Trip, settings: Settings, gateTime: number) {
    const row = trip.row
    const delay = row.residualLock ?? trip.realizedDelay ?? 0
    const actual = iso(gateTime)
    row.status = "Delivered"
    row.delay = delay
    row.deliveredAt = actual
    row.progress = 1
    row.predictedArrival = actual
    if (row.residualLock === undefined) row.probability = delay >= settings.delayThreshold ? 1 : 0
    row.risk = riskFor(row.probability, settings)
    this.locate(trip)
    trip.timeline.unshift({ at: actual, title: "Gate arrival confirmed", description: `Terminal dwell completed. Realized delay: ${delay} min.` })
    this.deliveries.push({
      at: gateTime, mode: row.mode, laneId: row.laneId, corridor: row.corridor,
      delay, previous: trip.lastPrediction, cause: row.cause, cost: deliveryCost(row.mode, delay),
    })
  }

  private refresh(settings: Settings) {
    for (const trip of this.trips.values()) if (!trip.row.deliveredAt) this.forecast(trip, settings)
    this.syncAlerts(settings)
    this.refreshFleet()
    while (this.deliveries.length > 0 && this.deliveries[0].at < this.clock - 60 * DAY) this.deliveries.shift()
  }

  private syncAlerts(settings: Settings) {
    for (const trip of this.trips.values()) {
      const { row } = trip
      const id = `ALT-${row.id.slice(3)}`
      const existing = this.alertEntries.get(id)
      if (trip.groundStop) continue
      if (row.status === "Delivered" || row.probability < settings.atRiskProbability) {
        if (existing && existing.status !== "Resolved") this.patchAlert(id, "Resolved")
        continue
      }
      if (existing) continue
      const severity = row.probability >= 0.85 ? "critical" : row.probability >= settings.delayedProbability ? "high" : "medium"
      this.alertEntries.set(id, {
        id, title: `${row.cause} disruption · ${row.id}`, description: `${row.corridor} · ${row.delay} min projected delay.`,
        shipmentId: row.id, status: "Open", severity, cause: row.cause, createdAt: iso(this.clock), updatedAt: iso(this.clock),
      })
      this.alertsVersion++
    }
    if (this.alertEntries.size > 400) {
      for (const [id, alert] of this.alertEntries) {
        if (alert.status === "Resolved" && !this.trips.has(alert.shipmentId)) {
          this.alertEntries.delete(id)
          this.alertsVersion++
          if (this.alertEntries.size <= 400) break
        }
      }
    }
  }

  private setAlertStatus(id: string, status: "Acknowledged" | "Resolved") {
    const entry = this.alertEntries.get(id)
    if (entry && entry.status !== status && entry.status !== "Resolved") {
      entry.status = status
      entry.updatedAt = iso(this.clock)
      this.alertsVersion++
    }
    return entry
  }

  patchAlert(id: string, status: "Acknowledged" | "Resolved", settings = readSettings()) {
    const entry = this.alertEntries.get(id)
    if (entry && entry.status !== "Resolved" && status === "Resolved") {
      const trip = this.trips.get(entry.shipmentId)
      if (trip?.groundStop?.alertId === id) {
        this.liftGroundStop(trip, "Operator confirmed the simulated destination reopened for arrivals.")
        this.refresh(settings)
        return entry
      }
    }
    return this.setAlertStatus(id, status)
  }

  private refreshFleet() {
    for (const asset of this.assets.values()) asset.shipmentIds = []
    for (const { row } of this.trips.values()) {
      if (!row.deliveredAt) this.assets.get(row.assetId)?.shipmentIds.push(row.id)
    }
    for (const asset of this.assets.values()) {
      const leadId = asset.shipmentIds[0]
      if (leadId) {
        const lead = this.trips.get(leadId)!.row
        asset.status = lead.status === "On Hold" ? "Holding" : "Moving"
        asset.lat = lead.lat
        asset.lon = lead.lon
        asset.heading = lead.heading
        asset.laneId = lead.laneId
        asset.speed = asset.status === "Moving" ? Math.round(asset.plannedSpeed * (0.81 + 0.24 * Math.sin(lead.progress * 17))) : 0
        asset.fuel = clamp(0.92 - lead.progress * 0.69)
        if (asset.temperature !== null) asset.temperature = Math.round((3.7 + 0.45 * Math.sin(lead.progress * 20)) * 10) / 10
      } else {
        asset.status = "Idle"
        asset.speed = 0
      }
      if (!asset.speedHistory.length) {
        for (let hour = 9; hour > 0; hour--) {
          asset.speedHistory.push({ time: iso(this.clock - hour * 60 * MINUTE), speed: Math.max(0, Math.round(asset.speed * (0.95 + 0.14 * Math.sin(hour + asset.heading)))) })
        }
      }
      const tail = asset.speedHistory.at(-1)
      if (!tail || Date.parse(tail.time) !== this.clock) asset.speedHistory.push({ time: iso(this.clock), speed: asset.speed })
      asset.speedHistory = asset.speedHistory.slice(-24)
      asset.telemetry = encodeTelemetry(asset, iso(this.clock))
    }
  }

  getShipment(id: string, settings = readSettings()): ShipmentDetail | undefined {
    const trip = this.trips.get(id) ?? this.archive.get(id)
    if (!trip) return
    return {
      ...trip.row,
      drivers: explain(this.features(trip), settings.predictionModel),
      conditions: [
        { name: "Destination congestion", value: `${Math.round(trip.congestion * 100)}%` },
        { name: "Weather severity", value: `${Math.round(trip.wx * 100)}%` },
        { name: "Expected terminal dwell", value: `${Math.round(trip.dwell)} min` },
        { name: "Customs hold", value: trip.customs ? "Active" : "Clear" },
      ],
      timeline: [...trip.timeline].reverse(), reroutes: rerouteOptions(trip.row, this.lanes, this.hubs, settings, this.clock),
    }
  }

  applyLock(id: string, option: RerouteOption, settings: Settings, replacement?: Lane) {
    const trip = this.trips.get(id)!
    const { residualDelay: residual, probability, name, route, arrivalDelta, cost } = option
    this.closeGroundStop(trip)
    this.decisions.unshift({ at: iso(this.clock), shipmentId: id, route, option: name, recoveredMinutes: Math.max(0, -arrivalDelta), cost })
    if (replacement) {
      this.addRerouteLane(replacement)
      trip.row.laneId = replacement.id
      trip.row.corridor = replacement.name
    }
    trip.row.residualLock = residual
    trip.row.delay = residual
    trip.row.probability = probability
    trip.row.risk = riskFor(probability, settings)
    trip.row.predictedArrival = iso(Date.parse(trip.row.plannedArrival) + residual * MINUTE)
    trip.hold = undefined
    trip.holdUntil = undefined
    trip.row.status = "In Transit"
    trip.timeline.unshift({ at: iso(this.clock), title: "Routing decision applied", description: `${name}. Residual delay locked at ${residual} min.` })
    this.refresh(settings)
    return this.getShipment(id, settings)!
  }

  state(version?: number, settings = readSettings()): State {
    const shipments = [...this.trips.values()].map(({ row }) => row)
    const active = shipments.filter((row) => row.status !== "Delivered")
    const assets: Asset[] = [...this.assets.values()].map((detail) => {
      const { speedHistory, telemetry, ...asset } = detail
      void speedHistory
      void telemetry
      return asset
    })
    const current = this.deliveries.filter((item) => item.at > this.clock - 30 * DAY)
    const prior = this.deliveries.filter((item) => item.at <= this.clock - 30 * DAY && item.at > this.clock - 60 * DAY)
    const actualRate = (rows: Delivery[]) => rows.length ? rows.filter((row) => row.delay < settings.delayThreshold).length / rows.length : 0
    return {
      clock: iso(this.clock), speed: settings.speed, shipments, assets, hubs: this.hubs, lanes: this.lanes, weather: this.weather,
      decisions: [...this.decisions],
      alertsVersion: this.alertsVersion, ...(version === this.alertsVersion ? {} : { alerts: [...this.alertEntries.values()].reverse() }),
      kpis: {
        totalShipments: shipments.length, onTimeRate: actualRate(current), delayed: shipments.filter((row) => row.risk === "Delayed").length,
        activeShipments: active.length,
        activeIncidents: [...this.alertEntries.values()].filter((alert) => alert.status !== "Resolved").length,
        delayMinutes: active.reduce((minutes, row) => minutes + Math.max(0, row.delay), 0),
        recoveredMinutes: this.decisions.reduce((minutes, decision) => minutes + decision.recoveredMinutes, 0),
        changeVsLastMonth: actualRate(current) - actualRate(prior),
      },
    }
  }
}

export function riskFor(probability: number, settings: Settings) {
  return probability >= settings.delayedProbability ? "Delayed" : probability >= settings.atRiskProbability ? "At Risk" : "On Time"
}

export function deliveryCost(mode: Mode, delay: number, threshold = 60) {
  const hourly = { Sea: 470, Air: 940, Road: 163 }
  return delay < threshold ? 0 : Math.round(delay * hourly[mode] / 60)
}

const singleton = globalThis as typeof globalThis & { logitrackWorld?: World }
export function world() {
  return singleton.logitrackWorld ??= new World()
}
export function resetWorld() {
  return singleton.logitrackWorld = new World(Date.now(), world().alertsVersion + 1)
}
