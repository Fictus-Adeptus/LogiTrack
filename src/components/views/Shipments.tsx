"use client";

import { useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Search, Sparkles } from "lucide-react";
import { Drawer, SpotlightCard, WorldMap } from "@/components/shell";
import { useLogitrack } from "@/client/logitrack";
import type { Shipment } from "@/shared/contracts";
import { dateLabel, errorMessage, fetchJson, ModeBadge, modes, Progress, riskLabels, StatusBadge } from "./Common";
import { Markdown } from "./Markdown";
import { money, number, percent, SectionTitle } from "./Charts";

const PAGE_SIZE = 12;

export function Shipments({ hubFilter, clearHubFilter }: { hubFilter: string | null; clearHubFilter: () => void }) {
  const { state, openShipment } = useLogitrack();
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("");
  const [risk, setRisk] = useState("");
  const [sort, setSort] = useState("risk");
  const [page, setPage] = useState(1);
  const ordering: Record<string, (a: Shipment, b: Shipment) => number> = {
    risk: (a, b) => b.probability - a.probability,
    eta: (a, b) => a.predictedArrival.localeCompare(b.predictedArrival),
    progress: (a, b) => b.progress - a.progress,
    delay: (a, b) => b.delay - a.delay,
  };
  const shipments = (state?.shipments ?? []).filter((shipment) => {
    const { id, name, corridor, customer, carrier, originId, destinationId } = shipment;
    return (!hubFilter || originId === hubFilter || destinationId === hubFilter) &&
      (!mode || shipment.mode === mode) && (!risk || shipment.risk === risk) && `${id} ${name} ${corridor} ${customer} ${carrier}`.toLowerCase().includes(search.trim().toLowerCase());
  }).sort(ordering[sort]);
  const pageCount = Math.max(1, Math.ceil(shipments.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount);
  const hub = state?.hubs.find(({ id }) => id === hubFilter);
  const columns = ["Shipment", "Corridor", "Mode", "Status", "Progress", "Predicted arrival (UTC)", "P(late)", "Delay", "Risk"];
  return <div className="view-content">
    <SectionTitle eyebrow="SHIPMENT REGISTER" title="Shipment movements" description={`${number(shipments.length)} shipments in the current selection`}/>
    <section className="view-card">
      <div className="view-toolbar">
        <label className="search-field"><Search size={17}/><input aria-label="Search shipments" placeholder="Search shipment, route, or carrier" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></label>
        <label>Mode <select value={mode} onChange={(e) => { setMode(e.target.value); setPage(1); }}><option value="">All modes</option>{modes.map((entry) => <option key={entry}>{entry}</option>)}</select></label>
        <label>Status <select value={risk} onChange={(e) => { setRisk(e.target.value); setPage(1); }}><option value="">All statuses</option>{Object.entries(riskLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Sort by <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}><option value="risk">Late probability</option><option value="eta">Arrival time</option><option value="progress">Progress</option><option value="delay">Delay</option></select></label>
        {hub && <button className="view-button" onClick={() => { clearHubFilter(); setPage(1); }}>{hub.code} ×</button>}
      </div>
      <div className="table-scroll"><table className="view-table">
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{shipments.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE).map((shipment) =>
          <tr key={shipment.id} onClick={() => openShipment(shipment.id)}>
            <td><button className="table-link mono-value" onClick={(e) => { e.stopPropagation(); openShipment(shipment.id); }}>{shipment.id}</button><small>{shipment.name}</small></td>
            <td>{shipment.corridor}</td><td><ModeBadge mode={shipment.mode}/></td><td>{shipment.status}</td>
            <td><div className="inline-progress"><Progress value={shipment.progress} label="Shipment progress"/><span>{percent(shipment.progress)}</span></div></td>
            <td className="mono-value">{dateLabel(shipment.predictedArrival)}</td><td className="mono-value">{percent(shipment.probability)}</td>
            <td className="mono-value">{number(shipment.delay)} min</td><td><StatusBadge value={shipment.risk}/></td>
          </tr>)}
          {!shipments.length && <tr><td colSpan={columns.length} className="view-empty">No shipments match these filters.</td></tr>}
        </tbody>
      </table></div>
      <div className="table-pagination"><span>{shipments.length ? `${(activePage - 1) * PAGE_SIZE + 1}–${Math.min(activePage * PAGE_SIZE, shipments.length)} of ${shipments.length}` : "0 shipments"}</span>
        <div><button className="view-button" aria-label="Previous page" disabled={activePage === 1} onClick={() => setPage(activePage - 1)}><ChevronLeft size={17}/></button>
          <span>Page {activePage} of {pageCount}</span><button className="view-button" aria-label="Next page" disabled={activePage === pageCount} onClick={() => setPage(activePage + 1)}><ChevronRight size={17}/></button></div>
      </div>
    </section>
  </div>;
}

export function ShipmentDrawer() {
  const { shipmentId, state, shipment: detail, openShipment, applyReroute } = useLogitrack();
  const [tab, setTab] = useState("Overview");
  const [commentary, setCommentary] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [applied, setApplied] = useState("");
  if (!shipmentId) return null;
  const shipment = detail?.id === shipmentId ? detail : null;
  const current = shipment ?? state?.shipments.find(({ id }) => id === shipmentId);
  const lane = state?.lanes.find(({ id }) => id === current?.laneId);
  const driverMaximum = Math.max(1, ...(shipment?.drivers.map(({ value }) => Math.abs(value)) ?? []));
  const options = shipment?.reroutes ?? [];
  const comparisonIds = ["hold-course", "expedite", "alternative-corridor"];
  const rankedOptions = [
    ...comparisonIds.flatMap((id) => options.filter((option) => option.id === id)),
    ...options.filter((option) => !comparisonIds.includes(option.id) && option.recommended),
    ...options.filter((option) => !comparisonIds.includes(option.id) && !option.recommended),
  ];
  return <Drawer className={tab === "Reroute" ? "reroute-drawer" : ""} title={<span className="mono-value">{current?.id ?? shipmentId}</span>} eyebrow={current?.corridor ?? "SHIPMENT DOSSIER"} onClose={() => openShipment(null)}>
    {!current ? <p className="view-empty">Loading shipment details…</p> : <div className="drawer-view">
      <div className="detail-lead"><div><h3>{current.name}</h3><p>{current.customer} · {current.carrier} · {money(current.cargoValue)} cargo value</p></div><ModeBadge mode={current.mode}/><StatusBadge value={current.risk}/></div>
      <div className="view-tabs" aria-label="Shipment detail tabs">{["Overview", "Reroute", "Timeline"].map((item) =>
        <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}{item === "Reroute" && <span>{shipment?.reroutes.length ?? 0}</span>}</button>)}</div>
      {tab === "Overview" && <>
        <WorldMap compact hubs={state?.hubs.filter(({ id }) => id === current.originId || id === current.destinationId || id === lane?.viaId) ?? []} lanes={lane ? [lane] : []} markers={[current]} weather={[]} legend="none" selectedMarkerId={current.id}/>
        <div className="drawer-stats"><div><span>Predicted delay</span><strong>{number(current.delay)} <small>min</small></strong></div><div><span>P(miss the SLA)</span><strong>{percent(current.probability)}</strong></div><div><span>Predicted arrival · UTC</span><strong>{dateLabel(current.predictedArrival)}</strong></div></div>
        <section className="view-card view-inset">
          <SectionTitle title="Prediction drivers" description="Feature ablation · absolute contribution"/>
          <div className="driver-rows">{shipment?.drivers.map(({ name, value }) =>
            <div key={name}><span>{name}</span><Progress value={Math.abs(value) / driverMaximum} label={name}/><b>{number(value, 2)}</b></div>)}</div>
          {!shipment && <p className="view-muted">Loading prediction drivers…</p>}
        </section>
        <section className="view-card view-inset"><SectionTitle title="Conditions"/><dl className="detail-facts">{shipment?.conditions.map(({ name, value }) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl></section>
      </>}
      {tab === "Reroute" && <>
        <div role="status" className={feedback ? "view-feedback" : undefined}>{feedback}</div>
        {applied && <div role="status" className="view-feedback reroute-success">{applied} · ETA {dateLabel(current.predictedArrival)} UTC</div>}
        {!applied && !shipment?.reroutes.length && <p className="view-empty">{shipment ? "No reroutes are available for this shipment." : "Loading options…"}</p>}
        <div className="reroute-comparison">{rankedOptions.map((option) => <SpotlightCard key={option.id} className="view-card reroute-card" data-recommended={option.recommended}>
          <div className="detail-lead"><div><div className="view-eyebrow">{({ "hold-course": "Original", expedite: "Option A", "alternative-corridor": "Option B" } as Record<string, string>)[option.id] ?? "Additional option"}</div><h3>{option.name}</h3></div>{option.recommended && <StatusBadge value="Recommended"/>}</div>
          <p className="reroute-route">{option.route}</p>
          <div className="drawer-stats"><div><span>ETA · UTC</span><strong>{dateLabel(new Date(Date.parse(current.predictedArrival) + option.arrivalDelta * 60_000).toISOString())}</strong></div><div><span>Arrival change</span><strong>{number(option.arrivalDelta)} min</strong></div><div><span>Cost</span><strong>{money(option.cost)}</strong></div><div><span>Residual delay</span><strong>{number(option.residualDelay)} min</strong></div><div><span>P(late)</span><strong>{percent(option.probability)}</strong></div></div>
          <div className="view-actions">
            <button className="view-button" disabled={!!pending} onClick={async () => {
              setPending(option.id); setFeedback("");
              try { const { text } = await fetchJson<{text: string}>("/api/ai/reroute", { shipmentId, optionId: option.id }); setCommentary((items) => ({ ...items, [option.id]: text })); }
              catch (error) { setFeedback(errorMessage(error)); }
              finally { setPending(null); }
            }}><Sparkles size={15}/> AI commentary</button>
            <button className="view-button primary" disabled={!!pending} onClick={async () => {
              setPending(option.id); setFeedback("");
              try { await applyReroute(shipmentId, option.id, option.residualDelay); setApplied(`${option.name} applied`); }
              catch (error) { setFeedback(errorMessage(error)); }
              finally { setPending(null); }
            }}>Apply Reroute <ArrowRight size={15}/></button>
          </div>
          <div className="reroute-notes">
            <p>{option.description}</p>
          <div className="reroute-pros"><ul>{option.pros.map((item) => <li key={item}>{item}</li>)}</ul><ul>{option.cons.map((item) => <li key={item}>{item}</li>)}</ul></div>
          {commentary[option.id] && <div className="view-feedback"><Markdown text={commentary[option.id]}/></div>}
          </div>
        </SpotlightCard>)}</div>
      </>}
      {tab === "Timeline" && <ol className="event-rail">{shipment?.timeline.map(({ at, title, description }, index) => <li key={`${at}-${index}`}><time>{dateLabel(at)} UTC</time><h3>{title}</h3><p>{description}</p></li>)}</ol>}
    </div>}
  </Drawer>;
}
