"use client";

import { useEffect, useState } from "react";
import { Activity, CircleAlert, Coins, Package, RefreshCw, Sparkles, Target, Wallet } from "lucide-react";
import { SpotlightCard } from "@/components/shell";
import { useLogitrack } from "@/client/logitrack";
import type { Briefing } from "@/shared/contracts";
import { NetworkCharts } from "./Dashboard";
import { errorMessage, fetchJson, ModeBadge, Progress } from "./Common";
import { money, number, percent, SectionTitle } from "./Charts";

export function AnalyticsView() {
  const { analytics } = useLogitrack();
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    fetchJson<Briefing>("/api/ai/briefing", {})
      .then((result) => { if (active) { setBriefing(result); setError(""); } })
      .catch((reason) => { if (active) setError(errorMessage(reason)); })
      .finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [revision]);
  const metrics = analytics ? [
    { label: "On-time rate", value: percent(analytics.onTimeRate), icon: Target },
    { label: "Deliveries", value: number(analytics.deliveries), icon: Package },
    { label: "Late deliveries", value: number(analytics.lateDeliveries), icon: CircleAlert },
    { label: "Cost of delay", value: money(analytics.costOfDelay), icon: Wallet },
    { label: "Cost per late delivery", value: money(analytics.costPerLateDelivery), icon: Coins },
    { label: "Live model error", value: `${number(analytics.modelError, 1)} min`, icon: Activity },
  ] : [];
  return <div className="view-content">
    <SpotlightCard className="view-card briefing-card">
      <SectionTitle eyebrow="EXECUTIVE BRIEFING" title={briefing?.headline ?? "Network briefing"} action={<button className="view-button" disabled={pending} onClick={() => { setPending(true); setRevision(revision + 1); }}><RefreshCw size={15}/> Regenerate</button>}/>
      {briefing ? <>
        <p className="briefing-summary"><Sparkles size={18}/>{briefing.summary}</p>
        <div className="briefing-grid">
          <div><h3>Highlights</h3><ul>{briefing.highlights.map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div><h3>Outlook</h3><p>{briefing.outlook}</p></div>
          <div><h3>Risks</h3><ul>{briefing.risks.map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div><h3>Recommended actions</h3><ul>{briefing.recommendedActions.map((item) => <li key={item}>{item}</li>)}</ul></div>
        </div>
      </> : <p className="view-muted" role="status">{error || "Generating the executive briefing…"}</p>}
      {briefing && error && <p role="alert" className="view-feedback">{error}</p>}
    </SpotlightCard>
    {metrics.length > 0 && <section><SectionTitle eyebrow="DELIVERY SCORECARD" title="Network performance"/>
      <div className="metric-grid six">{metrics.map(({ label, value, icon: Icon }) =>
        <div className="view-card metric-card" key={label}><div className="metric-heading"><span>{label}</span><span className="metric-icon"><Icon size={15}/></span></div><div className="metric-value compact-value">{value}</div></div>)}</div>
    </section>}
    <NetworkCharts analytics={analytics}/>
    <div className="chart-grid equal">
      <section className="view-card view-inset"><SectionTitle title="Performance by mode"/>
        <div className="mode-performance">{analytics?.byMode.map(({ mode, deliveries, onTimeRate }) =>
          <div key={mode}><div><ModeBadge mode={mode}/><span>{number(deliveries)} deliveries</span></div><Progress value={onTimeRate} label={`${mode} on-time rate`}/><strong>{percent(onTimeRate)}</strong></div>)}</div>
      </section>
      <section className="view-card view-inset"><SectionTitle title="Cost-of-delay corridors"/>
        <div className="table-scroll"><table className="view-table small-table"><thead><tr><th>Corridor</th><th>Mode</th><th>Delays</th><th>Cost</th></tr></thead><tbody>
          {[...(analytics?.corridors ?? [])].sort((a, b) => b.cost - a.cost).slice(0, 7).map(({ name, mode, cost, delays }, index) =>
            <tr key={`${name}-${mode}-${index}`}><td>{name}</td><td><ModeBadge mode={mode}/></td><td className="mono-value">{number(delays)}</td><td className="mono-value">{money(cost)}</td></tr>)}
        </tbody></table></div>
      </section>
    </div>
  </div>;
}
