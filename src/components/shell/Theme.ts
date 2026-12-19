"use client";

import { useSyncExternalStore } from "react";

export type ThemeMode = "light" | "dark" | "system";
type ResolvedTheme = Exclude<ThemeMode, "system">;
const themeKey = "logitrack-theme";
const themeEvent = "logitrack-theme-change";
const mediaQuery = "(prefers-color-scheme: dark)";
let inMemoryMode: ThemeMode | undefined;

function getMode(): ThemeMode {
  if (inMemoryMode) return inMemoryMode;
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage may be unavailable in private or embedded sessions.
  }
  return "system";
}

function getResolvedTheme(): ResolvedTheme {
  const mode = getMode();
  return mode === "system" ? (matchMedia(mediaQuery).matches ? "dark" : "light") : mode;
}

function subscribe(onChange: () => void) {
  const media = matchMedia(mediaQuery);
  function apply() {
    document.documentElement.dataset.theme = getResolvedTheme();
    onChange();
  }
  function syncStorage(event: StorageEvent) {
    if (event.key !== themeKey && event.key !== null) return;
    inMemoryMode = undefined;
    apply();
  }
  window.addEventListener(themeEvent, apply);
  window.addEventListener("storage", syncStorage);
  media.addEventListener("change", apply);
  apply();
  return () => {
    window.removeEventListener(themeEvent, apply);
    window.removeEventListener("storage", syncStorage);
    media.removeEventListener("change", apply);
  };
}

function setMode(mode: ThemeMode) {
  inMemoryMode = mode;
  try {
    localStorage.setItem(themeKey, mode);
  } catch {
    // The current session keeps its theme even without persistent storage.
  }
  document.documentElement.dataset.theme = getResolvedTheme();
  window.dispatchEvent(new Event(themeEvent));
}

export function useTheme() {
  const mode = useSyncExternalStore(subscribe, getMode, () => "system" as const);
  const resolvedTheme = useSyncExternalStore(subscribe, getResolvedTheme, () => "light" as const);
  return { mode, setMode, resolvedTheme };
}
