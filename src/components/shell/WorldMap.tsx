"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUpRight, LocateFixed, Minus, Plus } from "lucide-react";
import type { Hub, Lane, Mode, Risk, WeatherCell } from "@/shared/contracts";
import { boundCamera, getLand, maxZoom, minZoom, project, unproject, wrapNear, type Point } from "./mapGeometry";

type Camera = Point & { zoom: number };
type Legend = "risk" | "mode" | "none";
export interface MapMarker {
  id: string;
  name?: string;
  label?: string;
  lat: number;
  lon: number;
  mode: Mode;
  heading?: number;
  risk?: Risk;
  laneId?: string;
  corridor?: string;
  status?: string;
}
interface WorldMapProps {
  hubs: Hub[];
  lanes: Lane[];
  markers?: MapMarker[];
  weather?: WeatherCell[];
  legend?: Legend;
  selectedHubId?: string | null;
  selectedMarkerId?: string | null;
  onSelectHub?: (id: string) => void;
  onSelectMarker?: (id: string) => void;
  className?: string;
  compact?: boolean;
}
interface Target {
  type: "hub" | "marker";
  id: string;
  point: Point;
  title: string;
  detail: string;
  mode?: Mode;
  risk?: Risk;
  laneId?: string;
}
interface Size { width: number; height: number; dpr: number }
const origin = { x: .514, y: .456, zoom: minZoom };
const modeColors: Record<Mode, string> = { Sea: "#2563eb", Air: "#7c3aed", Road: "#0ea5e9" };
const darkModes: Record<Mode, string> = { Sea: "#579bff", Air: "#a784ff", Road: "#42d1f4" };
const riskColors: Record<Risk, string> = { "On Time": "#16a34a", "At Risk": "#f59e0b", Delayed: "#dc2626" };
const markersEmpty: MapMarker[] = [];
const weatherEmpty: WeatherCell[] = [];
const paletteTokens = ["--map-ocean", "--map-land", "--map-coast", "--map-grid", "--map-label", "--map-weather", "--map-halo"] as const;
type Palette = Record<typeof paletteTokens[number], string> & { dark: boolean };

function getPalette(): Palette {
  const styles = getComputedStyle(document.documentElement);
  return {
    ...Object.fromEntries(paletteTokens.map((token) => [token, styles.getPropertyValue(token).trim()])),
    dark: document.documentElement.dataset.theme === "dark",
  } as Palette;
}

function mapScale(size: Size, camera: Camera) {
  const factor = size.width < 540 ? 1.28 : 1.055;
  return Math.min(size.height * 2.65, Math.max(size.height * 1.17, size.width * factor)) * camera.zoom / minZoom;
}

function screen(point: Point, camera: Camera, size: Size, xOffset?: number): Point {
  const scale = mapScale(size, camera);
  return {
    x: (xOffset ?? wrapNear(point.x, camera.x)) * scale - camera.x * scale + size.width / 2,
    y: (point.y - camera.y) * scale + size.height / 2,
  };
}

function world(point: Point, camera: Camera, size: Size): Point {
  const scale = mapScale(size, camera);
  return {
    x: (point.x - size.width / 2) / scale + camera.x,
    y: (point.y - size.height / 2) / scale + camera.y,
  };
}

function drawBase(context: CanvasRenderingContext2D, camera: Camera, size: Size, palette: Palette) {
  const { width, height } = size;
  context.fillStyle = palette["--map-ocean"];
  context.fillRect(0, 0, width, height);
  const scale = mapScale(size, camera);
  context.save();
  context.translate(width / 2 - camera.x * scale, height / 2 - camera.y * scale);
  context.scale(scale, scale);
  const xFloor = Math.floor(camera.x) - 1;
  for (let offset = xFloor; offset <= xFloor + 3; offset += 1) {
    context.save();
    context.translate(offset, 0);
    context.fillStyle = palette["--map-land"];
    context.strokeStyle = palette["--map-coast"];
    context.lineWidth = .9 / scale;
    context.fill(getLand(), "evenodd");
    context.stroke(getLand());
    context.restore();
  }
  context.restore();

  context.save();
  context.beginPath();
  const step = camera.zoom > 4 ? 10 : 20;
  const worldLeft = world({ x: 0, y: 0 }, camera, size).x;
  const worldRight = world({ x: width, y: 0 }, camera, size).x;
  for (let x = Math.floor(worldLeft * 360 / step) * step / 360; x <= worldRight; x += step / 360) {
    const line = screen({ x, y: 0 }, camera, size, x).x;
    context.moveTo(line, 0); context.lineTo(line, height);
  }
  for (let lat = -80; lat <= 80; lat += step) {
    const line = screen(project(lat, 0), camera, size).y;
    context.moveTo(0, line); context.lineTo(width, line);
  }
  context.strokeStyle = palette["--map-grid"];
  context.globalAlpha = .29;
  context.lineWidth = .75;
  context.stroke();
  context.restore();

  if (width < 560 || camera.zoom > 3.5) return;
  context.fillStyle = palette["--map-label"];
  context.font = '500 9px "JetBrains Mono Variable", monospace';
  context.textAlign = "center";
  for (const [lat, lon, name] of [[23,-138,"N O R T H   P A C I F I C"],[4,-37,"A T L A N T I C"],[-26,81,"I N D I A N   O C E A N"]] as const) {
    const label = screen(project(lat, lon), camera, size);
    context.fillText(name, label.x, label.y);
  }
}

