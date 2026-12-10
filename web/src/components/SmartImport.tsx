import Papa from "papaparse";
import { ArrowRight, Check, ClipboardPaste, FileSpreadsheet, Sparkles, TriangleAlert, Upload, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useGmail } from "../contexts/GmailContext";
import { acceptValue, AI_FIX, aiQuestion, fieldsFor, isCrmExport, mergeTabs, planColumns, readSheet, statusValues, toCanonical, toCsv, unreadValues, type ColumnPlan, type Confidence, type ImportKind, type Sheet, type ValueMap } from "../lib/smartImport";
import { supabase } from "../lib/supabase";
import { readXlsx, type Workbook } from "../lib/xlsxRead";
import { BRAND_STATUSES, ENTITY_STATUSES, labelOf, type EntityStatus } from "../types";
import { Button, Textarea } from "./ui";

// The first two steps of an import, shared by Influencers and Brands:
//   1. Bring the sheet — paste from Excel / Google Sheets, or upload CSV,
//      TSV or .xlsx (several tabs → pick one).
//   2. "Here's how we read it": every column with what it became and how
//      sure we are, every status word translated (reached → Contacted), and
//      what gets cleaned. Change anything. When an AI key is on (Claude
//      first), the AI reads what the rules weren't sure about by itself:
//      the header row, unsure columns, status words and cells like
//      "1.2 mil" or "Bay Area" — every answer checked before it's used.
//      A workbook kept as one tab per stage is joined, each tab's name
//      becoming the status. Then the page's own preview takes over
//      (validation, duplicates, import).

export type ImportSummary = { kind?: ImportKind; crm?: boolean; rows: number; rowNumbers: number[]; sheetName: string; skippedTop: number; sections: number; kept: string[]; ignored: string[]; statuses: { raw: string; status: string; count: number }[]; fixes: Record<string, number>; guessedNames: number; ai: boolean; aiBy?: string; tabs?: string[]; aiCells?: { raw: string; value: string }[] };

const AI_NAME: Record<string, string> = { claude: "Claude", gemini: "Gemini", groq: "Groq", cloudflare: "Cloudflare AI", openrouter: "OpenRouter" };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MERGED = -1;
// "1 dates read" → "1 date read".
const ONE: Record<string, string> = { countries: "country", dates: "date", emails: "email", numbers: "number", priorities: "priority", ratings: "rating" };

const CONF_LABEL: Record<Confidence, string> = { sure: "Sure", guess: "Best guess", ai: "AI", you: "Your pick", none: "No match" };

