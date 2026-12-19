import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "world-atlas/land-50m.json";

export interface Point { x: number; y: number }
export const minZoom = 1.4;
export const maxZoom = 11;

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, value));
}

export function project(lat: number, lon: number): Point {
  const sine = Math.sin(clamp(lat, -85.0511, 85.0511) * Math.PI / 180);
  return { x: lon / 360 + .5, y: .5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI) };
}

export function unproject(x: number, y: number) {
  return {
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI,
    lon: (((x * 360) % 360) + 360) % 360 - 180,
  };
}

export function wrapNear(x: number, center: number) {
  return x + Math.round(center - x);
}

export function boundCamera(camera: Point & { zoom: number }) {
  camera.zoom = clamp(camera.zoom, minZoom, maxZoom);
  camera.y = clamp(camera.y, .05, .95);
  return camera;
}

const topology = atlas as unknown as Topology<{ land: GeometryCollection }>;
let landPath: Path2D | undefined;
export function getLand() {
  if (landPath) return landPath;
  const path = new Path2D();
  for (const area of feature(topology, topology.objects.land).features) {
    const geometry = area.geometry;
    if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") continue;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        let previousX: number | undefined;
        const polar = ring[0]?.[1] < -84;
        for (let index = 0; index < ring.length; index += 1) {
          const point = project(ring[index][1], ring[index][0]);
          const x: number = previousX === undefined || polar ? point.x : wrapNear(point.x, previousX);
          const { y } = point;
          previousX = x;
          if (index === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        }
        path.closePath();
      }
    }
  }
  landPath = path;
  return path;
}
