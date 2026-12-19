"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function SpotlightCard({ className = "", onPointerMove, ...props }: ComponentProps<"div">) {
  return <div {...props} className={`spotlight-card ${className}`} onPointerMove={(event) => {
    if (event.pointerType !== "touch") {
      const { left, top } = event.currentTarget.getBoundingClientRect();
      event.currentTarget.style.setProperty("--mx", `${event.clientX - left}px`);
      event.currentTarget.style.setProperty("--my", `${event.clientY - top}px`);
    }
    onPointerMove?.(event);
  }} />;
}

export function AnimatedNumber({ value, decimals = 0, prefix, suffix }: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}) {
  const [display, setDisplay] = useState(value);
  const previous = useRef(value);
  useEffect(() => {
    let frame: number;
    const start = performance.now();
    const from = previous.current;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (from === value) return;
    function animate(now: number) {
      const progress = reduced ? 1 : Math.min(1, (now - start) / 480);
      previous.current = from + (value - from) * (1 - (1 - progress) ** 4);
      setDisplay(previous.current);
      if (progress < 1) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  const parts = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).formatToParts(display);
  return <span className="animated-number">
    {prefix && <span className="number-affix">{prefix}</span>}
    {parts.map(({ type, value: part }, index) => <span key={index} className={type === "fraction" || type === "decimal" ? "number-affix" : undefined}>{part}</span>)}
    {suffix && <span className="number-affix">{suffix}</span>}
  </span>;
}

const focusable = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Drawer({ title, eyebrow, onClose, children, className = "" }: {
  title?: ReactNode;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const element = panel.current;
    const previous = document.activeElement;
    element?.focus();
    function handleKey(event: KeyboardEvent) {
      if (!element || [...document.querySelectorAll(".shell-drawer")].at(-1) !== element) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      } else if (event.key === "Tab") {
        const controls = [...element.querySelectorAll<HTMLElement>(focusable)].filter((control) => control.getClientRects().length);
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === element)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && (!element.contains(document.activeElement) || document.activeElement === last)) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(<div className="drawer-veil" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={panel} className={`shell-drawer ${className}`} role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} aria-label={title ? undefined : "Details"} tabIndex={-1}>
      <header className="drawer-heading">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          {title && <h2 id={titleId}>{title}</h2>}
        </div>
        <button className="icon-button" aria-label="Close panel" onClick={onClose}><X size={19} /></button>
      </header>
      <div className="drawer-body">{children}</div>
    </section>
  </div>, document.body);
}
