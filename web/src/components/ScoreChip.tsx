import { Trophy } from "lucide-react";
import { tallyWords, type Tally } from "../lib/outreachScores";

// How a subject line / template did: "3 of 12 answered · 25% · 1 said no", with "Best so far" on the winner
// (lib/outreachScores.ts). Quiet text, one accent only for the best — it sits inside cards that already have a lot.
// Every piece carries its own "·" in front; the row is pulled left by one dot's width inside a clipping box, so the dot
// of whichever piece starts a line is hidden — a wrapped line never begins with a stray "·". Never pad .sc-chip (the
// dot would show in the padding): offset it with margin.

export function ScoreChip({ tally, best = false, className = "" }: { tally: Tally; best?: boolean; className?: string }) {
  const w = tallyWords(tally);
  return <span className={`sc-chip${tally.sent ? "" : " none"}${best ? " best" : ""}${className ? ` ${className}` : ""}`}>
    <span className="sc-row">
      {best && <span><span className="sc-best"><Trophy size={11} aria-hidden="true" />Best so far</span></span>}
      <span className="sc-main">{w.main}</span>
      {w.pct && <b className="sc-pct">{w.pct}</b>}
      {w.no && <span className="sc-no">{w.no}</span>}
    </span>
  </span>;
}
