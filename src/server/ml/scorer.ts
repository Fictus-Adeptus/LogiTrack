import type { Model } from "../../shared/contracts"
import trees from "./trees.json"

export const featureNames = [
  "mode", "distance", "plannedDuration", "progress", "remainingTime", "scheduleSlip",
  "destinationCongestion", "weatherSeverity", "corridorTraffic", "customsHold", "queueTime",
  "carrierReliability", "weight", "reefer", "dangerousGoods", "departureWeekday", "departureHour",
  "destinationDwell", "corridorDelayRate", "weatherExposure", "trafficExposure",
] as const
export type FeatureName = typeof featureNames[number]
export type Features = Record<FeatureName, number>

type Tree = number | [number, number, Tree, Tree]
type Head = { base: number; classification: boolean; comparison: string; trees: Tree[] }
export type HeadName = keyof typeof trees

function walk(tree: Tree, vector: number[], lte: boolean): number {
  let node = tree
  while (typeof node !== "number") {
    const [feature, threshold, left, right]: Exclude<Tree, number> = node
    const value = vector[feature]
    node = (lte ? value <= threshold : value < Math.fround(threshold)) ? left : right
  }
  return node
}

export function scoreHead(name: HeadName, vector: number[]) {
  const head = trees[name] as Head
  const raw = head.trees.reduce<number>((sum, tree) => sum + walk(tree, vector, head.comparison === "lte"), head.base)
  return head.classification ? 1 / (1 + Math.exp(-raw)) : raw
}

function scoreVector(vector: number[], model: Model) {
  const delay = model === "ensemble"
    ? (scoreHead("lightgbmRegression", vector) + scoreHead("xgboostRegression", vector)) / 2
    : scoreHead(model === "lightgbm" ? "lightgbmRegression" : "xgboostRegression", vector)
  const probability = model === "ensemble"
    ? (scoreHead("lightgbmClassification", vector) + scoreHead("xgboostClassification", vector)) / 2
    : scoreHead(model === "lightgbm" ? "lightgbmClassification" : "xgboostClassification", vector)
  return { delay: Math.max(0, delay), probability }
}

export function score(features: Features, model: Model = "ensemble") {
  return scoreVector(featureNames.map((feature) => Math.fround(features[feature])), model)
}

const ablationDefaults: Partial<Features> = {
  scheduleSlip: 0, destinationCongestion: 0.2, weatherSeverity: 0, corridorTraffic: 0.2,
  customsHold: 0, queueTime: 0, carrierReliability: 0.97, destinationDwell: 15,
  corridorDelayRate: 0.07, weatherExposure: 0, trafficExposure: 0.1,
}

export function explain(features: Features, model: Model) {
  const original = score(features, model).delay
  return Object.entries(ablationDefaults).map(([key, baseline]) => ({
    name: key.replace(/([A-Z])/g, " $1").replace(/^./, (first) => first.toUpperCase()),
    value: Math.round((original - score({ ...features, [key]: baseline }, model).delay) * 10) / 10,
  })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 6)
}
