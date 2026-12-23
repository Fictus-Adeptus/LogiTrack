"use client";

import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  useSyncExternalStore, type PropsWithChildren,
} from "react";
import type {
  Alert, AlertStatus, Analytics, ApiKeyProvider, AssetDetail, Settings, Severity, ShipmentDetail, State, View,
} from "@/shared/contracts";

export type { View } from "@/shared/contracts";
export type Toast = { id: string; title: string; description?: string; severity: Severity };
const severityLevel = { low: 0, medium: 1, high: 2, critical: 3 };

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, { ...init, headers, cache: "no-store" });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.error === "string" ? result.error : `Request failed (${response.status})`);
  }
  return response.status === 204 ? undefined as T : response.json();
}

const beginnerKey = "logitrack.beginnerMode";
const beginnerEvent = "logitrack:beginner";
let beginnerFallback = false;
function getBeginnerMode() {
  try { return localStorage.getItem(beginnerKey) === "true"; } catch { return beginnerFallback; }
}
function subscribeBeginnerMode(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(beginnerEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(beginnerEvent, callback);
  };
}
function setBeginnerMode(enabled: boolean) {
  beginnerFallback = enabled;
  try { localStorage.setItem(beginnerKey, String(enabled)); } catch {}
  window.dispatchEvent(new Event(beginnerEvent));
}

interface ClientState {
  beginnerMode: boolean;
  setBeginnerMode: (enabled: boolean) => void;
  state: State | null;
  settings: Settings | null;
  analytics: Analytics | null;
  error: string | null;
  view: View;
  setView: (view: View) => void;
  shipmentId: string | null;
  assetId: string | null;
  hubId: string | null;
  openShipment: (id: string | null) => void;
  openAsset: (id: string | null) => void;
  openHub: (id: string | null) => void;
  shipment: ShipmentDetail | null;
  asset: AssetDetail | null;
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  toasts: Toast[];
  dismissToast: (id: string) => void;
  refresh: () => Promise<void>;
  patchSettings: (changes: Partial<Settings>) => Promise<void>;
  setKey: (key: string | null, provider?: ApiKeyProvider) => Promise<void>;
  resetSimulation: () => Promise<void>;
  simulateDisruption: () => Promise<void>;
  patchAlert: (id: string, status: AlertStatus) => Promise<void>;
  applyReroute: (shipmentId: string, optionId: string, expectedResidualDelay: number) => Promise<void>;
}

const Context = createContext<ClientState | null>(null);

