// Which app opens an email on this device (owner, Dec 3 2026 — "on my phone Reply / Write opens Gmail in Chrome or
// Safari and nothing happens; open the Gmail app, Mail or whatever app the phone has, chosen once or every time").
// Gmail's website on a phone ignores its own compose links (it shows the inbox), so phones open a real mail app.
// Pure rules here (+ mailApp.test.ts); the chooser and the launching live in components/MailApp.tsx.
// Owner, Dec 3 2026 (later): "it opens Gmail or Mail but not the conversation, nor a new email". No phone app takes a
// link to one conversation (Gmail dropped it), and Gmail's compose link often lands on the inbox. So phones write
// HERE: a sheet in the CRM that sends from your Gmail, in the same thread, with your signature (components/MailSheet).

export type Platform = "ios" | "android" | "desktop";
export type MailApp = "here" | "web" | "gmail" | "outlook" | "mail" | "spark";
export type MailChoice = MailApp | "ask";

/** iPadOS says "Macintosh" — a touch screen on a Mac UA is an iPad. */
export function platformOf(ua: string, touchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

type AppInfo = { label: string; short: string; on: Platform[]; note: Partial<Record<Platform, string>> };
export const MAIL_APPS: Record<MailApp, AppInfo> = {
  here: { label: "Here in the CRM", short: "the CRM", on: ["ios", "android", "desktop"], note: { ios: "Sends from your Gmail — replies stay in the conversation, with your signature", android: "Sends from your Gmail — replies stay in the conversation, with your signature", desktop: "Sends from your Gmail without leaving the CRM" } },
  gmail: { label: "Gmail app", short: "Gmail", on: ["ios", "android"], note: { ios: "Opens on its inbox — a reply waits in Drafts", android: "Replies wait in the conversation, ready to send" } },
  mail: { label: "Mail", short: "Mail", on: ["ios", "android", "desktop"], note: { ios: "Or whichever mail app is your iPhone's default", android: "Your phone's default mail app — or it asks", desktop: "Your computer's default mail app" } },
  outlook: { label: "Outlook app", short: "Outlook", on: ["ios", "android"], note: { ios: "Microsoft Outlook", android: "Microsoft Outlook" } },
  spark: { label: "Spark", short: "Spark", on: ["ios"], note: { ios: "Spark by Readdle" } },
  web: { label: "Gmail in the browser", short: "Gmail", on: ["ios", "android", "desktop"], note: { desktop: "Opens Gmail in a new tab, in the right mailbox", ios: "Phones often get Gmail's inbox, not a new email", android: "Phones often get Gmail's inbox, not a new email" } },
};
/** The apps offered on this device, best first. */
export const appsFor = (p: Platform): MailApp[] => (p === "desktop" ? ["web", "here", "mail"] : p === "ios" ? ["here", "gmail", "mail", "outlook", "spark", "web"] : ["here", "gmail", "outlook", "mail", "web"]);
/** First run: a computer keeps Gmail in the browser; a phone writes here (the only way that opens the conversation). */
export const defaultChoice = (p: Platform): MailChoice => (p === "desktop" ? "web" : "here");
/** Stored choices carry a version: a phone's app picked before "here" existed opened only the inbox — it moves to here once. */
export const CHOICE_VERSION = 2;
export const labelOf = (app: MailApp, p: Platform) => (app === "mail" && p === "ios" ? "Apple Mail" : app === "mail" ? "Default mail app" : MAIL_APPS[app].label);

/** Stored per device (localStorage): a phone and a laptop want different apps. Anything odd = the default. */
export function readChoice(raw: string | null, p: Platform): MailChoice {
  try {
    const stored = raw ? (JSON.parse(raw) as { app?: unknown; v?: unknown }) : null;
    const v = stored?.app;
    if (p !== "desktop" && stored && stored.v !== CHOICE_VERSION && v !== "here" && v !== "ask") return "here";
    if (v === "ask") return "ask";
    if (typeof v === "string" && v in MAIL_APPS && MAIL_APPS[v as MailApp].on.includes(p)) return v as MailApp;
  } catch { /* default */ }
  return defaultChoice(p);
}

/** name = who it is for, in the CRM's words ("Emma Christon"); links never carry it. */
export type Compose = { to: string; cc?: string; subject?: string; body?: string; mailbox?: string; name?: string };
const MAX_BODY = 1800; // longer links are cut by some apps and browsers
const ADDR = /^[^\s<>"#?&,;:/\\]+@[^\s<>"#?&,;:/\\]+$/;
/** Addresses for the "to" part of a link: plain ones stay readable, anything odd is encoded, never dropped. */
const addrs = (s: string) => s.split(/[,;]\s*/).map((a) => a.trim()).filter(Boolean).map((a) => (ADDR.test(a) ? a : encodeURIComponent(a))).join(",");
const query = (pairs: [string, string | undefined][]) => pairs.filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join("&");
const PKG: Partial<Record<MailApp, string>> = { gmail: "com.google.android.gm", outlook: "com.microsoft.office.outlook" };

/** A new email in that app, addressed and filled. */
export function composeHref(app: MailApp, p: Platform, c: Compose): string {
  const body = (c.body || "").slice(0, MAX_BODY);
  const to = addrs(c.to);
  if (app === "web") {
    const q = new URLSearchParams({ view: "cm", fs: "1", to: c.to });
    if (c.cc) q.set("cc", c.cc);
    if (c.subject) q.set("su", c.subject);
    if (body) q.set("body", body);
    if (c.mailbox) q.set("authuser", c.mailbox);
    return `https://mail.google.com/mail/?${q}`;
  }
  const mailto = `mailto:${to}${(() => { const q = query([["cc", c.cc], ["subject", c.subject], ["body", body]]); return q ? `?${q}` : ""; })()}`;
  if (p === "android" && PKG[app]) {
    // Chrome hands a mailto to exactly that app (its mailto screen is open to links); not installed = Play Store.
    return `intent:${mailto.slice(7)}#Intent;scheme=mailto;package=${PKG[app]};end`;
  }
  if (p === "ios" && app === "gmail") return `googlegmail:///co?${query([["to", c.to], ["cc", c.cc], ["subject", c.subject], ["body", body]])}`;
  if (p === "ios" && app === "outlook") return `ms-outlook://compose?${query([["to", c.to], ["cc", c.cc], ["subject", c.subject], ["body", body]])}`;
  if (p === "ios" && app === "spark") return `readdle-spark://compose?${query([["recipient", c.to], ["subject", c.subject], ["body", body]])}`;
  return mailto;
}

/** Gmail's web link to one conversation in one mailbox. */
export const threadWebUrl = (mailbox: string, threadId: string) => `https://mail.google.com/mail/?authuser=${encodeURIComponent(mailbox)}#all/${threadId}`;

/**
 * How Reply works in that app. "draft" = the CRM writes the reply draft inside the Gmail conversation (threaded, your
 * template, the quote, your signature) and the app opens — the draft is in that conversation / Drafts. "compose" =
 * an app the CRM can't open without a new email: a "Re:" email to them. "web" = Gmail in a tab, at the draft.
 */
export function replyMode(app: MailApp, p: Platform): "here" | "web" | "draft" | "compose" {
  if (app === "here") return "here";
  if (app === "web") return "web";
  if (app === "gmail") return p === "desktop" ? "web" : "draft";
  if (p === "ios") return "draft";
  return "compose";
}
/** Opens the app itself (to its inbox / the conversation) after a reply draft was made. "" = it can't be opened alone. */
export function openHref(app: MailApp, p: Platform, mailbox: string, threadId: string): string {
  if (app === "here") return "";
  if (app === "web" || (app === "gmail" && p !== "ios")) return threadWebUrl(mailbox, threadId); // Android: Gmail opens its own links
  if (p !== "ios") return "";
  return app === "gmail" ? "googlegmail://" : app === "outlook" ? "ms-outlook://" : app === "spark" ? "readdle-spark://" : "message://";
}
/** "Re: …" exactly once. */
export const reSubject = (s: string) => { const t = (s || "").trim(); return !t ? "" : /^re:/i.test(t) ? t : `Re: ${t}`; };
/** A link that leaves the browser for an app (so the CRM watches whether the app really opened). */
export const isAppLink = (href: string) => !/^https?:/i.test(href);
