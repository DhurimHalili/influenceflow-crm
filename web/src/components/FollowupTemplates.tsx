import { ChevronDown, ChevronsDownUp, ChevronsUpDown, CircleAlert, Copy, CornerDownRight, Layers, Loader2, Plus, RotateCcw, Save, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { useSessionState } from "../hooks/useSessionState";
import { fillTemplate, newTemplateId, readTemplates, ROUNDS, TEMPLATE_MAX, TEMPLATES_PER_ROUND, NAME_MAX, type Round, type TemplateBook } from "../lib/autopilot";
import { ordinal } from "../lib/followupEngine";
import { REPLY_TOKENS } from "../lib/replyTemplate";
import { missingAnswers, suggestTemplates, type Suggestion } from "../lib/templateSuggest";
import { ASKS, pairFit, questionKind, answerKind } from "../lib/followupPairing";
import { invoke } from "../contexts/GmailContext";
import { Button } from "./ui";
import { ScoreChip } from "./ScoreChip";
import { useOutreachScores } from "../hooks/useOutreachScores";
import { bestOf, handMatchIssue, sumTallies, templateTally, templateWords, type Tally } from "../lib/outreachScores";

// Settings → Follow-up templates: your own words for the 1st–4th follow-up,
// several of each. Autopilot (and "Send follow-up" on a profile) uses them only
// for influencers who never answered — spread evenly, the best fit for each
// email first. Edits survive a reload (session draft) until saved or discarded.

const TIPS: Record<Round, { lead: string; example: string }> = {
  1: { lead: "Follows your first email. Don't ask its question again in the same words: if it asked “Are you interested?”, ask “Would you be interested…”. The CRM picks the template that fits each email.", example: "It seems you missed our email. Would you be interested in this opportunity?" },
  2: { lead: "A second, lighter nudge. Short reads human.", example: "Just bringing this back to the top of your inbox." },
  3: { lead: "Often a simple question that's easy to answer. Every question you ask here needs an answer in your 4th.", example: "Is this a bad time?" },
  4: { lead: "The last one in this thread, and it answers your 3rd. Each kind of question needs its own answer: “Is this a bad time?” → “Seems like it is.”, “Not the best time?” → “Looks like it's not.”, “Should I check back later?” → “I guess I will.” The CRM only ever sends an answer that fits the question that person got.", example: "Seems like it is. I'll come back another time." },
};
const TOKEN_HELP: Record<string, string> = { "{first_name}": "first name", "{name}": "full name", "{my_name}": "your name", "{agency}": "your agency", "{company}": "the brand's name" };
const same = (a: TemplateBook, b: TemplateBook) => JSON.stringify(a) === JSON.stringify(b);

export function FollowupTemplates({ readyByRound: creatorReady, brandReadyByRound }: { readyByRound?: Record<number, number>; brandReadyByRound?: Record<number, number> }) {
  const data = useData();
  const { toast } = useToast();
  const prefs = data.profile.preferences;
  // Influencers and brands have their own words (a brand inbox reads a creator pitch wrong). Never mixed.
  const [who, setWho] = useSessionState<"creator" | "brand">("followup-templates.who", typeof window !== "undefined" && window.location.hash.endsWith("#follow-templates-brands") ? "brand" : "creator");
  // "Write brand templates" links land here with …#follow-templates-brands: open the Brands set.
  const { hash } = useLocation();
  useEffect(() => { if (hash === "#follow-templates-brands") setWho("brand"); }, [hash, setWho]);
  const key = who === "brand" ? "brand_followup_templates" : "followup_templates";
  const readyByRound = who === "brand" ? brandReadyByRound : creatorReady;
  const stored = (prefs as unknown as Record<string, unknown> | undefined)?.[key];
  const saved = useMemo(() => readTemplates(stored), [stored]);
  const tokens = who === "brand" ? [...REPLY_TOKENS, "{company}"] : [...REPLY_TOKENS];
  const [draft, setDraft] = useSessionState<TemplateBook | null>(`followup-templates.${who}.${data.profile.id}`, null);
  const book = draft ? readTemplatesLoose(draft) : saved;
  const dirty = !!draft && !same(readTemplates(draft), saved);
  const [round, setRound] = useSessionState<Round>("followup-templates.round", 1);
  const [focus, setFocus] = useState<string>("");
  // Cards are folded to their name and first words (owner, Dec 8 2026: "so long to scroll — show a bit, open to edit").
  // A new, copied or empty card opens; the rest open with a tap. Kept for the visit.
  const [opened, setOpened] = useSessionState<string[]>("followup-templates.open", []);
  const isOpen = (id: string, text: string) => opened.includes(id) || !text.trim();
  const toggle = (id: string) => setOpened(opened.includes(id) ? opened.filter((x) => x !== id) : [...opened, id]);
  const boxes = useRef(new Map<string, HTMLTextAreaElement>());
  const list = book[round];
  const sample = { name: "Sam Rivera", my_name: data.profile.display_name, agency: prefs?.agency_name };
  const allOpen = list.length > 0 && list.every((t) => isOpen(t.id, t.text));

  const edit = (next: TemplateBook) => setDraft(next);
  const patch = (id: string, change: Partial<{ name: string; text: string }>) => edit({ ...book, [round]: book[round].map((t) => (t.id === id ? { ...t, ...change } : t)) });
  const add = (text = "") => {
    if (list.length >= TEMPLATES_PER_ROUND) { toast(`${TEMPLATES_PER_ROUND} is the most per follow-up`, "info"); return; }
    const id = newTemplateId();
    edit({ ...book, [round]: [...book[round], { id, name: `${ordinal(round)} · ${letter(book[round].length)}`, text }] });
    setFocus(id);
  };
  const remove = (id: string) => {
    const before = book;
    edit({ ...book, [round]: book[round].filter((t) => t.id !== id) });
    toast("Template removed — save to keep it that way", "info", { label: "Undo", run: () => setDraft(before) });
  };
  const duplicate = (id: string) => {
    const t = book[round].find((x) => x.id === id);
    if (!t || list.length >= TEMPLATES_PER_ROUND) return;
    const copy = { id: newTemplateId(), name: `${t.name} (copy)`.slice(0, NAME_MAX), text: t.text };
    const at = book[round].findIndex((x) => x.id === id);
    edit({ ...book, [round]: [...book[round].slice(0, at + 1), copy, ...book[round].slice(at + 1)] });
    setFocus(copy.id);
  };
  const insert = (id: string, token: string) => {
    const el = boxes.current.get(id);
    const t = book[round].find((x) => x.id === id);
    if (!t) return;
    const a = el ? el.selectionStart : t.text.length, b = el ? el.selectionEnd : t.text.length;
    patch(id, { text: (t.text.slice(0, a) + token + t.text.slice(b)).slice(0, TEMPLATE_MAX) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + token.length, a + token.length); });
  };
  const save = () => {
    const clean = readTemplates(book);
    data.updateProfile({ preferences: { ...prefs, [key]: clean } });
    setDraft(null);
    const n = ROUNDS.reduce((s, r) => s + clean[r].length, 0);
    toast(n ? `${who === "brand" ? "Brand" : "Influencer"} follow-up templates saved · ${n} in all` : `${who === "brand" ? "Brand" : "Influencer"} follow-up templates cleared`, "success");
  };
  useEffect(() => { if (focus) requestAnimationFrame(() => { boxes.current.get(focus)?.focus(); setFocus(""); }); }, [focus]);
  useEffect(() => { if (focus && !opened.includes(focus)) setOpened([...opened, focus]); }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Suggestions in your own style: the rules instantly, the AI on request (checked by the same rules on the server).
  const ruleIdeas = useMemo(() => suggestTemplates(round, book, 3), [round, book]);
  const [aiIdeas, setAiIdeas] = useState<{ round: Round; list: Suggestion[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const ideas = (aiIdeas && aiIdeas.round === round ? aiIdeas.list : ruleIdeas).filter((x) => !book[round].some((t) => t.text.trim() === x.text.trim()));
  const [ideasOpen, setIdeasOpen] = useState(false);
  const showIdeas = list.length < TEMPLATES_PER_ROUND && (ideasOpen || list.length < 3 || ideas.some((x) => x.important));
  const askAi = async () => {
    setAsking(true);
    const res = await invoke<{ suggestions?: Suggestion[]; ai?: boolean }>("gmail-sync", { action: "template_suggest", round, book: readTemplates(book) });
    setAsking(false);
    const got = res.data?.suggestions;
    if (!got?.length) { toast(res.error || "No new ideas this time — try again in a moment", "info"); return; }
    setAiIdeas({ round, list: got });
    if (!res.data?.ai) toast("The AI is busy right now — these are from your own style", "info");
  };
  const addIdea = (x: Suggestion) => {
    if (list.length >= TEMPLATES_PER_ROUND) { toast(`${TEMPLATES_PER_ROUND} is the most per follow-up`, "info"); return; }
    const id = newTemplateId();
    edit({ ...book, [round]: [...book[round], { id, name: `${ordinal(round)} · ${letter(book[round].length)}`, text: x.text }] });
    toast("Added — reword it if you like, then save", "success");
  };

  // Your questions the next follow-up can't answer: red, first, with answers in your words (one tap adds one).
  const gaps = useMemo(() => missingAnswers(book), [book]);
  const gapRounds = new Set(gaps.map((g) => g.round));
  const addAnswer = (r: Round, text: string) => {
    if (book[r].length >= TEMPLATES_PER_ROUND) { toast(`${TEMPLATES_PER_ROUND} is the most per follow-up`, "info"); return; }
    const id = newTemplateId();
    edit({ ...book, [r]: [...book[r], { id, name: `${ordinal(r)} · ${letter(book[r].length)}`, text }] });
    setRound(r);
    toast(`Added to your ${ordinal(r)} follow-ups — save to use it`, "success");
  };
  // Which of this round's templates can't follow ANY question of the round before (they'd never be sent).
  const orphan = (text: string) => round > 1 && book[(round - 1) as Round].length > 0 && text.trim() !== "" && !book[(round - 1) as Round].some((p) => pairFit(questionKind(p.text), answerKind(text)) > 0);

  // How each template did: every cold follow-up that went out with its words, by Autopilot or by you (lib/outreachScores.ts,
  // matched on the server against the SAVED templates). An edited or new card shows its score once saved.
  const sc = useOutreachScores(data.profile.id, data.profile.preferences);
  const follow = sc.scores?.follow;
  const savedText = useMemo(() => new Map(ROUNDS.flatMap((r) => saved[r].map((t) => [t.id, t.text] as const))), [saved]);
  const tallies = useMemo(() => (follow ? list.map((t) => (savedText.get(t.id) === t.text ? templateTally(follow, who, t.id) : null)) : []), [follow, list, who, savedText]);
  const best = bestOf(tallies.map((t) => t || { sent: 0, answered: 0, no: 0 }));
  const shown = tallies.filter((t): t is Tally => !!t);
  const total = shown.length > 1 ? sumTallies(shown) : null;
  const gone = useMemo(() => {
    if (!follow) return [] as { id: string; name: string; tally: Tally }[];
    return follow.filter((f) => f.kind === who && f.round === round && (f.removed || !savedText.has(f.template)))
      .map((f) => ({ id: f.template, name: f.name || "A removed template", tally: templateTally(follow, who, f.template) }));
  }, [follow, savedText, who, round]);
  const anySent = shown.some((t) => t.sent) || gone.length > 0;
  // Copies you send by hand are recognised by their words: two templates with the same words can't be told apart, and
  // a template longer than Gmail's preview can't be found at all (Autopilot's own sends always count).
  const twinOf = useMemo(() => {
    const seen = new Map<string, { id: string; name: string }>();
    const out = new Map<string, string>();
    for (const r of ROUNDS) for (const t of book[r]) {
      const w = templateWords(t.text);
      if (!w) continue;
      const first = seen.get(w);
      if (first) { out.set(t.id, first.name); if (!out.has(first.id)) out.set(first.id, t.name); } else seen.set(w, { id: t.id, name: t.name });
    }
    return out;
  }, [book]);

  const due = readyByRound?.[round] || 0;
  const spread = list.filter((t) => t.text.trim()).length;
  return <section id="follow-templates" className="settings-section" onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s" && dirty) { e.preventDefault(); save(); } }}>
    <div className="settings-heading"><span><Layers /></span><div><h2>Follow-up templates</h2><p>Your own words for each follow-up — one set for influencers, one for brands. <Link to="/app/autopilot">Autopilot</Link> sends them only to people who never answered — never one text to everyone.</p></div></div>
    <div className="settings-body ft">
      <span id="follow-templates-brands" aria-hidden="true" />
      <div className="rules-who-seg ft-who" role="tablist" aria-label="Whose templates">
        {([["creator", "Influencers", "Creators you pitch"], ["brand", "Brands", "Their people · uses {company}"]] as const).map(([k, label, sub]) => <button key={k} type="button" role="tab" aria-selected={who === k} className={who === k ? "on" : ""} disabled={dirty && who !== k} title={dirty && who !== k ? "Save or discard your changes first" : undefined} onClick={() => setWho(k)}><span><b>{label}</b><small>{sub}</small></span></button>)}
      </div>
      <div className="ft-rounds" role="tablist" aria-label="Which follow-up">
        {ROUNDS.map((r) => {
          const n = book[r].length;
          return <button key={r} type="button" role="tab" aria-selected={round === r} className={`ft-round${round === r ? " on" : ""}${n ? "" : " empty"}${gapRounds.has(r) ? " gap" : ""}`} onClick={() => setRound(r)}>
            <b>{ordinal(r)}</b><span>follow-up</span><em>{n ? `${n} template${n === 1 ? "" : "s"}` : "none yet"}</em>
            {gapRounds.has(r) && <i className="ft-gap-dot" aria-label="A question has no answer here" />}
          </button>;
        })}
      </div>
      {gaps.length > 0 && <div className="ft-gaps" role="alert">
        <div className="ft-gaps-head"><CircleAlert size={18} aria-hidden="true" /><div><b>{gaps.length === 1 ? "One of your questions has no answer" : `${gaps.length} of your questions have no answer`}</b><small>The CRM never sends an answer that doesn't fit the question someone got. Add one of these (or your own words) so everyone gets a follow-up that makes sense.</small></div></div>
        {gaps.map((g) => <div key={`${g.round}|${g.question}`} className={`ft-gap${g.any ? "" : " hard"}`}>
          <div className="ft-gap-q"><span className="ft-gap-tag">Your {ordinal(g.round - 1)}</span><q>{g.question}</q><small>{ASKS[g.kind]}</small></div>
          <p className="ft-gap-why"><CornerDownRight size={14} aria-hidden="true" /><span>{g.any ? <>None of your {ordinal(g.round)} follow-ups answers it directly. Only a general one like “No worries” can go after it.</> : <><b>Autopilot is holding everyone who got this</b>: none of your {ordinal(g.round)} follow-ups can follow it.</>}</span></p>
          {g.answers.length > 0 && <div className="ft-gap-fix">{g.answers.map((a) => <button key={a} type="button" onClick={() => addAnswer(g.round as Round, a)}><Plus size={13} aria-hidden="true" /><span>{a}</span></button>)}</div>}
        </div>)}
      </div>}
      <p className="ft-tip"><Wand2 size={14} aria-hidden="true" />{TIPS[round].lead}</p>
      {spread > 0 && <p className={`ft-spread${spread < 3 ? " low" : ""}`}>{due > 0 ? <>{due} {ordinal(round)} follow-up{due === 1 ? " is" : "s are"} due today → each template goes to about <b>{Math.ceil(due / spread)}</b> {Math.ceil(due / spread) === 1 ? "person" : "people"}.</> : <>{spread} template{spread === 1 ? "" : "s"} for the {ordinal(round)} follow-up.</>} {spread < 3 && "Three or more keep the same words from going to many people at once — that's what spam filters notice."}</p>}
      {total && total.sent > 0 && <p className="ft-base"><span>{ordinal(round)} follow-up · all {shown.length} templates</span><ScoreChip tally={total} /></p>}
      {list.length > 1 && <div className="ft-listbar">
        <span>{list.length} ways to say your {ordinal(round)} follow-up · tap one to edit</span>
        <button type="button" onClick={() => setOpened(allOpen ? [] : [...new Set([...opened, ...list.map((t) => t.id)])])} aria-label={allOpen ? "Fold every template" : "Open every template"}>{allOpen ? <><ChevronsDownUp size={14} aria-hidden="true" /> Fold all</> : <><ChevronsUpDown size={14} aria-hidden="true" /> Open all</>}</button>
      </div>}
      <div className="ft-list">
        {list.map((t, i) => {
          const filled = fillTemplate(t.text, sample);
          const lost = orphan(t.text);
          const issue = lost || (!!t.text.trim() && (twinOf.has(t.id) || !!handMatchIssue(t.text)));
          const edited = savedText.get(t.id) !== t.text;
          if (!isOpen(t.id, t.text)) return <article key={t.id} className={`ft-card is-folded${lost ? " orphan" : ""}`}>
            <button type="button" className="ft-fold" onClick={() => toggle(t.id)} aria-expanded={false} aria-label={`Edit ${t.name}`}>
              <span className="ft-fold-head"><b>{t.name || "Untitled"}</b>{edited && <em className="ft-edited">{savedText.has(t.id) ? "Edited" : "New"}</em>}{issue && <CircleAlert size={14} className="ft-fold-issue" aria-label={lost ? "Never sent: it doesn't answer your previous follow-ups" : "Copies you send by hand can't be counted"} />}</span>
              <span className="ft-fold-text">{filled}</span>
              <span className="ft-fold-meta">{follow && (tallies[i] ? <ScoreChip tally={tallies[i]!} best={best === i} /> : null)}<small>{t.text.length} chars</small><ChevronDown size={15} className="ft-fold-chev" aria-hidden="true" /></span>
            </button>
          </article>;
          return <article key={t.id} className={`ft-card is-open${lost ? " orphan" : ""}`}>
            <header>
              <input className="ft-name" value={t.name} maxLength={NAME_MAX} aria-label="Template name" onChange={(e) => patch(t.id, { name: e.target.value })} />
              <span className="ft-actions">
                <button type="button" onClick={() => duplicate(t.id)} aria-label={`Duplicate ${t.name}`} title="Duplicate — then reword it"><Copy size={14} /></button>
                <button type="button" className="ft-del" onClick={() => remove(t.id)} aria-label={`Remove ${t.name}`} title="Remove"><Trash2 size={14} /></button>
                {t.text.trim() && <button type="button" className="ft-close" onClick={() => toggle(t.id)} aria-expanded={true} aria-label={`Fold ${t.name}`} title="Fold"><ChevronDown size={15} /></button>}
              </span>
            </header>
            {follow && t.text.trim() && <div className="ft-score">{tallies[i] ? <ScoreChip tally={tallies[i]} best={best === i} /> : <span className="sc-chip none">Scored once you save — on every follow-up you ever sent with these words</span>}</div>}
            {t.text.trim() && twinOf.has(t.id) ? <p className="ft-hand"><CircleAlert size={13} aria-hidden="true" />Same words as “{twinOf.get(t.id)}” — copies you send by hand can't be told apart, so only Autopilot's count here. Reword one.</p>
              : t.text.trim() && handMatchIssue(t.text) && <p className="ft-hand"><CircleAlert size={13} aria-hidden="true" />{HAND_WHY[handMatchIssue(t.text) as "long" | "tokens" | "short"]} — copies you send by hand can't be found, so only Autopilot's count here.</p>}
            <textarea ref={(el) => { if (el) boxes.current.set(t.id, el); else boxes.current.delete(t.id); }} className="ft-text" rows={Math.min(9, Math.max(3, t.text.split("\n").length + 1))} value={t.text} maxLength={TEMPLATE_MAX} placeholder={TIPS[round].example} aria-label={`${t.name} text`} onChange={(e) => patch(t.id, { text: e.target.value })} />
            <footer>
              <span className="ft-tokens" role="group" aria-label="Insert a name">{tokens.map((k) => <button type="button" key={k} onClick={() => insert(t.id, k)} title={`Insert ${TOKEN_HELP[k]}`}>{k}</button>)}</span>
              <small className={t.text.trim() ? "" : "warn"}>{t.text.trim() ? `${t.text.length}/${TEMPLATE_MAX}` : "Empty — it won't be used"}</small>
            </footer>
            {t.text.trim() && filled !== t.text && <p className="ft-preview" aria-label="How it reads"><span>Reads as</span>{filled.split("\n").filter(Boolean).slice(0, 3).join(" ")}</p>}
            {lost && <p className="ft-orphan"><CircleAlert size={13} aria-hidden="true" />It doesn't answer any of your {ordinal(round - 1)} follow-ups, so it will never be sent. Reword it to answer one of them.</p>}
          </article>;
        })}
        {!list.length && <div className="ft-empty">
          <b>No {ordinal(round)} follow-ups yet</b>
          <p>Autopilot skips anyone whose {ordinal(round)} follow-up is due until there's one here.</p>
          <Button size="sm" onClick={() => add(ideas[0]?.text || TIPS[round].example)}><Plus size={14} /> Start from an example</Button>
        </div>}
        {list.length > 0 && list.length < TEMPLATES_PER_ROUND && <button type="button" className="ft-add" onClick={() => add()}><Plus size={15} /> Add another way to say it<small>{list.length} of {TEMPLATES_PER_ROUND}</small></button>}
        {gone.length > 0 && <ul className="ft-gone" aria-label="Templates you removed">{gone.map((g) => <li key={g.id}><span>Removed · {g.name}</span><ScoreChip tally={g.tally} /></li>)}</ul>}
        {sc.status === "error" ? <p className="sc-note">Answer scores didn't load. <button type="button" onClick={sc.retry}>Try again</button></p>
          : anySent && <p className="sc-note">Counts every follow-up that went out with a template's exact words (names filled in) — sent by Autopilot or by you, even before the template existed — to people who had never answered you. Answered = they wrote back to that follow-up (out-of-office doesn't count). “Best so far” = most answers that weren't a no, from 10 sent.</p>}
        {list.length >= TEMPLATES_PER_ROUND && <p className="ft-full" role="status">{TEMPLATES_PER_ROUND} templates is the most for one follow-up. Remove or reword one to add a new one.</p>}
      </div>
      {list.length < TEMPLATES_PER_ROUND && (showIdeas ? <div className="ft-ideas">
        <div className="ft-ideas-head">
          <span><Sparkles size={15} aria-hidden="true" /><b>Ideas for your {ordinal(round)} follow-up</b><small>{round === 4 ? "Each one answers one of your 3rd follow-ups, in your own words." : "In your words, with no greetings or sign-offs you don't use."} Nothing that isn't true: no deadlines, numbers or “brands ready”.</small></span>
          <span className="ft-ideas-actions">
            <Button size="sm" variant="secondary" onClick={() => void askAi()} loading={asking} disabled={asking}>{asking ? <Loader2 size={14} className="spin" /> : <Wand2 size={14} />} {aiIdeas?.round === round ? "More ideas" : "Ask AI for more"}</Button>
            {list.length >= 3 && <button type="button" className="ft-ideas-hide" onClick={() => setIdeasOpen(false)}>Hide</button>}
          </span>
        </div>
        {ideas.length ? <ul className="ft-ideas-list">{ideas.map((x, i) => <li key={`${round}-${i}-${x.text.slice(0, 20)}`} className={x.important ? "important" : ""}>
          <p>{x.text}</p>
          <span className="ft-idea-why">{x.important && <em className="imp">Important</em>}{x.by === "ai" && <em>AI</em>}{x.why}</span>
          <button type="button" className="ft-idea-add" onClick={() => addIdea(x)} aria-label={`Add this idea: ${x.text.slice(0, 60)}`}><Plus size={14} /> Add</button>
        </li>)}</ul> : <p className="ft-ideas-empty">No new ideas that differ enough from yours — ask the AI for fresh ones.</p>}
      </div> : <button type="button" className="ft-ideas-open" onClick={() => setIdeasOpen(true)}><Sparkles size={14} /> Ideas for more {ordinal(round)} follow-ups</button>)}
      <div className={`ft-save${dirty ? " dirty" : ""}`}>
        <Button size="sm" disabled={!dirty} onClick={save}><Save size={14} /> Save templates</Button>
        {dirty && <Button size="sm" variant="ghost" onClick={() => setDraft(null)}><RotateCcw size={14} /> Discard</Button>}
        <span>{dirty ? "Unsaved — kept if you reload" : "Saved"} · {ROUNDS.map((r) => `${ordinal(r)} ${book[r].length}`).join(" · ")}</span>
      </div>
    </div>
  </section>;
}

const letter = (i: number) => String.fromCharCode(65 + (i % 26));
const HAND_WHY = { long: "Longer than Gmail's preview", tokens: "More than 6 name tokens", short: "Too few words of its own" } as const;

/** A draft keeps empty / half-written cards while you type (the saved version drops them). */
function readTemplatesLoose(v: TemplateBook): TemplateBook {
  const out = { 1: [], 2: [], 3: [], 4: [] } as TemplateBook;
  for (const r of ROUNDS) out[r] = Array.isArray(v?.[r]) ? v[r].filter((t) => t && typeof t.id === "string").map((t) => ({ id: t.id, name: String(t.name ?? ""), text: String(t.text ?? "").slice(0, TEMPLATE_MAX) })) : [];
  return out;
}
