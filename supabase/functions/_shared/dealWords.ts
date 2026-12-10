// The words that decide whether an email CLOSES a deal (owner, Dec 10 2026: "100% accuracy — never Roster or
// Denied just because the system wasn't good enough; Claude reads first, but if the AI fails the CRM must still
// get it"). Rules only, pure, no I/O. Used by priceReader (agreements, plain yeses) and gmail-sync.
//
// A yes only counts when nothing around it takes it back:
//   negated      "$500 doesn't work for me", "not sure that works", "No deal", "isn't fine by me"
//   conditional  "works for me IF it's 30 s", "as long as", "once I see the brief", "pending approval"
//   a question   "$500 works?" — never a yes
//   pending      "Sounds good! I'll discuss it with him and get back to you", "let me check", "I'll think about it"
//   refused      "I can't do $1,400", "that's not doable", "we'll pass on $1,500", "too low"
// English plus the languages creators write in (pt, es, de, fr, it, nl, tr, pl, sv).

/** Polite phrases that look negative but aren't ("No problem", "can't wait", "don't hesitate"). Removed before the checks. */
const NOT_NEGATIVE = /\b(?:no\s+(?:problem|worries|worry|rush|stress|pressure|issue|doubt)|not\s+a\s+problem|can['’]?t\s+wait|cannot\s+wait|don['’]?t\s+hesitate|do\s+not\s+hesitate|(?:no|not)\s+(?:need|necessary)\s+to\s+(?:apologi[sz]e|worry)|(?:i|we)\s+don['’]?t\s+mind|wouldn['’]?t\s+miss\s+it|not\s+only|no\s+matter|nothing\s+else|(?:i|we)\s+don['’]?t\s+have\s+any\s+(?:other\s+|more\s+|further\s+)?questions|no\s+(?:other\s+|more\s+|further\s+)?questions|not\s+at\s+all,?\s+(?:happy|glad))\b/gi;

/** Something in the sentence turns a yes around: "doesn't work", "not sure", "no deal", "never". */
const NEGATION = /\b(?:not|never|neither|nor|no\s+longer|nope|nah|unsure|doubt(?:ful)?|hardly|no\s+(?:deal|way|thanks|thank\s+you|go))\b|n['’]t\b|^\s*no\b(?![-\s]*(?:problem|worries|rush))|(?<!\p{L})(?:não|nao|nunca|nein|nicht|kein(?:e|en)?|pas|jamais|non|niet|geen|nee|değil|hayır|olmaz|nie|inte|nej)(?!\p{L})/iu;

/**
 * Words that make the yes depend on something still open. HARD ones hold anywhere in a short email ("…if it's 30 s",
 * "subject to approval"); SOFT time words only hold inside the yes itself ("happy to go ahead at $500 ONCE I see the
 * brief"), because "we'll get back to you once we have the details" after a yes is just the next step.
 * "si," / "Si!" at the start is Spanish for yes, not "if".
 */
const HARD_CONDITION = /\b(?:if|only\s+if|unless|as\s+long\s+as|provided|providing|assuming|on\s+(?:the\s+)?condition|subject\s+to|pending|depending|depends|contingent|so\s+long\s+as|in\s+case)\b|(?<!\p{L})(?:se|wenn|falls|sofern|eğer|jeśli|jeżeli|mits)(?!\p{L})|(?<!\p{L})si(?!\p{L})(?!\s*[,!.;:]|\s*$)/iu;
const SOFT_CONDITION = /\b(?:once|after\s+(?:we|i|you|the|seeing|reviewing|checking|getting|receiving)|as\s+soon\s+as|when\s+(?:i|we)\s+(?:see|get|receive|review|hear))\b/i;
const CONDITION = new RegExp(`${HARD_CONDITION.source}|${SOFT_CONDITION.source}`, "iu");
/** A hedged or past-tense yes: "in principle", "tentatively", "probably works", "would have accepted", "yeah no". */
const HEDGE = /\b(?:in\s+principle|tentative(?:ly)?|provisional(?:ly)?|in\s+theory|on\s+paper|probably|maybe|perhaps|possibly|might|likely|i\s+(?:think|guess|suppose)\s+so|should\s+(?:be\s+)?(?:fine|ok(?:ay)?|work)|(?:would|could|should)\s*(?:have|['’]ve)|(?:yeah|yes|ok(?:ay)?),?\s+no(?!\s+(?:problem|worries|rush))\b|not\s+(?:yet|quite)|for\s+now)\b/i;

/** Polite "if"s that set no condition on the deal ("let me know if you have questions", "if that works for you"). */
const COURTESY_IF = /\b(?:let\s+(?:me|us)\s+know\s+if[^.!?\n]*|(?:please\s+)?(?:feel\s+free\s+to\s+)?(?:reach\s+out|ask|ping\s+me|shout)\s+if[^.!?\n]*|if\s+(?:you\s+)?(?:have|need|want)\s+(?:any|anything|more|something|further|other)[^.!?\n]*|if\s+(?:that|this|it)\s+(?:works|helps|suits)(?:\s+for\s+you|\s+you)?|if\s+(?:that['’]?s|that\s+is|this\s+is|it['’]?s|it\s+is)\s+(?:ok(?:ay)?|alright|all\s+right|fine)(?:\s+(?:with|for)\s+you)?|if\s+(?:needed|necessary|possible|required|you\s+(?:like|prefer|want))|if\s+(?:there['’]?s|there\s+is)\s+anything[^.!?\n]*)/gi;

/**
 * The decision is still open — they (or you) will decide later. Direction matters: "we'll get back to you once we
 * have the details" from the AGENCY after a yes is the next step, not a doubt.
 */
const PENDING_BOTH = /\b(?:let\s+me|let\s+us|lemme|(?:i|we)\s*(?:['’]ll|\s+will|\s+would\s+like\s+to|\s+want\s+to|\s+need\s+to|\s+have\s+to|\s+must|\s+should|\s+am\s+going\s+to|['’]m\s+going\s+to|\s+are\s+going\s+to|['’]re\s+going\s+to|\s+gotta|\s+got\s+to)|need\s+to|have\s+to|going\s+to|gonna|will)\s+(?:first\s+)?(?:double[-\s]?check|check|think|consider|discuss|talk|speak|chat|ask|consult|review|look\s+(?:at|into|over)|go\s+over|run\s+(?:it|this|that|the\s+\w+)\s+(?:by|past)|sleep\s+on|mull|weigh|see\s+(?:if|whether|what)|figure|confirm\s+(?:with|later|tomorrow|soon|next|once|after|by|on|when|if|internally|the)|loop\s+in|clear\s+(?:it|this)|get\s+(?:approval|sign[-\s]?off|the\s+(?:ok|okay|green\s+light)))\b|\b(?:i['’]?ll|we['’]?ll|i\s+will|we\s+will)\s+(?:get\s+back|let\s+you\s+know|confirm|revert|circle\s+back|come\s+back)\s+(?:to\s+you\s+)?(?:on|about|regarding|re|whether|if|after|once\s+(?:i|we|he|she|they)\s+(?:check|discuss|talk|decide|review|hear))\b|\b(?:need|needs|needed)\s+(?:some\s+)?(?:time|a\s+(?:day|few\s+days|moment|bit))\b|(?<!(?:contract|agreement|brief|script|draft|document|invoice)s?\s+)\b(?:under|for)\s+(?:review|consideration)\b|\blet\s+(?:me|us)\s+(?:get|come)\s+back\b|\b(?:send|sending|forward|forwarding|pass|passing|sent|forwarded|passed)\s+(?:it|this|that|the\s+\w+)?\s*(?:on\s+|over\s+|along\s+)?to\s+(?:my|our|the|his|her|their)\s+(?:manager|agent|team|agency|management|boss|partner|editor|accountant|lawyer)\b|\b(?:to|will|['’]ll|need\s+to|before\s+(?:we|i)?\s*)\s*finali[sz]e\b|\b(?:waiting|wait)\s+(?:for|on)\s+(?:(?:the|his|her|their|my|our)\s+)?(?:approval|confirmation|answer|decision|response|reply|ok|green\s+light|manager|team|client|brand|him|her|them)\b|\bnot\s+(?:yet\s+)?(?:confirmed|final|decided|approved|sure)\b|\b(?:i['’]?ll|we['’]?ll|i\s+will|we\s+will)\s+(?:discuss|talk|chat|speak|check|go\s+over)\s+(?:it|this|that|the\s+\w+(?:\s+\w+)?)?\s*(?:with|internally)\b|\bpassing\s+(?:it|this|that|the\s+\w+)\s+(?:on|along)\s+to\b|(?<!\p{L})(?:vou\s+(?:pensar|ver|verificar|conversar|falar)|vamos\s+(?:pensar|ver|verificar|conversar)|voy\s+a\s+(?:pensar|ver|revisar|consultar|hablar)|vamos\s+a\s+(?:pensar|ver|revisar)|lo\s+(?:pienso|consulto|reviso)|ich\s+(?:überlege|melde\s+mich|muss|werde)|wir\s+(?:überlegen|melden\s+uns|müssen)|je\s+(?:vais\s+(?:réfléchir|voir|vérifier)|reviens\s+vers\s+vous|dois)|on\s+(?:va\s+voir|revient)|ci\s+penso|ci\s+pensiamo|ik\s+(?:denk\s+erover\s+na|kom\s+erop\s+terug|moet)|düşüneyim|düşüneceğim|düşünüp|zastanowię|przemyślę|jag\s+återkommer|återkommer)(?!\p{L})/iu;
/** From THEM only: a bare "I'll get back to you" / "I'll let you know" after your offer is still undecided. */
const PENDING_THEIRS = /\b(?:i['’]?ll|we['’]?ll|i\s+will|we\s+will|i\s+shall|we\s+shall)\s+(?:get\s+back\s+to\s+you|let\s+you\s+know|revert|come\s+back\s+to\s+you|circle\s+back|be\s+in\s+touch|update\s+you)\b(?!\s+(?:with|once\s+(?:i|we)\s+(?:have|finish|get|start)|when\s+(?:i|we)\s+(?:have|finish|get|start))\s*(?:the|a|an|my|our|some)?\s*(?:script|draft|concept|outline|content|video|dates?|timeline|schedule|invoice|address|details|info|information|link|files?|footage|preview|plan|ideas?|brief|questions?)?)/i;
/** From YOU only: the next step after a yes is fine; deciding later is not. */
const NEXT_STEP_MINE = /\b(?:get\s+back\s+to\s+you|let\s+you\s+know|be\s+in\s+touch|reach\s+out|keep\s+you\s+(?:posted|updated))\b[^.!?\n]{0,60}\b(?:details|brief|brand|campaign|next\s+steps?|opportunity|project|scope|timeline|dates?|contract|full|complete)\b/i;

/** From THEM: the next step after a yes ("I'll send the script by Friday", "Send over the brief"). */
const NEXT_STEP_THEIRS = /^(?:(?:please\s+)?(?:send|share|forward)\s+(?:me\s+|us\s+)?(?:over\s+)?(?:the|a|your)?\s*(?:brief|contract|details|script|product|guidelines|invoice\s+details|talking\s+points|info(?:rmation)?|agreement|tracking\s+link|link|code)|(?:i|we)\s*(?:['’]ll|\s+will|\s+can)\s+(?:send|share|get|have)\s+(?:you\s+)?(?:the|a|my|our)?\s*(?:script|draft|concept|outline|invoice|address|details|video|preview|dates?|timeline|info(?:rmation)?|banking|paypal)|looking\s+forward|excited|can['’]?t\s+wait|talk\s+soon)/i;
/** "I'll confirm shortly" — not a yes yet. */
const CONFIRM_LATER = /\b(?:i['’]?ll|we['’]?ll|i\s+will|we\s+will|i\s+shall|we\s+shall)\s+confirm\s*(?:[.!,]|$|\s+(?:soon|shortly|later|asap|in\s+a\s+(?:bit|day|few)|by|on|tomorrow|next|once|after|when))/i;

/** Turning the deal down (not a counter on its own): "I can't do $1,400", "not doable", "we'll pass", "too low". */
const REFUSAL = /\b(?:(?:can['’]?t|cannot|can\s+not|could\s*n['’]?t|could\s+not|won['’]?t|will\s+not|wouldn['’]?t|would\s+not|unable\s+to|not\s+able\s+to|am\s+not\s+able\s+to|are\s+not\s+able\s+to)\s+(?:do|accept|agree|go\s+(?:with|for|ahead|forward)|move\s+forward|proceed|take|make\s+(?:it|that|this)\s+work|work\s+(?:with|at|for)|commit|confirm|justify|go\s+that\s+low|go\s+lower|meet)|not\s+(?:doable|possible|feasible|workable|acceptable|enough|worth)|(?:doesn['’]?t|does\s+not|don['’]?t|do\s+not|won['’]?t|will\s+not|wouldn['’]?t|would\s+not|isn['’]?t|is\s+not|is\s+n['’]?t|not)\s+(?:really\s+)?(?:work(?:ing)?|fit|suit|going\s+to\s+work|ok(?:ay)?|fine|acceptable|good\s+enough|enough|possible|an?\s+option)\s+(?:for\s+(?:me|us|him|her|them|my|our)|on\s+(?:my|our)\s+(?:end|side))?|(?:way\s+)?too\s+low|(?:far|well)\s+(?:below|under|from)\s+(?:my|our|his|her|their|the)\s+(?:rate|price|standard|minimum|usual)|below\s+(?:my|our|his|her|their)\s+(?:rate|minimum|standard|floor)|(?:i|we|he|she|they)\s*(?:['’]ll|\s+will|\s+would|['’]d|\s+must|\s+have\s+to|\s+need\s+to|['’]re\s+going\s+to|\s+are\s+going\s+to|\s+am\s+going\s+to|['’]m\s+going\s+to|\s+gonna)?\s*(?:have\s+to\s+)?(?:pass|decline|reject|turn\s+(?:it|this|that)\s+down|say\s+no|back\s+out|walk\s+away|step\s+back|withdraw|skip\s+(?:it|this))\b|\bno\s+deal\b|\bnot\s+a\s+deal\b|\bdeal\s*(?:is\s+)?off\b|\bcan['’]?t\s+agree\b|\bdisagree\b|\bnot\s+interested\b|\bnot\s+for\s+(?:me|us|him|her)\b|\bnot\s+happening\b|\bpass\s+on\b)|(?<!\p{L})(?:não\s+(?:dá|da|posso|podemos|consigo|conseguimos|aceito|aceitamos|é\s+possível|e\s+possivel|serve|funciona)|no\s+(?:puedo|podemos|acepto|aceptamos|es\s+posible|me\s+sirve|nos\s+sirve|funciona)|(?:geht|klappt|passt)\s+(?:leider\s+)?nicht|kann\s+(?:ich|ich\s+leider)\s+nicht|können\s+wir\s+(?:leider\s+)?nicht|nicht\s+möglich|zu\s+(?:niedrig|wenig)|ne\s+(?:peux|pouvons)\s+pas|pas\s+possible|trop\s+bas|non\s+(?:posso|possiamo|è\s+possibile|va\s+bene)|troppo\s+basso|(?:kan|kunnen)\s+(?:ik|we|wij)\s+niet|te\s+laag|olmaz|kabul\s+edemem|kabul\s+edemeyiz|çok\s+düşük|nie\s+(?:mogę|możemy|da\s+się)|za\s+mało|za\s+nisko)(?!\p{L})/iu;
/** "can't go below $700", "nothing under $1,500", "my minimum is…": a floor is THEIR price, not a refusal of the number. */
export const FLOOR = /\b(?:less\s+than|lower\s+than|below|under|beneath|cheaper\s+than|minimum|at\s+least|no\s+less|nothing\s+(?:less|under|below)|lowest)\b/i;

/** Plain-yes words, English and the languages creators write in. */
const YES_START = /^(?:yes|yeah|yep|yup|ya|sure|ok|okay|k|deal|agreed|perfect|absolutely|definitely|certainly|of\s+course|done|confirmed|works|alright|all\s+right|sounds\s+(?:good|great|perfect|fair|fine)|looks\s+(?:good|great|perfect|fair|fine)|great,?\s+(?:deal|let['’]?s)|sim|claro|fechado|combinado|perfeito|beleza|bora|pode\s+ser|sí|si|vale|dale|hecho|trato\s+hecho|de\s+acuerdo|perfecto|ja|gerne|einverstanden|abgemacht|passt|geht\s+klar|alles\s+klar|klingt\s+gut|oui|d['’]accord|parfait|ça\s+marche|ca\s+marche|marché\s+conclu|va\s+bene|d['’]accordo|perfetto|affare\s+fatto|certo|akkoord|prima|klinkt\s+goed|evet|tamam|olur|anlaştık|kabul|tak|zgoda|pasuje|jasne|okej)(?=$|[\s,.!:;)\-–—]|\p{Extended_Pictographic})/iu;
/** A yes anywhere in a sentence (English deal words + other languages' clear deal words). */
export const YES_WORDS = /\b(?:works?\s+for\s+(?:me|us)|that\s+works|(?:sounds|looks)\s+(?:good|great|fair|perfect|fine)|(?:it['’]?s\s+a\s+|we\s+have\s+a\s+)?deal\b|agreed|i\s+agree|we\s+agree|happy\s+(?:to|with)|(?:i|we)\s+(?:can|could|will)\s+(?:do|go\s+with|accept|work\s+(?:with|at))|(?:willing|ready)\s+to\s+(?:work|go|proceed|move)\s+(?:at|with|forward|ahead)|let['’]?s\s+(?:do|go|lock|proceed)|confirm(?:ed)?|accept(?:ed)?|fine\s+(?:by|with)\s+(?:me|us)|i['’]?m\s+(?:in|good\s+with|ok(?:ay)?\s+with)|ok(?:ay)?\s+(?:for|with|at)|(?:reasonable|fair|good|great|solid)\s+(?:offer|rate|price|deal|number)|open\s+to\s+(?:mov(?:e|ing)|go(?:ing)?|proceed(?:ing)?)\s+(?:forward|ahead)|(?:mov(?:e|ing)|go(?:ing)?|proceed(?:ing)?)\s+(?:forward|ahead)\s+(?:at|with|on))\b|(?<!\p{L})(?:fechado|combinado|pode\s+ser|aceito|aceitamos|trato\s+hecho|de\s+acuerdo|acepto|aceptamos|einverstanden|abgemacht|geht\s+klar|d['’]accord|ça\s+marche|marché\s+conclu|j['’]accepte|nous\s+acceptons|va\s+bene|d['’]accordo|affare\s+fatto|accetto|akkoord|anlaştık|kabul\s+ediyorum|kabul\s+ediyoruz|zgoda|pasuje)(?!\p{L})/iu;
/** Words that make the yes a counter: "but", "instead", "minimum", "how about"… */
const COUNTER_WORDS = /\b(?:but|however|instead|unfortunately|although|though|except|minimum|at\s+least|lowest|can['’]?t|cannot|could\s+not|couldn['’]?t|won['’]?t|would\s+need|need\s+at|if\s+you|unless|counter|how\s+about|what\s+about|could\s+you|would\s+you|not\s+able|unable|rather|prefer|higher|more\s+than|plus\s+(?:a|an|the|usage|exclusivity))\b|(?<!\p{L})(?:mas|pero|aber|mais|ma|ama|fakat|ale|men)(?!\p{L})|(?:^|[,;:]\s*)maar(?!\p{L})/iu;

/** Phrases that end an email ("Thanks, Sam", "Best regards") — not part of what was said. */
const SIGN_OFF = /\n\s*(?:thanks|thank\s+you|many\s+thanks|thx|best|best\s+regards|kind\s+regards|warm\s+regards|regards|cheers|sincerely|all\s+the\s+best|talk\s+soon|speak\s+soon|obrigad[oa]|abraço|abraços|saludos|gracias|un\s+saludo|grüße|viele\s+grüße|liebe\s+grüße|lg|vg|merci|cordialement|bien\s+à\s+vous|grazie|saluti|cordiali\s+saluti|groeten|met\s+vriendelijke\s+groet|teşekkürler|saygılarımla|pozdrawiam|dzięki|hälsningar|mvh)\b[\s\S]*$/i;

const clean = (s: string) => s.replace(NOT_NEGATIVE, " ").replace(COURTESY_IF, " ");

/** The sentence takes a yes back: negated, a question, a condition or a counter. */
export function yesBlocked(sentence: string): boolean {
  const s = clean(sentence);
  return s.includes("?") || NEGATION.test(s) || HEDGE.test(s) || CONDITION.test(s) || COUNTER_WORDS.test(s);
}

/** One sentence that clearly says yes to a deal, with nothing in it taking that back. */
export const saysYes = (sentence: string) => YES_WORDS.test(sentence) && !yesBlocked(sentence);

/** The email turns the deal down somewhere (a counter's floor — "can't go below $700" — doesn't count). */
export function refuses(text: string): string {
  for (const s of splitSentences(text)) {
    const c = clean(s);
    if (REFUSAL.test(c) && !(FLOOR.test(c) && /\d/.test(c))) return s.slice(0, 160);
  }
  return "";
}

/** The decision is left for later ("let me check with my manager", "I'll think about it"). `who`: whose email this is. */
export function pending(text: string, who: "them" | "me"): string {
  for (const s of splitSentences(text)) {
    const c = clean(s);
    if (who === "me" && NEXT_STEP_MINE.test(c) && !/\b(?:think|consider|discuss|check|review|decide|consult)\b/i.test(c)) continue;
    if (PENDING_BOTH.test(c) || CONFIRM_LATER.test(c) || (who === "them" && PENDING_THEIRS.test(c))) return s.slice(0, 160);
  }
  return "";
}

/**
 * Why this email can't close a deal, or "" when nothing holds it: a refusal anywhere, or a decision left for later.
 * Used before ANY "agreed" (rules or AI) moves someone to the Roster.
 */
export function dealHold(text: string, who: "them" | "me"): string {
  return refuses(text) || pending(text, who);
}

export function splitSentences(text: string) {
  return String(text || "")
    .replace(/\r/g, "")
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?;])\s+|(?<=[.!?])(?=\p{Lu})/u))
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The words of a short email minus its sign-off and signature. */
export const withoutSignOff = (text: string) => String(text || "").replace(SIGN_OFF, "").trim();

/** "Ok, thanks" / "Got it" / "Noted": they read it, they didn't agree to anything. */
const ACK_ONLY = /^(?:ok(?:ay)?|k|kk|alright|all\s+right|cool|great|nice|sure)?[\s,.!-]*(?:(?:thanks?(?:\s+you)?(?:\s+(?:so\s+much|a\s+lot|for\s+[^.!?]*))?|thx|ty|got\s+it|noted|understood|received|will\s+do|will\s+look|seen|ack(?:nowledged)?)[\s,.!-]*)+$/i;
/** A question about the work itself — when, where, which product — after a yes doesn't reopen the price. */
const LOGISTICS_Q = /\b(?:when|where|deadline|due|address|brief|script|contract|invoice|paypal|bank|payment\s+details|ship|shipping|send|launch|date|timeline|product|code|link|tracking|guidelines?|talking\s+points|next\s+steps?)\b/i;
const TERMS_Q = /\b(?:per|includ\w*|usage|exclusiv\w*|rights?|price|rate|budget|fee|cost|how\s+much|instead|lower|higher|more|less|upfront|advance|deposit|percent|%|net\s*\d+)\b/i;
/** Interest, not a deal: "Yes, I'm interested", "send me every offer", "let me know more". */
const INTEREST_ONLY = /\b(?:interested|interest|open\s+to|(?:know|tell\s+me|learn|hear)\s+more|more\s+(?:details|info(?:rmation)?)|every\s+offer|potential|exploring|explore|which\s+brands?|what\s+brands?|any\s+brands?|whenever\s+you\s+have|list\s+of\s+(?:companies|brands|offers)|(?:we|i)\s+vet)\b/i;
/** The papers of a closed deal, in the languages creators write in. */
const PAPERS = /(?<!\p{L})(?:contract|agreement|brief|briefing|invoice|vertrag|rechnung|contrato|factura|fatura|contrat|facture|contratto|fattura|contract|factuur|sözleşme|fatura|umow[aęy]|faktur[aęy]|avtal|faktura)(?!\p{L})/iu;
const GREETING = /^(?:hi|hey|hello|dear|yo|hallo|hola|olá|ola|oi|salut|bonjour|ciao|merhaba|cześć|hej)\b[^,.!\n]{0,30}[,.!]\s*/i;

/**
 * "Yes" / "Ok" that answers the offer, not some other question: nothing much after it ("Yes, that would be fine",
 * "Ok dann schicken Sie mir den Vertrag") — never "Yes, I have a YouTube channel with 6,000 subscribers".
 */
function agreesOnly(line: string) {
  const rest = line.replace(YES_START, "").replace(/^[\s,.!:;\-–—]+/, "").trim();
  return !rest || rest.split(/\s+/).length <= 5 || PAPERS.test(rest);
}

/**
 * A short yes with no price of its own — "Sounds good!", "Deal, let's do it", "Yes", "Fechado!", "Einverstanden".
 * Never when anything in it doubts, conditions, refuses, postpones or reopens the terms ("Sounds good, let me check
 * with my manager", "No deal", "Not sure that works", "Ok if it's 30 seconds", "Ok, thanks"). A question about the
 * work ("Deal! When is the deadline?") is fine; a question about the terms ("Sounds good, is that per video?") isn't.
 */
export function plainYes(own: string, who: "them" | "me", hasMoney: (s: string) => boolean): boolean {
  const body = withoutSignOff(own);
  if (!body || body.length >= 400 || hasMoney(body)) return false;
  if (dealHold(body, who)) return false;
  if (INTEREST_ONLY.test(clean(body))) return false;
  let yes = false;
  for (const p of splitSentences(body)) {
    const line = p.replace(GREETING, "").trim();
    if (!line) continue;
    const c = clean(line);
    if (line.includes("?")) {
      // A question never says yes itself; one about the work after a yes is allowed.
      if (YES_START.test(line) && !/[.!,;]/.test(line)) return false;
      if (TERMS_Q.test(c) || !LOGISTICS_Q.test(c) || NEGATION.test(c) || HARD_CONDITION.test(c)) return false;
      continue;
    }
    if (ACK_ONLY.test(line)) continue;
    if (who === "me" ? NEXT_STEP_MINE.test(c) : NEXT_STEP_THEIRS.test(c)) continue;
    if (NEGATION.test(c) || HEDGE.test(c) || HARD_CONDITION.test(c) || COUNTER_WORDS.test(c)) return false;
    if (YES_WORDS.test(line) || (YES_START.test(line) && agreesOnly(line))) {
      if (SOFT_CONDITION.test(c)) return false;
      yes = true;
    }
  }
  return yes;
}

/** Words that tie a refusal to the deal itself — a number, the price, or walking away from it. */
const DEAL_TALK = /\d{3,}|\d{1,3}(?:[.,]\d{3})+|[$€£¥₹]\s?\d|\d\s?(?:k|usd|eur|gbp|chf|cad|aud|dollars?|euros?|pounds?)\b|\b(?:rate|rates|price|pricing|budget|offer|fee|amount|deal|terms|minimum|collab(?:oration)?|sponsorship|integration|campaign|partnership|pass|back\s+out|withdraw|walk\s+away|cancel|call\s+(?:it|this)\s+off)\b/i;

/**
 * After a deal was read from their mail, a later email from them that takes it back ("we'll have to pass on $1,500",
 * "we can't do it at that price after all"): the sentence, or "". A refusal about something else ("I can't do the
 * 15th") never counts.
 */
export function backsOut(text: string): string {
  for (const s of splitSentences(text)) {
    const c = clean(s);
    if (REFUSAL.test(c) && DEAL_TALK.test(c) && !(FLOOR.test(c) && /\d/.test(c))) return s.slice(0, 160);
  }
  return "";
}
