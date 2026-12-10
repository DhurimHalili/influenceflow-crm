import { CalendarClock, Clock3 } from "lucide-react";
import { timeLabel } from "../lib/utils";
import { soonWhat, type Soon } from "../lib/comingUp";

// Coming up — the two chips after "Follow up now" on the Influencers and Brands lists (owner, Dec 10 2026):
// "Due later today" and "Due tomorrow" / "Due Monday" — normal-day follow-ups only (business-day ones are whole
// days and never show), each with the time the first one opens ("from 3:12 AM": a brand in China means an early
// alarm). They count records, filter the list to them and order it by the moment each turns due. Hidden when empty.

/** "Rina Nagashima at 5:12 PM — your 2nd follow-up" lines for a chip's tooltip (first 8, then "+ N more"). */
const lines = (items: Soon[], clockOn?: string) => {
  // A clock time only on its own day: one due on a weekend day you skip is simply first on Monday's list.
  const out = items.slice(0, 8).map((s) => `${s.who ? `${s.name} · ${s.who}` : s.name}${s.timed && (!clockOn || s.day === clockOn) ? ` at ${timeLabel(s.at)}` : ""} — ${soonWhat(s)}`);
  if (items.length > 8) out.push(`+ ${items.length - 8} more`);
  return out.join("\n");
};

export function SoonChips({ later, next, nextDay, nextWord, filter, onFilter, note }: {
  later: Soon[]; next: Soon[]; nextDay: string; nextWord: string;
  filter: string; onFilter: (value: string) => void;
  /** An extra line for the tooltips (Autopilot sends some of these itself). */
  note?: string;
}) {
  const laterIds = new Set(later.map((s) => s.id)).size;
  const nextIds = new Set(next.map((s) => s.id)).size;
  if (!laterIds && !nextIds) return null;
  const first = later[0];
  // Tomorrow's first minute — unless some opened on a day you skip (a weekend): those are due as the day starts.
  const nextFirst = next.length && next.every((s) => s.day === nextDay) ? next[0] : null;
  const tail = note ? `\n\n${note}` : "";
  return <>
    {laterIds > 0 && first && <button type="button" className={`qchip qchip-soon${filter === "later" ? " on" : ""}`} onClick={() => onFilter(filter === "later" ? "all" : "later")} aria-pressed={filter === "later"}
      title={`Not due yet — normal-day follow-ups turn due at the minute you last emailed plus your wait. Later today:\n${lines(later)}${tail}`}>
      <Clock3 size={13} /> Due later today <b>{laterIds}</b><em className="qchip-when">{later.some((s) => s.at !== first.at) ? "from " : ""}{timeLabel(first.at)}</em>
    </button>}
    {nextIds > 0 && <button type="button" className={`qchip qchip-soon qchip-next${filter === "next" ? " on" : ""}`} onClick={() => onFilter(filter === "next" ? "all" : "next")} aria-pressed={filter === "next"}
      title={`Not today — normal-day follow-ups that turn due ${nextWord}:\n${lines(next, nextDay)}${tail}`}>
      <CalendarClock size={13} /> Due {nextWord} <b>{nextIds}</b>{nextFirst && <em className="qchip-when">{next.some((s) => s.at !== nextFirst.at) ? "from " : ""}{timeLabel(nextFirst.at)}</em>}
    </button>}
  </>;
}
