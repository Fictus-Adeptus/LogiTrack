"use client";

import { useState } from "react";
import { ArrowRight, Bell, Check, CircleAlert, Clock, Sparkles } from "lucide-react";
import { useLogitrack } from "@/client/logitrack";
import type { AlertStatus } from "@/shared/contracts";
import { SectionTitle } from "./Charts";
import { Markdown } from "./Markdown";
import { dateLabel, errorMessage, fetchJson, StatusBadge } from "./Common";

const tabs = ["Active", "Open", "Acknowledged", "Resolved", "All"] as const;

export function Alerts() {
  const { state, patchAlert, openShipment } = useLogitrack();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Open");
  const [severity, setSeverity] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [briefs, setBriefs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [notice, setNotice] = useState("");
  const alerts = state?.alerts ?? [];
  const counts = {
    Active: alerts.filter(({ status }) => status !== "Resolved").length,
    Open: alerts.filter(({ status }) => status === "Open").length,
    Acknowledged: alerts.filter(({ status }) => status === "Acknowledged").length,
    Resolved: alerts.filter(({ status }) => status === "Resolved").length,
    All: alerts.length,
  };
  const summaries = [
    { label: "Open", count: counts.Open, icon: Bell, status: "Open", severity: "" },
    { label: "Critical", count: alerts.filter(({ severity, status }) => severity === "critical" && status !== "Resolved").length, icon: CircleAlert, status: "Active", severity: "critical" },
    { label: "Acknowledged", count: counts.Acknowledged, icon: Clock, status: "Acknowledged", severity: "" },
    { label: "Resolved", count: counts.Resolved, icon: Check, status: "Resolved", severity: "" },
  ] as const;
  const selection = alerts.filter((item) => (!severity || severity === item.severity) &&
    (tab === "All" || item.status === tab || (tab === "Active" && item.status !== "Resolved")));

  async function update(id: string, status: Extract<AlertStatus, "Acknowledged" | "Resolved">) {
    setPending(id); setFeedback(""); setNotice("");
    try {
      await patchAlert(id, status);
      setNotice(status === "Resolved" ? `Alert ${id} resolved. See the Resolved tab for details.` : `Alert ${id} acknowledged.`);
    }
    catch (error) { setFeedback(errorMessage(error)); }
    finally { setPending(null); }
  }

  return <div className="view-content">
    <section><SectionTitle eyebrow="EXCEPTION MONITORING" title="Network alerts"/>
      <div className="metric-grid four">{summaries.map(({ label, count, icon: Icon, status, severity: filterSeverity }) => {
        const active = tab === status && severity === filterSeverity;
        return <button type="button" key={label} className="view-card metric-card alert-summary" aria-pressed={active} aria-controls="alert-results" onClick={() => {
          setTab(status);
          setSeverity(filterSeverity);
        }}>
          <span className="metric-heading"><span>{label}</span><span className="metric-icon"><Icon size={17} aria-hidden="true"/></span></span>
          <span className="metric-value">{count}<ArrowRight size={16} className="alert-summary-arrow" aria-hidden="true"/></span>
        </button>;
      })}</div>
    </section>
    <section className="view-card">
      <div className="view-toolbar alerts-toolbar"><div className="view-tabs" aria-label="Alert status">{tabs.map((item) =>
        <button key={item} aria-pressed={item === tab} onClick={() => setTab(item)}>{item}<span>{counts[item]}</span></button>)}</div>
        <label>Severity <select value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">All severities</option>{["critical", "high", "medium", "low"].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      </div>
      {feedback && <p role="alert" className="view-feedback">{feedback}</p>}
      {notice && <p role="status" className="view-feedback">{notice}</p>}
      <div className="alert-list" id="alert-results">
        {selection.map((item) => <article className="alert-row" key={item.id}>
          <div className="alert-leading" aria-hidden="true"><CircleAlert size={18}/></div>
          <div className="alert-description"><div><h3><button type="button" className="alert-problem-link" onClick={() => openShipment(item.shipmentId)} aria-label={`Open shipment ${item.shipmentId}: ${item.title}`}>{item.title}<ArrowRight size={13} aria-hidden="true"/></button></h3><StatusBadge value={item.severity}/><StatusBadge value={item.status}/></div><p>{item.description}</p>
            <div className="alert-meta"><time>{dateLabel(item.createdAt)} UTC</time><span>{item.cause}</span><button className="table-link" onClick={() => openShipment(item.shipmentId)}>{item.shipmentId}<ArrowRight size={12}/></button></div>
            {expanded === item.id && <div className="view-feedback" role="status">{briefs[item.id] ? <Markdown text={briefs[item.id]}/> : "Generating alert brief…"}</div>}
          </div>
          <div className="view-actions">
            <button className="view-button" aria-expanded={expanded === item.id} onClick={async () => {
              if (expanded === item.id) { setExpanded(null); return; }
              setExpanded(item.id);
              if (briefs[item.id]) return;
              try { const { text } = await fetchJson<{text: string}>(`/api/alerts/${encodeURIComponent(item.id)}/brief`); setBriefs((items) => ({ ...items, [item.id]: text })); }
              catch (error) { setBriefs((items) => ({ ...items, [item.id]: errorMessage(error) })); }
            }}><Sparkles size={14}/> AI Brief</button>
            {item.status === "Open" && <button className="view-button" disabled={!!pending} onClick={() => void update(item.id, "Acknowledged")}>Acknowledge</button>}
            {item.status !== "Resolved" && <button className="view-button" disabled={!!pending} title={item.title.startsWith("Weather ground stop") ? "Confirm the simulated ground stop has lifted" : "Mark this alert resolved"} onClick={() => void update(item.id, "Resolved")}>Resolve</button>}
          </div>
        </article>)}
        {!selection.length && <p className="view-empty">No alerts match this selection.</p>}
      </div>
    </section>
  </div>;
}