function drawWeather(context: CanvasRenderingContext2D, weather: WeatherCell[], camera: Camera, size: Size, palette: Palette, time: number) {
  for (const cell of weather) {
    const center = screen(project(cell.lat, cell.lon), camera, size);
    const radius = Math.max(11, cell.radius / (40075 * Math.max(.35, Math.cos(cell.lat * Math.PI / 180))) * mapScale(size, camera));
    if (center.x < -radius || center.x > size.width + radius || center.y < -radius || center.y > size.height + radius) continue;
    const gradient = context.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
    const color = palette["--map-weather"];
    gradient.addColorStop(0, `${color}${cell.severity > .6 ? "64" : "46"}`);
    gradient.addColorStop(.62, `${color}24`);
    gradient.addColorStop(1, `${color}02`);
    context.save();
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(center.x, center.y, radius, 0, Math.PI * 2);
    context.fill();
    context.setLineDash([3, 4]);
    context.lineDashOffset = time / 155;
    context.globalAlpha = .48;
    context.strokeStyle = color;
    context.stroke();
    context.restore();
  }
}

function quadratic(from: Point, control: Point, to: Point, progress: number): Point {
  const remaining = 1 - progress;
  return {
    x: remaining ** 2 * from.x + 2 * progress * remaining * control.x + progress ** 2 * to.x,
    y: remaining ** 2 * from.y + 2 * progress * remaining * control.y + progress ** 2 * to.y,
  };
}

function drawLanes(
  context: CanvasRenderingContext2D, lanes: Lane[], hubs: Map<string, Hub>, camera: Camera, size: Size,
  palette: Palette, time: number, focusedLane: string | undefined, focusedHub: string | undefined,
) {
  const colors = palette.dark ? darkModes : modeColors;
  for (const [index, lane] of lanes.entries()) {
    const originHub = hubs.get(lane.originId);
    const destination = hubs.get(lane.destinationId);
    if (!originHub || !destination) continue;
    const here = project(originHub.lat, originHub.lon);
    const there = project(destination.lat, destination.lon);
    const startX = wrapNear(here.x, camera.x);
    const endX = wrapNear(there.x, startX);
    const active = lane.id === focusedLane || lane.originId === focusedHub || lane.destinationId === focusedHub;
    const dimmed = (focusedLane || focusedHub) && !active;
    for (let copy = -1; copy <= 1; copy += 1) {
      const start = screen(here, camera, size, startX + copy);
      const end = screen(there, camera, size, endX + copy);
      if (Math.min(start.x, end.x) > size.width + 70 || Math.max(start.x, end.x) < -70) continue;
      const distance = Math.hypot(start.x - end.x, start.y - end.y);
      const bend = Math.min(distance * .27, 150) * (lane.mode === "Road" ? .36 : 1);
      const control = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 - bend };
      context.save();
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.quadraticCurveTo(control.x, control.y, end.x, end.y);
      context.globalAlpha = active ? .9 : dimmed ? .11 : palette.dark ? .55 : .43;
      context.strokeStyle = colors[lane.mode];
      context.lineWidth = active ? 2.3 : lane.mode === "Road" ? .8 : 1.1;
      context.stroke();
      if (!dimmed && (active || index % 4 === 0) && distance > 18) {
        const progress = (time / (5200 + index % 15 * 240) + index * .238) % 1;
        const tail = quadratic(start, control, end, Math.max(0, progress - .08));
        const head = quadratic(start, control, end, progress);
        const gradient = context.createLinearGradient(tail.x, tail.y, head.x, head.y);
        gradient.addColorStop(0, `${colors[lane.mode]}00`);
        gradient.addColorStop(1, colors[lane.mode]);
        context.beginPath();
        context.moveTo(tail.x, tail.y);
        context.quadraticCurveTo((tail.x + head.x) / 2, (tail.y + head.y) / 2, head.x, head.y);
        context.strokeStyle = gradient;
        context.lineWidth = active ? 3 : 2;
        context.stroke();
      }
      context.restore();
    }
  }
}

