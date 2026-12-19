"use client";

import { useEffect, useState } from "react";
import type { CopilotFocus, CopilotStatus } from "@/shared/contracts";
import { Shell } from "@/components/shell";
import { api, LogitrackProvider, useLogitrack } from "@/client/logitrack";
import { Alerts } from "@/components/views/Alerts";
import { AnalyticsView } from "@/components/views/Analytics";
import { Copilot } from "@/components/views/Copilot";
import { Dashboard } from "@/components/views/Dashboard";
import { AssetDrawer, Fleet } from "@/components/views/Fleet";
import { SettingsView } from "@/components/views/Settings";
import { Shipments, ShipmentDrawer } from "@/components/views/Shipments";
import { errorMessage } from "@/components/views/Common";
import "@/components/views/views.css";

export default function Page() {
  return <LogitrackProvider><Workspace/></LogitrackProvider>;
}

function Workspace() {
  const {
    view, setView, state, settings, error, shipmentId, assetId, hubId,
    openHub, openShipment, openAsset, setCopilotOpen, toasts, dismissToast, patchSettings,
  } = useLogitrack();
  const [hubFilter, setHubFilter] = useState<string | null>(null);
  const [copilotFocus, setCopilotFocus] = useState<CopilotFocus>();
  const [aiStatus, setAiStatus] = useState<CopilotStatus>();
  const [actionError, setActionError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    function check() {
      void api<CopilotStatus>("/ai/copilot", { signal: controller.signal }).then(setAiStatus).catch(() => {});
    }
    check();
    const timer = setInterval(check, 15000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [settings?.aiEnabled, settings?.hasApiKey, settings?.hasTokenHarborKey, settings?.reasoningModel]);

  function filterShipmentsAtHub(id: string) {
    setHubFilter(id);
    openHub(null);
    setView("Shipments");
  }
  return <>
    <Shell
      view={view}
      onNavigate={(next) => { setHubFilter(null); setView(next); }}
      clock={state?.clock}
      speed={settings?.speed ?? state?.speed ?? 1}
      onSpeedChange={(speed) => {
        setActionError("");
        void patchSettings({ speed }).catch((reason) => setActionError(errorMessage(reason)));
      }}
      openAlerts={state?.alerts?.filter(({ status }) => status === "Open").length ?? 0}
      aiStatus={aiStatus}
      onCopilot={() => {
        setCopilotFocus(shipmentId ? { kind: "shipment", id: shipmentId }
          : assetId ? { kind: "asset", id: assetId }
          : hubId ? { kind: "hub", id: hubId } : undefined);
        openShipment(null);
        openAsset(null);
        openHub(null);
        setCopilotOpen(true);
      }}
      toasts={toasts}
      onDismissToast={dismissToast}
    >
      {(error || actionError) && <p role="alert" className="view-feedback workspace-error">{actionError || error}</p>}
      {view === "Dashboard" && <Dashboard onFilterHub={filterShipmentsAtHub}/>}
      {view === "Shipments" && <Shipments hubFilter={hubFilter} clearHubFilter={() => setHubFilter(null)}/>}
      {view === "Fleet" && <Fleet onFilterHub={filterShipmentsAtHub}/>}
      {view === "Analytics" && <AnalyticsView/>}
      {view === "Alerts" && <Alerts/>}
      {view === "Settings" && <SettingsView/>}
    </Shell>
    {shipmentId && <ShipmentDrawer key={shipmentId}/>}
    {assetId && <AssetDrawer key={assetId}/>}
    <Copilot focus={copilotFocus} status={aiStatus}/>
  </>;
}
