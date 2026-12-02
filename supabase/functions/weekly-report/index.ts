import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import { safeZone, tzParts, weekStart, weeklyReport, type WeeklyReport } from "../../../web/src/lib/weekly.ts";
import { renderWeeklyEmail, type BackupNote } from "../../../web/src/lib/weeklyEmail.ts";
import { rulesFrom } from "../../../web/src/lib/followupEngine.ts";
import { statsData } from "../../../web/src/lib/ghosts.ts";
import { Buffer } from "node:buffer";
// Compiled from web/src/lib/backupBook.ts by `npm run build`: the whole CRM as one workbook (the app's "Work in Excel" file).
import { backupFiles } from "../_shared/generated/backupBook.js";

// The weekly report email (the numbers and the design live in
// web/src/lib/weekly.ts + weeklyEmail.ts, shared with the app's preview, so
// the email always matches the dashboard).
//
// Actions (POST JSON):
//   cron      — hourly, server only (x-cron-secret): every approved member whose
//               report is due in THEIR time zone (Monday 08:00 → last week, or
//               Sunday 18:00 → this week) gets it once; catch-up until the next day.
//               Each member is sent by its own call (`cron_one`, same secret), so
//               each gets the full CPU budget for their workbook.
//   send_now  — the signed-in member: their report emailed right away (3 an hour).
//   status    — is the mailer set up, and the last reports sent.
// Sent through SMTP (Gmail, port 465) from SMTP_USER with the SMTP_PASSWORD
// secret (a Google app password) — never through the outreach mailboxes.
// Nothing about the report's content is stored or logged.

const APP_URL = (Deno.env.get("APP_URL") || "https://dhurimhalili.github.io/influenceflow-crm").replace(/\/$/, "");
const ALLOWED_ORIGINS = new Set([new URL(APP_URL).origin, "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173"]);
const SMTP_USER = Deno.env.get("SMTP_USER") || "dhurimhalili2005@gmail.com";
const SMTP_HOST = Deno.env.get("SMTP_HOST") || "smtp.gmail.com";
const SMTP_PASSWORD = (Deno.env.get("SMTP_PASSWORD") || "").replace(/\s+/g, "");
const FROM_NAME = Deno.env.get("SMTP_FROM_NAME") || "InfluenceFlow";
const CHANNELS = new Set(["email", "whatsapp", "dm", "tiktok", "call", "linkedin", "other"]);

type Row = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