function drawHub(context: CanvasRenderingContext2D, hub: Hub, point: Point, palette: Palette, active: boolean, dimmed: boolean, zoom: number) {
  const color = palette.dark ? "#7fb6ff" : "#205cae";
  const radius = active ? 5 : hub.congestion > .55 ? 3.7 : 2.8;
  context.save();
  context.globalAlpha = dimmed ? .4 : 1;
  context.beginPath();
  context.arc(point.x, point.y, radius + 2.3, 0, Math.PI * 2);
  context.fillStyle = palette["--map-halo"];
  context.globalAlpha *= .73;
  context.fill();
  context.globalAlpha = dimmed ? .42 : 1;
  context.beginPath();
  context.arc(point.x, point.y, radius, 0, Math.PI * 2);
  context.fillStyle = hub.congestion > .65 ? "#e79619" : color;
  context.fill();
  if (active || (zoom > 4 && hub.throughput > .5)) {
    context.fillStyle = color;
    context.font = '700 9px "JetBrains Mono Variable", monospace';
    context.strokeStyle = palette["--map-land"];
    context.lineWidth = 3;
    context.strokeText(hub.code, point.x + 8, point.y - 7);
    context.fillText(hub.code, point.x + 8, point.y - 7);
  }
  context.restore();
}

function drawMarker(context: CanvasRenderingContext2D, marker: MapMarker, point: Point, palette: Palette, active: boolean, dimmed: boolean, legend: Legend, time: number) {
  const colors = palette.dark ? darkModes : modeColors;
  const color = legend === "risk" && marker.risk ? riskColors[marker.risk] : colors[marker.mode];
  context.save();
  context.translate(point.x, point.y);
  if (active || (marker.risk === "Delayed" && !dimmed)) {
    const fraction = (time / 2100) % 1;
    context.globalAlpha = (1 - fraction) * .55;
    context.strokeStyle = color;
    context.lineWidth = 1.2;
    context.beginPath();
    context.arc(0, 0, 5 + fraction * (active ? 12 : 6), 0, Math.PI * 2);
    context.stroke();
  }
  context.globalAlpha = dimmed ? .23 : 1;
  context.rotate((marker.heading ?? 0) * Math.PI / 180);
  if (active || marker.risk === "Delayed" || marker.mode === "Air") {
    const width = active ? 4.5 : 3.3;
    context.beginPath();
    context.moveTo(0, -width * 1.6);
    context.lineTo(width, width);
    context.lineTo(0, width * .54);
    context.lineTo(-width, width);
    context.closePath();
  } else {
    context.beginPath();
    context.roundRect(-2.8, -3.5, 5.6, 7, 2);
  }
  context.lineWidth = active ? 2.7 : 1.75;
  context.strokeStyle = palette["--map-halo"];
  context.stroke();
  context.fillStyle = color;
  context.fill();
  context.restore();
}

function coordinate(value: number, positive: string, negative: string) {
  return `${Math.abs(value).toFixed(2)}° ${value < 0 ? negative : positive}`;
}

const modeLegend = [["Sea", "Sea freight"], ["Air", "Air freight"], ["Road", "Road freight"]] as const;
const riskLegend = [["On Time", "On Track"], ["At Risk", "At Risk"], ["Delayed", "Critical"]] as const;

