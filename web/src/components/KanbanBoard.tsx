import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { labelOf, type EntityStatus } from "../types";
import { StatusBadge } from "./ui";
import { BenchMark } from "./Bench";

// The pipeline board, shared by Influencers and Brands. Every stage always has
// a column (Denied and No reply included, even when empty), and a strip of
// stage pills above the board jumps to any column — so a stage past the edge
// of the screen is never hidden behind a scroll you didn't know was there.

/**
 * count = people of this stage in your pipeline (never anyone on the Bench); bench = this stage's people on the Bench
 * (the small mark beside the count — owner, Dec 8 2026: "5 on Roster, one benched → 4 plus the bench mark 1");
 * cards = the cards the column shows: the count plus benched ones that stay visible (a reply owed, a criteria hit).
 */
export type Stage = { status: EntityStatus; count: number; bench?: number; cards?: number };

export function KanbanBoard({ stages, renderColumn, kind = "creator" }: { stages: Stage[]; renderColumn: (status: EntityStatus) => ReactNode; kind?: "creator" | "brand" }) {
  const lab = (s: EntityStatus) => labelOf(s, kind);
  const board = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState<Set<EntityStatus>>(() => new Set());
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = board.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    const el = board.current;
    if (!el) return;
    measure();
    const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
      setInView((prev) => {
        const next = new Set(prev);
        for (const e of entries) {
          const status = (e.target as HTMLElement).dataset.status as EntityStatus;
          if (e.isIntersecting) next.add(status); else next.delete(status);
        }
        return next;
      });
    }, { root: el, threshold: 0.55 });
    el.querySelectorAll<HTMLElement>("[data-status]").forEach((col) => io?.observe(col));
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { io?.disconnect(); ro?.disconnect(); };
  }, [measure, stages.length]);

  const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const jump = (status: EntityStatus) => {
    const el = board.current;
    const col = el?.querySelector<HTMLElement>(`[data-status="${status}"]`);
    if (!el || !col) return;
    el.scrollTo({ left: col.offsetLeft - el.offsetLeft - 4, behavior: reduced() ? "auto" : "smooth" });
    col.focus({ preventScroll: true });
  };
  const page = (dir: 1 | -1) => board.current?.scrollBy({ left: dir * Math.max(240, board.current.clientWidth * 0.8), behavior: reduced() ? "auto" : "smooth" });

  return <div className="kanban-wrap">
    <nav className="kanban-nav" aria-label="Jump to a stage">
      {stages.map((s) => <button type="button" key={s.status} className={`kanban-pill${inView.has(s.status) ? " in-view" : ""}${s.count ? "" : " empty"}`} onClick={() => jump(s.status)} aria-label={`${lab(s.status)}: ${s.count}${s.bench ? `, plus ${s.bench} on the Bench` : ""}`}>
        <i className={`kp-dot status-${s.status}`} />{lab(s.status)}<b>{s.count}</b><BenchMark count={s.bench || 0} />
      </button>)}
    </nav>
    <div className={`kanban-scroller${edges.left ? " more-left" : ""}${edges.right ? " more-right" : ""}`}>
      {edges.left && <button type="button" className="kanban-edge left" onClick={() => page(-1)} aria-label="Scroll to earlier stages"><ChevronLeft size={18} /></button>}
      <div className="kanban-board" ref={board} onScroll={measure}>
        {stages.map((s) => <section key={s.status} className="kanban-column" data-status={s.status} tabIndex={-1} aria-label={`${lab(s.status)} (${s.count}${s.bench ? `, plus ${s.bench} on the Bench` : ""})`}>
          <header><StatusBadge status={s.status} /><span className="kanban-count">{s.count}<BenchMark count={s.bench || 0} /></span></header>
          <div>{(s.cards ?? s.count) ? renderColumn(s.status) : <p className="kanban-empty">{s.bench ? `${s.bench === 1 ? "The one here is" : `All ${s.bench} here are`} on the Bench` : "No one here"}</p>}</div>
        </section>)}
      </div>
      {edges.right && <button type="button" className="kanban-edge right" onClick={() => page(1)} aria-label="Scroll to later stages"><ChevronRight size={18} /></button>}
    </div>
  </div>;
}
