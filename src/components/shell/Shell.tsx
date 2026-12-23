"use client";

import {
  Activity, ArrowUpRight, Bell, ChartNoAxesCombined, ChevronDown, CircleHelp, Clock3,
  LayoutGrid, Menu, Moon, Package, Settings2, Ship, Sparkles, Sun, X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ClockSpeed, CopilotStatus, Severity } from "@/shared/contracts";
import { useTheme } from "./Theme";
import { useLogitrack } from "@/client/logitrack";

const destinations = [
  { view: "Dashboard", icon: LayoutGrid, subtitle: "Global freight control tower" },
  { view: "Shipments", icon: Package, subtitle: "Track freight and manage exceptions across every corridor" },
  { view: "Fleet", icon: Ship, subtitle: "Live position, utilization, and telemetry" },
  { view: "Analytics", icon: ChartNoAxesCombined, subtitle: "Network performance, cost, and delivery trends" },
  { view: "Alerts", icon: Bell, subtitle: "Triage operational risks across the network" },
  { view: "Settings", icon: Settings2, subtitle: "Configure your control tower and simulation" },
] as const;

export type ShellView = typeof destinations[number]["view"];
export interface ShellToast {
  id: string;
  title: string;
  description?: string;
  severity: Severity;
}
interface ShellProps {
  view: ShellView;
  onNavigate: (view: ShellView) => void;
  clock?: string;
  speed: ClockSpeed;
  onSpeedChange: (speed: ClockSpeed) => void;
  openAlerts: number;
  aiStatus?: CopilotStatus;
  onCopilot: () => void;
  toasts: ShellToast[];
  onDismissToast: (id: string) => void;
  children: ReactNode;
}
const speeds: ClockSpeed[] = [1, 30, 120, 600];
const utc = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "UTC",
});
const dateUtc = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
});

function Brand() {
  return <div className="shell-brand">
    <svg className="shell-brand-mark" width="41" height="41" viewBox="0 0 41 41" fill="none" aria-hidden="true">
      <rect x=".5" y=".5" width="40" height="40" rx="11.5" fill="#2563EB" stroke="#79AAF8" strokeOpacity=".5"/>
      <path d="M10.5 24.5 20.5 30.3l10-5.8M10.5 20.4l10 5.8 10-5.8m-20-4.1 10-5.8 10 5.8-10 5.8-10-5.8Z" stroke="white" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <div><span className="shell-wordmark">Logitrack</span><span className="shell-brand-caption">CONTROL TOWER</span></div>
  </div>;
}

export function Shell({
  view, onNavigate, clock, speed, onSpeedChange, openAlerts, aiStatus, onCopilot, toasts, onDismissToast, children,
}: ShellProps) {
  const { beginnerMode, setBeginnerMode } = useLogitrack();
  const [menuOpen, setMenuOpen] = useState(false);
  const scrollRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [view]);
  const { resolvedTheme, setMode } = useTheme();
  const currentDate = clock && Number.isFinite(Date.parse(clock)) ? new Date(clock) : null;
  const active = destinations.find((item) => item.view === view);
  return <div className="shell">
    {menuOpen && <button className="mobile-veil" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
    <aside className={`shell-sidebar ${menuOpen ? "sidebar-open" : ""}`}>
      <Brand />
      <nav className="shell-nav" aria-label="Main">
        {destinations.map(({ icon: Icon, view: destination }) => <button
          key={destination} className="shell-nav-item" aria-current={view === destination ? "page" : undefined}
          onClick={() => { onNavigate(destination); setMenuOpen(false); }}
        >
          <Icon size={17} strokeWidth={1.8} /><span>{destination}</span>
          {destination === "Alerts" && openAlerts > 0 && <span className="shell-alert-count" aria-label={`${openAlerts} open alerts`}>{openAlerts}</span>}
        </button>)}
      </nav>
      <div className="shell-sidebar-footer">
        <section className="shell-ai-card" aria-label="AI status">
          <span className="shell-ai-icon"><Sparkles size={16} /></span>
          <div><span>AI ASSISTANT</span><strong>{aiStatus?.mode === "token-harbor" ? "DeepSeek V4.1 Flash" : aiStatus?.mode === "claude" ? "Claude" : "Simulation mode"}</strong></div>
          <span className={`shell-ai-status ${aiStatus?.model ? "is-connected" : ""}`} aria-hidden="true" />
        </section>
      </div>
    </aside>
    <div className="shell-workspace">
      <header className="shell-topbar">
        <button className="icon-button shell-menu-button" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Menu size={20} /></button>
        <div className="shell-view-title">
          <h1>{view}</h1><p>{active?.subtitle}</p>
        </div>
        <div className="shell-topbar-actions">
          <div className="shell-clock" title={currentDate ? `${dateUtc.format(currentDate)} UTC` : "Connecting to the simulation"}>
            <span className="shell-live-dot" aria-hidden="true" />
            <div><span>SIMULATION CLOCK</span><time dateTime={clock}>{currentDate ? utc.format(currentDate) : "––:––:––"}<small> UTC</small></time></div>
          </div>
          <div className="shell-speed" role="group" aria-label="Simulation speed">
            {speeds.map((option) => <button key={option} aria-pressed={speed === option} onClick={() => onSpeedChange(option)}>{option}x</button>)}
          </div>
          <label className="shell-speed-mobile" title="Simulation speed">
            <Clock3 size={15} aria-hidden="true" />
            <select aria-label="Simulation speed" value={speed} onChange={(event) => onSpeedChange(Number(event.target.value) as ClockSpeed)}>
              {speeds.map((option) => <option key={option} value={option}>{option}x</option>)}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
          <button type="button" className="beginner-toggle" role="switch" aria-label="Beginner Mode" aria-checked={beginnerMode} onClick={() => setBeginnerMode(!beginnerMode)} title="Beginner Mode — contextual dashboard help">
            <CircleHelp size={16} aria-hidden="true"/><span>Beginner Mode</span><i aria-hidden="true"/>
          </button>
          <button className="icon-button shell-theme-button" aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setMode(resolvedTheme === "dark" ? "light" : "dark")}>
            <Moon size={17} className="shell-moon" aria-hidden="true" /><Sun size={18} className="shell-sun" aria-hidden="true" />
          </button>
          <button className="shell-copilot-button" onClick={onCopilot}><Sparkles size={16} /><span>Copilot</span><ArrowUpRight size={13} className="shell-copilot-arrow" /></button>
        </div>
      </header>
      <main className="shell-scroll" id="main-content" ref={scrollRef}>
        <div className="shell-content" key={view}>{children}</div>
      </main>
      <section className="shell-notifications" role="region" aria-label="Notifications" aria-live="polite">
        {toasts.slice(-4).map((toast) => <article className={`shell-toast toast-${toast.severity}`} key={toast.id}>
          <Activity size={16} aria-hidden="true" />
          <div><strong>{toast.title}</strong>{toast.description && <p>{toast.description}</p>}</div>
          <button className="icon-button" aria-label={`Dismiss ${toast.title}`} onClick={() => onDismissToast(toast.id)}><X size={15} /></button>
        </article>)}
      </section>
    </div>
  </div>;
}