async function all(admin: SupabaseClient, table: string, userId: string, opts: { order?: string; max?: number; columns?: string } = {}) {
  const rows: Row[] = [];
  const max = opts.max ?? 20000;
  for (let from = 0; from < max; from += 1000) {
    let q = admin.from(table).select(opts.columns || "*").eq("user_id", userId);
    q = opts.order ? q.order(opts.order, { ascending: false }).order("id") : q.order("id");
    const { data, error } = await q.range(from, Math.min(from + 1000, max) - 1);
    if (error) throw new Error(`load ${table}`);
    rows.push(...((data || []) as unknown as Row[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

// The same light clean-up the app does when it loads a workspace.
const record = (r: Row) => ({ ...r, name: text(r.name), pipeline_status: text(r.pipeline_status) || "new", contact_channel: CHANNELS.has(text(r.contact_channel)) ? text(r.contact_channel) : "email", email_followups: r.email_followups !== false, socials: Array.isArray(r.socials) ? r.socials : [], team: Array.isArray(r.team) ? r.team : [] });
// Only the columns the app itself loads (EVENT_COLS in the app) — never the server's bookkeeping.
const EVENT_COLS = "id, gmail_id, thread_id, direction, entity_type, entity_id, counterpart, subject, snippet, at, created_at, mailbox, message_key, scheduled, reply_kind, in_reply_to, gone, gone_at, bounced_at, intent, intent_to, intent_until";
const event = (r: Row) => ({ id: text(r.id), gmail_id: text(r.gmail_id), thread_id: text(r.thread_id), direction: r.direction === "in" ? "in" : "out", entity_type: r.entity_type === "brand" ? "brand" : "creator", entity_id: text(r.entity_id), counterpart: text(r.counterpart), subject: text(r.subject), snippet: text(r.snippet), at: text(r.at), mailbox: text(r.mailbox).toLowerCase(), scheduled: r.scheduled === true, reply_kind: ["no", "maybe_no", "team", "auto", "managed_no", "reaction"].includes(text(r.reply_kind)) ? text(r.reply_kind) : "", message_key: text(r.message_key), in_reply_to: text(r.in_reply_to), gone: r.gone === "trash" || r.gone === "deleted" ? r.gone : "", gone_at: typeof r.gone_at === "string" ? r.gone_at : null, ...(typeof r.created_at === "string" && r.created_at ? { created_at: r.created_at } : {}), ...(["interested", "redirect", "away", "no_brand", "no_person"].includes(text(r.intent)) ? { intent: text(r.intent), intent_to: text(r.intent_to).toLowerCase(), intent_until: typeof r.intent_until === "string" ? r.intent_until.slice(0, 10) : null } : {}) });
const followup = (r: Row) => ({ id: text(r.id), user_id: text(r.user_id), creator_id: typeof r.creator_id === "string" ? r.creator_id : null, brand_id: typeof r.brand_id === "string" ? r.brand_id : null, contact_id: typeof r.contact_id === "string" ? r.contact_id : null, kind: r.kind === "reply" ? "reply" : "followup", channel: text(r.channel), note: "", at: text(r.at) });

type Prefs = { weekly_report?: string; weekly_backup?: boolean; timezone?: string; daily_email_goal?: number; followup_rules?: Record<string, unknown>; brand_followup_rules?: Record<string, unknown> };

async function reportFor(admin: SupabaseClient, userId: string, which: "last" | "this", now = new Date()) {
  const [{ data: profile }, creators, brands, contacts, campaigns, activities, followups, events] = await Promise.all([
    admin.from("profiles").select("display_name, preferences, rating_weights").eq("id", userId).maybeSingle(),
    all(admin, "creators", userId), all(admin, "brands", userId), all(admin, "brand_contacts", userId), all(admin, "campaigns", userId),
    all(admin, "activities", userId, { order: "at", max: 3000, columns: "id, text, at, entity_type, entity_id" }),
    all(admin, "followups", userId, { order: "at", max: 5000 }),
    all(admin, "email_events", userId, { order: "at", max: 6000, columns: EVENT_COLS }),
  ]);
  const prefs = ((profile?.preferences || {}) as Prefs);
  const goal = Number(prefs.daily_email_goal) >= 5 && Number(prefs.daily_email_goal) <= 500 ? Math.round(Number(prefs.daily_email_goal)) : 50;
  const mailEvents = events.filter((e) => !e.bounced_at).map(event);
  const followupRows = followups.map(followup);
  const activityRows = activities.map((a) => ({ ...a, text: text(a.text) }));
  const ruleSet = rulesFrom(prefs.followup_rules);
  // People you deleted for good leave a ghost (lib/ghosts.ts): the report's history numbers keep them, exactly like
  // the app. A missing table / failed read just means none — never a failed report. Small (one row per delete).
  const { data: ghostRows } = await admin.from("record_ghosts").select("id, user_id, kind, deleted_at, record, activities, followups, campaigns").eq("user_id", userId).limit(5000);
  const hist = statsData({
    creators: creators.map(record) as never[], brands: brands.map(record) as never[], campaigns: campaigns as never[],
    activities: activityRows as never[], followups: followupRows as never[], ghosts: (ghostRows || []) as never[],
  });

  const report = weeklyReport({
    // Every record, archived too — the same as the dashboard: an email that went out counts even if you
    // archived that person later (archived records are never chased; the engine skips them by itself) — plus
    // the ghosts of deleted ones.
    creators: hist.creators,
    brands: hist.brands,
    contacts: contacts.map(record) as never[],
    campaigns: hist.campaigns,
    activities: hist.activities,
    followups: hist.followups,
    events: mailEvents as never[],
    goal,
    rules: ruleSet,
    brandRules: prefs.brand_followup_rules && typeof prefs.brand_followup_rules === "object" ? rulesFrom(prefs.brand_followup_rules) : ruleSet,
    name: text(profile?.display_name), timeZone: safeZone(prefs.timezone), which, now, appUrl: APP_URL,
  });
  // The weekly backup (default on): the whole CRM as one workbook (archived records too), built in memory only
  // when the email goes out — never stored or logged. Reuses the rows the report already read; the only extra
  // reads are three tiny ones (deal ↔ influencer links, Autopilot's last few days, the mailbox addresses).
  const backup = prefs.weekly_backup === false ? null : async () => {
    const stamp = dateOf(Date.now() - 12 * 3600000, report.timeZone); // today, in their time zone
    const since = dateOf(Date.now() - 4 * 86400000 - 12 * 3600000, report.timeZone);
    const [links, queue, boxes] = await Promise.all([
      admin.from("campaign_creators").select("campaign_id, creator_id").eq("user_id", userId).limit(5000),
      admin.from("autosend_queue").select("id, creator_id, mailbox, thread_id, send_at, status, gmail_id, sent_at, round").eq("user_id", userId).gte("day", since).limit(1000),
      admin.from("gmail_tokens").select("email").eq("user_id", userId).limit(20),
    ]);
    if (links.error || queue.error || boxes.error) throw new Error("load backup");
    const files = await backupFiles({
      creators, brands, contacts, campaigns, campaignCreators: (links.data || []) as never[],
      events: mailEvents as never[], followups: followupRows as never[], activities: activityRows as never[],
      autopilot: (queue.data || []).map((q) => ({ ...q, mailbox: text(q.mailbox).toLowerCase(), thread_id: text(q.thread_id), gmail_id: text(q.gmail_id) })) as never[],
      goal, rules: ruleSet as never, mailboxes: (boxes.data || []).map((b) => text(b.email).toLowerCase()).filter(Boolean),
      weights: (profile?.rating_weights || null) as never, timeZone: report.timeZone, stamp,
    });
    // Gmail takes up to 25 MB per email: leave room for the report itself.
    return files.reduce((n, f) => n + f.content.length, 0) > 18 * 1024 * 1024 ? null : files;
  };
  return Object.assign(report, { backup });
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
async function send(to: string, report: WeeklyReport & { backup?: (() => Promise<Awaited<ReturnType<typeof backupFiles>> | null>) | null }) {
  if (!SMTP_PASSWORD) throw new Error("not_configured");
  transport ||= nodemailer.createTransport({ host: SMTP_HOST, port: 465, secure: true, auth: { user: SMTP_USER, pass: SMTP_PASSWORD } });
  // A backup that can't be built never blocks the report: it goes out without files.
  const files = report.backup ? await report.backup().catch(() => null) : null;
  const note: BackupNote | null = files ? { files: files.map((f) => ({ name: f.filename, summary: f.summary, bytes: f.content.length })) } : null;
  const mail = renderWeeklyEmail(report, { backup: note });
  await transport.sendMail({
    from: { name: FROM_NAME, address: SMTP_USER }, to, subject: mail.subject, html: mail.html, text: mail.text, headers: { "X-Entity-Ref-ID": `weekly-${report.startMs}` },
    attachments: (files || []).map((f) => ({ filename: f.filename, content: Buffer.from(f.content), contentType: f.contentType })),
  });
}

const dateOf = (ms: number, tz: string) => { const p = tzParts(ms + 12 * 3600000, tz); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`; };
const why = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  if (m === "not_configured") return "not_configured";
  if (/535|auth|Username and Password/i.test(m)) return "smtp_auth";
  if (/load /.test(m)) return "load";
  return "send";
};

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") || "";
  const cors = { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : new URL(APP_URL).origin, "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  if (input.action === "cron") {
    const given = req.headers.get("x-cron-secret") || "";
    const { data: ok } = given.length >= 32 ? await admin.rpc("gmail_cron_secret_ok", { p_secret: given }) : { data: false };
    if (ok !== true) return json({ error: "Unauthorized" }, 401);
    // Health check (server only): the numbers for one member, no names, nothing sent.
    // Mailer check (server only): logs in to SMTP, sends nothing.
    if (input.verify_smtp === true) {
      if (!SMTP_PASSWORD) return json({ smtp: "not_configured" });
      try { transport ||= nodemailer.createTransport({ host: SMTP_HOST, port: 465, secure: true, auth: { user: SMTP_USER, pass: SMTP_PASSWORD } }); await transport.verify(); return json({ smtp: "ok" }); } catch (e) { return json({ smtp: why(e) }); }
    }
    if (typeof input.dry_run === "string" && /^[0-9a-f-]{36}$/i.test(input.dry_run)) {
      const r = await reportFor(admin, input.dry_run, input.which === "this" ? "this" : "last");
      return json({ configured: !!SMTP_PASSWORD, range: r.range, tz: r.timeZone, sent: r.sent, goal: r.goalTotal, days: r.days.map((d) => [d.label, d.sent, d.status]), emails: r.emails, repliers: r.repliers, wins: r.wins, negotiations: r.negotiations, next: r.next, verdict: r.verdict.tone });
    }
    if (!SMTP_PASSWORD) return json({ sent: 0, skipped: "not_configured" });
    // One member per call (a worker below): building the whole-CRM workbook takes real CPU, and a function call
    // only gets 2 s of it — every member gets their own budget, so one big workspace never stops the others.
    const now = new Date();
    const { data: members } = await admin.from("profiles").select("id, preferences").eq("access", "approved").limit(500);
    const due: { user: string; which: "last" | "this"; ref: number; week: string }[] = [];
    for (const m of members || []) {
      const prefs = (m.preferences || {}) as Prefs;
      // Sunday 18:00 (this week) unless you picked Monday or Off.
      const mode = prefs.weekly_report === "off" ? "off" : prefs.weekly_report === "monday" ? "monday" : "sunday";
      if (mode === "off") continue;
      const tz = safeZone(prefs.timezone);
      const p = tzParts(now.getTime(), tz);
      // Due from the chosen hour, with a day of catch-up if a run was missed.
      const isDue = mode === "monday" ? (p.wd === 1 && p.h >= 8) || (p.wd === 2 && p.h < 8) : (p.wd === 0 && p.h >= 18) || (p.wd === 1 && p.h < 6);
      if (!isDue) continue;
      const which = mode === "monday" ? "last" : "this";
      // Sunday's catch-up on Monday morning still reports the week that just ended.
      const ref = mode === "sunday" && p.wd === 1 ? now.getTime() - 12 * 3600000 : now.getTime();
      due.push({ user: m.id, which, ref, week: dateOf(weekStart(ref, tz, which === "last" ? -1 : 0), tz) });
    }
    if (!due.length) return json({ sent: 0, failed: 0 });
    const { data: done } = await admin.from("weekly_reports").select("user_id, week_start").in("user_id", due.map((d) => d.user)).eq("kind", "auto").eq("status", "sent").in("week_start", [...new Set(due.map((d) => d.week))]);
    const doneSet = new Set((done || []).map((d) => `${d.user_id}|${d.week_start}`));
    const todo = due.filter((d) => !doneSet.has(`${d.user}|${d.week}`));
    const self = `${Deno.env.get("SUPABASE_URL")}/functions/v1/weekly-report`;
    let sent = 0, failed = 0, stop = false;
    const deadline = Date.now() + 120_000;
    for (let i = 0; i < todo.length && !stop && Date.now() < deadline; i += 2) {
      await Promise.all(todo.slice(i, i + 2).map(async (d) => {
        try {
          const res = await fetch(self, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-secret": given }, body: JSON.stringify({ action: "cron_one", ...d }) });
          const out = await res.json().catch(() => ({})) as { status?: string; error?: string };
          if (out.status === "sent") sent++; else if (out.status === "failed") failed++;
          if (out.error === "smtp_auth") stop = true;
        } catch { failed++; }
      }));
    }
    return json({ sent, failed, due: todo.length });
  }

  // One member's weekly report (called by the cron above, server only).
  if (input.action === "cron_one") {
    const given = req.headers.get("x-cron-secret") || "";
    const { data: ok } = given.length >= 32 ? await admin.rpc("gmail_cron_secret_ok", { p_secret: given }) : { data: false };
    if (ok !== true) return json({ error: "Unauthorized" }, 401);
    const user = typeof input.user === "string" && /^[0-9a-f-]{36}$/i.test(input.user) ? input.user : "";
    const week = typeof input.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.week) ? input.week : "";
    const ref = typeof input.ref === "number" && Number.isFinite(input.ref) ? new Date(input.ref) : null;
    if (!user || !week || !ref || !SMTP_PASSWORD) return json({ status: "skipped" });
    const which = input.which === "last" ? "last" : "this";
    const { data: done } = await admin.from("weekly_reports").select("id").eq("user_id", user).eq("week_start", week).eq("kind", "auto").eq("status", "sent").limit(1);
    if (done && done.length) return json({ status: "done" });
    const { data: me } = await admin.from("profiles").select("access").eq("id", user).maybeSingle();
    if (!me || me.access !== "approved") return json({ status: "skipped" });
    const { data: u } = await admin.auth.admin.getUserById(user);
    const to = u?.user?.email;
    if (!to) return json({ status: "skipped" });
    try {
      const report = await reportFor(admin, user, which, ref);
      await send(to, report);
      await admin.from("weekly_reports").insert({ user_id: user, week_start: week, kind: "auto", status: "sent", tone: report.verdict.tone });
      return json({ status: "sent" });
    } catch (e) {
      await admin.from("weekly_reports").insert({ user_id: user, week_start: week, kind: "auto", status: "failed", error: why(e) });
      return json({ status: "failed", error: why(e) });
    }
  }

  // Everything else is for the signed-in member only.
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const { data: who } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } }).auth.getUser();
  if (!who.user) return json({ error: "Unauthorized" }, 401);
  const { data: me } = await admin.from("profiles").select("access, preferences").eq("id", who.user.id).maybeSingle();
  if (!me || me.access !== "approved") return json({ error: "Your account isn't approved." }, 403);
  const userId = who.user.id;

  if (input.action === "status") {
    const { data: last } = await admin.from("weekly_reports").select("week_start, kind, status, tone, error, sent_at").eq("user_id", userId).order("sent_at", { ascending: false }).limit(5);
    return json({ configured: !!SMTP_PASSWORD, to: who.user.email || "", last: last || [] });
  }

  if (input.action === "send_now") {
    if (!SMTP_PASSWORD) return json({ error: "The mailer isn't set up yet — the owner adds the SMTP_PASSWORD secret (a Google app password).", code: "not_configured" }, 503);
    const which = input.which === "this" ? "this" : "last";
    const to = who.user.email;
    if (!to) return json({ error: "Your account has no email address." }, 400);
    const tz = safeZone(((me.preferences || {}) as Prefs).timezone);
    const week = dateOf(weekStart(Date.now(), tz, which === "last" ? -1 : 0), tz);
    // 3 an hour. The slot is taken BEFORE the slow build-and-send, then counted: requests sent all at once
    // each see the others' rows, so they can't all slip under the limit.
    const { data: slot, error: slotError } = await admin.from("weekly_reports").insert({ user_id: userId, week_start: week, kind: "manual", status: "sending" }).select("id").single();
    if (slotError || !slot) return json({ error: "Couldn't start the report — try again in a moment.", code: "load" }, 502);
    const { count } = await admin.from("weekly_reports").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("kind", "manual").gte("sent_at", new Date(Date.now() - 3600000).toISOString());
    if ((count || 0) > 3) {
      await admin.from("weekly_reports").delete().eq("id", slot.id);
      return json({ error: "That's 3 reports this hour — try again a bit later.", code: "rate_limited" }, 429);
    }
    try {
      const report = await reportFor(admin, userId, which);
      await send(to, report);
      await admin.from("weekly_reports").update({ status: "sent", tone: report.verdict.tone, sent_at: new Date().toISOString() }).eq("id", slot.id);
      return json({ ok: true, to });
    } catch (e) {
      const code = why(e);
      await admin.from("weekly_reports").update({ status: "failed", error: code }).eq("id", slot.id);
      return json({ error: code === "smtp_auth" ? "Gmail refused the mailer's password — it needs a Google app password, not the normal one." : code === "load" ? "Couldn't read your workspace — try again in a moment." : "The email couldn't be sent — try again in a moment.", code }, 502);
    }
  }

  return json({ error: "Unknown action" }, 400);
});
