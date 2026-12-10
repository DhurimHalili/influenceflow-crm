// Reads short email text (subject + Gmail's preview) for two questions the
// follow-up engine needs answered — rules only, no AI, nothing stored:
//
//   classifyIncoming — a message that came back on a conversation:
//     ''           a normal reply from them
//     'no'         they clearly said no themselves ("not interested", "Not at
//                  the moment.", "No, thanks") — Gmail moves them to Denied
//     'maybe_no'   it reads like a no but isn't certain ("probably not", "maybe
//                  later", "too busy right now") — flagged "Maybe not
//                  interested" for you to confirm; the status doesn't move
//     'team'       someone else on their side answered (manager, agency, team)
//     'auto'       an automatic answer (out of office, autoresponder) — not a reply
//     'managed_no' their management / an autoresponder turned it down. The person
//                  never saw it: reach them on another channel, never mark Denied.
//     'reaction'   an emoji reaction ("👌 Sam reacted via Gmail"): they saw it,
//                  but there are no words — never a reply, nothing to answer.
//   ('ok' is stored when you confirm a flagged reply was not a no; it reads as '').
//
//   isAck — a message that only acknowledges ("Thanks!", "Got it, talk soon"):
//     still a reply, but once someone is signed or on your roster it doesn't
//     need an answer.
//
//   myReplyIntent — your answer to someone who emailed you first (an inbound
//     lead): 'yes' (sure, send your media kit, let's talk), 'no' (not a fit,
//     we'll pass) or '' when it isn't clear.
//
// Shared by gmail-sync and the app (web/src/lib/replyReader.ts re-exports it).

export type IncomingKind = "" | "no" | "maybe_no" | "team" | "auto" | "managed_no" | "reaction";
/** Bump when the rules below change: stored replies are read again with the new rules. */
export const READER_VERSION = 9;
/** Came from their side but isn't a reply: an autoresponder, or an emoji reaction. */
export const notAReply = (kind: string | null | undefined) => kind === "auto" || kind === "reaction";
export type ReplyIntent = "yes" | "no" | "";

/** Drops the quoted thread: "On Thu, Oct 29, 2026 at 9:28 PM X <x@y> wrote: …", "From: …", "-----Original Message-----". */
export function stripQuoted(text: string) {
  const s = String(text || "").replace(/[\u2018\u2019\u02BC]/g, "'").replace(/\s+/g, " ").trim();
  // Gmail's preview often stops before "wrote:" — a dated "On Wed, Nov 4, 2026 …" is enough.
  const cut = [...QUOTE_HEADS, ...DISCLAIMER]
    .map((re) => s.search(re))
    .filter((i) => i >= 0);
  return (cut.length ? s.slice(0, Math.min(...cut)) : s).trim();
}

