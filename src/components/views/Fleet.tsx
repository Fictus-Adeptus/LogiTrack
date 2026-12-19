"use client";

import { useState } from "react";
import { ArrowRight, Search, Sparkles } from "lucide-react";
import { Drawer, HubDossier, WorldMap } from "@/components/shell";
import { useLogitrack } from "@/client/logitrack";
import { number, percent, SectionTitle, SpeedChart } from "./Charts";
import { Markdown } from "./Markdown";
import { errorMessage, fetchJson, ModeBadge, modes, Progress, StatusBadge, timeLabel } from "./Common";

export function Fleet({ onFilterHub }: { onFilterHub: (id: string) => void }) {
  const { state, assetId, openAsset, hubId, openHub } = useLogitrack();
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("");
  const [status, setStatus] = useState("");
  const assets = (state?.assets ?? []).filter((asset) =>
    (!mode || asset.mode === mode) && (!status || asset.status === status) &&
    `${asset.id} ${asset.name}`.toLowerCase().includes(search.trim().toLowerCase()));
  const lanes = new Set(assets.map(({ laneId }) => laneId));
  const selectedHub = state?.hubs.find(({ id }) => id === hubId);
  return <div className="view-content">
    <section className="view-card corridor-card">
      <SectionTitle eyebrow="FLEET POSITIONING" title="Live asset positions" description={`${assets.length} tracked assets in the current selection`}/>
      <WorldMap hubs={state?.hubs ?? []} lanes={state?.lanes.filter(({ id }) => lanes.has(id)) ?? []} weather={state?.weather ?? []} markers={assets} selectedMarkerId={assetId} onSelectMarker={openAsset} selectedHubId={hubId} onSelectHub={openHub} legend="mode" className="fleet-map"/>
    </section>
    <section className="view-card">
      <div className="view-toolbar">
        <label className="search-field"><Search size={17}/><input aria-label="Search assets" placeholder="Search asset ID or name" value={search} onChange={(e) => setSearch(e.target.value)}/></label>
        <label>Mode <select value={mode} onChange={(e) => setMode(e.target.value)}><option value="">All modes</option>{modes.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Status <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{["Moving", "Holding", "Idle"].map((item) => <option key={item}>{item}</option>)}</select></label>
      </div>
      <div className="table-scroll"><table className="view-table">
        <thead><tr>{["Asset", "Mode", "Status", "Speed", "Fuel", "On board"].map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{assets.map(({ id, name, mode: assetMode, status: assetStatus, speed, fuel, shipmentIds }) =>
          <tr key={id} onClick={() => openAsset(id)}><td><button className="table-link" onClick={(e) => { e.stopPropagation(); openAsset(id); }}>{name}</button><small>{id}</small></td><td><ModeBadge mode={assetMode}/></td><td><StatusBadge value={assetStatus}/></td><td className="mono-value">{number(speed, 1)} km/h</td><td><div className="inline-progress"><Progress value={fuel} label="Fuel"/><span>{percent(fuel)}</span></div></td><td className="mono-value">{shipmentIds.length}</td></tr>)}
          {!assets.length && <tr><td colSpan={6} className="view-empty">No assets match these filters.</td></tr>}</tbody>
      </table></div>
    </section>
    {state && selectedHub && <HubDossier hub={selectedHub} hubs={state.hubs} lanes={state.lanes} weather={state.weather} onClose={() => openHub(null)} onFilter={() => onFilterHub(selectedHub.id)}/>}
  </div>;
}

export function AssetDrawer() {
  const { state, assetId, asset: detail, openAsset, openShipment } = useLogitrack();
  const [analysis, setAnalysis] = useState("");
  const [pending, setPending] = useState(false);
  if (!assetId) return null;
  const asset = detail?.id === assetId ? detail : null;
  const current = asset ?? state?.assets.find(({ id }) => id === assetId);
  const lane = state?.lanes.find(({ id }) => id === current?.laneId);
  return <Drawer title={current?.name ?? assetId} eyebrow={`ASSET DOSSIER // ${assetId}`} onClose={() => openAsset(null)}>
    {!current ? <p className="view-empty">Loading asset details…</p> : <div className="drawer-view">
      <div className="detail-lead"><ModeBadge mode={current.mode}/><StatusBadge value={current.status}/></div>
      <WorldMap compact hubs={state?.hubs.filter(({ id }) => id === lane?.originId || id === lane?.destinationId) ?? []} lanes={lane ? [lane] : []} markers={[current]} weather={[]} legend="none" selectedMarkerId={current.id}/>
      <div className="drawer-stats"><div><span>Current speed</span><strong>{number(current.speed, 1)} <small>km/h</small></strong></div><div><span>Fuel remaining</span><strong>{percent(current.fuel)}</strong><Progress value={current.fuel} label="Fuel remaining"/></div><div><span>Reefer temperature</span><strong>{current.temperature === null ? "—" : `${number(current.temperature, 1)} °C`}</strong></div></div>
      <section className="view-card view-inset"><SectionTitle title="Shipments on board"/>
        <div className="view-list">{current.shipmentIds.map((id) => {
          const shipment = state?.shipments.find((item) => item.id === id);
          return <button className="embedded-row" key={id} onClick={() => { openAsset(null); openShipment(id); }}><b>{id}</b><span>{shipment?.corridor}</span><ArrowRight size={15}/></button>;
        })}{!current.shipmentIds.length && <p className="view-muted">No shipments on board.</p>}</div>
      </section>
      <SpeedChart planned={current.plannedSpeed} points={asset?.speedHistory.map(({ time, speed }) => ({ label: timeLabel(time), speed })) ?? []}/>
      <section className="view-card view-inset">
        <SectionTitle title="Raw telemetry" action={<button className="view-button" disabled={pending} onClick={async () => {
          setPending(true);
          try { const { text } = await fetchJson<{text: string}>("/api/ai/telemetry", { assetId }); setAnalysis(text); }
          catch (error) { setAnalysis(errorMessage(error)); }
          finally { setPending(false); }
        }}><Sparkles size={15}/>{pending ? "Analyzing…" : "Explain with AI"}</button>}/>
        <pre className="telemetry-terminal">{`LAT ${current.lat.toFixed(5)}\nLON ${current.lon.toFixed(5)}\nHDG ${number(current.heading, 1)}°\n${asset?.telemetry ?? "Awaiting telemetry packet…"}`}</pre>
        {analysis && <div role="status" className="view-feedback"><Markdown text={analysis}/></div>}
      </section>
    </div>}
  </Drawer>;
}