export function WorldMap({
  hubs, lanes, markers = markersEmpty, weather = weatherEmpty, legend = "risk", selectedHubId, selectedMarkerId,
  onSelectHub, onSelectMarker, className = "", compact = false,
}: WorldMapProps) {
  const drawSegments = useMemo(() => lanes.flatMap((lane) => lane.viaId ? [
    { ...lane, destinationId: lane.viaId },
    { ...lane, originId: lane.viaId },
  ] : [lane]), [lanes]);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const camera = useRef<Camera>({ ...origin });
  const destination = useRef<Camera>({ ...origin });
  const size = useRef<Size>({ width: 0, height: 0, dpr: 1 });
  const drawnTargets = useRef<Target[]>([]);
  const pointers = useRef(new Map<number, Point>());
  const dragged = useRef(false);
  const hovered = useRef<Target | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<Target | null>(null);
  const [cursor, setCursor] = useState(() => unproject(origin.x, origin.y));
  const hasCursor = useRef(false);
  const current = useRef({ hubs, lanes: drawSegments, markers, weather, legend, selectedHubId, selectedMarkerId });
  const previousFocus = useRef<string | null>(null);

  useEffect(() => {
    current.current = { hubs, lanes: drawSegments, markers, weather, legend, selectedHubId, selectedMarkerId };
    const focus = selectedHubId || selectedMarkerId || null;
    if (!focus) {
      previousFocus.current = null;
      return;
    }
    const target = selectedHubId ? hubs.find((item) => item.id === focus) : markers.find((item) => item.id === focus);
    if (!target || previousFocus.current === focus) return;
    previousFocus.current = focus;
    const point = project(target.lat, target.lon);
    destination.current = { x: wrapNear(point.x, camera.current.x), y: point.y, zoom: compact ? 2.7 : 3.25 };
  }, [hubs, drawSegments, markers, weather, legend, selectedHubId, selectedMarkerId, compact]);

  useEffect(() => {
    const element = frameRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: false });
    if (!element || !canvas || !context) return;
    const ctx = context;
    const baseCanvas = document.createElement("canvas");
    const base = baseCanvas.getContext("2d", { alpha: false });
    if (!base) return;
    const basemap: CanvasRenderingContext2D = base;
    let palette = getPalette();
    let baseKey = "";
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    function resize() {
      if (!element || !canvas) return;
      const { width, height } = element.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const pixelsWide = Math.max(1, Math.round(width * dpr));
      const pixelsHigh = Math.max(1, Math.round(height * dpr));
      canvas.width = baseCanvas.width = pixelsWide;
      canvas.height = baseCanvas.height = pixelsHigh;
      size.current = { width, height, dpr };
      baseKey = "";
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    let inView = true;
    const visibility = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; });
    visibility.observe(element);
    window.addEventListener("resize", resize);
    resize();
    const watchTheme = new MutationObserver(() => { palette = getPalette(); baseKey = ""; });
    watchTheme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    let raf = 0;
    let lastTime = 0;
    function draw(timestamp: number) {
      raf = requestAnimationFrame(draw);
      if (!inView || document.hidden) return;
      if (window.devicePixelRatio !== size.current.dpr) resize();
      const viewport = size.current;
      if (!viewport.width || !viewport.height) return;
      const state = current.current;
      const time = motion.matches ? 0 : timestamp;
      const view = camera.current;
      const next = destination.current;
      const easing = motion.matches ? 1 : 1 - Math.exp(-Math.min(50, timestamp - (lastTime || timestamp - 16)) / 105);
      lastTime = timestamp;
      view.x += (next.x - view.x) * easing;
      view.y += (next.y - view.y) * easing;
      view.zoom += (next.zoom - view.zoom) * easing;
      const key = `${view.x.toFixed(5)},${view.y.toFixed(5)},${view.zoom.toFixed(4)}`;
      if (key !== baseKey) {
        basemap.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
        drawBase(basemap, view, viewport, palette);
        baseKey = key;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(baseCanvas, 0, 0);
      ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
      const activeHub = state.selectedHubId || (hovered.current?.type === "hub" ? hovered.current.id : undefined);
      const activeMarker = state.selectedMarkerId || (hovered.current?.type === "marker" ? hovered.current.id : undefined);
      const activeLane = state.markers.find((item) => item.id === activeMarker)?.laneId;
      const linkedHubs = new Set<string>();
      if (activeHub) linkedHubs.add(activeHub);
      for (const lane of state.lanes) {
        if (lane.id === activeLane || activeHub === lane.originId || activeHub === lane.destinationId) {
          linkedHubs.add(lane.originId);
          linkedHubs.add(lane.destinationId);
        }
      }
      const byId = new Map(state.hubs.map((hub) => [hub.id, hub]));
      drawWeather(ctx, state.weather, view, viewport, palette, time);
      drawLanes(ctx, state.lanes, byId, view, viewport, palette, time, activeLane, activeHub);
      const targets: Target[] = [];
      for (const hub of state.hubs) {
        const point = screen(project(hub.lat, hub.lon), view, viewport);
        drawHub(ctx, hub, point, palette, linkedHubs.has(hub.id), linkedHubs.size > 0 && !linkedHubs.has(hub.id), view.zoom);
        targets.push({ id: hub.id, type: "hub", point, title: hub.name, detail: `${hub.code} · ${Math.round(hub.congestion * 100)}% congestion` });
      }
      for (const marker of state.markers) {
        const point = screen(project(marker.lat, marker.lon), view, viewport);
        drawMarker(ctx, marker, point, palette, activeMarker === marker.id, !!(activeMarker || activeHub) && activeMarker !== marker.id && marker.laneId !== activeLane, state.legend, time);
        targets.push({ id: marker.id, type: "marker", point, title: marker.name ?? marker.label ?? marker.id, detail: marker.corridor ?? marker.status ?? marker.mode, risk: marker.risk, mode: marker.mode, laneId: marker.laneId });
      }
      drawnTargets.current = targets;
      const card = calloutRef.current;
      if (card) {
        const target = targets.find((item) => item.id === card.dataset.target);
        const visible = target && target.point.x >= 0 && target.point.x <= viewport.width && target.point.y >= 0 && target.point.y <= viewport.height;
        card.style.visibility = visible ? "visible" : "hidden";
        if (visible) {
          const left = Math.max(8, Math.min(viewport.width - card.offsetWidth - 8, target.point.x + 12));
          const top = Math.max(8, Math.min(viewport.height - card.offsetHeight - 8, target.point.y + 12));
          card.style.transform = `translate3d(${left}px,${top}px,0)`;
        }
      }
      if (!hasCursor.current && Math.abs(timestamp % 300) < 17) {
        const center = unproject(view.x, view.y);
        setCursor((previous) => Math.abs(previous.lat - center.lat) + Math.abs(previous.lon - center.lon) > .01 ? center : previous);
      }
    }
    raf = requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      visibility.disconnect();
      watchTheme.disconnect();
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(raf);
    };
  }, []);

  function zoomAt(point: Point, factor: number) {
    const current = destination.current;
    const viewport = size.current;
    const anchor = world(point, current, viewport);
    const updated = boundCamera({ ...current, zoom: Math.max(minZoom, Math.min(maxZoom, current.zoom * factor)) });
    const shifted = world(point, updated, viewport);
    updated.x += anchor.x - shifted.x;
    updated.y += anchor.y - shifted.y;
    destination.current = boundCamera(updated);
  }

  const zoomHandler = useRef(zoomAt);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = canvas?.getBoundingClientRect();
      if (!rect) return;
      zoomHandler.current({ x: event.clientX - rect.left, y: event.clientY - rect.top }, Math.exp(-event.deltaY * (event.deltaMode === 1 ? .045 : .0021)));
    }
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, []);

  function canvasPoint(event: ReactPointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function hitTest(point: Point) {
    let hit: Target | null = null;
    let nearest = 11;
    for (const target of drawnTargets.current) {
      if (target.type === "hub" && !onSelectHub || target.type === "marker" && !onSelectMarker) continue;
      const distance = Math.hypot(target.point.x - point.x, target.point.y - point.y);
      if (distance < nearest) { nearest = distance; hit = target; }
    }
    return hit;
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    if (!pointers.current.size) dragged.current = false;
    pointers.current.set(event.pointerId, canvasPoint(event));
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const point = canvasPoint(event);
    const mapPoint = world(point, camera.current, size.current);
    hasCursor.current = true;
    setCursor(unproject(mapPoint.x, mapPoint.y));
    const previous = pointers.current.get(event.pointerId);
    if (previous) {
      pointers.current.set(event.pointerId, point);
      const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
      const next = destination.current;
      if (other) {
        const oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
        if (oldDistance > 0) zoomAt({ x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 }, Math.hypot(point.x - other.x, point.y - other.y) / oldDistance);
        dragged.current = true;
      } else {
        const dx = point.x - previous.x;
        const dy = point.y - previous.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) dragged.current = true;
        const scale = mapScale(size.current, next);
        destination.current = boundCamera({ ...next, x: next.x - dx / scale, y: next.y - dy / scale });
      }
      if (dragged.current && hovered.current) {
        hovered.current = null;
        setHoveredTarget(null);
      }
      return;
    }
    const next = hitTest(point);
    if (next?.id !== hovered.current?.id) {
      hovered.current = next;
      setHoveredTarget(next);
    }
  }

  function select(target: Target) {
    if (target.type === "hub") onSelectHub?.(target.id);
    else onSelectMarker?.(target.id);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    const actionable = pointers.current.delete(event.pointerId) && !dragged.current;
    if (actionable) {
      const hit = hitTest(canvasPoint(event));
      if (hit) select(hit);
    }
  }

  function fit() {
    destination.current = { ...origin, x: wrapNear(origin.x, camera.current.x) };
  }

  const highlighted = hoveredTarget ?? (!compact && !selectedHubId && !selectedMarkerId && onSelectMarker
    ? markers.find((marker) => marker.risk === "Delayed") : undefined);
  const callout: Target | undefined = highlighted && ("type" in highlighted ? highlighted : {
    type: "marker", id: highlighted.id, point: { x: 0, y: 0 }, title: highlighted.name ?? highlighted.label ?? highlighted.id,
    detail: highlighted.corridor ?? highlighted.mode, mode: highlighted.mode, risk: highlighted.risk, laneId: highlighted.laneId,
  });
  const legendEntries = legend === "risk" ? riskLegend : legend === "mode" ? modeLegend : [];

  return <div ref={frameRef} className={`world-map ${compact ? "world-map-compact" : ""} ${className}`}>
    <canvas ref={canvasRef} aria-label="Interactive world map. Arrow keys pan, plus and minus zoom, and Home fits the network." tabIndex={0}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={(event) => pointers.current.delete(event.pointerId)}
      onKeyDown={(event) => {
        const point = { x: size.current.width / 2, y: size.current.height / 2 };
        const next = destination.current;
        const step = .055 / next.zoom;
        switch (event.key) {
          case "+": case "=": zoomAt(point, 1.32); break;
          case "-": zoomAt(point, 1 / 1.32); break;
          case "Home": fit(); break;
          case "ArrowLeft": destination.current = boundCamera({ ...next, x: next.x - step }); break;
          case "ArrowRight": destination.current = boundCamera({ ...next, x: next.x + step }); break;
          case "ArrowUp": destination.current = boundCamera({ ...next, y: next.y - step }); break;
          case "ArrowDown": destination.current = boundCamera({ ...next, y: next.y + step }); break;
          default: return;
        }
        event.preventDefault();
      }}
    />
    {!compact && <div className="map-hud map-coordinates"><span>LAT <b>{coordinate(cursor.lat, "N", "S")}</b></span><span>LON <b>{coordinate(cursor.lon, "E", "W")}</b></span></div>}
    <div className="map-hud map-controls">
      <button type="button" aria-label="Zoom in" onClick={() => zoomAt({ x: size.current.width / 2, y: size.current.height / 2 }, 1.34)}><Plus size={16} /></button>
      <button type="button" aria-label="Zoom out" onClick={() => zoomAt({ x: size.current.width / 2, y: size.current.height / 2 }, 1 / 1.34)}><Minus size={16} /></button>
      <button type="button" title="Fit network" aria-label="Fit network" onClick={fit}><LocateFixed size={15} /></button>
    </div>
    {legendEntries.length > 0 && <div className="map-hud map-legend">
      {legendEntries.map(([id, label]) => <span key={id}><i style={{ background: id in riskColors ? riskColors[id as Risk] : modeColors[id as Mode] }} />{label}</span>)}
    </div>}
    {callout && <div ref={calloutRef} data-target={callout.id} className="map-hud map-callout">
      <span className="map-callout-status">
        <i style={{ background: callout.risk ? riskColors[callout.risk] : callout.mode ? modeColors[callout.mode] : "var(--brand)" }} />
        {riskLegend.find(([value]) => value === callout.risk)?.[1] || callout.mode || "Network hub"}
      </span>
      <strong>{callout.title}</strong>
      <span>{callout.detail}</span>
      <button type="button" onClick={() => select(callout)}>Open Details <ArrowUpRight size={12} /></button>
    </div>}
  </div>;
}