export function SmartImport({ kind, onReady, template }: { kind: ImportKind; onReady: (csv: string, summary: ImportSummary) => void; template: () => void }) {
  const gmail = useGmail();
  const noun = kind === "creator" ? "influencer" : "brand";
  const [mode, setMode] = useState<"paste" | "file">("file");
  const [text, setText] = useState("");
  const [book, setBook] = useState<{ name: string; sheets: Workbook } | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [grid, setGrid] = useState<{ rows: string[][]; name: string; tab?: string; tabs?: string[]; rowAt?: number[] } | null>(null);
  // The header row the AI found when the rules couldn't (undefined = the rules' own pick).
  const [headerAt, setHeaderAt] = useState<number | undefined>(undefined);
  const [plan, setPlan] = useState<ColumnPlan[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, string>>({});
  const [values, setValues] = useState<ValueMap>({});
  const [aiState, setAiState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [aiNote, setAiNote] = useState("");
  const [aiBy, setAiBy] = useState("");
  // What the AI was already asked about for this sheet, and how many passes it ran by itself.
  const asked = useRef<Set<string>>(new Set());
  const autoPasses = useRef(0);
  // What the AI did on this sheet across its passes — the note adds them up.
  const tally = useRef({ header: false, cols: 0, words: 0, cells: 0 });
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const sheet: Sheet | null = useMemo(() => (grid ? readSheet(grid.rows, kind, { headerRow: headerAt, tab: grid.tab }) : null), [grid, kind, headerAt]);
  const statuses = useMemo(() => (sheet ? statusValues(sheet, plan, kind) : []), [sheet, plan, kind]);
  const fields = fieldsFor(kind);
  const unreadCells = useMemo(() => (sheet ? unreadValues(sheet, plan) : []), [sheet, plan]);
  const mergeable = useMemo(() => (book ? mergeTabs(book.sheets, kind) : null), [book, kind]);

  const load = (rows: string[][], name: string, tab?: string, tabs?: string[], rowAt?: number[]) => {
    setError("");
    const s = readSheet(rows, kind, { tab });
    if (!s.rows.length) { setError("No rows found — check that the sheet has data under its header."); return; }
    // An InfluenceFlow export or weekly backup: straight to the importer, every column read by its own name.
    if (isCrmExport(s, kind)) {
      onReady(toCsv({ header: s.header, rows: s.rows }), { crm: true, rows: s.rows.length, rowNumbers: s.rowNumbers, sheetName: name, skippedTop: s.skippedTop, sections: s.sections, kept: [], ignored: [], statuses: [], fixes: {}, guessedNames: 0, ai: false });
      return;
    }
    setGrid({ rows, name, tab, tabs, rowAt });
    setHeaderAt(undefined);
    setPlan(planColumns(s, kind));
    setStatusMap({});
    setValues({});
    setAiState("idle");
    setAiNote("");
    setAiBy("");
    asked.current = new Set();
    autoPasses.current = 0;
    tally.current = { header: false, cols: 0, words: 0, cells: 0 };
  };
  const openTab = (sheets: Workbook, i: number, file: string) => {
    setSheetIndex(i);
    if (i === MERGED) { const m = mergeTabs(sheets, kind); if (m) load(m.rows, `${file} · ${m.names.length} stage tabs`, undefined, m.names, m.rowAt); return; }
    load(sheets[i].rows, `${file} · ${sheets[i].name}`, sheets[i].name);
  };
  const fromText = (raw: string, name: string) => {
    const parsed = Papa.parse<string[]>(raw.replace(/^﻿/, "").trim(), { skipEmptyLines: "greedy" });
    load(parsed.data as string[][], name);
  };
  const openFile = async (file: File) => {
    setError("");
    if (file.size > 15 * 1024 * 1024) return setError("That file is over 15 MB — split it or save just the tab you need.");
    try {
      if (/\.xlsx$/i.test(file.name) || file.type.includes("spreadsheetml")) {
        const sheets = await readXlsx(file);
        if (!sheets.length) return setError("That workbook has no rows.");
        setBook({ name: file.name, sheets });
        // A CRM workbook / weekly backup opens on its Import tab for this list; any other file on its biggest tab.
        // A workbook kept as one tab per stage ("Contacted", "Replied"…) opens with those tabs joined.
        const own = sheets.findIndex((s) => { const r = readSheet(s.rows, kind); return r.rows.length > 0 && isCrmExport(r, kind); });
        const best = own >= 0 ? own : mergeTabs(sheets, kind) ? MERGED : sheets.reduce((bi, s, i) => (s.rows.length > sheets[bi].rows.length ? i : bi), 0);
        openTab(sheets, best, file.name);
      } else if (/\.xls$/i.test(file.name)) {
        setError("Old .xls files can't be read — in Excel choose File → Save As → .xlsx or CSV.");
      } else {
        setBook(null);
        fromText(await file.text(), file.name);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  };
  const onFile = (event: ChangeEvent<HTMLInputElement>) => { const f = event.target.files?.[0]; if (f) void openFile(f); event.target.value = ""; };
  const onDrop = (event: DragEvent) => { event.preventDefault(); setDrag(false); const f = event.dataTransfer.files?.[0]; if (f) void openFile(f); };

  const setField = (index: number, field: string) => setPlan((p) => p.map((c) => (c.index === index ? { ...c, field, confidence: "you", why: "you chose it" } : c)));

  /** The AI reads what the rules weren't sure about. `auto`: only what it wasn't asked yet, at most two passes a sheet. */
  const askAi = async (auto = false) => {
    if (!sheet || !grid) return;
    const full = aiQuestion(sheet, plan, statuses, grid.rows);
    const key = { col: (i: number) => `c${i}`, word: (w: string) => `s${w}`, value: (f: string, r: string) => `v${f}\u0000${r}` };
    const fresh = auto ? {
      ...full,
      columns: full.columns.filter((c) => !asked.current.has(key.col(c.index))),
      statuses: full.statuses.filter((w) => !asked.current.has(key.word(w))),
      top: asked.current.has("top") ? [] : full.top,
      values: full.values.filter((v) => !asked.current.has(key.value(v.field, v.raw))),
    } : full;
    if (!fresh.columns.length && !fresh.statuses.length && !fresh.top.length && !fresh.values.length) {
      if (!auto) { setAiState("done"); setAiNote("Nothing left to double-check — every column, status word and cell is already clear."); }
      return;
    }
    if (auto) autoPasses.current++;
    for (const c of fresh.columns) asked.current.add(key.col(c.index));
    for (const w of fresh.statuses) asked.current.add(key.word(w));
    for (const v of fresh.values) asked.current.add(key.value(v.field, v.raw));
    if (fresh.top.length) asked.current.add("top");
    setAiState("busy");
    setAiNote("");
    const { data, error: err } = await supabase.functions.invoke("gmail-sync", { body: { action: "import_assist", kind, headers: fresh.allHeaders, columns: fresh.columns, statuses: fresh.statuses, top: fresh.top, values: fresh.values } });
    if (err || !data) {
      let msg = "The AI didn't answer — the plan below still works.";
      try { const body = await (err as { context?: Response })?.context?.clone().json(); if (body?.error) msg = body.error; } catch { /* keep the default */ }
      setAiState("error"); setAiNote(msg); return;
    }
    const res = data as { columns?: { index: number; field: string; confidence: number }[]; statuses?: { raw: string; status: string }[]; headerRow?: number | null; values?: { field: string; raw: string; value: string }[]; by?: string | null };
    // The header row: the AI answers inside the rows it saw; a different row re-reads the sheet under it.
    let base = plan;
    let header = false;
    if (typeof res.headerRow === "number" && fresh.topAt.length) {
      const at = res.headerRow < 0 ? -1 : fresh.topAt[res.headerRow];
      if (at !== undefined && at !== sheet.headerRow) {
        const next = planColumns(readSheet(grid.rows, kind, { headerRow: at, tab: grid.tab }), kind);
        base = next.map((c) => { const mine = plan.find((p) => p.index === c.index && p.confidence === "you"); return mine ? { ...c, field: mine.field, confidence: "you" as const, why: mine.why } : c; });
        setHeaderAt(at);
        header = true;
      }
    }
    // Worked out here, not inside a state updater (React runs those later — the count read 0).
    let changed = 0;
    const nextPlan = base.map((c) => {
      if (c.confidence === "you" || (c.confidence === "sure" && !header)) return c;
      const a = res.columns?.find((x) => x.index === c.index);
      if (!a || a.confidence < 0.55 || a.field === c.field) return c;
      changed++;
      return { ...c, field: a.field, confidence: "ai" as const, why: "AI read the header and values" };
    });
    setPlan(nextPlan);
    const words = Object.fromEntries((res.statuses || []).map((s) => [s.raw, s.status]));
    setStatusMap((m) => ({ ...words, ...m }));
    // Cells: only answers in the CRM's own format are kept.
    let cells = 0;
    const readCells: ValueMap = {};
    for (const v of res.values || []) {
      const ok = acceptValue(v.field, v.value);
      if (!ok) continue;
      (readCells[v.field] ||= {})[v.raw] = ok;
      cells++;
    }
    setValues((m) => { const next: ValueMap = { ...m }; for (const [f, map] of Object.entries(readCells)) next[f] = { ...(next[f] || {}), ...map }; return next; });
    const by = AI_NAME[res.by || ""] || "AI";
    setAiBy(by);
    setAiState("done");
    const t = tally.current;
    t.header ||= header; t.cols += changed; t.words += Object.keys(words).length; t.cells += cells;
    const did = [t.header ? "found the header row" : "", t.cols ? `matched ${plural(t.cols, "column")}` : "", t.words ? `translated ${plural(t.words, "status word")}` : "", t.cells ? `read ${plural(t.cells, "hard-to-read cell")}` : ""].filter(Boolean);
    setAiNote(did.length ? `${by} ${did.join(", ").replace(/, ([^,]*)$/, " and $1")}. Change anything below.` : `${by} checked ${[fresh.columns.length ? plural(fresh.columns.length, "column") : "", fresh.statuses.length ? plural(fresh.statuses.length, "status word") : "", fresh.values.length ? plural(fresh.values.length, "cell") : ""].filter(Boolean).join(", ")} — the rules' plan stands.`);
  };

  // With an AI key on, the AI reads the unsure parts by itself as soon as a sheet is open — once, plus one more pass
  // when its first answer changed the columns (new cells to read). You can always change what it picked.
  useEffect(() => {
    if (!gmail.ai || !sheet || aiState === "busy" || aiState === "error" || autoPasses.current >= 2) return;
    void askAi(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmail.ai, sheet, plan]);

  const finish = () => {
    if (!sheet) return;
    const map = Object.fromEntries(statuses.map((s) => [s.raw, statusMap[s.raw] ?? s.status]));
    const out = toCanonical(sheet, plan, kind, map, values);
    const summary: ImportSummary = {
      kind, rows: out.rows.length, rowNumbers: grid?.rowAt ? out.rowNumbers.map((n) => grid.rowAt?.[n - 1] || n) : out.rowNumbers, sheetName: grid?.name || "", skippedTop: sheet.skippedTop, sections: sheet.sections,
      kept: plan.filter((p) => p.field === "extra").map((p) => p.header), ignored: plan.filter((p) => p.field === "ignore" && p.filled > 0).map((p) => p.header),
      statuses: statuses.map((s) => ({ ...s, status: map[s.raw] || "" })), fixes: out.fixes, guessedNames: out.guessedNames, ai: aiState === "done", aiBy: aiBy || undefined, tabs: grid?.tabs,
      aiCells: Object.values(values).flatMap((m) => Object.entries(m)).slice(0, 3).map(([raw, value]) => ({ raw, value: /^\d{4,}$/.test(value) ? Number(value).toLocaleString("en-US") : value })),
    };
    onReady(toCsv(out), summary);
  };

  if (!sheet) {
    return <div className="si-start">
      <div className="si-modes" role="tablist" aria-label="How to bring your sheet">
        <button type="button" role="tab" aria-selected={mode === "file"} className={mode === "file" ? "on" : ""} onClick={() => setMode("file")}><Upload size={14} /> Upload a file</button>
        <button type="button" role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "on" : ""} onClick={() => setMode("paste")}><ClipboardPaste size={14} /> Paste rows</button>
      </div>
      {mode === "file" ? <label className={`si-drop${drag ? " drag" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
        <span className="si-drop-ico"><FileSpreadsheet size={26} /></span>
        <strong>Drop your sheet here, or choose a file</strong>
        <span>Excel (.xlsx), CSV or TSV — any column names, any order, title rows and extra columns are fine. Nothing is imported until you confirm.</span>
        <input ref={fileInput} type="file" accept=".xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} />
      </label> : <div className="si-paste">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={kind === "creator" ? "Copy the rows straight from Excel or Google Sheets (header row included) and paste here.\n\nCreator\tYouTube\tEmail\tStatus\nMaya Chen\thttps://youtube.com/@maya\tmaya@example.com\tReached" : "Copy the rows straight from Excel or Google Sheets (header row included) and paste here.\n\nBrand\tWebsite\tEmail\tStatus\nNord Audio\tnordaudio.com\thello@nordaudio.com\tPitched"} />
        <Button onClick={() => fromText(text, "Pasted rows")} disabled={!text.trim()}><Wand2 size={15} /> Read my rows</Button>
      </div>}
      {error && <p className="si-error" role="alert"><TriangleAlert size={14} /> {error}</p>}
      <ul className="si-promises">
        <li><Check size={13} /> Finds the header row and skips titles above it</li>
        <li><Check size={13} /> Understands your column names — “Subs”, “E-mail Address”, “YT”, “Stage”</li>
        <li><Check size={13} /> Translates status words — “reached”, “ghosted”, “in talks”</li>
        <li><Check size={13} /> Cleans 1.2M, 4.5%, 05/10/2026, “USA”{kind === "creator" ? " — then YouTube fills what's missing" : ""}</li>
      </ul>
      <button type="button" className="template-link" onClick={template}>Prefer a clean start? Download the {noun} template</button>
    </div>;
  }

  const needs = statuses.filter((s) => !(statusMap[s.raw] ?? s.status));
  const unread = unreadCells.filter((v) => !values[v.field]?.[v.raw]).length;
  const cellsRead = Object.values(values).reduce((n, m) => n + Object.keys(m).length, 0);
  const unsure = plan.filter((p) => p.filled > 0 && (p.confidence === "guess" || p.confidence === "none"));
  const groups = Array.from(new Set(fields.map((f) => f.group)));
  const sure = plan.filter((p) => p.filled > 0 && p.field !== "ignore" && p.field !== "extra").length;

  return <div className="si-plan">
    <div className="si-head">
      <div className="si-count"><strong>{sheet.rows.length.toLocaleString("en-US")}</strong><span>{noun}{sheet.rows.length === 1 ? "" : "s"} found<small>{grid?.name}</small></span></div>
      <ul className="si-facts">
        <li><Check size={13} /> {sure} of {plan.filter((p) => p.filled > 0).length} columns matched</li>
        {sheet.skippedTop > 0 && <li><Check size={13} /> Header on row {sheet.headerRow + 1} · {sheet.skippedTop} title row{sheet.skippedTop === 1 ? "" : "s"} skipped</li>}
        {sheet.headerRow < 0 && <li><Sparkles size={13} /> No header row — read from the values</li>}
        {grid?.tabs ? <li><Check size={13} /> {grid.tabs.length} stage tabs joined — each tab's name is the status</li> : sheet.sections > 0 && <li><Check size={13} /> {sheet.sections} section label{sheet.sections === 1 ? "" : "s"} used as status</li>}
        {sheet.tabStatus && <li><Check size={13} /> Tab “{sheet.tabStatus}” used as the status</li>}
        {cellsRead > 0 && <li><Sparkles size={13} /> {plural(cellsRead, "hard-to-read cell")} read</li>}
      </ul>
      {gmail.ai && <Button size="sm" variant="secondary" onClick={() => void askAi()} loading={aiState === "busy"} disabled={aiState === "busy"} title="Sends only your headers, the first rows when the header is unclear, a few sample values and cells it couldn't read — emails and phone numbers hidden"><Sparkles size={14} /> {aiState === "busy" ? "AI is reading…" : aiState === "done" || aiState === "error" ? "Ask AI again" : unsure.length || needs.length ? `Ask AI about ${unsure.length + needs.length} unsure item${unsure.length + needs.length === 1 ? "" : "s"}` : "Ask AI to double-check"}</Button>}
    </div>
    {aiState === "busy" && !aiNote && <p className="si-ai-note busy" role="status"><Sparkles size={13} /> The AI is reading the parts the rules weren't sure about — you can change anything meanwhile.</p>}
    {aiNote && <p className={`si-ai-note ${aiState}`} role="status"><Sparkles size={13} /> {aiNote}</p>}
    {!gmail.ai && (unsure.length > 0 || needs.length > 0 || unread > 0) && <p className="si-ai-note idle"><Sparkles size={13} /> An AI key reads what the rules weren't sure about by itself — add Claude or Gemini in Settings → Your API keys. Everything below still works without one.</p>}
    {book && book.sheets.length > 1 && <div className="si-tabs" role="tablist" aria-label="Which tab">
      {mergeable && <button type="button" role="tab" aria-selected={sheetIndex === MERGED} className={sheetIndex === MERGED ? "on" : ""} onClick={() => openTab(book.sheets, MERGED, book.name)}>All stage tabs<small>{mergeable.count}</small></button>}
      {book.sheets.map((s, i) => <button type="button" role="tab" key={s.name + i} aria-selected={i === sheetIndex} className={i === sheetIndex ? "on" : ""} onClick={() => openTab(book.sheets, i, book.name)}>{s.name}<small>{s.rows.filter((r) => r.some(Boolean)).length}</small></button>)}
    </div>}

    <section className="si-section" aria-label="Columns">
      <header><strong>Your columns</strong><span>What each one becomes in the CRM. Change any of them.</span></header>
      <ol className="si-cols">{plan.filter((p) => p.filled > 0 || p.field !== "ignore").map((p) => <li key={p.index} className={`conf-${p.confidence}${p.field === "ignore" ? " is-off" : ""}`}>
        <div className="si-src"><b>{p.header}</b><small>{p.samples.length ? p.samples.slice(0, 3).join(" · ") : "empty"}</small></div>
        <ArrowRight size={14} className="si-arrow" aria-hidden="true" />
        <div className="si-dst">
          <select value={p.field} onChange={(e) => setField(p.index, e.target.value)} aria-label={`What “${p.header}” is`}>
            {groups.map((g) => <optgroup key={g} label={g}>{fields.filter((f) => f.group === g).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>)}
          </select>
          <em className={`si-conf conf-${p.confidence}`} title={p.why}>{p.field === "extra" && p.confidence === "none" ? "Kept in notes" : CONF_LABEL[p.confidence]}</em>
        </div>
      </li>)}</ol>
    </section>

    {statuses.length > 0 && <section className="si-section" aria-label="Status words">
      <header><strong>Your status words</strong><span>{needs.length ? `${needs.length} need${needs.length === 1 ? "s" : ""} your call — the rest were translated.` : "All translated — check they mean what you meant."}</span></header>
      <ul className="si-statuses">{statuses.map((s) => {
        const value = statusMap[s.raw] ?? s.status;
        return <li key={s.raw} className={value ? "" : "needs"}>
          <span className="si-word">“{s.raw}”<small>{s.count} row{s.count === 1 ? "" : "s"}</small></span>
          <ArrowRight size={13} aria-hidden="true" />
          <label className={`si-status status-${value || "none"}`}><select value={value} onChange={(e) => setStatusMap((m) => ({ ...m, [s.raw]: e.target.value }))} aria-label={`CRM status for “${s.raw}”`}>
            <option value="">Pick a status…</option>
            {(kind === "creator" ? ENTITY_STATUSES.filter((st) => st !== "signed") : BRAND_STATUSES).map((st) => <option key={st} value={st}>{labelOf(st, kind)}</option>)}
          </select></label>
        </li>;
      })}</ul>
    </section>}

    <div className="si-foot">
      <button type="button" className="si-back" onClick={() => { setGrid(null); setBook(null); setPlan([]); }}>Use another sheet</button>
      <span>{needs.length ? `${needs.length} status word${needs.length === 1 ? "" : "s"} without a status will import as New (the word is kept in notes).` : "Next: a row-by-row check for problems and duplicates."}</span>
      <Button onClick={finish}><Wand2 size={15} /> Clean & preview {sheet.rows.length.toLocaleString("en-US")} rows</Button>
    </div>
  </div>;
}

/** What the import did to the sheet, shown above the row check. */
export function ImportReport({ summary, youtube }: { summary: ImportSummary; youtube?: number }) {
  const fixes = Object.entries(summary.fixes).filter(([, n]) => n > 0);
  const translated = summary.statuses.filter((s) => s.status && s.raw.toLowerCase().replace(/\s+/g, "_") !== s.status);
  if (summary.crm) return <div className="si-report">
    <strong><Wand2 size={14} /> An InfluenceFlow backup</strong>
    <ul><li>Every column is read by its own name — prices, ratings{summary.rows ? `, ${summary.rows.toLocaleString("en-US")} rows` : ""}. Anyone already in your CRM shows up as a duplicate below, so nothing is added twice.</li>
      {youtube ? <li className="si-yt">After import, {youtube} YouTube channel{youtube === 1 ? "" : "s"} get read again</li> : null}</ul>
  </div>;
  return <div className="si-report">
    <strong><Wand2 size={14} /> Cleaned up for you</strong>
    <ul>
      {translated.slice(0, 6).map((s) => <li key={s.raw}>“{s.raw}” → <b>{labelOf(s.status as EntityStatus, summary.kind || "creator") || s.status}</b> <small>×{s.count}</small></li>)}
      {translated.length > 6 && <li>+{translated.length - 6} more status words translated</li>}
      {summary.tabs && <li>{summary.tabs.length} stage tabs joined — {summary.tabs.slice(0, 4).map((t) => `“${t}”`).join(", ")}{summary.tabs.length > 4 ? ` +${summary.tabs.length - 4}` : ""} became each row's status</li>}
      {fixes.map(([what, n]) => <li key={what}>{what === AI_FIX ? <>{plural(n, "hard-to-read cell")} read by {summary.aiBy || "AI"}{summary.aiCells?.length ? <> — {summary.aiCells.map((c, i) => <span key={c.raw}>{i ? ", " : ""}“{c.raw}” → {c.value}</span>)}</> : null}</> : <>{n} {n === 1 ? what.replace(/^\w+/, (w) => ONE[w] || w) : what}</>}</li>)}
      {summary.guessedNames > 0 && <li>{summary.guessedNames} missing name{summary.guessedNames === 1 ? "" : "s"} taken from the handle or email{youtube ? " — YouTube puts the real channel name in" : ""}</li>}
      {summary.kept.length > 0 && <li>Kept in notes: {summary.kept.slice(0, 4).join(", ")}{summary.kept.length > 4 ? ` +${summary.kept.length - 4}` : ""}</li>}
      {summary.ignored.length > 0 && <li>Not imported: {summary.ignored.slice(0, 4).join(", ")}</li>}
      {youtube ? <li className="si-yt">After import, {youtube} YouTube channel{youtube === 1 ? "" : "s"} get read — subscribers, average views, engagement, country, niche, and any empty name or email</li> : null}
    </ul>
  </div>;
}
