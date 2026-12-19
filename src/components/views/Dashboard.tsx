"use client";

import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, CircleAlert, Compass, Package, Sparkles, Target } from "lucide-react";
import { AnimatedNumber, CreativeHubs, SpotlightCard, WorldMap } from "@/components/shell";
import { useLogitrack } from "@/client/logitrack";
import type { Analytics } from "@/shared/contracts";
import { CausesChart, PerformanceChart, SectionTitle, Sparkline, number, percent } from "./Charts";
import { ModeBadge } from "./Common";

export function NetworkCharts({ analytics }: { analytics: Analytics | null }) {
  const causes = new Map(analytics?.causes.map(({ cause, count }) => [cause, count]));
  return <div className="chart-grid">
    <PerformanceChart points={analytics?.performance.map(({ date, thisMonth, lastMonth }) =>
      ({ label: date.slice(5), current: thisMonth, previous: lastMonth })) ?? []}/>
    <CausesChart traffic={causes.get("Traffic") ?? 0} weather={causes.get("Weather") ?? 0} others={causes.get("Others") ?? 0}/>
  </div>;
}

export function Dashboard({ onFilterHub }: { onFilterHub: (id: string) => void }) {
  const { state, analytics, hubId, shipmentId, openHub, openShipment } = useLogitrack();
  if (!state) return <p className="view-empty">Connecting to the freight network…</p>;
  const { kpis, shipments, hubs, lanes, weather } = state;
  const active = shipments.filter(({ status }) => status !== "Delivered");
  const prediction = active.reduce<(typeof active)[number] | undefined>((highest, candidate) =>
    !highest || candidate.probability > highest.probability ? candidate : highest, undefined);
  const markers = active;
  const latest = analytics?.performance ?? [];
  const kpiCards = [
    { label: "Total Shipments", value: kpis.totalShipments, icon: Package, color: "var(--brand)", caption: `${number(active.length)} active movements`, points: latest.map(({ thisMonth }) => thisMonth) },
    { label: "On-Time Rate", value: kpis.onTimeRate * 100, suffix: "%", decimals: 1, icon: Target, color: "#16a34a", caption: "Within delivery SLA", points: latest.map(({ thisMonth, lastMonth }) => lastMonth ? thisMonth / lastMonth : thisMonth) },
    { label: "Delayed", value: kpis.delayed, icon: CircleAlert, color: "#dc2626", caption: "Above delay threshold", points: analytics?.causes.map(({ count }) => count) ?? [] },
    { label: "Change vs. Last Month", value: kpis.changeVsLastMonth * 100, suffix: "%", prefix: kpis.changeVsLastMonth > 0 ? "+" : undefined, decimals: 1, icon: kpis.changeVsLastMonth < 0 ? ArrowDownRight : ArrowUpRight, color: "#7c3aed", caption: "On-time rate variance", points: latest.map(({ thisMonth, lastMonth }) => thisMonth - lastMonth) },
  ];
  return <div className="view-content dashboard-view">
    <section>
      <SectionTitle eyebrow="01 // NETWORK PULSE" title="Network at a glance" action={<span className="live-chip"><i/>LIVE SIMULATION</span>}/>
      <div className="metric-grid four">{kpiCards.map(({ label, value, suffix, prefix, decimals, icon: Icon, color, caption, points }) =>
        <SpotlightCard className="metric-card view-card" key={label}>
          <div className="metric-heading"><span>{label}</span><span className="metric-icon" style={{ color }}><Icon size={16}/></span></div>
          <div className="metric-row"><div className="metric-value"><AnimatedNumber value={value} prefix={prefix} decimals={decimals}/>{suffix && <small>{suffix}</small>}</div><Sparkline points={points} color={color}/></div>
          <span className="metric-caption">{caption}</span>
        </SpotlightCard>)}</div>
    </section>
    <section className="view-card corridor-card">
      <SectionTitle eyebrow="02 // GLOBAL CORRIDOR CANVAS" title="Global freight network" description={`${hubs.length} hubs · ${lanes.length} corridors · ${weather.length} weather systems`} action={<Compass size={20} className="section-icon"/>}/>
      <WorldMap hubs={hubs} lanes={lanes} markers={markers} weather={weather} selectedHubId={hubId} selectedMarkerId={shipmentId} onSelectHub={openHub} onSelectMarker={openShipment} className="dashboard-map" legend="risk"/>
    </section>
    <CreativeHubs hubs={hubs} lanes={lanes} weather={weather} selectedHubId={hubId} onSelectHub={openHub} onCloseHub={() => openHub(null)} onFilterHub={onFilterHub}/>
    {prediction && <SpotlightCard className="view-card prediction-card">
      <div className="prediction-icon"><Sparkles size={25}/></div>
      <div><div className="view-eyebrow">04 // AI RISK SPOTLIGHT</div><h2>AI Prediction</h2>
        <p><b>{prediction.id}</b> · {prediction.corridor}</p><ModeBadge mode={prediction.mode}/></div>
      <div className="prediction-score"><strong>{percent(prediction.probability)}</strong><small>PROBABILITY OF DELAY</small></div>
      <button className="view-button primary" onClick={() => openShipment(prediction.id)}>Inspect shipment <ArrowRight size={15}/></button>
    </SpotlightCard>}
    <section><SectionTitle title="Delivery trends" action={<Activity className="section-icon" size={19}/>}/><NetworkCharts analytics={analytics}/></section>
  </div>;
}
