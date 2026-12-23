"use client";

import { useState } from "react";
import { Activity, ArrowRight, CircleAlert, Compass, History, Package, Sparkles, Target, Timer, Zap } from "lucide-react";
import { AnimatedNumber, CreativeHubs, SpotlightCard, WorldMap } from "@/components/shell";
import { BeginnerHelp } from "@/components/shell/BeginnerHelp";
import { useLogitrack } from "@/client/logitrack";
import type { Analytics } from "@/shared/contracts";
import { CausesChart, PerformanceChart, SectionTitle, money, number, percent } from "./Charts";
import { dateLabel, errorMessage, ModeBadge } from "./Common";

export function NetworkCharts({ analytics }: { analytics: Analytics | null }) {
  const causes = new Map(analytics?.causes.map(({ cause, count }) => [cause, count]));
  return <div className="chart-grid">
    <PerformanceChart points={analytics?.performance.map(({ date, thisMonth, lastMonth }) =>
      ({ label: date.slice(5), current: thisMonth, previous: lastMonth })) ?? []}/>
    <CausesChart traffic={causes.get("Traffic") ?? 0} weather={causes.get("Weather") ?? 0} others={causes.get("Others") ?? 0}/>
  </div>;
}

export function Dashboard({ onFilterHub }: { onFilterHub: (id: string) => void }) {
  const { state, analytics, hubId, shipmentId, openHub, openShipment, simulateDisruption } = useLogitrack();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!state) return <p className="view-empty">Connecting to the freight network…</p>;
  const { kpis, shipments, hubs, lanes, weather } = state;
  const active = shipments.filter(({ status }) => status !== "Delivered");
  const prediction = active.reduce<(typeof active)[number] | undefined>((highest, candidate) =>
    !highest || candidate.probability > highest.probability ? candidate : highest, undefined);
  const decisions = [...state.decisions].sort((a, b) => b.at.localeCompare(a.at));
  const kpiCards = [
    { label: "Active shipments", value: kpis.activeShipments, icon: Package, help: "The number of shipments currently active in the network. Completed deliveries are no longer part of this workload." },
    { label: "On-time delivery", value: kpis.onTimeRate * 100, suffix: "%", decimals: 1, icon: Target, note: "Trailing 30 days", help: "The percentage of shipments delivered on time over the last 30 days. A higher rate indicates that the network meets its delivery deadlines more consistently." },
    { label: "Active incidents", value: kpis.activeIncidents, icon: CircleAlert, help: "The number of active incidents in the network. Open Alerts to identify events that need your attention." },
    { label: "Projected delay", value: kpis.delayMinutes / 60, suffix: "h", decimals: 1, icon: Timer, help: "The estimated total delay across the network, measured in hours. This figure changes as shipments progress and disruptions occur." },
    { label: "Time recovered", value: kpis.recoveredMinutes / 60, suffix: "h", decimals: 1, icon: History, help: "The amount of delay saved through rerouting decisions, measured in hours. It reflects the impact of alternative routes that have been applied." },
  ];
  return <div className="view-content dashboard-view">
    <section>
      <SectionTitle title="Network overview" action={<button className="view-button primary simulate-button" disabled={pending} onClick={async () => {
        setPending(true);
        setError("");
        try { await simulateDisruption(); } catch (issue) { setError(errorMessage(issue)); } finally { setPending(false); }
      }}><Zap size={16}/> {pending ? "Simulating…" : "Simulate Disruption"}</button>}/>
      {error && <p role="alert" className="view-feedback">{error}</p>}
      <div className="metric-grid five">{kpiCards.map(({ label, value, suffix, decimals, icon: Icon, note, help }) =>
        <div className="metric-card view-card" key={label}>
          <div className="metric-heading">{label}<span className="metric-tools"><span className="metric-icon"><Icon size={16}/></span><BeginnerHelp title={label}>{help}</BeginnerHelp></span></div>
          <div className="metric-value"><AnimatedNumber value={value} decimals={decimals}/>{suffix && <small>{suffix}</small>}</div>
          {note && <span className="metric-caption">{note}</span>}
        </div>)}</div>
    </section>
    <div className="operations-grid">
    <section className="view-card corridor-card">
      <SectionTitle title="Global freight network" description={`${hubs.length} hubs · ${lanes.length} corridors · ${weather.length} weather systems`} action={<span className="beginner-tools"><Compass size={20} className="section-icon"/><BeginnerHelp title="Global freight network">A map of logistics hubs and freight corridors. Select a hub or shipment to view its details. Map markers also show risks and weather systems.</BeginnerHelp></span>}/>
      <WorldMap hubs={hubs} lanes={lanes} markers={active} weather={weather} selectedHubId={hubId} selectedMarkerId={shipmentId} onSelectHub={openHub} onSelectMarker={openShipment} className="dashboard-map" legend="risk"/>
    </section>
      <section className="view-card view-inset decision-log">
        <SectionTitle title="Decision log" action={<span className="beginner-tools"><History size={17} className="section-icon"/><BeginnerHelp title="Decision log">A history of applied reroutes. Each decision lists the shipment, selected route, time recovered, and associated cost. Select a shipment ID to open its details.</BeginnerHelp></span>}/>
        {decisions.length ? <ol>{decisions.map(({ at, shipmentId: id, route, option, recoveredMinutes, cost }) =>
          <li key={`${at}-${id}`}>
            <div><button className="table-link mono-value" onClick={() => openShipment(id)}>{id}</button><time dateTime={at}>{dateLabel(at)} UTC</time></div>
            <strong>{option}</strong><p>{route}</p>
            <div><span>{number(recoveredMinutes)} min recovered</span><span>{money(cost)}</span></div>
          </li>)}</ol> : <p className="view-muted">Applied reroutes will appear here.</p>}
      </section>
    </div>
    <CreativeHubs hubs={hubs} lanes={lanes} weather={weather} selectedHubId={hubId} onSelectHub={openHub} onCloseHub={() => openHub(null)} onFilterHub={onFilterHub}/>
    {prediction && <SpotlightCard className="view-card prediction-card">
      <div className="prediction-icon"><Sparkles size={25}/></div>
      <div><h2>AI Prediction <BeginnerHelp title="AI Prediction">This card highlights the active shipment with the highest predicted probability of delay. The score estimates its risk of arriving late. Open the shipment to review its details and available options.</BeginnerHelp></h2>
        <p><b>{prediction.id}</b> · {prediction.corridor}</p><ModeBadge mode={prediction.mode}/></div>
      <div className="prediction-score"><strong>{percent(prediction.probability)}</strong><small>PROBABILITY OF DELAY</small></div>
      <button className="view-button primary" onClick={() => openShipment(prediction.id)}>Inspect shipment <ArrowRight size={15}/></button>
    </SpotlightCard>}
    <section><SectionTitle title="Delivery trends" action={<Activity className="section-icon" size={19}/>}/><NetworkCharts analytics={analytics}/></section>
  </div>;
}