export function LogitrackProvider({ children }: PropsWithChildren) {
  const beginnerMode = useSyncExternalStore(subscribeBeginnerMode, getBeginnerMode, () => false);
  const [state, setState] = useState<State | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("Dashboard");
  const [selection, setSelection] = useState<{ kind: "shipment" | "asset" | "hub"; id: string } | null>(null);
  const [shipment, setShipment] = useState<ShipmentDetail | null>(null);
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const snapshot = useRef<State | null>(null);
  const preferences = useRef<Settings | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const queue = useRef(Promise.resolve());
  const dismissToast = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts(current => current.filter(toast => toast.id !== id));
  }, []);

  const update = useCallback((next: State) => {
    const previous = snapshot.current;
    if (next.alerts && previous && preferences.current?.notificationsEnabled) {
      const alreadyOpen = new Set(previous.alerts?.filter(alert => alert.status === "Open").map(alert => alert.id));
      const minimum = severityLevel[preferences.current.minSeverity];
      const arrived = next.alerts.filter(alert =>
        alert.status === "Open" && !alreadyOpen.has(alert.id) && severityLevel[alert.severity] >= minimum,
      ).slice(-4).map(alert => ({
        id: alert.id, title: alert.title, description: alert.description, severity: alert.severity,
      }));
      if (arrived.length) {
        for (const toast of arrived) {
          clearTimeout(timers.current.get(toast.id));
          timers.current.set(toast.id, setTimeout(() => dismissToast(toast.id), 7000));
        }
        setToasts(current => [...current.filter(toast => !arrived.some(item => item.id === toast.id)), ...arrived].slice(-4));
      }
    }
    snapshot.current = { ...next, alerts: next.alerts ?? previous?.alerts ?? [] };
    setState(snapshot.current);
  }, [dismissToast]);

  const refreshAnalytics = useCallback(async () => setAnalytics(await api<Analytics>("/analytics")), []);
  const serialize = useCallback((task: () => Promise<void>) => {
    const run = queue.current.then(task);
    queue.current = run.catch(() => {});
    return run;
  }, []);
  const refresh = useCallback(() => serialize(async () => {
    const [next, config, metrics] = await Promise.all([
      api<State>("/state"), api<Settings>("/settings"), api<Analytics>("/analytics"),
    ]);
    preferences.current = config;
    setSettings(config);
    setAnalytics(metrics);
    update(next);
    setError(null);
  }), [serialize, update]);

  useEffect(() => {
    const report = (issue: unknown) => setError(issue instanceof Error ? issue.message : "Unable to load the control tower");
    void refresh().catch(report);
    let ticking = false;
    const tick = async () => {
      if (document.hidden || ticking) return;
      ticking = true;
      try {
        if (!snapshot.current) await refresh();
        else await serialize(async () => {
          update(await api<State>(`/tick?alertsVersion=${snapshot.current?.alertsVersion ?? 0}`));
          setError(null);
        });
      } catch (issue) {
        report(issue);
      } finally {
        ticking = false;
      }
    };
    const tickTimer = setInterval(tick, 1500);
    const analyticsTimer = setInterval(() => {
      if (!document.hidden) void refreshAnalytics().catch(report);
    }, 20000);
    const syncOnVisibility = () => { if (!document.hidden) void tick(); };
    document.addEventListener("visibilitychange", syncOnVisibility);
    const activeTimers = timers.current;
    return () => {
      clearInterval(tickTimer);
      clearInterval(analyticsTimer);
      document.removeEventListener("visibilitychange", syncOnVisibility);
      activeTimers.forEach(timer => clearTimeout(timer));
      activeTimers.clear();
    };
  }, [refresh, refreshAnalytics, serialize, update]);

  const shipmentId = selection?.kind === "shipment" ? selection.id : null;
  const assetId = selection?.kind === "asset" ? selection.id : null;
  const hubId = selection?.kind === "hub" ? selection.id : null;
  useEffect(() => {
    if (!shipmentId && !assetId) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    if (shipmentId) {
      void api<ShipmentDetail>(`/shipments/${encodeURIComponent(shipmentId)}`, options)
        .then(setShipment).catch(() => {});
    } else if (assetId) {
      void api<AssetDetail>(`/fleet/${encodeURIComponent(assetId)}`, options)
        .then(setAsset).catch(() => {});
    }
    return () => controller.abort();
  }, [shipmentId, assetId, state]);

  const openShipment = (id: string | null) => setSelection(id ? { kind: "shipment", id } : null);
  const openAsset = (id: string | null) => setSelection(id ? { kind: "asset", id } : null);
  const openHub = (id: string | null) => setSelection(id ? { kind: "hub", id } : null);

  const patchSettings = async (changes: Partial<Settings>) => {
    await api("/settings", { method: "PATCH", body: JSON.stringify(changes) });
    await refresh();
  };
  const setKey = async (key: string | null, provider: ApiKeyProvider = "anthropic") => {
    await api(`/settings/key?provider=${provider}`, key === null
      ? { method: "DELETE" }
      : { method: "PUT", body: JSON.stringify({ key, provider }) });
    await refresh();
  };
  const resetSimulation = async () => {
    await api("/simulation/reset", { method: "POST" });
    setSelection(null);
    for (const id of timers.current.keys()) dismissToast(id);
    snapshot.current = null;
    await refresh();
  };
  const patchAlert = async (id: string, status: AlertStatus) => {
    const updated = await api<Alert>(`/alerts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
    await refresh();
    if (updated.status !== status) throw new Error(`Alert status is ${updated.status}; requested ${status}.`);
  };
  const simulateDisruption = async () => {
    const disrupted = await api<ShipmentDetail>("/simulation/disrupt", { method: "POST" });
    setShipment(disrupted);
    openShipment(disrupted.id);
    void refresh().catch((issue: unknown) => setError(issue instanceof Error ? issue.message : "Could not refresh the network"));
  };
  const applyReroute = async (id: string, optionId: string, expectedResidualDelay: number) => {
    try {
      setShipment(await api<ShipmentDetail>("/reroute", {
        method: "POST", body: JSON.stringify({ shipmentId: id, optionId, expectedResidualDelay }),
      }));
    } catch (issue) {
      await api<ShipmentDetail>(`/shipments/${encodeURIComponent(id)}`).then(setShipment).catch(() => {});
      throw issue;
    }
    await refresh();
  };

  return (
    <Context.Provider value={{
      beginnerMode, setBeginnerMode, state, settings, analytics, error, view, setView, shipmentId, assetId, hubId, openShipment, openAsset, openHub,
      shipment: shipment?.id === shipmentId ? shipment : null,
      asset: asset?.id === assetId ? asset : null,
      copilotOpen, setCopilotOpen, toasts, dismissToast, refresh, patchSettings, setKey, resetSimulation, patchAlert, applyReroute, simulateDisruption,
    }}>
      {children}
    </Context.Provider>
  );
}

export function useLogitrack() {
  const context = useContext(Context);
  if (!context) throw new Error("LogitrackProvider is missing");
  return context;
}
