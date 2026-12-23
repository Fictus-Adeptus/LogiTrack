export const workspaceViews = ["Dashboard", "Shipments", "Fleet", "Analytics", "Alerts", "Settings"] as const
export type View = typeof workspaceViews[number]
export type CopilotFocus = { kind: "shipment" | "asset" | "hub"; id: string }
export type CopilotContext = { view: View; focus?: CopilotFocus }
export type CopilotStatus =
  | { mode: "claude" | "token-harbor"; model: string }
  | { mode: "simulation"; reason: "ai-disabled" | "missing-key"; model?: never }
export type ApiKeyProvider = "anthropic" | "token-harbor"

export type Mode = "Sea" | "Air" | "Road"
export type Risk = "On Time" | "At Risk" | "Delayed"
export type Cause = "Traffic" | "Weather" | "Others"
export type Severity = "low" | "medium" | "high" | "critical"
export type AlertStatus = "Open" | "Acknowledged" | "Resolved"
export type ClockSpeed = 1 | 30 | 120 | 600
export type Model = "ensemble" | "lightgbm" | "xgboost"
export type Effort = "low" | "medium" | "high" | "max"
export type AiModel = "claude-fable-5-2" | "claude-haiku-5-5"
export type Priority = "time" | "cost" | "risk"

export interface Location { lat: number; lon: number }
export interface Hub extends Location {
  id: string; code: string; name: string; country: string; congestion: number; dwell: number; weatherImpact: number; throughput: number
}
export interface Lane {
  id: string; originId: string; destinationId: string; viaId?: string; mode: Mode; name: string; traffic: number; distance: number
}
export interface WeatherCell extends Location {
  id: string; name: string; radius: number; severity: number
}
export interface Shipment extends Location {
  id: string; name: string; customer: string; laneId: string; corridor: string; mode: Mode; originId: string; destinationId: string;
  assetId: string; status: "In Transit" | "On Hold" | "Delivered"; progress: number; departure: string; plannedArrival: string;
  predictedArrival: string; delay: number; probability: number; risk: Risk; cause: Cause; heading: number; weight: number;
  carrier: string; cargoValue: number; residualLock?: number; deliveredAt?: string
}
export interface ShipmentDetail extends Shipment {
  drivers: { name: string; value: number }[]; conditions: { name: string; value: string }[];
  timeline: { at: string; title: string; description: string }[]; reroutes: RerouteOption[]
}
export interface RerouteOption {
  id: string; name: string; description: string; route: string; arrivalDelta: number; cost: number; residualDelay: number;
  probability: number; pros: string[]; cons: string[]; recommended: boolean
}
export interface Asset extends Location {
  id: string; name: string; mode: Mode; status: "Moving" | "Holding" | "Idle"; heading: number; speed: number;
  plannedSpeed: number; fuel: number; temperature: number | null; shipmentIds: string[]; laneId: string
}
export interface AssetDetail extends Asset { speedHistory: { time: string; speed: number }[]; telemetry: string }
export interface Alert {
  id: string; title: string; description: string; status: AlertStatus; severity: Severity; shipmentId: string;
  cause: Cause; createdAt: string; updatedAt: string
}
export interface Decision {
  at: string; shipmentId: string; route: string; option: string; recoveredMinutes: number; cost: number
}
export interface Kpis {
  totalShipments: number; onTimeRate: number; delayed: number; changeVsLastMonth: number;
  activeShipments: number; activeIncidents: number; delayMinutes: number; recoveredMinutes: number
}
export interface State {
  clock: string; speed: ClockSpeed; shipments: Shipment[]; assets: Asset[]; hubs: Hub[]; lanes: Lane[];
  weather: WeatherCell[]; alerts?: Alert[]; alertsVersion: number; kpis: Kpis; decisions: Decision[]
}
export interface Settings {
  speed: ClockSpeed; aiEnabled: boolean; hasApiKey: boolean; hasTokenHarborKey: boolean; reasoningModel: AiModel; fastModel: AiModel;
  copilotEffort: Effort; briefingEffort: Effort; telemetryEffort: Effort; rerouteEffort: Effort; maxAnswerLength: number;
  fallbackToSimulation: boolean; predictionModel: Model; delayThreshold: number; delayedProbability: number;
  atRiskProbability: number; optimizationPriority: Priority; notificationsEnabled: boolean; minSeverity: Severity
}
export interface Analytics {
  onTimeRate: number; deliveries: number; lateDeliveries: number; costOfDelay: number; costPerLateDelivery: number; modelError: number;
  performance: { date: string; thisMonth: number; lastMonth: number }[];
  causes: { cause: Cause; count: number }[];
  byMode: { mode: Mode; onTimeRate: number; deliveries: number }[];
  corridors: { name: string; mode: Mode; cost: number; delays: number }[]
}
export interface Briefing { headline: string; summary: string; highlights: string[]; outlook: string; risks: string[]; recommendedActions: string[] }
export type CopilotEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; input: Record<string, unknown> }
  | { type: "tool-result"; name: string; result: unknown }
  | { type: "done" }
  | { type: "error"; message: string }
