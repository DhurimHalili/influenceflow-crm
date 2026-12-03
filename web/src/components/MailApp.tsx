import { Check, Globe, Inbox, Mail, MailOpen, Send, Smartphone, Zap } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useToast } from "../contexts/ToastContext";
import { appsFor, composeHref, isAppLink, labelOf, MAIL_APPS, platformOf, readChoice, type Compose, type MailApp, type MailChoice, type Platform } from "../lib/mailApp";
import { Modal } from "./ui";

// The mail app this device opens (rules in lib/mailApp.ts). One chooser for the whole app: "Always on this device"
// is stored per device (localStorage), "Just this once" isn't. Every Write / Reply / Open-in-Gmail goes through here.

const KEY = "if.mailapp";
const ICON = { gmail: Mail, mail: Send, outlook: Inbox, spark: Zap, web: Globe } as const;
const DEVICE: Record<Platform, string> = { ios: "this iPhone or iPad", android: "this phone", desktop: "this computer" };

type Ask = { title: string; why?: string; onPick: (app: MailApp) => void };
type MailCtx = {
  platform: Platform;
  /** What this device does now ("ask" = the chooser opens every time). */
  choice: MailChoice;
  setChoice: (c: MailChoice) => void;
  /** The app's name in a button ("Open in Gmail", "Apple Mail"). */
  nameOf: (app: MailApp) => string;
  /** Runs `then` with the device's app, asking first when it's set to ask. Call from a click (opening an app needs one). */
  withApp: (then: (app: MailApp) => void, title?: string, why?: string) => void;
  /** A new email in the device's app. On a phone the address is copied first (Gmail may open on its inbox). */
  compose: (c: Compose, title?: string) => void;
  /** The app's name for "Open in …" buttons ("Gmail", "Apple Mail", "your mail app"). */
  outsideName: string;
  /** Leave for that link: an app link in this tab (the page stays), a web link in a new tab. `quiet` = no "didn't open" hint. */
  launch: (href: string, app: MailApp, quiet?: boolean) => boolean;
  /** On a phone: puts their address on the clipboard (call it in the tap itself — a phone only allows that there), so
   *  one paste in the app's search finds the conversation. false = a computer, or the phone refused. */
  copyFor: (address: string, app: MailApp) => boolean;
  /** The chooser, to change the app (from Settings or the email menu). */
  pick: () => void;
};
const Ctx = createContext<MailCtx | null>(null);

export function MailAppProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const platform = useMemo(() => (typeof navigator === "undefined" ? "desktop" : platformOf(navigator.userAgent, navigator.maxTouchPoints || 0)), []);
  const read = useCallback(() => { try { return readChoice(localStorage.getItem(KEY), platform); } catch { return readChoice(null, platform); } }, [platform]);
  const [choice, setState] = useState<MailChoice>(read);
  // Another tab changed it: follow.
  useEffect(() => { const on = (e: StorageEvent) => { if (e.key === KEY) setState(read()); }; window.addEventListener("storage", on); return () => window.removeEventListener("storage", on); }, [read]);
  const setChoice = useCallback((c: MailChoice) => { try { localStorage.setItem(KEY, JSON.stringify({ app: c, at: new Date().toISOString() })); } catch { /* this tab only */ } setState(c); }, []);
  const [ask, setAsk] = useState<Ask | null>(null);
  // The chooser belongs to the screen it was opened on: going elsewhere (Back, a link) closes it.
  const { pathname } = useLocation();
  useEffect(() => { setAsk(null); }, [pathname]);
  const nameOf = useCallback((app: MailApp) => labelOf(app, platform), [platform]);
  // The last thing you asked to open: "Pick another app" after a failed launch runs it again with the new app.
  const lastRef = useRef<((app: MailApp) => void) | null>(null);

  const launch = useCallback((href: string, app: MailApp, quiet = false) => {
    if (!isAppLink(href)) return !!window.open(href, "_blank", "noopener");
    // An app link opens the app and leaves this page as it is. If the page never lost sight or focus, the app isn't there.
    let left = false;
    const away = () => { left = true; };
    const vis = () => { if (document.visibilityState === "hidden") left = true; };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("pagehide", away);
    window.addEventListener("blur", away);
    window.location.href = href;
    window.setTimeout(() => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("pagehide", away);
      window.removeEventListener("blur", away);
      if (!left && !quiet && document.visibilityState === "visible") {
        toast(`${labelOf(app, platform)} didn't open — is it installed on ${DEVICE[platform]}?`, "info", { label: "Pick another app", run: () => setAsk({ title: "Open emails with…", why: `${labelOf(app, platform)} didn't open.`, onPick: (next) => lastRef.current?.(next) }) });
      }
    }, 2500);
    return true;
  }, [platform, toast]);

  const withApp = useCallback((then: (app: MailApp) => void, title = "Open emails with…", why?: string) => {
    lastRef.current = then;
    const now = read();
    if (now === "ask") setAsk({ title, why, onPick: then });
    else then(now);
  }, [read]);
  const copyFor = useCallback((address: string, app: MailApp) => {
    const a = address.trim();
    if (platform === "desktop" || app === "web" || !a || typeof navigator === "undefined" || !navigator.clipboard?.writeText) return false;
    navigator.clipboard.writeText(a).catch(() => undefined);
    return true;
  }, [platform]);
  const compose = useCallback((c: Compose, title = "Write with…") => withApp((app) => {
    // A phone app may open on its inbox (Gmail ignores its compose link from a cold start): the address is ready to paste.
    const copied = copyFor(c.to.split(/[,;]/)[0] || "", app);
    launch(composeHref(app, platform, c), app);
    if (copied) toast(`${labelOf(app, platform)} is opening — ${c.name || c.to}'s address is copied. If it shows the inbox, tap Compose and paste it.`, "info");
  }, title), [withApp, launch, platform, copyFor, toast]);
  const pick = useCallback(() => setAsk({ title: "Open emails with…", onPick: () => undefined }), []);
  const outsideName = choice === "ask" ? "your mail app" : labelOf(choice, platform).replace(/ in the browser$/, "");
  const value = useMemo<MailCtx>(() => ({ platform, choice, setChoice, nameOf, withApp, compose, launch, copyFor, pick, outsideName }), [platform, choice, setChoice, nameOf, withApp, compose, launch, copyFor, pick, outsideName]);

  return <Ctx.Provider value={value}>
    {children}
    {ask && <Chooser ask={ask} platform={platform} choice={choice} onClose={() => setAsk(null)} onPick={(app, always) => { if (always) setChoice(app); setAsk(null); ask.onPick(app); }} />}
  </Ctx.Provider>;
}

