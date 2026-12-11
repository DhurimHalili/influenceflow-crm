import { Clock3, Globe2, MapPin, Plus } from "lucide-react";
import { useMinute } from "../hooks/useMinute";
import { countryPlace, theirTime } from "../lib/countryPlace";

// Where an influencer is based, the same way in every view (owner, Dec 10 2026: "the country shows in the table, the
// board, the cards and the profile — even for the ones that don't have it, it has to look right"). The ISO code
// plate is the one the country picker uses, so a list of 40 reads at a glance without flags (emoji flags turn into
// two letters on Windows anyway). A value the picker doesn't list ("Kurdistan") keeps its own words behind a globe.

/** Plate + name. `none` decides how an empty country reads: quietly said ("No country"), or not at all. */
export function CountryTag({ country, none = "say", className = "" }: { country: string | null | undefined; none?: "say" | "hide"; className?: string }) {
  const place = countryPlace(country);
  if (!place) return none === "hide" ? null : <span className={`ctag is-none ${className}`} title="No country yet — add it in Edit profile, or Refresh YouTube reads the channel's"><i className="ctag-code" aria-hidden="true"><MapPin size={10} /></i><span className="ctag-name">No country</span></span>;
  return <span className={`ctag ${className}`} title={place.region ? `${place.name} · ${place.region}` : place.name}>
    <i className={`ctag-code${place.code ? "" : " is-free"}`} aria-hidden="true">{place.code || <Globe2 size={10} />}</i>
    <span className="ctag-name"><span className="sr-only">Based in </span>{place.name}</span>
  </span>;
}

/**
 * The profile's version: plate, name and region, then their clock — one zone shows its time, a country that spans
 * several shows the spread ("1:12–4:12 PM" across the US). Green while it's 8:00–22:00 there in every zone, the hours
 * Autopilot writes to influencers in; dashed when they're likely asleep. No country: one tap to add it.
 */
export function CountryLine({ country, youtube, onAdd, onUse }: { country: string | null | undefined; /** The channel's own country code (YouTube), offered when none is set. */ youtube?: string; onAdd: () => void; onUse: (name: string) => void }) {
  const now = useMinute();
  const place = countryPlace(country);
  const theirs = place ? null : countryPlace(youtube);
  // Their channel names a country you haven't saved (cleared by hand, or added before YouTube was read): one tap keeps it.
  if (theirs?.code) return <button type="button" className="ctag ctag-add is-suggest" onClick={() => onUse(theirs.name)} title={`Their YouTube channel lists ${theirs.name} — tap to save it as where they're based`}><i className="ctag-code" aria-hidden="true">{theirs.code}</i><span className="ctag-name">Use YouTube's: {theirs.name}</span></button>;
  if (!place) return <button type="button" className="ctag ctag-add" onClick={onAdd} title="Add where they're based — Autopilot then emails inside their day, and Match can weigh their market"><i className="ctag-code" aria-hidden="true"><Plus size={10} /></i><span className="ctag-name">Add country</span></button>;
  const time = theirTime(place, now);
  return <span className="ctag-line">
    <span className="ctag ctag-lg" title={place.region ? `${place.name} · ${place.region}` : place.name}>
      <i className={`ctag-code${place.code ? "" : " is-free"}`} aria-hidden="true">{place.code || <Globe2 size={11} />}</i>
      <span className="ctag-name"><span className="sr-only">Based in </span>{place.name}</span>
      {place.region && <span className="ctag-region">{place.region}</span>}
    </span>
    {time && <span className={`ctag-clock ${time.awake ? "awake" : "asleep"}`} title={`Their time now — ${time.detail}. ${time.awake ? "Inside 8:00–22:00 there: a good hour to write." : "Outside 8:00–22:00 there: they're likely asleep."}`}><Clock3 size={11} aria-hidden="true" />{time.clock}<span className="ctag-there"> there</span><span className="sr-only">{time.awake ? ", daytime" : ", night"}</span></span>}
  </span>;
}
