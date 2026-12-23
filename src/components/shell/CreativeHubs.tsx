"use client";

import { BeginnerHelp } from "./BeginnerHelp";
import { ArrowRight, ArrowUpRight, CloudLightning, Waves } from "lucide-react";
import type { Hub, Lane, Mode, WeatherCell } from "@/shared/contracts";
import { AnimatedNumber, Drawer, SpotlightCard } from "./Primitives";

interface CreativeHubsProps {
  hubs: Hub[];
  lanes?: Lane[];
  weather?: WeatherCell[];
  selectedHubId?: string | null;
  onSelectHub: (id: string) => void;
  onCloseHub: () => void;
  onFilterHub: (id: string) => void;
}
const watchlist = ["RTM", "SIN", "SHA", "LAX", "DXB", "FRA"];
const modes: Mode[] = ["Sea", "Air", "Road"];
const fill = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 100);
const formatCoordinate = (value: number, direction: string, opposite: string) => `${Math.abs(value).toFixed(4)}° ${value < 0 ? opposite : direction}`;

function congestionLevel(congestion: number) {
  if (congestion >= .67) return { label: "Heavy", color: "var(--delayed)" };
  if (congestion >= .43) return { label: "Elevated", color: "var(--at-risk)" };
  return { label: "Normal", color: "var(--on-time)" };
}

function HubGauge({ hub, large = false }: { hub: Hub; large?: boolean }) {
  const congestion = fill(hub.congestion);
  const dwell = fill(hub.dwell / 240);
  const level = congestionLevel(hub.congestion);
  return <div className={`hub-gauge ${large ? "hub-gauge-large" : ""}`} role="img" aria-label={`${congestion}% congestion and ${Math.round(hub.dwell)} minutes of dwell`}>
    <svg viewBox="0 0 84 84" aria-hidden="true">
      <circle className="gauge-ticks" cx="42" cy="42" r="40" pathLength="100" strokeDasharray=".45 2.05" />
      <circle className="gauge-track" cx="42" cy="42" r="33" />
      <circle className="gauge-track" cx="42" cy="42" r="26" />
      <circle className="gauge-value" cx="42" cy="42" r="33" pathLength="100" strokeDasharray={`${congestion} 100`} style={{ stroke: level.color }} />
      <circle className="gauge-value gauge-dwell" cx="42" cy="42" r="26" pathLength="100" strokeDasharray={`${dwell} 100`} />
    </svg>
    <div><AnimatedNumber value={congestion} suffix="%" />{large && <span>Congestion</span>}</div>
  </div>;
}

