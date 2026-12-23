"use client";

import { useId, useRef } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, X } from "lucide-react";
import { useLogitrack } from "@/client/logitrack";

export function BeginnerHelp({ title, children }: { title: string; children: string }) {
  const { beginnerMode, view } = useLogitrack();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  if (!beginnerMode || view !== "Dashboard") return null;
  return <>
    <button ref={button} type="button" className="beginner-help" title={`Learn about ${title}`} aria-label={`Learn about ${title}`} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <CircleHelp size={16} strokeWidth={2.1} aria-hidden="true"/>
    </button>
    {typeof document !== "undefined" && createPortal(<dialog ref={dialog} className="beginner-dialog" aria-labelledby={id} aria-describedby={`${id}-body`} onClose={() => button.current?.focus()} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="beginner-dialog-content" lang="en">
        <header><span className="beginner-dialog-icon"><CircleHelp size={24} aria-hidden="true"/></span><span>BEGINNER MODE</span><button type="button" className="icon-button" aria-label="Close help" onClick={() => dialog.current?.close()}><X size={20}/></button></header>
        <h2 id={id}>{title}</h2><p id={`${id}-body`}>{children}</p>
        <button type="button" className="beginner-confirm" onClick={() => dialog.current?.close()}>Got it</button>
      </div>
    </dialog>, document.body)}
  </>;
}