// Where the quoted thread starts, in the languages creators write in: "On … wrote:", "Em … escreveu:", "El …
// escribió:", "Le … a écrit :", "Am … schrieb …:", "Il … ha scritto:", "Op … schreef …:", "W dniu … napisał(a):",
// "Den … skrev …:", "… tarihinde … yazdı:", Outlook's "From: … Sent:" / "De : … Envoyé :" / "Von: … Gesendet:".
const QUOTE_HEADS = [
  /\bOn [^?!]{4,200}? wrote:/i,
  /\bOn (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? (?:[A-Z][a-z]{2,8}\.? \d{1,2}|\d{1,2} [A-Z][a-z]{2,8}\.?),? \d{4}\b/,
  /-{2,} ?(?:Original Message|Forwarded message|Mensagem original|Mensaje original|Message d'origine|Ursprüngliche Nachricht|Messaggio originale|Oorspronkelijk bericht) ?-{2,}/i,
  /_{8,} ?(?:From|De|Von|Da|Van|Od|Från|Kimden):/i,
  /\b(?:From|De|Von|Da|Van|Od|Från|Kimden) ?: [^\n]{0,160}?(?:Sent|Enviado|Envoyé|Gesendet|Inviato|Verzonden|Wysłano|Skickat|Gönderildi|Date|Data|Datum|Fecha|Tarih) ?: /i,
  /\bLe [^?!]{4,200}? a écrit ?:/i,
  /\bAm [^?!]{4,200}? schrieb\b/i,
  /\b(?:Em|No dia) [^?!]{4,200}? escreveu:/i,
  /\bEl [^?!]{4,200}? escribió:/i,
  /\bIl [^?!]{4,200}? ha scritto:/i,
  /\bOp [^?!]{4,200}? (?:schreef|heeft [^?!]{0,80}? geschreven)\b/i,
  /\bW dniu [^?!]{4,200}? napisał(?:a|\(a\))?:/i,
  /\bDen [^?!]{4,200}? skrev\b/i,
  /\btarihinde [^?!]{0,200}?(?:şunu )?yazdı:/i,
];
// A company footer is not their answer ("If you are not the intended recipient, please delete this email" is not
// a request to stop emailing them).
const DISCLAIMER = [
  /\b(?:this|the information in this) (?:e-?mail|message|communication)(?: and any (?:files|attachments)[^.]{0,40})? (?:is|are|may be|may contain|contains?) (?:strictly )?(?:confidential|privileged|intended (?:only|solely))/i,
  /\b(?:confidentiality notice|disclaimer)\s*:/i,
  /\bif you (?:are not|have received this (?:e-?mail|message|communication) in error)\b/i,
  /\bthe (?:content|contents) of this (?:e-?mail|message) (?:is|are) confidential\b/i,
];

/** An emoji reaction sent as an email: "👌 Sam reacted via Gmail", "Sam reacted to your message". */
export function isReaction(text: string) {
  const head = stripQuoted(text).slice(0, 140);
  // The whole message is the reaction line: an emoji, a name, "reacted via Gmail".
  if (/^[^.!?,]{0,60}\breacted (?:via gmail|to your (?:message|email))\b/i.test(head)) return true;
  // Gmail writes that line in the reader's language (Ancient Gameplays, Dec 9 2026: "🙏 Ancient Gameplays reagiu
  // através do Gmail"): an emoji first, then — before any sentence ends — "Gmail" and a word for "reacted".
  const line = head.split(/[.!?\n]/)[0].slice(0, 110);
  return /^\s*\p{Extended_Pictographic}/u.test(head) && /\bGmail\b/.test(line) && REACTED.test(line);
}
// "reacted" in the languages Gmail writes it in: reagiu / reaccionó / a réagi / hat … reagiert / ha reagito /
// heeft gereageerd / reagerade / zareagował / reagoval / tepki verdi.
const REACTED = /(?:react|reag|reacc|réag|reakc|reakt|tepki)/i;

const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
// "If you're not interested, no worries" / "Not interested?" are not a no.
// A polite "…I'll reach out if something comes up" after the no is not a condition on it (nor is a preview cut off
// right after "if"): that clause is dropped before the check.
const COURTESY_IF = /\b(?:if|when|should)\s+(?:something|anything|there(?:'s| is| are)|(?:an?|the)\s+(?:opportunity|spot|slot|need)|(?:i|we)\s+(?:ever\s+)?(?:change|have|get|find|need)|things?\s+change|that\s+changes|anything\s+changes|plans\s+change|you\s+ever)\b[^,.;!?]*|\b(?:if|unless|whether)\s*$/gi;
const conditional = (s: string) => { const t = s.replace(COURTESY_IF, " "); return /\b(if|unless|whether|in case)\b/i.test(t) || /\?\s*$/.test(t); };

const DECLINE = [
  /\b(?:we|i)(?:'?re| are| am|'?m)? (?:not|no longer) (?:interested|looking|taking|accepting|able|in a position)\b/i,
  /\bnot (?:interested|a (?:good |great )?fit|the right fit|for us|for me|something (?:we|i)(?:'re| are| am|'m)? (?:interested|looking))\b/i,
  /\b(?:will|have to|going to|gonna|must|'ll) (?:have to )?(?:pass|decline)\b/i,
  /\b(?:we|i) (?:will|'ll|must|have to|need to)? ?(?:pass|decline)(?: on)?\b/i,
  /\bno,? thank(?:s| you)\b/i,
  /\b(?:respectfully |politely |kindly )?declin(?:e|ing)\b/i,
  /\bdo(?:es)? not (?:follow up|respond) (?:on|to) (?:rejection|declined)/i,
  /\b(?:can(?:'|no)t|cannot|won't be able to|unable to) (?:take (?:this|it|on)|work with|do (?:this|it)|accept|help|move forward|proceed)\b/i,
  /\bnot (?:at (?:this|the) (?:time|moment|point)|at (?:the )?present|right now|for now|this time|currently|today,? thanks?)\b/i,
  /\bnot (?:really |that |too |very |super |particularly |overly )interested\b/i,
  /\b(?:i'?ll|we'?ll|i will|we will|gonna|going to) (?:have to )?(?:pass|skip)\b/i,
  /\b(?:pass|skip)(?:ing)? (?:for now|on this|this (?:one|time))\b/i,
  /\b(?:does|do)(?:n't| not) (?:fit|suit|align with|match|work for) (?:us|me|my|our)\b/i,
  /\b(?:not|isn't|is not) (?:something|anything) (?:i|we)(?:'d| would| am| are|'m|'re| can| could)? (?:be able to )?(?:do|be interested|interested|want|looking|take on|help with)/i,
  /\b(?:i|we) (?:don't|do not|won't|will not) (?:do|take|accept|work with) (?:sponsor|brand|paid|promo|ad|collab)/i,
  /\bnot (?:taking on|accepting) (?:new|any|more)\b/i,
  /\bwe(?:'ve| have) decided (?:not|to go)\b/i,
  /\b(?:i'?ll|we'?ll|i will|we will|i'?m going to|we'?re going to|gonna|have to|must)? ?sit (?:this|it|that) (?:one )?out\b/i,
  /\b(?:hard|firm) pass\b/i,
  /\b(?:i|we) (?:will|'ll|have to|must|need to|'m going to|'re going to|am going to|are going to)? ?(?:have to )?say no\b/i,
  /\b(?:i|we) (?:don't|do not) want to (?:do|take part|participate|work with|be part)\b/i,
  /\bnot (?:doing|taking|accepting|working on|open to|looking for|interested in) (?:any |new |more )?(?:sponsor\w*|brand (?:deals?|work|partnerships?)|paid (?:content|work|promotions?|collab\w*)|collab\w*|partnerships?|promotions?|ads?|integrations?)\b/i,
  /\bno interest\b|\b(?:i|we) (?:have|has) no interest\b/i,
  // Other languages creators answer in.
  /(?<!\p{L})(?:não (?:tenho|temos|estou|estamos) (?:interesse|interessad[oa]s?)|sem interesse|não,? obrigad[oa]|vou (?:recusar|passar)|vamos (?:recusar|passar))(?!\p{L})/iu,
  /(?<!\p{L})(?:no (?:me|nos) interesa|no (?:estoy|estamos) interesad[oa]s?|no,? gracias|vamos a pasar|voy a pasar|paso,? gracias)(?!\p{L})/iu,
  /(?<!\p{L})(?:kein(?:e|en)? interesse|nicht interessiert|nein,? danke|wir (?:verzichten|lehnen ab|müssen absagen)|ich (?:verzichte|lehne ab|muss absagen))(?!\p{L})/iu,
  /(?<!\p{L})(?:pas intéressée?s?|ne (?:suis|sommes) pas intéressée?s?|ça ne (?:m|nous)'?intéresse pas|non,? merci|je (?:vais )?(?:passe|décline)|nous (?:allons )?(?:passer|déclin(?:er|ons)))(?!\p{L})/iu,
  /(?<!\p{L})(?:non (?:sono|siamo) interessat[oaie]|non (?:mi|ci) interessa|no,? grazie|passo,? grazie)(?!\p{L})/iu,
  /(?<!\p{L})(?:geen interesse|niet geïnteresseerd|nee,? (?:bedankt|dank je|dank u))(?!\p{L})/iu,
  /(?<!\p{L})(?:[iİ]lgilenmiyorum|[iİ]lgilenmiyoruz|[iİ]lgilenmiyor|[iİ]stemiyorum|hayır,? teşekkür)(?!\p{L})/iu,
  /(?<!\p{L})(?:nie (?:jestem|jesteśmy) zainteresowan[iya]|nie interesuje (?:mnie|nas)|nie,? dziękuj[eę])(?!\p{L})/iu,
  /(?<!\p{L})(?:inte intresserad[e]?|nej,? tack|ikke interesseret|nei,? takk)(?!\p{L})/iu,
];

// Machine-only wording: an autoresponder said it, whatever else the text says.
const AUTO_TEXT = [
  /\b(?:this is an? )?automat(?:ed|ic) (?:reply|response|message|email)\b/i,
  /\bauto[- ]?(?:reply|response|responder)\b/i,
  /\b(?:this|the) (?:inbox|mailbox|email address) is not monitored\b/i,
  /\bplease do not reply to this (?:email|message)\b/i,
  /\bwe do not follow up on rejection/i,
  /\bwe(?: have|'ve)? received your (?:email|message|inquiry|enquiry|request|information|application|submission) and (?:will|we'll)\b/i,
  /\bthank(?:s| you) for (?:your|reaching out|contacting)[^.]{0,80}\b(?:we will|we'll|someone will) (?:get back|respond|review)\b/i,
  /\babwesenheitsnotiz\b/i,
];

// Out-of-office wording (owner, Dec 8 2026 — "make sure out-of-office emails never count as a brand's reply"). Mail
// clients usually mark these with a header; when one doesn't, the words have to tell. A person can write the same
// words in a real answer ("I'm travelling until Monday, but yes — send the rates"), so these count only when the
// rest isn't an answer (see `looksAutomated`).
const OOO_TEXT = [
  /\bout of (?:the )?office\b/i,
  /\b(?:i am|i'm|i will be|i'll be|i am currently|i'm currently) (?:currently )?(?:away|off|out|travel(?:l)?ing|abroad|offline|unavailable|on (?:\w+ ){0,2}(?:leave|vacation|holidays?|pto|sabbatical|(?:a )?business trip|annual leave))\b/i,
  /\b(?:i am|i'm) (?:currently )?(?:ooo|oof)\b/i,
  /\b(?:on|in) (?:parental|maternity|paternity|sick|annual|medical|family|garden|study|bereavement) leave\b/i,
  /\b(?:limited|no|restricted|intermittent|sporadic|reduced) access to (?:my )?(?:e-?mails?|inbox|messages|the internet)\b/i,
  /\b(?:upon|on|after) my return\b/i,
  /\b(?:i will|i'll|will) (?:respond|reply|get back to you|answer|be back)\b[^.!?]{0,50}\b(?:when|once|as soon as) i(?:'m| am)? (?:back|return)/i,
  /\bback (?:in the office|at (?:my desk|work)|online)\b/i,
  /\bfor (?:urgent|immediate|time[- ]sensitive) (?:matters|requests|inquiries|enquiries|questions|issues|support)\b/i,
  // Other languages brands write in (the rest of the email is often English).
  /\bich bin (?:bis|vom|ab|derzeit|zurzeit|momentan|aktuell|leider|nicht)\b(?:[^.!?]|\d\.){0,60}(?:abwesend|nicht im (?:büro|haus)|außer haus|im urlaub|in elternzeit)/i,
  /\b(?:estoy|estaré|me encuentro) (?:fuera de la oficina|de vacaciones|ausente)/i,
  /\bje suis (?:actuellement |absente? |en )?(?:absente?|congés?|vacances|en dehors du bureau|en congé)/i,
  /\bik ben (?:momenteel |tot en met |tot |niet )?[^.!?]{0,30}(?:afwezig|met vakantie|op vakantie|niet op kantoor|met verlof)/i,
  /\bsono (?:attualmente )?(?:fuori (?:ufficio|sede)|in ferie|assente)/i,
  /\bestou (?:fora do escritório|de férias|ausente)/i,
  /\b(?:jag är|jeg er|jeg har) (?:[^.!?]{0,20})?(?:på semester|ledig|tjänstledig|föräldraledig|på ferie|fraværende|ikke på kontoret|på barsel|i barselsorlov)/i,
  /\bolen (?:\S+ )?(?:lomalla|poissa|vanhempainvapaalla|äitiyslomalla|isyyslomalla)/i,
];
// The subject line mail clients put on an automatic answer, in the languages brands write in.
const AUTO_SUBJECT = /^\s*(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response|responder)|autoreply|out of (?:the )?office|ooo|away from (?:the )?office|abwesen(?:heit(?:snotiz)?|d)|automatische antwort|réponse automatique|absence du bureau|absent(?:e)?|respuesta automática|fuera de la oficina|risposta automatica|fuori (?:sede|ufficio)|resposta automática|automatisch antwoord|afwezig|autosvar|frånvaro|fravær|automaattinen vastaus|poissa|automatyczna odpowiedź|automatická odpověď|automatikus válasz|otomatik yanıt|automatski odgovor|αυτόματη απάντηση|автоматический ответ|автоматична відповідь|自动回复|自動回覆|自動返信|自動応答|자동 ?회신|자동 ?응답)(?=$|[\s:：\-–—(\[])/i;

/** An out-of-office by its words (subject or text). */
export function outOfOffice(input: { subject?: string; text?: string }) {
  const subject = input.subject || "";
  if (/^\s*(?:out of (?:the )?office|ooo|away from (?:the )?office|abwesen|absence du bureau|fuera de la oficina|fuori (?:sede|ufficio)|afwezig|frånvaro|fravær|poissa)/i.test(subject)) return true;
  const text = stripQuoted(input.text || "");
  return OOO_TEXT.some((re) => re.test(text));
}

/** The text also answers you ("…but yes, send the rates"): a person wrote it, not an out-of-office. */
const realAnswer = (text: string) => brandInterest(text) || /\b(?:yes|yeah|yep|sure thing|absolutely|count (?:me|us) in|sounds (?:good|great|interesting))\b/i.test(text);

/** Gmail-style headers (any case) that mark machine-sent mail. */
export function automatedByHeaders(headers: Record<string, string>) {
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) h[k.toLowerCase()] = String(v || "").toLowerCase();
  if (h["auto-submitted"] && h["auto-submitted"] !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-autoresponse"]) return true;
  return /\b(auto_reply|auto-reply|autoreply)\b/.test(h["precedence"] || "");
}

export function looksAutomated(input: { headers?: Record<string, string>; subject?: string; text?: string }) {
  if (automatedByHeaders(input.headers || {})) return true;
  if (AUTO_SUBJECT.test(input.subject || "")) return true;
  const text = stripQuoted(input.text || "");
  if (AUTO_TEXT.some((re) => re.test(text))) return true;
  return OOO_TEXT.some((re) => re.test(text)) && !realAnswer(text);
}

// A whole answer that is just "No." / "Nope" / "Nah, thanks" (after a greeting) —
// never "No problem", "No worries", "No rush" or "No way!".
const GREETING = /^(?:hi|hey|hello|dear|yo)\b[^,.!]{0,30}[,.!]?\s*/i;
const BARE_NO = /^(?:no|nope|nah|não|nein|nee|nej|hayır|nie)(?!\p{L})(?!\s*(?:problem|worries|worry|rush|doubt|need|way|issue|pressure|stress|hard))[\s,.!-]*(?:(?:thank(?:s| you)|sorry|obrigad[oa]|gracias|danke|merci|grazie|bedankt|tack|teşekkürler|dziękuję)[^.?!]{0,20})?[\s,.!-]*(?:sorry)?[.!]*$/iu;
const bareNo = (s: string) => BARE_NO.test(s.replace(GREETING, "").trim());
/**
 * The whole answer is the bare no: "No." / "No, thanks. Best, Sam" — not "No. The video goes live Friday." (an answer
 * to some other question). "Yeah no" is a no too.
 */
const YEAH_NO = /^(?:yeah|yes|ok(?:ay)?),?\s+no(?!\s+(?:problem|worries|worry|rush|doubt))\b/i;
function bareAnswer(all: string[]) {
  const i = all.findIndex((s) => bareNo(s) || YEAH_NO.test(s.replace(GREETING, "").trim()));
  if (i < 0) return false;
  const rest = all.filter((_, j) => j !== i).map((s) => s.replace(GREETING, "").trim()).filter(Boolean);
  return rest.every((s) => isAck(s) || s.split(/\s+/).length <= 3);
}

// "Lose my email", "remove us from your list", "stop emailing me": a no even
// when it's phrased politely as an "if" ("If you could remove us from your
// mailing list we'd appreciate it").
const STOP = [
  /\b(?:lose|loose|delete|remove|forget) (?:my|our|this) (?:email|e-mail|address|contact|number)/i,
  /\bremove (?:me|us) from (?:your|the|this|any) (?:mailing |email |e-mail |contact |outreach )?(?:list|lists|database)/i,
  /\b(?:take|drop|leave) (?:me|us) off (?:your|the|this) (?:mailing |email |e-mail |contact )?list/i,
  /\b(?:stop|quit) (?:emailing|e-mailing|contacting|messaging|spamming|reaching out to|sending (?:me|us)) ?(?:me|us)?\b/i,
  /\b(?:don't|do not|please don't|never) (?:email|e-mail|contact|message) (?:me|us)(?: again| anymore| any more)?\b/i,
  /\bunsubscribe (?:me|us)\b/i,
];

// Someone writing FOR the creator: a team inbox (partnerships@, management@…),
// or a signature with a job title. Their "no" is the team's, not the creator's:
// "Managed · DM them", never Denied.
const TEAM_INBOX = /^(?:partnerships?|partner|management|mgmt|talent|agency|bookings?|collabs?|collaborations?|sponsorships?|sponsors?|brand-?deals?|branddeals|deals|team|campaigns?|marketing|pr|press|representation)(?:[._+-]|$)/i;
const TEAM_VOICE = [
  /\b(?:partnerships?|talent|brand|business|marketing|creator|influencer|account|campaign|sponsorships?|social media) (?:manager|coordinator|lead|director|associate|executive|specialist|team|agent)\b/i,
  /\b(?:talent|business|brand) (?:agent|rep|representative)\b/i,
  /\bon behalf of\b/i,
  /\b(?:i|we) (?:manage|represent|look after|handle (?:the )?(?:partnerships|bookings|brand deals) for)\b/i,
  /\b(?:his|her|their) (?:manager|agent|management|team|agency)\b/i,
  /\bmanagement team\b/i,
];
/** Written by their team, not the creator: a team inbox or a manager's signature. */
export function teamVoice(from: string, text: string) {
  const local = String(from || "").toLowerCase().split("@")[0] || "";
  if (local && TEAM_INBOX.test(local)) return true;
  const body = stripQuoted(text);
  return TEAM_VOICE.some((re) => re.test(body));
}

// Reads like a no, but a person could still mean "later" — flagged, never applied.
const MAYBE_NO = [
  /\b(?:probably|likely|maybe|perhaps) not\b/i,
  /\bi don't think (?:so|it(?:'s| is| would| will)|this|that|we|i)\b/i,
  /^(?:not really)\b/i,
  /\bmaybe (?:later|next time|another time|in the future|down the (?:road|line)|some other time)\b/i,
  /\b(?:too|very|really|super|pretty|extremely|quite) busy\b/i,
  /\b(?:fully|completely) booked\b|\bbooked (?:up|out|solid)\b/i,
  /\bno (?:budget|bandwidth|capacity|room|time) (?:for|right|at|now|this)/i,
  /\b(?:don't|do not|doesn't|does not) have (?:the )?(?:budget|bandwidth|capacity|time)\b/i,
  /\bnot (?:a|our|my) (?:priority|focus)\b/i,
  /\b(?:bad|wrong) timing\b|\btiming (?:isn't|is not|is off|doesn't work)\b/i,
  /\b(?:reach out|circle back|check back|try (?:me|us) again|ask (?:me|us) again|contact (?:me|us) again)\b[^.]{0,30}\b(?:later|next (?:year|month|quarter)|in (?:a few|a couple|\d+|the new) |another time|future|q[1-4])/i,
  // "Unfortunately I'm travelling…" is not a no on its own; "unfortunately, we'll pass" is caught by DECLINE.
  /\bunfortunately,? (?:we|i)(?:'re| are| am|'m|'ll| will| can(?:'|no)t| won't| have| don't)\b/i,
  // "We're good, thanks" / "I'm all set" at the end of a sentence — "we're good with $500" is a yes, not this.
  /\b(?:we'?re|we are|i'?m|i am) (?:good|all set|ok(?:ay)?|fine)(?:,? (?:thanks|thank you|for now))?[.!]*$/i,
  /\bnot sure (?:(?:this|it|that)(?:'s| is| would be) (?:for (?:me|us)|a (?:good )?fit|right)|(?:i|we)(?:'m|'re| am| are)? interested)/i,
  /\b(?:i|we) (?:don't|do not) think (?:i|we)(?:'ll| will| can| could)? (?:be able to|do|make|take)\b/i,
];

/** "no" (clear), "maybe" (reads like a no, not certain) or "" for their answer. */
export function declineLevel(text: string, openDoor = true): "no" | "maybe" | "" {
  const all = sentences(stripQuoted(text));
  if (all.some((s) => STOP.some((re) => re.test(s)))) return "no";
  const parts = all.filter((s) => !conditional(s));
  if (parts.some((s) => DECLINE.some((re) => re.test(s))) || bareAnswer(all)) {
    // "Not right now — but send me your media kit" is a door left open: only maybe.
    const open = openDoor && all.some((s) => OPEN_DOOR.some((re) => re.test(s)));
    // "I can't accept $500, my rate is $800" / "we'll pass at that rate" is a counter, and "Sounds great, but
    // unfortunately not this month" is a yes with a timing problem: never a clear no (owner, Dec 10 2026).
    return open || (openDoor && (talksPrice(all) || strongYes(all))) ? "maybe" : "no";
  }
  // "Fully booked — our value is €850, if that's okay": a counter with their price, not a maybe-no.
  if (parts.some((s) => MAYBE_NO.some((re) => re.test(s.replace(GREETING, ""))))) return all.some((s) => MONEY_SAID.test(s)) ? "" : "maybe";
  return "";
}

// A number with a currency, or the words of a price talk: the "no" is about the price, not the collaboration.
const MONEY_SAID = /(?:[$€£¥₹]|\b(?:usd|eur|gbp|cad|aud|chf|brl|try|pln|sek|dkk|nok)\b)\s?\d|\d[\d.,]*k?\s?(?:[$€£¥₹]|\b(?:usd|eur|euros?|dollars?|gbp|pounds?|cad|aud|chf|brl|reais|lira|tl|zł|pln|kr|sek|dkk|nok)\b)/i;
const PRICE_TALK = /(?:[$€£¥₹]|\b(?:usd|eur|gbp|cad|aud|chf|brl|try|pln|sek|dkk|nok)\b)\s?\d|\d[\d.,]*k?\s?(?:[$€£¥₹]|\b(?:usd|eur|euros?|dollars?|gbp|pounds?|cad|aud|chf|brl|reais|lira|tl|zł|pln|kr|sek|dkk|nok)\b)|\b(?:rate|rates|price|pricing|fee|fees|minimum|counter(?:offer)?|cpm|that (?:amount|number)|the (?:amount|number))\b/i;
const talksPrice = (parts: string[]) => parts.some((s) => PRICE_TALK.test(s)) && !parts.some((s) => FAREWELL.test(s));
// They closed the conversation ("I wish you all the best with the campaign", "good luck with it"): a no, whatever
// the price said before it.
const FAREWELL = /\b(?:(?:i|we) wish you (?:all the |the )?best|all the best with (?:the|your) (?:campaign|project|search)|(?:good|best of) luck (?:with|on|in) (?:the|your) (?:campaign|project|search|outreach))\b/i;
// A clear yes somewhere in the same answer ("Sounds great! Unfortunately I'm booked until March").
const STRONG_YES = /\b(?:(?:would|could|does|do|might) work\b|works\b|is fine\b|sounds (?:good|great|perfect|amazing|awesome)|happy to (?:do|help|work|collab|take|go|join|be)|glad to|would love|i'd love|we'd love|love to|count (?:me|us) in|let'?s (?:do|go|make)|i'?m in\b|we'?re in\b|works for (?:me|us)|(?:i|we) (?:can|could) do (?:it|this|that)|definitely (?:interested|down)|(?:i'?m|we'?re) (?:down|interested|keen))\b/i;
// Read clause by clause: "Not interested in a short, happy to do the integration though" has a yes in it.
const clauses = (parts: string[]) => parts.flatMap((s) => s.split(/[,;:]|\b(?:but|however|though|although|instead)\b/i)).map((c) => c.trim()).filter(Boolean);
const strongYes = (parts: string[]) => clauses(parts).some((c) => STRONG_YES.test(c) && !/\b(?:not|never|no longer)\b|n't\b/i.test(c.replace(/\bnot only\b/gi, "")));

/**
 * After the AI's reading: a "no" that names a price or also says yes is held as "maybe_no" for you to confirm —
 * Denied only for a no with nothing else in it.
 */
export function guardNo(kind: IncomingKind, text: string): IncomingKind {
  if (kind !== "no") return kind;
  const all = sentences(stripQuoted(text));
  if (all.some((s) => STOP.some((re) => re.test(s)))) return kind;
  return talksPrice(all) || strongYes(all) || all.some((s) => OPEN_DOOR.some((re) => re.test(s))) ? "maybe_no" : kind;
}

export function declined(text: string) {
  return declineLevel(text) === "no";
}
/** Your own answer: a no is a no, whatever else it mentions. */
const youDeclined = (text: string) => declineLevel(text, false) === "no";

/**
 * A message from their side of a conversation. `fromOther` = it came from an
 * address that isn't theirs (matched by thread): a manager, agency or team.
 */
export function classifyIncoming(input: { headers?: Record<string, string>; subject?: string; text?: string; fromOther?: boolean; from?: string; brand?: boolean }): IncomingKind {
  if (isReaction(input.text || "")) return "reaction";
  const auto = looksAutomated(input);
  const level = declineLevel(`${input.text || ""}`);
  // A brand's partnerships@ inbox or a colleague in the thread IS the brand: their no is the brand's no.
  const team = !input.brand && (input.fromOther || teamVoice(input.from || "", input.text || ""));
  if ((auto || team) && level === "no") return "managed_no";
  if (auto) return "auto";
  if (team) return "team";
  return level === "no" ? "no" : level === "maybe" ? "maybe_no" : "";
}

const YES = [
  /\b(?:sure|absolutely|definitely|of course|sounds (?:good|great|interesting|perfect)|count (?:me|us) in|happy to|glad to|would love|i'd love|we'd love|love to|let'?s (?:do|talk|chat|connect|set|get|hop|jump|book|go)|deal\b)/i,
  /\b(?:interested|keen|excited)\b/i,
  /\b(?:media ?kit|rate ?card|your rates|rates for|pricing|price list|deck|case stud(?:y|ies)|analytics|demographics|insights)\b/i,
  /\b(?:book|schedule|set up|hop on|jump on|have) a (?:quick )?(?:call|chat|meeting)\b/i,
  /\b(?:tell|send|share)(?: me| us)? (?:more|over|your|some|the details)\b/i,
  /\bmore (?:details|info|information)\b/i,
  /^(?:yes|yeah|yep|ok(?:ay)?)\b/i,
];

// Asking for more in the same answer keeps the door open ("not right now —
// send me your media kit"). A thank-you for something already sent doesn't.
const OPEN_DOOR = [
  /\b(?:send|share|forward|email)(?: me| us)?(?: over)? (?:your|the|a|some) (?:media ?kit|rate ?card|rates|deck|details|brief|info)/i,
  /\b(?:can|could|would) you (?:send|share|tell)\b/i,
  /\blet'?s (?:talk|chat|connect|stay in touch|keep in touch|hop on|jump on|book|set up)\b/i,
  /\b(?:book|schedule|set up|hop on|jump on|have) a (?:quick )?(?:call|chat|meeting)\b/i,
  /\bkeep (?:me|us) (?:posted|updated|in the loop)\b/i,
  /\bwhat(?:'s| is) (?:the|your) (?:budget|offer|rate)\b/i,
  // "I don't do sponsorships, only affiliate deals" / "…but we could do a short": something else is on the table.
  /\bonly (?:do|doing|accept|accepting|take|taking|work with|offer|offering)\b/i,
  /\b(?:but|however|instead),? (?:i|we) (?:could|can|would|might|do|'d)\b/i,
  /\b(?:i'?ll|we'?ll|i will|we will) (?:be sure to |definitely |surely |gladly )?(?:reach out|get in touch|let you know|keep you in mind|come back to you|circle back)\b/i,
  // "Not interested right now, but feel free to reach out next year": they asked to be asked again.
  /\b(?:reach out|circle back|check back|try (?:me|us) again|ask (?:me|us) again|contact (?:me|us)|get in touch|hit (?:me|us) up)(?: again)?\b[^.]{0,30}\b(?:later|next (?:year|month|quarter|season)|in (?:a few|a couple|\d+|the new) |another time|(?:the )?future|q[1-4])/i,
];

// Words that only acknowledge. What's left after them (and small filler words)
// must be next to nothing — a first name, a sign-off.
const ACK_WORDS = /\b(?:thank(?:s| you)(?: so much| very much| a lot| again)?|thx|got it|noted|received|perfect|great|awesome|amazing|wonderful|excellent|cool|nice|super|lovely|sounds (?:good|great|perfect|fine)|ok(?:ay)?|will do|(?:talk|speak|chat) soon|look(?:ing)? forward(?: to (?:it|this|that|working (?:together|with (?:you|u|you all|you guys))|hearing from you|collaborating|the collab(?:oration)?|our collab(?:oration)?))?|can'?t wait|cheers|appreciate (?:it|that|this|you)|much appreciated|you too|have a (?:great|good|nice|lovely) (?:day|weekend|one|evening|week)|all good|no (?:worries|problem|rush)|sure(?: thing)?|(?:best|kind|warm)(?: regards| wishes)?|regards|sincerely)\b/gi;
const ACK_FILLER = new Set("for the a an and to it that this so very much i we you your my me us all everything update updates info information details heads up letting know getting back quick fast reply response email message note confirmation confirming sharing sending again really too with soon then".split(" "));
/**
 * Only an acknowledgement: "Thanks!", "Got it, talk soon", "Perfect, thank you
 * for the update". No question, nothing new said. It is still a reply — but
 * with someone already signed or on your roster it doesn't need an answer.
 */
// A phone's sign-off ("Sent from Outlook for iOS", "Sent from my iPhone", "Get Outlook for Android") is not words.
const MOBILE_SIG = /\b(?:sent from (?:my )?|get )(?:outlook|iphone|ipad|android|samsung[\w ]{0,20}|galaxy[\w ]{0,20}|mobile|gmail|yahoo mail|mail)(?: for (?:ios|android|iphone))?\b/gi;
export function isAck(text: string) {
  const body = stripQuoted(text).replace(MOBILE_SIG, " ").replace(/\s+/g, " ").trim().replace(GREETING, "");
  if (!body || body.length > 180 || body.includes("?")) return false;
  const rest = body.replace(ACK_WORDS, " ");
  if (rest === body) return false;
  const left = rest.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w && !ACK_FILLER.has(w));
  return left.length <= 2;
}

/** What your answer to an inbound lead means: take them on, turn them down, or unclear. */
export function myReplyIntent(text: string): ReplyIntent {
  const body = stripQuoted(text);
  if (!body) return "";
  const parts = sentences(body);
  if (youDeclined(body)) return "no";
  if (parts.some((s) => YES.some((re) => re.test(s)))) return "yes";
  return "";
}

/**
 * The date of the message an email quotes ("On Thu, Oct 29, 2026 at 9:28 PM … wrote:"),
 * when it is your own address being quoted. Used to spot a scheduled follow-up
 * that bumps your old email after they already answered. Null when unknown.
 */
export function quotedOwnDate(text: string, own: string[]): Date | null {
  const m = /\bOn ((?:[A-Z][a-z]{2},? )?[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4})(?:,? at)? (\d{1,2}:\d{2}(?: ?[AP]M)?)[^]{0,140}?wrote:/i.exec(String(text || ""));
  if (!m) return null;
  const quoted = m[0].toLowerCase();
  if (!own.some((addr) => addr && quoted.includes(addr.toLowerCase()))) return null;
  const d = new Date(`${m[1].replace(/^[A-Za-z]{3},? /, "")} ${m[2]}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// A brand wanting more: "send over some options", "which creators do you have", "what are their rates",
// "let's set up a call", "sounds interesting". Asked in their own words, not a thank-you.
const INTEREST = [
  /\b(?:we(?:'re| are)|i(?:'m| am)|we'd be|i'd be|would be|definitely|very|really|quite|super) (?:interested|keen|open to (?:it|this|that|exploring|hearing|learning|seeing|a call))\b/i,
  /\b(?:sounds|looks|seems) (?:interesting|great|good|promising|exciting|like a (?:good|great) fit)\b/i,
  /\b(?:send|share|forward|email)(?: me| us)?(?: over)? (?:some|a few|your|the|more)? ?(?:options|creators|influencers|profiles|names|list|roster|media ?kits?|rate ?cards?|rates|prices|pricing|proposal|deck|details|info|information|stats|case stud(?:y|ies))\b/i,
  /\b(?:which|what) (?:creators|influencers|channels|talent)\b/i,
  /\b(?:who|which) (?:is|are|was|were) (?:the |this |these |your )?(?:creators?|influencers?|channels?|talent|youtubers?)\b/i,
  /\bhow much (?:would|will|does|do|is|are|did)\b/i,
  /\b(?:what|how) (?:would|does|do) (?:it|this|that|a (?:video|post|integration|campaign)) cost\b/i,
  /\b(?:audience|demographics|stats|statistics|analytics|insights|media ?kit|rate ?card)\b[^.!?]{0,20}\?/i,
  /\bwho (?:do you|did you|would you) (?:have|work with|recommend|suggest)\b/i,
  /\b(?:what are|what's|what is) (?:their|the|your) (?:rates?|prices?|pricing|fees?|costs?)\b/i,
  /\b(?:book|schedule|set up|arrange|hop on|jump on|have) a (?:quick |short |brief )?(?:call|chat|meeting|zoom|teams call)\b/i,
  /\blet'?s (?:talk|chat|connect|discuss|explore|set up|hop on|jump on|book)\b/i,
  /\b(?:tell|show) (?:me|us) more\b/i,
  /\b(?:we'd|we would|i'd|i would) (?:love|like) to (?:learn|hear|know|see|explore|discuss|talk|chat)\b/i,
];
/**
 * A brand's reply that says they want to hear more (owner's rule, Nov 30 2026): moves them to Interested.
 * Never a no, never a "maybe no", never a bare thank-you.
 */
export function brandInterest(text: string): boolean {
  const body = stripQuoted(text);
  if (!body || declineLevel(body) !== "" || isAck(body)) return false;
  if (POLITE_PARK.some((re) => re.test(body))) return false;
  return sentences(body).some((s) => !/\b(?:if|unless|whether|in case) (?:we|i)\b/i.test(s) && INTEREST.some((re) => re.test(s)));
}
// "We'll keep you on file", "we'll reach out if something comes up": polite, not interested.
const POLITE_PARK = [
  /\b(?:keep|have|put) (?:you|your (?:details|info|email|deck)) (?:on file|in mind|in our (?:records|database|list))\b/i,
  /\b(?:we'll|we will|i'll|i will) (?:reach out|get back to you|let you know|be in touch|contact you) (?:if|when|should|once) (?:something|anything|there's|there is|we have|a need|an opportunity|it fits)/i,
];

/** How a reply reads, for reports: 'yes' (interested), 'no' (declined) or '' (neither is clear). */
export function replyTone(text: string): "yes" | "no" | "" {
  const body = stripQuoted(text);
  if (!body) return "";
  const parts = sentences(body);
  if (declined(body)) return "no";
  if (parts.some((s) => YES.some((re) => re.test(s)))) return "yes";
  return "";
}

export type TeamRole = "manager" | "agent" | "agency" | "assistant" | "team";
export type Referral = { email: string; role: TeamRole };

const ROLE_WORDS: [TeamRole, RegExp][] = [
  ["manager", /\b(manager|management|managed by|mgmt)\b/i],
  ["agent", /\b(agent|talent rep|representative|rep)\b/i],
  ["agency", /\b(agency|network|mcn)\b/i],
  ["assistant", /\b(assistant|pa)\b/i],
  ["team", /\b(team|partnerships?|business (?:email|inquiries|enquiries)|bookings?|collabs?)\b/i],
];
const POINTING = /\b(reach out|contact|email|e-mail|write|forward|loop in|cc|cc'?d|copy|send (?:it|this|everything|details)|get in touch|speak|talk|handles?|deals with|looks after|go through|direct (?:it|this|all)|best (?:person|contact|way))\b/i;

/**
 * Someone pointing you to another address in their own words: "please reach
 * out to my manager Jane at jane@agency.com", "loop in my team (team@x.com)".
 * Only an address in the sender's own text (quotes cut off), next to a
 * pointing word AND a role word, that isn't theirs or yours. Null otherwise.
 */
export function referralOf(text: string, exclude: string[]): Referral | null {
  const body = stripQuoted(text).slice(0, 3000);
  const skip = new Set(exclude.map((e) => e.toLowerCase()));
  const own = new Set(exclude.map((e) => e.toLowerCase().split("@")[1]).filter(Boolean));
  for (const m of body.matchAll(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    const email = m[0].toLowerCase().replace(/\.$/, "");
    if (skip.has(email) || /^(no-?reply|noreply|notifications?|mailer-daemon)@/.test(email)) continue;
    // Your own company domain is your team, not theirs.
    if (own.has(email.split("@")[1]) && !/^(gmail|googlemail|outlook|hotmail|yahoo|icloud)\./.test(email.split("@")[1])) continue;
    const at = m.index || 0;
    const near = body.slice(Math.max(0, at - 140), at + email.length + 40);
    if (!POINTING.test(near)) continue;
    const role = ROLE_WORDS.find(([, re]) => re.test(near))?.[0];
    if (role) return { email, role };
  }
  return null;
}

/**
 * The rules' reading of a reply, checked by the AI (`readReply` in ai.ts).
 * The AI can confirm, sharpen or soften — a disagreement about a "no" becomes
 * "maybe_no" so you decide; it never turns a team's or an autoresponder's no
 * into a Denied, and an unsure answer (confidence < 0.6) changes nothing.
 */
export function mergeReading(rule: IncomingKind, ai: { answer: "declined" | "interested" | "neutral"; writer: "creator" | "team" | "automatic"; confidence: number } | null): IncomingKind {
  if (!ai || ai.confidence < 0.6 || rule === "auto" || rule === "managed_no" || rule === "reaction") return rule;
  const sure = ai.confidence >= 0.75;
  if (ai.writer === "automatic") return ai.answer === "declined" ? "managed_no" : sure && rule === "" ? "auto" : rule;
  if (ai.writer === "team" || rule === "team") return ai.answer === "declined" ? "managed_no" : "team";
  if (ai.answer === "declined") return sure ? "no" : rule === "" ? "maybe_no" : rule;
  if (ai.answer === "interested") return rule === "no" ? "maybe_no" : "";
  return rule === "no" && sure ? "maybe_no" : rule;
}