export function HubDossier({ hub, hubs, lanes, weather, onClose, onFilter }: {
  hub: Hub;
  hubs: Hub[];
  lanes: Lane[];
  weather: WeatherCell[];
  onClose: () => void;
  onFilter: () => void;
}) {
  const active = lanes.filter((lane) => lane.originId === hub.id || lane.destinationId === hub.id);
  const level = congestionLevel(hub.congestion);
  const nearby = weather.filter((cell) => {
    const latDistance = (cell.lat - hub.lat) * 111;
    const deltaLongitude = ((cell.lon - hub.lon + 540) % 360) - 180;
    const lonDistance = deltaLongitude * 111 * Math.cos(hub.lat * Math.PI / 180);
    return Math.hypot(latDistance, lonDistance) <= cell.radius;
  }).sort((a, b) => b.severity - a.severity)[0];
  return <Drawer title={hub.name} eyebrow={`HUB DOSSIER / ${hub.code}`} className="hub-dossier" onClose={onClose}>
    <div className="hub-dossier-meta">
      <span>{hub.country}</span><div><span>LAT <b>{formatCoordinate(hub.lat, "N", "S")}</b></span><span>LON <b>{formatCoordinate(hub.lon, "E", "W")}</b></span></div>
    </div>
    <SpotlightCard className="hub-dossier-summary">
      <HubGauge hub={hub} large />
      <div className="hub-dossier-readings">
        <span className="eyebrow">Terminal conditions</span>
        <strong style={{ color: `color-mix(in srgb, ${level.color} 52%, var(--text-primary))` }}>{level.label} congestion</strong>
        <dl><div><dt>Terminal dwell</dt><dd><AnimatedNumber value={hub.dwell} suffix=" min" /></dd></div><div><dt>Corridors</dt><dd><AnimatedNumber value={active.length} /></dd></div></dl>
        <span className="hub-weather"><CloudLightning size={15} />
          {hub.weatherImpact > .02 ? `${nearby?.name ?? "Active weather"} · ${fill(hub.weatherImpact)}% impact` : "No active weather impact"}
        </span>
      </div>
    </SpotlightCard>
    <section className="hub-corridors">
      <h3>Connected trade corridors</h3>
      {modes.filter((mode) => active.some((lane) => lane.mode === mode)).map((mode) => <div className="hub-corridor-group" key={mode}>
        <span className={`hub-mode hub-mode-${mode.toLowerCase()}`}><i />{mode}</span>
        {active.filter((lane) => lane.mode === mode).map((lane) => {
          const inbound = lane.destinationId === hub.id;
          const partner = hubs.find((other) => other.id === (inbound ? lane.originId : lane.destinationId));
          return <div className="hub-corridor-line" key={lane.id}>
            <span>{partner?.name ?? lane.name}</span><small>{inbound ? "Inbound" : "Outbound"} <span>{new Intl.NumberFormat("en-US").format(Math.round(lane.distance))} km</span></small>
          </div>;
        })}
      </div>)}
      {!active.length && <p className="hub-empty">No corridors currently route through this hub.</p>}
    </section>
    <button type="button" className="hub-filter-button" onClick={onFilter}>View shipments through {hub.code}<ArrowRight size={16} /></button>
  </Drawer>;
}

export function CreativeHubs({ hubs, lanes = [], weather = [], selectedHubId, onSelectHub, onCloseHub, onFilterHub }: CreativeHubsProps) {
  const priorities = [...hubs].sort((a, b) => b.congestion - a.congestion);
  const featured = watchlist.flatMap((code) => priorities.find((hub) => hub.code === code) ?? []);
  const showcase = [...featured, ...priorities.filter((hub) => !featured.includes(hub))].slice(0, 6);
  const selected = hubs.find((hub) => hub.id === selectedHubId);
  return <section className="creative-hubs" aria-labelledby="creative-hubs-heading">
    <div className="creative-hubs-heading">
      <h2 id="creative-hubs-heading">Hub pulse <BeginnerHelp title="Hub pulse">An overview of selected logistics hubs. The gauges show congestion levels and average dwell time. Open a hub to explore its activity.</BeginnerHelp></h2>
      <span className="creative-hubs-total"><Waves size={14} /> {hubs.length} hubs tracked</span>
    </div>
    <div className="creative-hubs-strip">
      {showcase.map((hub) => {
        const level = congestionLevel(hub.congestion);
        return <SpotlightCard key={hub.id} className="creative-hub-card">
          <button type="button" onClick={() => onSelectHub(hub.id)} aria-label={`Open ${hub.name} hub dossier`}>
            <span className="creative-hub-identity"><b>{hub.code}</b><ArrowUpRight size={15} /></span>
            <span className="creative-hub-name">{hub.name}</span>
            <HubGauge hub={hub} />
            <span className="creative-hub-dwell"><span>Dwell</span><b>{Math.round(hub.dwell)} min</b></span>
            <span className="creative-hub-level" style={{ color: `color-mix(in srgb, ${level.color} 52%, var(--text-primary))` }}><i />{level.label}</span>
          </button>
          <BeginnerHelp title={hub.name}>{`This hub is identified by the code ${hub.code}. The gauge shows its congestion level, and Dwell shows time spent at the hub in minutes. Open its dossier to explore connections and shipments.`}</BeginnerHelp>
        </SpotlightCard>;
      })}
    </div>
    {selected && <HubDossier hub={selected} hubs={hubs} lanes={lanes} weather={weather} onClose={onCloseHub} onFilter={() => onFilterHub(selected.id)} />}
  </section>;
}
