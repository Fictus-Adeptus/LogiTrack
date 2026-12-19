"use client";

import { useState, type ReactNode } from "react";
import { Moon, RotateCcw, Sun, Monitor } from "lucide-react";
import { useTheme } from "@/components/shell";
import { api, useLogitrack } from "@/client/logitrack";
import type { ApiKeyProvider, ClockSpeed, Effort, Settings as SettingsData } from "@/shared/contracts";
import { SectionTitle } from "./Charts";
import { errorMessage } from "./Common";

function Setting({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return <label className="setting-row"><span><strong>{label}</strong>{description && <small>{description}</small>}</span>{children}</label>;
}
const efforts = ["low", "medium", "high", "max"] as const;
const aiModels = ["claude-fable-5-2", "claude-haiku-5-5"] as const;
const speeds = [1, 30, 120, 600] as const;

export function SettingsView() {
  const { settings, patchSettings, setKey, resetSimulation } = useLogitrack();
  const { mode, setMode } = useTheme();
  const [keys, setKeys] = useState<Record<ApiKeyProvider, string>>({ anthropic: "", "token-harbor": "" });
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionFeedback, setConnectionFeedback] = useState("");
  const [resetArmed, setResetArmed] = useState(false);
  async function update(task: () => Promise<unknown>, message = "Settings saved.") {
    setPending(true); setFeedback("");
    try { await task(); setFeedback(message); }
    catch (error) { setFeedback(errorMessage(error)); }
    finally { setPending(false); }
  }
  async function testConnection() {
    setTestingConnection(true);
    setConnectionFeedback("");
    try {
      await api("/settings/key/test", { method: "POST", body: "{}" });
      setConnectionFeedback("DeepSeek V4.1 Flash responded through Token Harbor.");
    } catch (error) {
      setConnectionFeedback(errorMessage(error));
    } finally {
      setTestingConnection(false);
    }
  }
  const patch = <K extends keyof SettingsData>(field: K, value: SettingsData[K]) => update(() => patchSettings({ [field]: value }));
  return <div className="view-content">
    <SectionTitle eyebrow="CONTROL TOWER PREFERENCES" title="Workspace settings"/>
    {feedback && <p className="view-feedback" role="status">{feedback}</p>}
    <section className="view-card view-inset">
      <SectionTitle title="Appearance"/>
      <div className="theme-choices">{([{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "System", icon: Monitor }] as const).map(({ value, label, icon: Icon }) =>
        <button key={value} className="view-button" aria-pressed={mode === value} onClick={() => setMode(value)}><Icon size={17}/>{label}</button>)}</div>
    </section>
    {!settings ? <p className="view-empty">Loading workspace settings…</p> : <fieldset className="settings-fieldset" disabled={pending || testingConnection}>
      <section className="view-card view-inset">
        <SectionTitle title="AI assistant" description="Copilot uses the free DeepSeek model when a Token Harbor key is configured."/>
        <Setting label="Enable AI"><input type="checkbox" checked={settings.aiEnabled} onChange={(e) => {
          setConnectionFeedback("");
          void patch("aiEnabled", e.target.checked);
        }}/></Setting>
        {([
          { provider: "token-harbor", label: "Token Harbor API key", configured: settings.hasTokenHarborKey, note: "DeepSeek V4.1 Flash (free) for Copilot" },
          { provider: "anthropic", label: "Anthropic API key", configured: settings.hasApiKey, note: "Claude" },
        ] as const).map(({ provider, label, configured, note }) => (
          <div className="setting-row" key={provider}>
            <span><strong>{label}</strong><small>{note} · {configured ? "Key saved for this session" : "No key configured"}</small></span>
            <form className="view-actions" onSubmit={(event) => {
              event.preventDefault();
              const key = keys[provider].trim();
              if (!key) return;
              if (provider === "token-harbor") setConnectionFeedback("");
              void update(async () => {
                await setKey(key, provider);
                setKeys((current) => ({ ...current, [provider]: "" }));
              }, "API key saved.");
            }}>
              <input aria-label={label} type="password" autoComplete="off" value={keys[provider]} placeholder="Enter API key" onChange={(event) => {
                const value = event.target.value;
                setKeys((current) => ({ ...current, [provider]: value }));
              }}/>
              <button type="submit" className="view-button primary" disabled={!keys[provider].trim()}>Save key</button>
              {configured && <button type="button" className="view-button" onClick={() => {
                if (provider === "token-harbor") setConnectionFeedback("");
                void update(() => setKey(null, provider), "API key removed.");
              }}>Remove key</button>}
            </form>
          </div>
        ))}
        <div className="setting-row">
          <span><strong>DeepSeek connection</strong><small>{!settings.aiEnabled
            ? "Enable AI to test the connection."
            : !settings.hasTokenHarborKey ? "Save a Token Harbor API key to test the connection."
              : "Sends a short test prompt to DeepSeek V4.1 Flash (free)."}</small></span>
          <button type="button" className="view-button" disabled={!settings.aiEnabled || !settings.hasTokenHarborKey} onClick={() => void testConnection()}>
            {testingConnection ? "Testing DeepSeek…" : "Test connection"}
          </button>
        </div>
        <div role="status">{connectionFeedback && <p className="view-feedback">{connectionFeedback}</p>}</div>
        {(["reasoningModel", "fastModel"] as const).map((field) => <Setting key={field} label={field === "reasoningModel" ? "Reasoning model" : "Fast model"}>
          <select value={settings[field]} onChange={(e) => void patch(field, e.target.value as SettingsData[typeof field])}>{aiModels.map((model) => <option key={model}>{model}</option>)}</select>
        </Setting>)}
        {([{ label: "Copilot reasoning effort", field: "copilotEffort" }, { label: "Briefing reasoning effort", field: "briefingEffort" }, { label: "Telemetry reasoning effort", field: "telemetryEffort" }, { label: "Reroute reasoning effort", field: "rerouteEffort" }] as const).map(({ label, field }) => <Setting label={label} key={field}><select value={settings[field]} onChange={(e) => void patch(field, e.target.value as Effort)}>{efforts.map((effort) => <option key={effort}>{effort}</option>)}</select></Setting>)}
        <Setting label="Maximum answer length" description="Output token budget"><Numeric value={settings.maxAnswerLength} min={128} max={8000} onSave={(value) => void patch("maxAnswerLength", value)}/></Setting>
        <Setting label="Fallback to simulation"><input type="checkbox" checked={settings.fallbackToSimulation} onChange={(e) => void patch("fallbackToSimulation", e.target.checked)}/></Setting>
      </section>
      <section className="view-card view-inset">
        <SectionTitle title="Prediction and routing"/>
        <Setting label="Active prediction model"><select value={settings.predictionModel} onChange={(e) => void patch("predictionModel", e.target.value as SettingsData["predictionModel"])}><option value="ensemble">Ensemble</option><option value="lightgbm">LightGBM</option><option value="xgboost">XGBoost</option></select></Setting>
        <Setting label="Late delivery threshold" description="Minutes of delay"><Numeric value={settings.delayThreshold} min={1} max={1440} onSave={(value) => void patch("delayThreshold", value)}/></Setting>
        <Setting label="Delayed probability threshold" description="Probability between 0 and 1"><Numeric value={settings.delayedProbability} min={settings.atRiskProbability} max={1} step={0.01} onSave={(value) => void patch("delayedProbability", value)}/></Setting>
        <Setting label="At-risk probability threshold" description="Probability between 0 and 1"><Numeric value={settings.atRiskProbability} min={0} max={settings.delayedProbability} step={0.01} onSave={(value) => void patch("atRiskProbability", value)}/></Setting>
        <Setting label="Optimization priority"><select value={settings.optimizationPriority} onChange={(e) => void patch("optimizationPriority", e.target.value as SettingsData["optimizationPriority"])}><option value="time">Arrival time</option><option value="cost">Cost</option><option value="risk">Delay risk</option></select></Setting>
      </section>
      <section className="view-card view-inset">
        <SectionTitle title="Simulation"/>
        <Setting label="Clock speed"><select value={settings.speed} onChange={(e) => void patch("speed", Number(e.target.value) as ClockSpeed)}>{speeds.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}</select></Setting>
        <div className="setting-row"><span><strong>Reset simulation</strong><small>Restore the opening freight network and clear simulation history.</small></span>
          <div className="view-actions">{resetArmed ? <><button className="view-button" onClick={() => setResetArmed(false)}>Cancel</button><button className="view-button danger" onClick={() => { setResetArmed(false); void update(resetSimulation, "Simulation reset."); }}>Confirm reset</button></> : <button className="view-button" onClick={() => setResetArmed(true)}><RotateCcw size={15}/> Reset</button>}</div>
        </div>
      </section>
      <section className="view-card view-inset">
        <SectionTitle title="Notifications"/>
        <Setting label="In-app notifications"><input type="checkbox" checked={settings.notificationsEnabled} onChange={(e) => void patch("notificationsEnabled", e.target.checked)}/></Setting>
        <Setting label="Minimum toast severity"><select value={settings.minSeverity} onChange={(e) => void patch("minSeverity", e.target.value as SettingsData["minSeverity"])}>{["low", "medium", "high", "critical"].map((severity) => <option key={severity}>{severity}</option>)}</select></Setting>
      </section>
    </fieldset>}
  </div>;
}

function Numeric({ value, min, max, step = 1, onSave }: { value: number; min: number; max: number; step?: number; onSave: (value: number) => void }) {
  return <input key={value} type="number" min={min} max={max} step={step} defaultValue={value} onKeyDown={(e) => {
    if (e.key === "Enter") e.currentTarget.blur();
  }} onBlur={(e) => {
    const input = e.currentTarget;
    if (input.value === "" || !input.validity.valid) { input.value = String(value); return; }
    if (input.valueAsNumber !== value) onSave(input.valueAsNumber);
  }}/>;
}
