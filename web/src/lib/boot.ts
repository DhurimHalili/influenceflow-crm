// The boot screen (owner, Dec 7 2026: "on the phone, going back to the CRM shows the login page for a moment, then
// the CRM — make it perfect on any device; if it needs time, a loading screen").
//
// The screen itself is plain HTML + CSS in index.html (#boot), so it paints before a single script has loaded.
// React never draws a second loader on top of it: every wait while the app opens (saved sign-in, access check,
// the first page's code) renders <BootScreen/>, which only HOLDS #boot. When nothing holds it any more, it fades
// out (≈180 ms) and is removed — one calm screen from tap to workspace, never a login form or a blank page between.

const THEME_KEY = "if.theme";
const THEMES = new Set(["agency", "light", "dark", "honey", "ocean", "sauce"]);

let holds = 0;
let done = false;
let check = 0;

const el = () => (typeof document === "undefined" ? null : document.getElementById("boot"));

/** Still showing the boot screen (nothing on screen has replaced it yet). */
export const booting = () => !done && !!el();

/** A wait while the app opens: keeps the boot screen up. Returns the release. */
export function holdBoot(): () => void {
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    settle();
  };
}

/** Fade the boot screen out once nothing holds it — checked a frame later, so one wait handing over to the next
 *  (sign-in → access → first page) never shows a gap. */
export function settle() {
  if (done) return;
  cancelAnimationFrame(check);
  check = requestAnimationFrame(() => requestAnimationFrame(() => {
    if (holds > 0 || done) return;
    const boot = el();
    done = true;
    if (!boot) return;
    boot.classList.add("boot-out");
    boot.setAttribute("aria-hidden", "true");
    window.setTimeout(() => boot.remove(), 260);
  }));
}

/** The theme you last used on this device, so the boot screen (and the first frame) is never the wrong colour. */
export function rememberTheme(theme: string) {
  if (!THEMES.has(theme)) return;
  try { if (localStorage.getItem(THEME_KEY) !== theme) localStorage.setItem(THEME_KEY, theme); } catch { /* storage off */ }
}
