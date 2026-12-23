"use client";

import { BeginnerHelp } from "@/components/shell/BeginnerHelp";
import { useId, type ReactNode } from "react";
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

export const number = (value: number, digits = 0) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
export const money = (value: number) => `$${number(value)}`;
export const percent = (value: number) => `${number(value * 100, 1)}%`;

export function SectionTitle({ eyebrow, title, description, action }: {
  eyebrow?: string; title: string; description?: string; action?: ReactNode;
}) {
  return <div className="section-head">
    <div>{eyebrow && <div className="view-eyebrow">{eyebrow}</div>}<h2>{title}</h2>{description && <p>{description}</p>}</div>
    {action}
  </div>;
}

export function Sparkline({ points, color = "var(--brand)" }: { points: number[]; color?: string }) {
  if (points.length < 2) return null;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const coords = points.map((value, index) =>
    `${(index / (points.length - 1)) * 73},${25 - (22 * (value - min)) / (max - min || 1)}`).join(" ");
  return <svg className="sparkline" viewBox="-2 0 77 28" aria-hidden="true">
    <polyline points={coords} fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

type PerformancePoint = { label: string; current: number; previous: number };
const chartTooltip = { background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 10, color: "var(--text-primary)", fontSize: 12 };
const tickStyle = { fill: "var(--text-muted)", fontSize: 10, fontFamily: "var(--font-mono, monospace)" };

export function PerformanceChart({ points }: { points: PerformancePoint[] }) {
  const id = useId().replaceAll(":", "");
  const hasData = points.some(({ current, previous }) => current || previous);
  return <section className="view-card chart-card">
    <SectionTitle title="Delivery Performance" description="On-time delivery rate · monthly comparison" action={<BeginnerHelp title="Delivery Performance">Compares the on-time delivery rate for this month with last month. A higher line indicates more reliable deliveries. Hover over the chart to see the values.</BeginnerHelp>} />
    <div className="chart-key"><span><i/>This month</span><span><i/>Last month</span></div>
    <div className="chart-container">
      {hasData ? <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 10, right: 12, left: -22, bottom: 0 }}>
          <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="5%" stopColor="#2563eb" stopOpacity={0.26}/><stop offset="95%" stopColor="#2563eb" stopOpacity={0.01}/></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="4 5"/>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tickStyle} minTickGap={20}/>
          <YAxis domain={[0, 1]} ticks={[0, .25, .5, .75, 1]} tickFormatter={percent} tickLine={false} axisLine={false} tick={tickStyle} width={64}/>
          <Tooltip contentStyle={chartTooltip} itemStyle={{ color: "var(--text-primary)" }} labelStyle={{ color: "var(--text-muted)" }} formatter={(value) => percent(Number(value))}/>
          <Area type="monotone" dataKey="previous" name="Last month" fill="none" stroke="#7c63cf" strokeWidth={2} strokeDasharray="5 4" isAnimationActive={false}/>
          <Area type="monotone" dataKey="current" name="This month" fill={`url(#${id})`} stroke="#2563eb" strokeWidth={2.5} isAnimationActive={false}/>
        </AreaChart>
      </ResponsiveContainer> : <p className="chart-empty">Delivery rates appear as shipments arrive.</p>}
    </div>
  </section>;
}

export function CausesChart({ traffic, weather, others }: { traffic: number; weather: number; others: number }) {
  const causes = [
    { name: "Traffic", value: traffic, color: "#2563eb" },
    { name: "Weather", value: weather, color: "#7c3aed" },
    { name: "Others", value: others, color: "#0ea5e9" },
  ];
  const total = traffic + weather + others;
  const entries = total ? causes : [{ name: "No delays recorded", value: 1, color: "var(--border-subtle)" }];
  return <section className="view-card chart-card">
    <SectionTitle title="Delay Causes" description="Share of late deliveries by cause" action={<BeginnerHelp title="Delay Causes">Shows how late deliveries are divided among traffic, weather, and other causes. The center displays the total number of late deliveries, and the legend shows the share for each cause.</BeginnerHelp>} />
    <div className="donut-chart">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart><Pie data={entries} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="92%" paddingAngle={total ? 4 : 0} cornerRadius={5} stroke="none" isAnimationActive={false}>
          {entries.map(({ name, color }) => <Cell key={name} fill={color}/>)}
        </Pie>{total > 0 && <Tooltip contentStyle={chartTooltip} formatter={(value) => `${number(Number(value))} deliveries`}/>}</PieChart>
      </ResponsiveContainer>
      <div className="donut-label"><strong>{number(total)}</strong><small>LATE DELIVERIES</small></div>
    </div>
    <div className="cause-key">{causes.map(({ name, value, color }) => <span key={name}><i style={{ background: color }}/>{name}<b>{percent(total ? value / total : 0)}</b></span>)}</div>
  </section>;
}

export function SpeedChart({ points, planned }: { points: { label: string; speed: number }[]; planned: number }) {
  const id = useId().replaceAll(":", "");
  const maximum = Math.ceil(Math.max(planned, ...points.map(({ speed }) => speed), 1) * 1.12);
  return <section className="view-card chart-card">
    <SectionTitle title="Speed history" description="Kilometers per hour" />
    <div className="chart-container compact">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 12, right: 24, left: -23, bottom: 0 }}>
          <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#2563eb" stopOpacity={0.33}/><stop offset="100%" stopColor="#2563eb" stopOpacity={0.02}/></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="4 5"/>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tickStyle} minTickGap={18}/>
          <YAxis domain={[0, maximum]} tickLine={false} axisLine={false} tick={tickStyle}/>
          <Tooltip contentStyle={chartTooltip}/>
          <Area type="monotone" dataKey="speed" name="Actual" fill={`url(#${id})`} stroke="#2563eb" strokeWidth={2} isAnimationActive={false}/>
          <ReferenceLine y={planned} stroke="var(--text-muted)" strokeDasharray="5 4" label={{ value: "Planned", fill: "var(--text-muted)", fontSize: 10, position: "insideTopRight" }}/>
        </AreaChart>
      </ResponsiveContainer>
    </div>
  </section>;
}