export const useMailApp = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMailApp must be used inside MailAppProvider");
  return v;
};

function Chooser({ ask, platform, choice, onClose, onPick }: { ask: Ask; platform: Platform; choice: MailChoice; onClose: () => void; onPick: (app: MailApp, always: boolean) => void }) {
  // Remember is on by default: most people want the same app every time. Off = just this once.
  const [always, setAlways] = useState(true);
  const apps = appsFor(platform);
  return <Modal open onClose={onClose} title={ask.title} description={ask.why ? `${ask.why} Pick the app to use instead.` : `Pick the app that opens on ${DEVICE[platform]}.`}>
    <div className="mail-pick">
      <ul className="mail-apps" role="list">
        {apps.map((app) => {
          const Icon = ICON[app];
          const current = choice === app;
          return <li key={app}><button type="button" className={`mail-app${current ? " on" : ""}${app === "web" && platform !== "desktop" ? " weak" : ""}`} onClick={() => onPick(app, always)}>
            <span className={`mail-app-ico a-${app}`} aria-hidden="true"><Icon size={18} /></span>
            <span className="mail-app-text"><b>{labelOf(app, platform)}</b><small>{MAIL_APPS[app].note[platform]}</small></span>
            {current && <span className="mail-app-now"><Check size={13} aria-hidden="true" /> Now</span>}
          </button></li>;
        })}
      </ul>
      <label className="mail-always">
        <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} />
        <span><b>Always use it on {DEVICE[platform]}</b><small>{always ? "Change it any time in the email menu or Settings → Gmail." : "Just this once — you'll be asked again next time."}</small></span>
      </label>
    </div>
  </Modal>;
}

/** Settings → Gmail: which app opens emails on this device. */
export function MailAppSetting() {
  const mail = useMailApp();
  const apps = appsFor(mail.platform);
  const options: MailChoice[] = [...apps, "ask"];
  return <div className="mail-setting" role="radiogroup" aria-label="Open emails with">
    <div className="mail-setting-head"><span aria-hidden="true">{mail.platform === "desktop" ? <MailOpen size={16} /> : <Smartphone size={16} />}</span><div><b>Open emails with</b><small>On {DEVICE[mail.platform]} only — your phone and your computer each keep their own. Write, Reply and Open in Gmail use it.</small></div></div>
    <div className="mail-setting-opts">
      {options.map((o) => <button key={o} type="button" role="radio" aria-checked={mail.choice === o} className={`mail-opt${mail.choice === o ? " on" : ""}`} onClick={() => mail.setChoice(o)}>
        {mail.choice === o && <Check size={13} aria-hidden="true" />}{o === "ask" ? "Ask every time" : labelOf(o, mail.platform)}
      </button>)}
    </div>
  </div>;
}
