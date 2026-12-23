"use client";

import { Anchor, Plane, Truck } from "lucide-react";
import type { Mode, Risk } from "@/shared/contracts";

export const modes = ["Sea", "Air", "Road"] as const;

export function ModeBadge({ mode }: { mode: Mode }) {
  const Icon = { Sea: Anchor, Air: Plane, Road: Truck }[mode];
  return <span className="view-badge mode-badge" data-mode={mode}><Icon size={13}/>{mode}</span>;
}

export const riskLabels: Record<Risk, string> = { "On Time": "On Track", "At Risk": "At Risk", Delayed: "Critical" };

export function StatusBadge({ value }: { value: string }) {
  return <span className="view-badge status-badge" data-status={value}><i/>{riskLabels[value as Risk] ?? value}</span>;
}

export function Progress({ value, label }: { value: number; label: string }) {
  return <progress className="view-progress" max={1} value={Math.max(0, Math.min(1, value))} aria-label={label}/>;
}


export const timeLabel = (value: string) => new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", timeZone: "UTC",
}).format(new Date(value));

export const dateLabel = (value: string) => new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
}).format(new Date(value));

export async function fetchJson<T>(url: string, body?: object): Promise<T> {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.error === "string" ? error.error : `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
