"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight, CircleCheck, Radio, Sparkles, Square } from "lucide-react";
import { Drawer } from "@/components/shell";
import { useLogitrack } from "@/client/logitrack";
import type { CopilotEvent, CopilotFocus, CopilotStatus } from "@/shared/contracts";
import { errorMessage } from "./Common";
import { Markdown } from "./Markdown";

type Message = { role: "user" | "assistant"; content: string; tools: Tool[] };
type Tool = { name: string; input: unknown; result?: unknown };

const CHAT_LIMIT = 8000;
const HISTORY_LIMIT = 40;

const suggestions = [
  { label: "Critical exposure", question: "What cargo value is exposed to critical delays and which incidents need attention?" },
  { label: "Best reroute", question: "What is the best reroute to prioritize? Compare ETA, time recovered, fee, and late risk against holding course." },
  { label: "Ops update", question: "Draft an operations update for leadership on current delays, unresolved incidents, and the latest routing decision." },
];

function ToolEvents({ tools }: { tools: Tool[] }) {
  return tools.map(({ name, input, result }, index) => <details className="copilot-tool" key={`${name}-${index}`}>
    <summary>{result === undefined ? <Radio size={14}/> : <CircleCheck size={14}/>}<span>{name.replaceAll("_", " ")}</span><ChevronRight size={14}/></summary>
    <pre>{JSON.stringify({ input, result }, null, 2)}</pre>
  </details>);
}

export function Copilot({ focus, status }: { focus?: CopilotFocus; status?: CopilotStatus }) {
  const { copilotOpen, setCopilotOpen, refresh, view, setView } = useLogitrack();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const scrollEnd = useRef<HTMLDivElement>(null);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => { if (copilotOpen) scrollEnd.current?.scrollIntoView({ block: "end" }); }, [messages, copilotOpen]);

  async function send(content: string) {
    if (!content.trim() || pending || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending(true); setDraft(""); setFeedback("");
    const history: Message[] = [...messages.filter(({ content: previous }) => previous), { role: "user", content: content.trim(), tools: [] }];
    setMessages([...history, { role: "assistant", content: "", tools: [] }]);
    const tools: Tool[] = [];
    let answer = "";
    let modified = false;
    const consume = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as CopilotEvent;
      if (event.type === "text") answer += event.text;
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "tool") tools.push({ name: event.name, input: event.input });
      if (event.type === "tool-result") {
        const tool = tools.findLast((item) => item.name === event.name && item.result === undefined);
        if (tool) tool.result = event.result;
        else tools.push({ name: event.name, input: {}, result: event.result });
        if (event.name === "apply_reroute" || event.name === "update_settings") modified = true;
      }
      setMessages([...history, { role: "assistant", content: answer, tools: tools.map((item) => ({ ...item })) }]);
    };
    try {
      const response = await fetch("/api/ai/copilot", {
        signal: controller.signal,
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: { view, focus },
          messages: history.slice(-HISTORY_LIMIT).map(({ role, content: value }) => ({ role, content: value.slice(0, CHAT_LIMIT) })),
        }),
      });
      if (!response.ok || !response.body) {
        const detail = await response.json().catch(() => null);
        throw new Error(typeof detail?.error === "string" ? detail.error : `Copilot request failed (${response.status})`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let remainder = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const lines = (remainder + decoder.decode(value, { stream: true })).split("\n");
          remainder = lines.pop() ?? "";
          lines.forEach(consume);
        }
        consume(remainder + decoder.decode());
      } finally {
        await reader.cancel().catch(() => {});
      }
    } catch (error) { if (!controller.signal.aborted) setFeedback(errorMessage(error)); }
    finally {
      activeRequest.current = null;
      if (modified) {
        try { await refresh(); }
        catch (error) { setFeedback(errorMessage(error)); }
      }
      setPending(false);
    }
  }

  if (!copilotOpen) return null;
  const assistantStatus = status?.mode === "token-harbor" ? "DeepSeek V4.1 Flash · Token Harbor"
    : status?.mode === "claude" ? `Claude · ${status.model}`
    : status?.mode === "simulation" ? "Simulation mode" : "Checking AI availability…";
  const setupMessage = status?.mode === "simulation" && status.reason === "ai-disabled"
    ? "AI is turned off. Enable AI in Settings to use DeepSeek."
    : status?.mode === "simulation" || status?.mode === "claude"
      ? "Save a Token Harbor API key to use DeepSeek V4.1 Flash in Copilot."
      : null;
  return <Drawer title="Copilot" eyebrow={assistantStatus} className="copilot-drawer" onClose={() => setCopilotOpen(false)}>
    <div className="copilot-view">
      {setupMessage && <div className="view-feedback copilot-setup">
        <p>{setupMessage}</p>
        <button type="button" className="view-button" onClick={() => { setCopilotOpen(false); setView("Settings"); }}>Open Settings</button>
      </div>}
      <div className="copilot-thread" aria-live="polite">
        {!messages.length ? <div className="copilot-welcome">
          <div className="prediction-icon"><Sparkles size={25}/></div>
          <h3>How can I help?</h3>
        </div> : messages.map((message, index) => <div className="copilot-message" data-role={message.role} key={index}>
          {message.role === "assistant" && <div className="view-eyebrow"><Sparkles size={13}/> COPILOT</div>}
          <ToolEvents tools={message.tools}/>
          {message.role === "user" ? <p>{message.content}</p> : <Markdown text={message.content}/>}
          {message.role === "assistant" && !message.content && !message.tools.length && pending && <p className="view-muted">Thinking…</p>}
        </div>)}
        {feedback && <p className="view-feedback" role="alert">{feedback}</p>}
        <div ref={scrollEnd}/>
      </div>
      <div className="view-actions" role="group" aria-label="Quick prompts">{suggestions.map(({ label, question }) =>
        <button type="button" key={label} className="view-button" disabled={pending} onClick={() => void send(question)}>{label}</button>)}
      </div>
      <form className="copilot-composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
        <textarea maxLength={CHAT_LIMIT} aria-label="Message Copilot" placeholder="Send a message…" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(draft); }
        }}/>
        {pending
          ? <button type="button" aria-label="Stop response" className="view-button" onClick={() => activeRequest.current?.abort()}><Square size={16}/></button>
          : <button type="submit" aria-label="Send message" className="view-button primary" disabled={!draft.trim()}><ArrowUp size={19}/></button>}
      </form>
    </div>
  </Drawer>;
}
