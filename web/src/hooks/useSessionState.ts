import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

// List filters, search and sort survive moving around the app (open a
// profile, come back) but not leaving the site: sessionStorage lives exactly
// as long as the browser tab. "Clear filters" resets them, sign-out wipes them.
const PREFIX = "if.session.";

export function useSessionState<T>(key: string, fallback: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(PREFIX + key);
      if (raw !== null) return JSON.parse(raw) as T;
    } catch {
      // storage blocked: fall through to the default
    }
    return typeof fallback === "function" ? (fallback as () => T)() : fallback;
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // storage blocked: state simply lives as long as the page
    }
  }, [key, value]);
  return [value, setValue];
}

export function clearSessionState() {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // nothing stored
  }
}

// Coming back to a list lands where you left it instead of at the top.
// A null key (e.g. a detail view shown on the same route) just opens at the top.
// The jump back waits for the list (ready) and happens at most once per visit, and never after you scrolled
// yourself: a long list takes about a second to draw, and the jump used to pull you back up mid-scroll
// (Dec 10 2026: "I scroll down on Brands and after a second it drags me to the top").
const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "]);
export function useScrollMemory(key: string | null, ready = true) {
  // The key whose spot was given back (or skipped because you moved first) on this visit.
  const settled = useRef<string | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!key) {
      window.scrollTo(0, 0);
      return;
    }
    settled.current = null;
    moved.current = false;
    const mark = () => { moved.current = true; };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (SCROLL_KEYS.has(e.key) && !(t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)))) mark();
    };
    // Dragging the page's scrollbar lands on the root element.
    const onDown = (e: PointerEvent) => { if (e.target === document.documentElement) mark(); };
    window.addEventListener("wheel", mark, { passive: true });
    window.addEventListener("touchmove", mark, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("wheel", mark);
      window.removeEventListener("touchmove", mark);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      // Left before the old spot came back and without moving: keep that spot, not the top of a half-drawn list.
      if (settled.current !== key && !moved.current) return;
      try {
        sessionStorage.setItem(`${PREFIX}scroll.${key}`, String(window.scrollY));
      } catch {
        // storage blocked
      }
    };
  }, [key]);
  useEffect(() => {
    if (!key || !ready || settled.current === key) return;
    const frame = requestAnimationFrame(() => {
      settled.current = key;
      if (moved.current) return; // you're already scrolling: your spot wins
      let saved = 0;
      try {
        saved = Number(sessionStorage.getItem(`${PREFIX}scroll.${key}`) || 0);
      } catch {
        // nothing stored
      }
      if (saved > 0) window.scrollTo(0, saved);
    });
    return () => cancelAnimationFrame(frame);
  }, [key, ready]);
}
