import { Check, CornerDownLeft, Plus, Search, X } from "lucide-react";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { labelOf, type Brand } from "../types";
import { Avatar } from "./ui";

// Type-ahead picker for long brand or influencer lists. The results open right under the
// field, in the flow of the card (never floating over it), so nothing around it can clip
// them and they scroll on their own. Typing filters by name or website (closest first, the
// typed part highlighted); ↑ ↓ move, Enter picks, Esc closes. Suggested ones come first,
// ones already linked are shown with a tick but can't be picked twice, and a name you don't
// have yet can be added as a new brand right from the list.
//
// Class prefix is `pk-` — `.bp` already belongs to the bounce popup, and sharing it is what
// once clipped this list to nothing.

const flat = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");
const site = (b: Pick<Pickable, "domain">) => String(b.domain || "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "");
const SHOW = 60;

/** Anything with a name that can be picked: brands (website shown) or influencers (`domain` = their niche / views). */
export type Pickable = Pick<Brand, "id" | "name" | "domain" | "avatar_path" | "pipeline_status">;

export type BrandPickerProps = {
  brands: Pickable[];
  /** "brand" (default) or "influencer": the words in the field. */
  noun?: string;
  value: string;
  onChange: (id: string) => void;
  /** Already linked here: listed with a tick, not pickable. */
  taken?: Set<string>;
  /** Shown first under their own heading (e.g. brands seen in this creator's videos). */
  suggested?: { ids: string[]; label: string };
  /** Offer "Add “name” as a new brand" when nothing matches exactly. */
  onCreate?: (name: string) => void;
  autoFocus?: boolean;
};

export function BrandPicker({ brands, value, onChange, taken, suggested, onCreate, autoFocus, noun = "brand" }: BrandPickerProps) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"input" | "change" | null>(autoFocus ? "input" : null);
  const chosen = brands.find((b) => b.id === value) || null;
  const plural = `${noun}s`;
  const metaOf = (b: Pickable) => [site(b), labelOf(b.pipeline_status, noun === "brand" ? "brand" : "creator")].filter(Boolean).join(" · ");

  // Rank: exact name, name starts with, a word starts with, website starts with, contains.
  const rows = useMemo(() => {
    const q = flat(query);
    const word = query.trim().toLowerCase();
    const sugg = new Set(suggested?.ids || []);
    const score = (b: Pickable) => {
      if (!q) return 1;
      const n = flat(b.name), d = flat(site(b).split(".")[0] || "");
      if (n === q) return 100;
      if (n.startsWith(q)) return 80;
      if (b.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w && w.startsWith(word))) return 60;
      if (d.startsWith(q)) return 50;
      if (n.includes(q) || d.includes(q)) return 30;
      return 0;
    };
    // Pickable before already-linked, then by score, suggested, name.
    const hits = brands.map((b) => ({ b, s: score(b), t: taken?.has(b.id) ? 1 : 0 })).filter((x) => x.s > 0)
      .sort((x, y) => x.t - y.t || y.s - x.s || Number(sugg.has(y.b.id)) - Number(sugg.has(x.b.id)) || x.b.name.localeCompare(y.b.name));
    const first = !q && sugg.size ? hits.filter((x) => sugg.has(x.b.id) && !x.t) : [];
    const rest = first.length ? hits.filter((x) => !first.includes(x)) : hits;
    return { first: first.map((x) => x.b), rest: rest.map((x) => x.b), total: hits.length, exact: hits.some((x) => x.s === 100) };
  }, [brands, query, suggested, taken]);

  const shown = [...rows.first, ...rows.rest].slice(0, SHOW);
  const more = rows.total - shown.length;
  const canCreate = !!onCreate && query.trim().length >= 2 && !rows.exact;
  const options = [...shown.map((b) => ({ kind: "pick" as const, b })), ...(canCreate ? [{ kind: "new" as const, b: null }] : [])];
  const pickable = (i: number) => { const o = options[i]; return !!o && (o.kind === "new" || !taken?.has(o.b!.id)); };
  const firstPickable = () => { for (let i = 0; i < options.length; i++) if (pickable(i)) return i; return -1; };
  // The highlighted row: the one you moved to, else the best pickable match (typing resets it).
  const cur = active >= 0 && pickable(active) ? active : firstPickable();

  // Keep the highlighted row in view while moving with the keys.
  useEffect(() => { if (open) listRef.current?.querySelector<HTMLElement>(`[data-index="${cur}"]`)?.scrollIntoView({ block: "nearest" }); }, [cur, open]);
  // Focus follows the step: the field when searching, "Change" once something is picked.
  useEffect(() => {
    const to = focusAfter.current;
    if (!to) return;
    focusAfter.current = null;
    if (to === "change") changeRef.current?.focus();
    else { inputRef.current?.focus(); setOpen(true); }
  }, [chosen]);

  const choose = (i: number) => {
    const o = options[i];
    if (!o || !pickable(i)) return;
    focusAfter.current = "change";
    if (o.kind === "new") onCreate?.(query.trim());
    else onChange(o.b!.id);
    setQuery("");
    setOpen(false);
  };
  const move = (step: number) => {
    let i = cur;
    for (let n = 0; n < options.length; n++) {
      i = (i + step + options.length) % options.length;
      if (pickable(i)) { setActive(i); return; }
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setOpen(true); setActive(-1); return; }
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      // Never submit the form from the search field: Enter picks, or does nothing.
      e.preventDefault();
      if (!open) setOpen(true); else if (cur >= 0) choose(cur);
    } else if (e.key === "Escape") {
      if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
      else if (query) { e.preventDefault(); e.stopPropagation(); setQuery(""); }
    } else if (e.key === "Tab") setOpen(false);
  };
  // Close only when focus leaves the whole picker (not when scrolling or clicking inside it).
  const onBlur = (e: FocusEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); };

  const mark = (name: string) => {
    const q = query.trim().toLowerCase();
    const at = q ? name.toLowerCase().indexOf(q) : -1;
    return at < 0 ? name : <>{name.slice(0, at)}<mark>{name.slice(at, at + q.length)}</mark>{name.slice(at + q.length)}</>;
  };

  if (chosen && !open) return <div className="pk-chosen">
    <span className="pk-chosen-av"><Avatar name={chosen.name} path={chosen.avatar_path} size="sm" /><i aria-hidden="true"><Check size={10} strokeWidth={3.5} /></i></span>
    <span className="pk-chosen-name"><strong title={chosen.name}>{chosen.name}</strong><small>{metaOf(chosen) || `Picked ${noun}`}</small></span>
    <button ref={changeRef} type="button" className="pk-change" aria-label={`Change ${noun} (${chosen.name} picked)`}
      onClick={() => { focusAfter.current = "input"; onChange(""); }}>Change</button>
  </div>;

  const count = query ? (rows.total ? `${rows.total.toLocaleString("en-US")} ${rows.total === 1 ? "match" : "matches"}` : "") : `${brands.length.toLocaleString("en-US")} ${brands.length === 1 ? noun : plural}`;
  const head = (label: string) => <li className="pk-head" role="presentation">{label}</li>;
  return <div className={`pk${open ? " open" : ""}`} onBlur={onBlur}>
    <div className="pk-field">
      <Search size={15} className="pk-ico" aria-hidden="true" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => { setQuery(e.target.value.slice(0, 80)); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={`Search ${plural} by name${noun === "brand" ? " or website" : ""}`}
        role="combobox"
        aria-label={`Search ${plural}`}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && cur >= 0 ? `${listId}-${cur}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      {query
        ? <button type="button" className="pk-clear" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(""); setOpen(true); inputRef.current?.focus(); }}><X size={14} /></button>
        : <span className="pk-count" aria-hidden="true">{count}</span>}
    </div>
    {open && <div className="pk-pop" onMouseDown={(e) => e.preventDefault()}>
      <ul className="pk-list" id={listId} role="listbox" ref={listRef} aria-label={noun === "brand" ? "Brands" : "Influencers"}>
        {options.map((o, i) => {
          if (o.kind === "new") return <li key="new" id={`${listId}-${i}`} data-index={i} role="option" aria-selected={i === cur}
            className={`pk-opt pk-new${i === cur ? " active" : ""}`} onMouseMove={() => i !== cur && setActive(i)} onClick={() => choose(i)}>
            <span className="pk-plus"><Plus size={15} /></span><span className="pk-name"><strong>Add “{query.trim()}”</strong><small>New brand — fill in the rest later</small></span>
            {i === cur && <kbd aria-hidden="true"><CornerDownLeft size={11} /></kbd>}
          </li>;
          const b = o.b!;
          const isTaken = !!taken?.has(b.id);
          return <Fragment key={b.id}>
            {!query && rows.first.length > 0 && i === 0 ? head(suggested!.label) : null}
            {!query && rows.first.length > 0 && i === rows.first.length ? head(`All ${plural}`) : null}
            <li id={`${listId}-${i}`} data-index={i} role="option" aria-selected={i === cur} aria-disabled={isTaken || undefined}
              className={`pk-opt${i === cur ? " active" : ""}${isTaken ? " taken" : ""}`}
              onMouseMove={() => !isTaken && i !== cur && setActive(i)} onClick={() => choose(i)}>
              <Avatar name={b.name} path={b.avatar_path} size="sm" />
              <span className="pk-name"><strong title={b.name}>{mark(b.name)}</strong>{metaOf(b) && <small>{metaOf(b)}</small>}</span>
              {isTaken ? <span className="pk-taken"><Check size={12} /> Linked</span> : i === cur ? <kbd aria-hidden="true"><CornerDownLeft size={11} /></kbd> : null}
            </li>
          </Fragment>;
        })}
        {!options.length && <li className="pk-empty" role="presentation">{brands.length ? <>No {noun} matches “<b>{query.trim()}</b>”. {noun === "brand" ? "Check the spelling, or try part of their website." : "Check the spelling, or try part of their name."}</> : `No ${plural} yet — add one first.`}</li>}
        {more > 0 && <li className="pk-more" role="presentation">{more.toLocaleString("en-US")} more — keep typing to narrow it down</li>}
      </ul>
      <p className="pk-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> pick</span><span className="pk-esc"><kbd>Esc</kbd> close</span>{query && rows.total > 0 && <em>{count}</em>}</p>
    </div>}
  </div>;
}
