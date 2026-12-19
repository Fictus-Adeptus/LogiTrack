import { z } from "zod"
import type { Asset } from "../../shared/contracts"

const telemetrySchema = z.object({
  asset: z.string(), timestamp: z.iso.datetime(),
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
  speed: z.number().nonnegative(), heading: z.number().min(0).max(360),
  fuel: z.number().min(0).max(1), reefer: z.number().nullable(),
})

export function encodeTelemetry(asset: Asset, timestamp: string) {
  return JSON.stringify({
    asset: asset.id, timestamp, lat: Math.round(asset.lat * 1e4) / 1e4, lon: Math.round(asset.lon * 1e4) / 1e4,
    speed: asset.speed, heading: asset.heading, fuel: asset.fuel, reefer: asset.temperature,
  }, null, 2)
}

export function decodeTelemetry(raw: string) {
  return telemetrySchema.parse(JSON.parse(raw))
}
