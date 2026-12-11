#!/usr/bin/env node
// UI check (owner's rule, Nov 30 2026): renders the built app against a fake backend and, for every target,
// reports overlapping text/icons, split words, clipped text, content outside its card and the same button twice.
// Build first:  VITE_SUPABASE_URL=https://fake.local VITE_SUPABASE_ANON_KEY=sb_publishable_fake npx vite build --outDir <dist> --base /
// Serve <dist> on :4199 (python3 -m http.server 4199), then:
//   WIDTHS=390,768,820,1024,1280,1440,1540,1920 THEME=dark node scripts/uicheck.cjs <shots dir> '[{"name":"rep","path":"/#/app/reports","check":".brand-report","el":{"road":".br-road-panel"}}]'
// Every CHECK line must read 'clean' (or the hit must be shown to be on purpose) before anything ships.
// Fake Supabase for screenshots: serves fixtures for the app's REST reads; everything else answers empty.
const { chromium } = require('playwright');
const U = '11111111-1111-4111-8111-111111111111';
// FIXNOW=<iso>: the fake data is laid out around this moment (default: now). CLOCK=<iso>: the browser's own clock
// (Europe/Budapest), e.g. a Saturday vs the Monday after over the same data.
const now = process.env.FIXNOW ? Date.parse(process.env.FIXNOW) : Date.now(); const day = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: U, role: 'authenticated', exp: Math.floor(now / 1000) + 86400, email: 'demo@example.com', aud: 'authenticated' })}.sig`;
const user = { id: U, aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: {}, user_metadata: {}, created_at: iso(now - 90 * day) };
const brand = (id, name, domain, extra = {}) => ({ id, user_id: U, name, domain, brand_type: 'Consumer tech', contact_email: '', contact_email_label: '', secondary_email: '', secondary_email_label: '', pipeline_status: 'contacted', date_contacted: iso(now - 10 * day).slice(0, 10), notes: '', personalization: '', archived_at: null, created_at: iso(now - 20 * day), updated_at: iso(now - day), next_action: '', priority: 'none', next_action_date: null, lost_reason: '', lost_at: null, draft_subject: '', draft_body: '', status_updated_at: iso(now - 9 * day), brief: { niches: ['Tech', 'Gaming'], platforms: ['YouTube'], markets: ['United States'], budget_min: 3000, budget_max: 12000, budget_period: 'campaign' }, socials: [], ...extra });
const brands = [
  brand('b1', 'Northstar Labs', 'northstarlabs.com', { contact_email: 'partnerships@northstarlabs.com', contact_email_label: 'Partnerships' }),
  brand('b2', 'Kuchenwerk Haushaltsgeräte und Küchentechnik GmbH Deutschland', 'kuchenwerk.de', { contact_email: 'info@kuchenwerk.de', pipeline_status: 'new', date_contacted: null }),
  brand('b3', 'Lumen Audio', 'lumenaudio.co.uk', { match_topics: ['music_gear', 'audio', 'alcohol'], pipeline_status: 'contacted', company_check: { mine: { employees: 12 }, mine_at: iso(now - 3 * day) } }),
  brand('b4', 'Vortex Peripherals', 'vortexgear.com', { pipeline_status: 'interested', status_updated_at: iso(now - 2 * day) }),
  brand('b5', 'Helio Energy Drinks', 'helio.com', { pipeline_status: 'negotiating', status_updated_at: iso(now - 13 * day), company_check: { mine: { employees: 3200 }, mine_at: iso(now - 3 * day) } }),
  brand('b6', 'Pinecrest Outdoor', 'pinecrest.com', { pipeline_status: 'denied', lost_at: iso(now - 3 * day), lost_reason: 'budget' }),
  brand('b7', 'Glimmer Cosmetics', 'glimmer.com', { pipeline_status: 'denied', lost_at: iso(now - 4 * day), lost_reason: 'Said no by email' }),
  brand('b8', 'Atlas VPN', 'atlasvpn.com', { pipeline_status: 'signed' }),
  brand('b9', 'Brightline Courses', 'brightline.io', { pipeline_status: 'replied' }),
  brand('b10', 'Quietfox Keyboards', 'quietfox.com', { pipeline_status: 'no_reply' }),
];
const act = (id, eid, text, d) => ({ id, user_id: U, text, at: iso(now - d * day), entity_type: 'brand', entity_id: eid });
const activities = [
  act('a1', 'b1', 'Northstar Labs updated to contacted', 12), act('a2', 'b1', 'Gmail: Northstar Labs moved to Replied — they emailed', 8), act('a3', 'b1', 'Gmail: Northstar Labs moved to Interested — they asked for more', 7), act('a4', 'b1', 'Northstar Labs updated to pitched — 3 creators sent from Match', 5),
  act('a5', 'b6', 'Pinecrest Outdoor updated to interested', 9), act('a6', 'b6', 'Pinecrest Outdoor updated to negotiating', 6), act('a7', 'b6', 'Pinecrest Outdoor updated to denied', 3),
  act('a8', 'b7', 'Gmail: Glimmer Cosmetics moved to Replied — x', 6), act('a9', 'b7', 'Gmail: Glimmer Cosmetics moved to Denied — they said no', 4),
  act('a12', 'b8', 'Atlas VPN updated to interested', 14), act('a13', 'b8', 'Atlas VPN updated to negotiating', 9), act('a14', 'b8', 'Atlas VPN updated to signed', 4), act('a10', 'b5', 'Helio Energy Drinks updated to interested', 20), act('a11', 'b5', 'Helio Energy Drinks updated to negotiating', 13),
];
brands[0].pipeline_status = 'replied'; brands[0].status_updated_at = iso(now - 5 * day);
const contact = (id, brand_id, first, last, title, email, extra = {}) => ({ id, user_id: U, brand_id, first_name: first, last_name: last, title, email, linkedin_url: 'https://www.linkedin.com/in/example', pipeline_status: 'contacted', date_contacted: iso(now - 9 * day).slice(0, 10), notes: '', lost_reason: '', lost_at: null, created_at: iso(now - 12 * day), ...extra });
const contacts = [
  contact('p1', 'b1', 'Anna', 'Berg', 'Head of Influencer Marketing', 'anna@northstarlabs.com'),
  contact('p2', 'b1', 'Ben', 'Okafor', 'CEO & Co-founder', 'ben@northstarlabs.com'),
  contact('p3', 'b1', 'Carla', 'Mendes-Vasconcelos', 'Partnerships Manager', '', { pipeline_status: 'new', date_contacted: null }),
  contact('p-own', 'b3', 'Dhurim', 'Halili', 'Partnerships manager', 'dhurim@agency.com', { pipeline_status: 'new', date_contacted: null }), // your own address: left out, never Top
  contact('p4', 'b3', 'Dev', 'Patel', 'Brand partnerships lead', 'dev@lumenaudio.co.uk'),
];
let n = 0;
const ev = (dir, daysAgo, entity, who, thread, extra = {}) => ({ id: `e${++n}`, user_id: U, gmail_id: `g${n}`, thread_id: thread, direction: dir, entity_type: 'brand', entity_id: entity, counterpart: who, subject: dir === 'out' ? 'Creators for your Q1 launch' : 'Re: Creators for your Q1 launch', snippet: dir === 'in' ? 'Thanks — can you share rates for two integrations?' : 'Hi — we represent tech creators who fit your launch…', at: iso(now - daysAgo * day), created_at: iso(now - daysAgo * day), mailbox: 'dhurim@agency.com', message_key: '', scheduled: false, reply_kind: '', in_reply_to: '', gone: '', bounced_at: null, ...extra });
const events = [
  ev('out', 9, 'b1', 'anna@northstarlabs.com', 'ta'), ev('out', 7, 'b1', 'anna@northstarlabs.com', 'ta'),
  ev('out', 9, 'b1', 'ben@northstarlabs.com', 'tb'), ev('in', 2, 'b1', 'ben@northstarlabs.com', 'tb', { reply_kind: 'no', intent: 'no_person', snippet: 'Not interested personally, thanks.' }), ev('in', 6, 'b1', 'anna@northstarlabs.com', 'ta', { reply_kind: 'auto', intent: 'away', intent_until: '2027-01-05', intent_to: 'riikka@northstarlabs.com', snippet: 'I am on leave until 5 January. Meanwhile please contact Riikka (riikka@northstarlabs.com).' }),
  ev('out', 9, 'b1', 'partnerships@northstarlabs.com', 'tg'), ev('in', 3, 'b1', 'partnerships@northstarlabs.com', 'tg', { intent: 'redirect', intent_to: 'dana@northstarlabs.com', snippet: 'Thanks! Please reach out to Dana (dana@northstarlabs.com), she runs creator partnerships.' }),
  ev('out', 8, 'b3', 'dev@lumenaudio.co.uk', 'td'), ev('out', 6, 'b3', 'dev@lumenaudio.co.uk', 'td'),
];
const profile = { id: U, display_name: 'Dhurim', access: 'approved', role: 'owner', theme: process.env.THEME || 'agency', preferences: { timezone: 'Europe/Belgrade', daily_email_goal: 40, followup_rules: {}, weekend: { saturday: 'normal', sunday: 'normal' }, notices: { 'sauce-drop': 9, 'keys-notice': 9 }, autopilot: { brands: !!process.env.APB }, brand_followup_templates: { 1: [{ id: 'bt-001', name: 'Nudge', text: 'Hi {first_name}, did this reach the right person at {company}?' }], 2: [], 3: [], 4: [] } }, onboarded: true, email_templates: [], rating_weights: null };
if (process.env.BIG) { for (let i = 0; i < 530; i++) { brands.push(brand(`x${i}`, `Brand ${i}`, `brand${i}.com`, { contact_email: `hi@brand${i}.com` })); for (let k = 0; k < 2; k++) contacts.push(contact(`c${i}-${k}`, `x${i}`, 'P', `${i}-${k}`, 'Marketing', `p${k}@brand${i}.com`)); events.push(ev('out', 5, `x${i}`, `hi@brand${i}.com`, `t${i}`)); } }
// SCORES=1: answer scores (outreach_scores) — edge data: a best line, a 4-digit count, a line with only noes, too few
// to score, a removed template, your own follow-ups, 5+ answers in a 2,000-send template, and a subject typed with
// typographic quotes. Every follow-up template in the fixtures gets numbers; email templates (SCORES adds 3) too.
function scoresFixture() {
  const firsts = [];
  const add = (kind, subject, n, answered, no = 0) => { for (let i = 0; i < n; i++) firsts.push([kind, subject, i < answered, i < no, '2026-11-20T10:00:00Z']); };
  add('brand', 'Hey Maya, thoughts?', 14, 5, 1); add('brand', 'hey there, thoughts?', 2, 0);
  add('brand', 'Take a look', 1240, 61, 61);
  add('brand', 'Creators for Vortex Gear — a short list that fits your Q1 launch and your budget', 6, 1);
  add('creator', 'Paid partnership idea for Sam Rivera', 1888, 212, 40); add('brand', 'Creators for Lumen Audio’s next campaign', 11, 2);
  const follow = [
    ['creator', 1, 'tpl-001', '1st · A', 2044, 101, 9, false], ['creator', 1, 'tpl-002', '1st · B', 7, 0, 0, false], ['creator', 1, 'tpl-gone', '1st · Old opener that asked two questions at once and ran long', 37, 2, 1, true],
    ['brand', 1, 'bt-001', 'Nudge', 12, 3, 0, false],
  ];
  return { firsts, follow };
}
// FIX=1: fixtures for the people finder, Autopilot "no template", AI spending, same-company and the rate card.
const creators = [];
const people = [];
if (process.env.FIX) {
  brands.push(brand('b11', 'Logitech', 'logitech.com', { pipeline_status: 'contacted' }), brand('b12', 'Logitech G', 'logitechg.com/en-us', { pipeline_status: 'new', date_contacted: null }), brand('b13', 'LG', 'lg.com'), brand('b14', 'LG Display', 'lgdisplay.com'));
  contacts[0].country = 'Germany'; contacts[1].country = 'Bosnia and Herzegovina';
  // The owner's Logitech list (Dec 2 2026): the email order puts Mary + Amanda first.
  const lg = [
    ['l1', 'Emma', 'Christon', 'Global Digital Marketing Lead | Global | Global digital lead with broad consumer campaign scope', 'United States'],
    ['l2', 'Mary', 'Peppi', 'Global Head of Community & Influencers at Logitech', 'Switzerland'],
    ['l3', 'Magdalena', 'Kubacka', 'Global Head of Social & Digital Marketing', 'Switzerland'],
    ['l4', 'Lucie', 'Torrigiani', 'Digital Marketing | Brand | Social Media, @Logitech | Cannes Lions Academy Alumni 2023', 'Switzerland'],
    ['l5', 'Benjamin', 'Yu', 'Head of Strategic Brand Marketing / Management, Logitech G | Global | Senior global brand head for Logitech G', 'United States'],
    ['l6', 'Erin', 'Chin', 'Global Head of Brand Marketing, Logitech G | Global | Heads global brand marketing and major campaigns for Logitech G', 'United States'],
    ['l7', 'Gabriel', 'Costa', 'Head of Marketing  |  VP of Marketing  |  CMO', 'United States'],
    ['l8', 'Amanda', 'Sanyal-Venkataraman', 'Director of Digital Marketing (Social, Creator & Community), Logitech G | Global | Top digital and creator decision-maker for Logitech G', 'United States'],
  ];
  for (const [id, f, l, t, c] of lg) contacts.push(contact(id, 'b11', f, l, t, `${f.toLowerCase()}@logitech.com`, { country: c, pipeline_status: ['l1', 'l2', 'l3'].includes(id) ? 'contacted' : 'new', date_contacted: ['l1', 'l2', 'l3'].includes(id) ? iso(now - day).slice(0, 10) : null }));
  contacts.push(contact('l11', 'b11', 'Rafael', 'O.', 'Partnerships Manager, Gaming & Esports (LinkedIn) / Head of Partnerships (Apollo)', '', { linkedin_url: '', pipeline_status: 'new', date_contacted: null, plan: { role: 'skip', by: 'auto', ai: true, between: 'top', why: 'Apollo and LinkedIn disagree on the title', team: '', order: 9, at: iso(now - day), title: '', locked: false } }), contact('l12', 'b11', 'Partnerships', '', 'Shared inbox', 'partners@logitech.com', { linkedin_url: '', plan: { role: 'backup', by: 'you', why: "Was the brand's general email", team: '', order: null, at: iso(now - day), title: 'Shared inbox', ai: false, locked: false } }));
  // People the AI prompt brought in before (plan.got): Priya stays (her title edited by you, Apollo found her email),
  // Theodora is left out of the new answer (removed), Sam is left out but you've emailed him (stays unless ticked).
  // g: who found them (Dec 6 2026) — Theodora the AI found on a team page, Sam it found with no page.
  const got = (first, last, title, role, order, o = {}, g = {}) => ({ role, by: 'auto', why: 'From the last answer', team: '', order, at: iso(now - 2 * day), title, ai: true, locked: false, got: { first, last, title, country: 'United States', scope: '', linkedin: '', role, order, why: 'From the last answer', ...g }, ...o });
  contacts.push(
    contact('l13', 'b11', 'Priya', 'Raman', 'Head of Brand, MX (renewal owner)', 'priya@logitech.com', { country: 'United States', pipeline_status: 'new', date_contacted: null, linkedin_url: '', plan: got('Priya', 'Raman', 'Head of Brand Marketing, Logitech MX', 'lead', 0) }),
    contact('l14', 'b11', 'Theodora', 'Vasquez-Lindqvist-Oyelaran', 'Senior Manager, Consumer PR & Corporate Communications EMEA (maternity cover)', '', { country: 'United States', pipeline_status: 'new', date_contacted: null, linkedin_url: '', plan: got('Theodora', 'Vasquez-Lindqvist-Oyelaran', 'Senior Manager, Consumer PR & Corporate Communications EMEA (maternity cover)', 'backup', 1, {}, { found: 'search', seen: 'https://www.logitech.com/en-us/about/leadership.html' }) }),
    contact('l15', 'b11', 'Sam', 'Ortiz', 'Social Media Manager', 'sam.ortiz@logitech.com', { country: 'United States', linkedin_url: '', plan: got('Sam', 'Ortiz', 'Social Media Manager', 'backup', 2, {}, { found: 'search' }) }),
  );
  contacts.push(contact('l9', 'b11', 'Diana', 'An', 'Manager of Influencer Marketing', 'diana@logitech.com', { country: 'China', scope: 'Global / US', pipeline_status: 'new', date_contacted: null }), contact('l10', 'b11', 'Jonas', 'Weber-Schmidt', 'Marketing Manager', 'jonas@logitech.com', { country: 'Germany', scope: 'Germany / EU', pipeline_status: 'new', date_contacted: null }));
  // Owner, Dec 3 2026: Emma and Magdalena both due at one brand (the list said only Emma); Mary still waiting.
  brands.push(brand('b16', 'Fernbrook Gaming', 'fernbrook.gg', { contact_email: 'creators@fernbrook.gg', contact_email_label: 'Creator team' }));
  contacts.push(contact('f1', 'b16', 'Emma', 'Christon', 'Global Digital Marketing Lead', 'emma@fernbrook.gg', { date_contacted: iso(now - 14 * day).slice(0, 10) }), contact('f2', 'b16', 'Magdalena', 'Kubacka', 'Head of Social', 'magdalena@fernbrook.gg', { date_contacted: iso(now - 12 * day).slice(0, 10) }), contact('f3', 'b16', 'Mary', 'Peppi', 'Community & Influencers', 'mary@fernbrook.gg', { date_contacted: iso(now - day).slice(0, 10) }));
  events.push(ev('out', 14, 'b16', 'emma@fernbrook.gg', 'tf1', { entity_id: 'b16' }), ev('out', 12, 'b16', 'magdalena@fernbrook.gg', 'tf2'), ev('out', 1, 'b16', 'mary@fernbrook.gg', 'tf3'));
  // LG: Jo answered (a reply owed) and Kai, written after that, is due — two different things to do.
  contacts.push(contact('g1', 'b13', 'Jo', 'Kim', 'Influencer Marketing Lead', 'jo@lg.com'), contact('g2', 'b13', 'Kai', 'Lindqvist-Oyelaran-Featherstonehaugh', 'Creator Partnerships, Home Entertainment Europe', 'kai@lg.com'));
  events.push(ev('out', 12, 'b13', 'jo@lg.com', 'tg1'), ev('in', 9, 'b13', 'jo@lg.com', 'tg1', { snippet: 'Thanks — can you send rates?' }), ev('out', 8, 'b13', 'kai@lg.com', 'tg2'));
  contacts.find((c) => c.id === 'l4').plan = { role: 'backup', by: 'you', locked: true, why: '', team: '', order: 3, at: iso(now - day), title: '', ai: false };
  events.push(ev('out', 2, 'b11', 'mary@logitech.com', 'lm'), ev('out', 0.2, 'b11', 'mary@logitech.com', 'lm'), ev('out', 1, 'b11', 'emma@logitech.com', 'le'), ev('out', 1, 'b11', 'magdalena@logitech.com', 'lk'));
  profile.preferences.followup_templates = { 1: [{ id: 'tpl-001', name: '1st · A', text: 'Just checking this reached you, {first_name}.' }, ...(process.env.SCORES ? [{ id: 'tpl-002', name: '1st · B', text: 'In case it got buried: would this be a fit for your channel?' }, { id: 'tpl-003', name: '1st · C', text: 'Just checking this reached you {first_name}!' }, { id: 'tpl-004', name: '1st · D', text: 'Quick one, {first_name}: we are putting together the creator list for a spring campaign with a brand your audience already loves, and your channel came up first. Would you like the details?' }] : [])], 2: [], 3: [], 4: [] };
  profile.preferences.ai_spend = { paid: !process.env.FREEPLAN, monthly: 10 };
  // TPL=many (Dec 8 2026): a full 1st round — 9 templates, a 200-character name, a long multi-line one, one with no
  // answer to the round before (3rd), so the folded cards are seen with edge data.
  if (process.env.TPL) {
    const long = 'Quick one, {first_name}: we are putting together the creator list for a spring campaign with a brand your audience already loves.\n\nYour channel came up first in our shortlist and the budget is confirmed.\n\nWould you like the details, or is a short call easier?';
    profile.preferences.followup_templates[1] = [...profile.preferences.followup_templates[1], ...Array.from({ length: 8 }, (_, i) => ({ id: `tpl-m${i}`, name: i === 0 ? 'The long-form version we use for channels in the tech and gaming niches that already worked with two or more of our brands last year, written by the whole team together in our spring offsite' : `1st · ${String.fromCharCode(69 + i)}`, text: i === 1 ? long : i === 2 ? '' : `Variation ${i + 1}: just making sure this reached you, {first_name} — happy to share details.` }))];
    profile.preferences.followup_templates[3] = [{ id: 'tpl-3a', name: '3rd · A', text: 'Is this a bad time?' }];
    profile.preferences.followup_templates[4] = [{ id: 'tpl-4a', name: '4th · A', text: 'Thanks for reading!' }];
  }
  // First email to brands (Dec 5 2026): two people at Vortex never emailed — "maya" (lowercase in the CRM, an address that
  // doesn't say Maya) and someone with no first name. FIRST=1 switches the template on (FIRST=off: saved but off).
  contacts.push(contact('v1', 'b4', 'maya', 'chen', 'Influencer Marketing Manager', 'mc.partnerships@vortexgear.com', { pipeline_status: 'new', date_contacted: null, created_at: iso(now - day) }), contact('v2', 'b4', '', 'Lindqvist', 'Creator Partnerships', 'creators.team@vortexgear.com', { pipeline_status: 'new', date_contacted: null }));
  // SCOUT=1: both weekend days are scout days; three emails found today at Vortex (counts once) + one at Fernbrook = 2 brands.
  if (process.env.SCOUT) { profile.preferences.weekend = { saturday: 'scout', sunday: 'scout', scout_goal: 10, reminders: true }; for (const id of ['v1', 'v2', 'f1']) contacts.find((c) => c.id === id).email_added_at = iso(now - 60000); contacts.push(contact('v3', 'b4', 'Ola', 'Berg', 'Brand manager', 'ola@vortexgear.com', { email_added_at: iso(now - 30000), created_at: iso(now - 30000) })); }
  if (process.env.SCORES) profile.email_templates = [{ id: 'et1', name: 'First outreach — creator', subject: 'Paid partnership idea for {name}', body: 'Hi {first_name}' }, { id: 'et2', name: 'Follow-up (no reply)', subject: 'Re: Paid partnership idea for {name}', body: 'Hi' }, { id: 'et3', name: 'Brand pitch', subject: "Creators for {company}'s next campaign", body: 'Hi' }];
  if (process.env.FIRST) profile.preferences.brand_first_subject_last = 'Take a look'; profile.preferences.brand_first_email = { on: process.env.FIRST !== 'off', subjects: ['Hey {Firstname}, thoughts?', 'Take a look', 'Creators for {company} — a short list that fits your Q1 launch and your budget'], text: 'Hi {first_name},\n\n\n\nKind regards,\n{my_first_name}\n\nP.S. If someone else handles sponsorships, could you point me their way?' };
  profile.preferences.autopilot = { brands: process.env.APB !== 'off', brand_hours: { from: '08:00', to: '17:00', workdays: true } };
  profile.preferences.daily_email_goal = 30; profile.preferences.goal_skip = { week: new Date(now - ((new Date(now).getDay() + 6) % 7) * day).toISOString().slice(0, 10), total: 30 };
  // RAMP=1: three mailboxes on the weekly ramp (week 4, week 4, a new one in week 1 with a long address), last week
  // counted (one held, one didn't), goal 75 → split by ramp. RAMP=pin: the second one set by hand to 20. Goal popup shows.
  if (process.env.RAMP) {
    const mon = new Date(now - ((new Date(now).getDay() + 6) % 7) * day).toISOString().slice(0, 10);
    const back = (w) => new Date(new Date(mon + 'T12:00:00Z').getTime() - w * 7 * day).toISOString().slice(0, 10);
    profile.preferences.daily_email_goal = 75; delete profile.preferences.goal_skip;
    profile.preferences.mailbox_ramp = { 'dhurim@agency.com': back(3), 'dhurimi@agency.com': back(4), 'partnerships.and.sponsorships.team@mimibridge-creators.com': mon };
    profile.preferences.ramp_checked = { week: mon, last: { 'dhurim@agency.com': { level: 30, days: 4, held: true }, 'dhurimi@agency.com': { level: 40, days: 1, held: false } } };
    if (process.env.RAMP === 'pin') profile.preferences.mailbox_pins = { 'dhurimi@agency.com': 20 };
    // RAMP=two: Dhurim's Monday (Dec 7 2026) — two mailboxes at ramp 30 after a repeated week, goal 80 → 40 + 40.
    if (process.env.RAMP === 'two') {
      profile.preferences.daily_email_goal = 80;
      profile.preferences.mailbox_ramp = { 'dhurim@agency.com': back(4), 'dhurimi@agency.com': back(4) };
      profile.preferences.ramp_checked = { week: mon, starts: { 'dhurim@agency.com': back(2), 'dhurimi@agency.com': back(2) }, last: { 'dhurim@agency.com': { level: 30, days: 1, held: false }, 'dhurimi@agency.com': { level: 30, days: 0, held: false } } };
    }
  }
  const cr = (id, name, st, extra = {}) => ({ id, user_id: U, name, contact_email: `${id}@mail.com`, channel_link: `https://youtube.com/@${id}`, niche: 'Tech', avg_views: 42000, platform: 'YouTube', pipeline_status: st, on_roster: false, date_contacted: iso(now - 12 * day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - 30 * day), updated_at: iso(now - day), status_updated_at: iso(now - 12 * day), priority: 'none', rates: {}, rate_meta: {}, rate_history: [], socials: [], country: 'United States', ...extra });
  let ytN = 0;
  const yt = (niche, sub, mix, avoid = '') => ({ youtube_synced_at: iso(now - day), socials: [{ platform: 'YouTube', url: 'https://youtube.com/@c' + (ytN + 1), handle: 'c' + (ytN + 1), followers: 182000 }], youtube: { channel_id: 'UC' + String(++ytN).padStart(22, 'x'), niche, sub_niche: sub, niche_mix: mix, niche_avoid: avoid, avg_views: 42000, engagement_rate: 3.1, subscribers: 182000, video_count: 412, uploads_90d: 9, sampled: 10, at: iso(now - day), auto: { niche } } });
  creators.push(cr('c1', 'Pixel Forge Reviews', 'contacted', yt('Tech', 'Handhelds', [{ label: 'Handhelds', niche: 'Tech', share: 0.82 }, { label: 'Gaming PCs', niche: 'Tech', share: 0.1 }, { label: 'Retro gaming', niche: 'Gaming', share: 0.08 }])), cr('c2', 'Benchmark Bros — Ultra Long Channel Name For Wrapping Tests', 'contacted', { niche: 'Outdoors & survival', ...yt('Outdoors & survival', 'Camping & bushcraft', [{ label: 'Bushcraft', niche: 'Outdoors & survival', share: 0.41 }, { label: 'Camping', niche: 'Outdoors & survival', share: 0.33 }, { label: 'Survival & prepping', niche: 'Outdoors & survival', share: 0.18 }]) }), cr('c3', 'Ana Tech', 'no_reply', { niche: '', ...yt('', '', [], 'Music') }));
  // A Retro Renew-style negotiation: asked 4,500 → offers 2,500 / 3,450 → came down to 4,200 → offers 3,800 / 3,200.
  const trailHist = [
    { id: 'th6', at: iso(now - 7 * day), source: 'email', summary: 'You offered 3,200 for Integrated', changes: [], offer: { key: 'video', amount: 3200 } },
    { id: 'th5', at: iso(now - 12 * day), source: 'email', summary: 'You offered 3,800 for Integrated', changes: [], offer: { key: 'video', amount: 3800 } },
    { id: 'th4', at: iso(now - 13 * day), source: 'email', summary: 'They came down: Integrated 4,500 → 4,200 (-6.7%)', changes: [{ key: 'video', from: 4500, to: 4200, kind: 'counter', list: 4500, note: 'Their counter -6.7% from 4,500', prev: null }] },
    { id: 'th3', at: iso(now - 14 * day), source: 'email', summary: 'You offered 3,450 for Integrated', changes: [], offer: { key: 'video', amount: 3450 } },
    { id: 'th2', at: iso(now - 22 * day), source: 'email', summary: 'You offered 2,500 for Integrated', changes: [], offer: { key: 'video', amount: 2500 } },
    { id: 'th1', at: iso(now - 23 * day), source: 'email', summary: 'New asking prices: Integrated 4,500', changes: [{ key: 'video', from: 0, to: 4500, kind: 'list', list: 4500, note: 'Their asking price', prev: null }] },
  ];
  Object.assign(creators.find((c) => c.id === 'c1'), { pipeline_status: 'negotiating', rates: { video: 4200 }, rate_meta: { video: { list: 4500, status: 'counter', pct: -6.7, at: iso(now - 13 * day), source: 'email', note: 'Their counter -6.7% from 4,500' } }, rate_history: trailHist });
  creators.push(cr('c4', 'FunkyScott47', 'roster', { status_source: 'manual', rate_history: [{ at: iso(now - 3 * day), id: 'rh1', offer: { key: 'video', amount: 400 }, source: 'email', changes: [], summary: 'You offered 400 for Integrated', evidence: '“We can work with $400 for an integration.”' }] }));
  for (const c of ['c1', 'c2', 'c3']) {
    const th = `th-${c}`;
    events.push({ ...ev('out', 12, c, `${c}@mail.com`, th), entity_type: 'creator', subject: 'Brand deals for you?' });
    events.push({ ...ev('out', 7, c, `${c}@mail.com`, th), entity_type: 'creator', subject: 'Re: Brand deals for you?', snippet: 'Just checking this reached you.' });
  }
  // Said no 40 days ago: c5 has a fresh email scheduled (shows "Scheduled", not "Try again"), c6 is the plain try-again.
  creators.push(cr('c5', 'The PC Rehab', 'denied', { lost_at: iso(now - 40 * day), lost_reason: 'Said no by email' }), cr('c6', 'Retro Renew', 'denied', { lost_at: iso(now - 40 * day), lost_reason: 'Said no by email' }));
  events.push({ ...ev('out', -1, 'c5', 'c5@mail.com', 'th-c5-new'), entity_type: 'creator', subject: 'A new idea for your channel', scheduled: true });
  // Sam Beckman-style (Dec 9 2026): no in an old thread, a new thread, a no there too, then your answer in that thread today.
  creators.push(cr('c7', 'Sam Beckman', 'contacted', { status_source: 'manual', status_updated_at: iso(now - 0.01 * day) }));
  events.push(
    { ...ev('out', 43, 'c7', 'c7@mail.com', 'th-c7-a'), entity_type: 'creator', subject: 'Whole new level?' },
    { ...ev('in', 42.6, 'c7', 'c7@mail.com', 'th-c7-a'), entity_type: 'creator', subject: 'Re: Whole new level?', snippet: "I'm not looking for any new partnerships right now." },
    { ...ev('out', 12, 'c7', 'c7@mail.com', 'th-c7-b'), entity_type: 'creator', subject: 'the right ones?' },
    { ...ev('in', 10, 'c7', 'c7@mail.com', 'th-c7-b'), entity_type: 'creator', subject: 'Re: the right ones?', reply_kind: 'no', snippet: 'My schedule is fully booked until next year, so I will have to pass for now.' },
    { ...ev('out', 0.02, 'c7', 'c7@mail.com', 'th-c7-b'), entity_type: 'creator', subject: 'Re: the right ones?', snippet: 'We would also be pitching brands for next year. Still interested?' },
  );
  const bp = (id, first, last, title, extra = {}) => ({ id, brand_id: 'b1', source: 'web', ext_id: id, first_name: first, middle_name: '', last_name: last, last_hint: '', title, seniority: 0, has_email: false, email: '', email_status: '', linkedin_url: `https://www.linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}`, location: '', power: '', power_why: '', found_via: 'brave', evidence: '', guesses: [], contact_id: null, found_at: iso(now - day), unlocked_at: null, unlock_via: '', ...extra });
  people.push(
    bp('q1', 'Jane', 'Doe', 'Head of Influencer Marketing', { power: 'budget', power_why: 'Head of creator / partnership work — sets the budget', location: 'Lausanne, Vaud, Switzerland', seniority: 4 }),
    bp('q2', 'Mark', 'Lee', 'NAM Creator Partnerships Lead', { power: 'decides', power_why: 'Runs creator deals for North America', location: 'San Francisco Bay Area', seniority: 2 }),
    bp('q3', 'Ben', 'Okafor', 'CEO & Co-founder', { power: 'budget', power_why: 'Runs the company — signs off on spend', seniority: 6, source: 'hunter', found_via: 'hunter', email: 'ben@northstarlabs.com', has_email: true, email_status: 'verified', unlocked_at: iso(now - day), unlock_via: 'hunter' }),
    bp('q4', 'Maximilian-Alexander', 'von Hohenzollern-Sigmaringen', 'Senior Influencer Marketing Manager, Global Partnerships & Ambassador Programmes', { power: 'decides', power_why: 'Runs creator or partnership deals', seniority: 2, unlocked_at: iso(now - day), guesses: [{ email: 'maximilian.vonhohenzollern@northstarlabs.com', status: 'invalid', at: iso(now - day) }] }),
    bp('q5', 'Lia', 'Park', 'Marketing Coordinator', { power: 'routes', power_why: 'Assistants, coordinators and interns usually pass you on', found_via: 'paste', evidence: 'Pasted by you' }),
    // Stored as "holds the budget" by older rules; today's rules see another company (EaseUS, Dec 1 2026).
    bp('q6', 'Muhammad', 'Usama', 'CEO @WritingHives | SEO Content Writer', { power: 'budget', power_why: 'Runs the company — signs off on spend', seniority: 6 }),
  );
  // onX with Granit (Dec 2 2026): weak titles stored as deciders must not reach "Email these first".
  brands.push(brand('b15', 'Onxmaps', 'onxmaps.com', { pipeline_status: 'new', date_contacted: null, company_check: { mine: { employees: 900 }, mine_at: iso(now - 3 * day) } }));
  const ox = (id, first, last, title, power, extra = {}) => bp(id, first, last, title, { brand_id: 'b15', power, power_why: '', ...extra });
  people.push(
    ox('o1', 'Laura', 'Mendez', 'Chief Marketing Officer@onXmaps, Inc.', 'budget', { seniority: 6 }),
    ox('o2', 'Rick', 'Stone', 'Advisor to the CEO', 'budget', { seniority: 6 }),
    ox('o3', 'Tara', 'Holm', 'Head of Growth Engineering', 'budget', { seniority: 4 }),
    ox('o4', 'Kelly', 'Kerr', 'Community and Social Media Marketing Manager - onX Hunt', 'decides', { seniority: 2 }),
    ox('o5', 'Nate', 'Brook', 'Director of Marketing@onXmaps, Inc.', 'budget', { seniority: 3 }),
    ox('o6', 'Sam', 'Ortiz', 'Sr Partnership Marketing Manager@onXmaps, Inc.', 'decides', { seniority: 2 }),
    ox('o7', 'Pia', 'Lund', 'Head of Brand at onX, Nike alum', 'budget', { seniority: 4 }),
    ox('o8', 'Eric', 'Vance', 'CEO', 'budget', { seniority: 6 }),
    ox('o9', 'Jo', 'Reyes', 'Senior Manager, Recruiting at onX | Talent Acquisition Leader', 'decides', { seniority: 2 }),
    ox('o10', 'Dan', 'Wolfe', 'Executive Coach | Former COO | Trusted Strategic Thought Partner', 'budget', { seniority: 6 }),
  );
  // It's Joel (Dec 2 2026): on the roster, his last word was "Sounds good, look forward…" — Say thanks, not Reply needed.
  events.push({ ...ev('out', 3, 'c4', 'c4@mail.com', 'th-c4'), entity_type: 'creator', subject: 'You are on our roster' }, { ...ev('in', 2.9, 'c4', 'c4@mail.com', 'th-c4'), entity_type: 'creator', subject: 'Re: You are on our roster', snippet: 'Sounds good, look forward to working with you. Speak soon, Joel Sent from Outlook for iOS' });
  // Mid-deal, the same kind of sign-off: React or reply + Mark answered.
  events.push({ ...ev('in', 2, 'c2', 'c2@mail.com', 'th-c2'), entity_type: 'creator', subject: 'Re: Brand deals for you?', snippet: 'Amazing, looking forward to the collab! Sam' });
  // BENCH=1 (Dec 7 2026): the Bench — benched today / 3 days / 5 weeks, one on the Roster (the stage-count mark), one
  // who hit your criteria (long name), one Gmail moved to Roster while benched (the popup), one who wrote back (Reply
  // needed shows in the pipeline), and an email sent to the Bench. BENCH=quiet: the same, minus the popup.
  // BENCH=empty: only someone below criteria, nobody benched (the empty Bench).
  if (process.env.BENCH) {
    const bench = (daysAgo, status, level, views, extra = {}) => ({ benched_at: iso(now - daysAgo * day), bench: { at: iso(now - daysAgo * day), status, seen: status, level, views, how: 'hand', ...extra } });
    // Own channel links (yt() numbers its links like the c1–c6 profiles' own, which would read as duplicates).
    const low = (views, er = 3.1) => { const y = yt('Tech', 'PC hardware', []); const h = 'bench' + y.youtube.channel_id.slice(-6) + views; return { ...y, socials: [{ ...y.socials[0], url: 'https://youtube.com/@' + h, handle: h }], channel_link: 'https://youtube.com/@' + h, avg_views: views, engagement_rate: er }; };
    profile.preferences.daily_email_goal = 20; // the week's goal already matches the ramp: no goal popup over the screens
    creators.push(cr('c13', 'Low Views Larry', 'contacted', low(12400)));
    if (process.env.BENCH !== 'empty') {
      creators.push(
        cr('c7', 'Mash IT', 'replied', { ...low(37255), ...bench(0.2, 'replied', 'hard', 37255, { how: 'restored' }) }),
        cr('c8', 'Tech Fowler', 'new', { ...low(32718), date_contacted: null, ...bench(3, 'new', 'hard', 32718) }),
        cr('c9', '128KB', 'roster', { ...low(40585), ...bench(10, 'roster', 'hard', 40585) }),
        cr('c10', 'Hardware Haven Weekly — Deep Dives, Teardowns and Long-Form Repair Marathons', 'negotiating', { ...low(61200, 2.4), ...bench(36, 'negotiating', 'hard', 38900) }),
        cr('c12', 'Quiet Bits', 'contacted', { ...low(21000), ...bench(8, 'contacted', 'hard', 21000) }),
      );
      if (process.env.BENCH !== 'quiet') creators.push(cr('c11', 'Gadget Grove', 'roster', { ...low(28000), status_source: 'gmail', status_updated_at: iso(now - 0.3 * day), ...bench(5, 'negotiating', 'hard', 28000) }));
      events.push({ ...ev('out', 6, 'c12', 'c12@mail.com', 'th-c12'), entity_type: 'creator', subject: 'Brand deals for you?' }, { ...ev('in', 1, 'c12', 'c12@mail.com', 'th-c12'), entity_type: 'creator', subject: 'Re: Brand deals for you?', snippet: 'What would the rate be?' });
      events.push({ ...ev('out', 1, 'c8', 'c8@mail.com', 'th-c8'), entity_type: 'creator', subject: 'Quick idea for your channel' });
      // Dec 8 2026 (Granit): a benched Roster creator who wrote last stays on the board, but Roster counts 1 fewer + the mark 1.
      events.push({ ...ev('out', 12, 'c9', 'c9@mail.com', 'th-c9'), entity_type: 'creator', subject: 'You are on our roster' }, { ...ev('in', 2, 'c9', 'c9@mail.com', 'th-c9'), entity_type: 'creator', subject: 'Re: You are on our roster', snippet: 'Can you send the brief again?' });
    }
  }
  // WEEKEND=1 (Dec 8 2026 — "on the weekend it said 8 for Monday, on Monday I had 30"): first emails sent on
  // Thursday (due Monday), Friday (due Tuesday) and Tuesday (due already). Run with FIXNOW on a Saturday and CLOCK on that
  // Saturday, then on the Monday after: "Waiting for Monday N" must equal Monday's "Follow up now N".
  // DAYSOFF=off|on (Dec 8 2026): influencer follow-ups on "Same time", weekends not counted / counted — Settings shows the switch.
  if (process.env.DAYSOFF) profile.preferences.followup_rules = { gaps: [1, 2, 3], then: 2, gap_unit: 'calendar', gap_days_off: process.env.DAYSOFF === 'on' };
  if (process.env.WEEKEND) {
    profile.preferences.weekend = { saturday: 'light', sunday: 'scout' };
    profile.preferences.followup_rules = { gaps: [1, 1, 1], then: 1, gap_unit: 'business' };
    const sent = (id, name, at) => { creators.push(cr(id, name, 'contacted', { date_contacted: at.slice(0, 10) })); events.push({ ...ev('out', 0, id, `${id}@mail.com`, `th-${id}`), at, entity_type: 'creator', subject: 'Quick idea for your channel' }); };
    sent('w1', 'Thursday Tess', '2026-12-03T10:00:00+01:00');
    sent('w2', 'Thursday Theo', '2026-12-03T18:30:00+01:00');
    sent('w3', 'Friday Fran', '2026-12-04T11:00:00+01:00');
    sent('w4', 'Tuesday Tom', '2026-12-01T09:00:00+01:00');
  }
}
// The AI prompt's answer (Dec 3 2026), as copied from Gemini — edge data: someone already saved (fills a LinkedIn),
// a 200-character title, a long reason, a masked LinkedIn name, both kinds of Undecided, an email from the company's
// own page, a dropped personal email and a LinkedIn Member row (dropped).
// v4 (Dec 6 2026): who found each person — Priya the AI found itself (a leadership page), Tobias with no page (not ticked).
const ai = (o) => ({ name: '', title: '', group: 'top', why: '', title_from: 'apollo', linkedin: '', country: '', city: '', covers: '', covers_from: '', email: '', email_source: '', found: 'list', found_at: '', ...o });
const AI_LOGI = '```json\n' + JSON.stringify({ kind: 'influenceflow-people', v: 5, company: 'Logitech', domain: 'logitech.com', no_decision_maker: false, people: [
  ai({ name: 'Mary Peppi', title: 'Global Head of Community & Influencers', title_from: 'both', linkedin: 'https://ch.linkedin.com/in/marypeppi', country: 'Switzerland', why: 'Owns the global influencer budget and signs creator deals' }),
  ai({ name: 'Amanda Sanyal-Venkataraman', title: 'Director of Digital Marketing (Social, Creator & Community), Logitech G — Global Creator Programmes, Esports Partnerships and Community Activations across North America and EMEA', linkedin: 'https://www.linkedin.com/in/amandasv', country: 'United States', email: 'asanyal@logitech.com', email_source: 'https://news.logitech.com/media-contacts', why: 'Runs the creator and community programme for Logitech G — the budget for gaming creators sits with her team, and she has spoken about YouTube integrations at two industry events this year' }),
  ai({ name: 'Konstantinos Papadopoulos-Fernández', title: 'Senior Manager, Social Media & Creator Partnerships EMEA', group: 'backup', title_from: 'linkedin', country: 'Greece', why: 'Runs creator partnerships for Europe; can pass us to Mary' }),
  ai({ name: 'Priya Raman', title: 'Head of Brand Marketing, Logitech MX', group: 'backup', linkedin: 'https://www.linkedin.com/in/priyaraman', country: 'United States', why: 'Brand head for MX; next to the creator budget', found: 'search', found_at: 'https://www.logitech.com/en-us/about/leadership.html' }),
  ai({ name: 'Tobias Wren', title: 'Creator Partnerships Lead, Logitech for Creators', group: 'backup', title_from: 'web', country: 'Canada', why: 'Named as the creator partnerships contact in a 2026 podcast interview', found: 'search' }),
  ai({ name: 'Mario L-----', title: 'Head of Brand Partnerships', group: 'undecided', between: 'top_or_backup', title_from: 'both', why: 'Apollo says Head of Brand Partnerships; LinkedIn says Partnerships Manager' }),
  ai({ name: 'Rita Moss', title: 'Marketing Coordinator', group: 'undecided', between: 'backup_or_drop', country: 'Germany', why: 'Coordinates campaigns; may only pass us on' }),
  ai({ name: 'Bob Nguyen', title: 'Social Media Specialist', group: 'backup', email: 'bob@gmail.com', email_source: 'https://x.com' }),
  ai({ name: 'LinkedIn Member', title: 'Marketing Coordinator', group: 'backup' }),
], removed: [
  // v5 (Dec 10 2026): who the AI took off since its last answer, and why — a long reason, and an emailed person.
  { name: 'Theodora Vasquez-Lindqvist-Oyelaran', why: 'Her maternity cover ended in October 2026; LinkedIn now shows a Consumer PR role at another company' },
  { name: 'Sam Ortiz', why: 'Runs owned social accounts, not paid creator deals' },
] }, null, 2) + '\n```';
// The AI answered in words instead of the list (Dec 10 2026 — CookUnity): pasted on Logitech G.
const AI_PROSE = 'Based on the profiles you shared, here is my recommendation for Logitech G: keep Mary Peppi and Amanda as top — they run creator partnerships. Konstantinos is a good backup. Delete Rita Moss (coordinator) and Bob Nguyen (left the company). Should I update the list?';
const AI_CUT = '```json\n{"kind":"influenceflow-people","v":2,"company":"Razer","domain":"razer.com","no_decision_maker":true,"people":[{"name":"Jane Doe","title":"Customer Support Lead","group":"backup","country":"Singapore"},{"name":"Mark Lee","title":"Executive Assis';
const spendReport = { ok: true, cfg: { paid: !process.env.FREEPLAN, monthly: 10 }, freeWorth: 1.284, keys: { free: 1, paid: true }, month: 3.4217, today: 0.2135, searches: 1240, freeSearches: 5000, searchStop: 4900, brave: 212, braveCap: 950, ceiling: 0.88, days: 31, elapsed: 1, projected: 7.9, byDay: {}, tasks: { listen: { month: 1.92, today: 0.11, calls: 312 }, prices: { month: 0.71, today: 0.05, calls: 88 }, kits: { month: 0.44, today: 0.02, calls: 12 }, site_find: { month: 0.21, today: 0.02, calls: 140 }, people: { month: 0.1, today: 0.01, calls: 9 }, replies: { month: 0.04, today: 0, calls: 1203 } }, models: Object.fromEntries([['prices', 'Prices in emails', 'high', 'gemini-3.8-flash', 0.75, 3.75], ['kits', 'Media kits & rate cards', 'high', 'gemini-3.8-flash', 0.75, 3.75], ['replies', 'Reading replies (yes / no)', 'high', 'gemini-3.5-flash-lite', 0.3, 2.5], ['people', 'Finding & ranking people', 'high', 'gemini-3.5-flash-lite', 0.3, 2.5], ['listen', 'Listening to sponsor clips', 'low', 'gemini-3.5-flash-lite', 0.3, 2.5], ['site_find', 'Finding official websites', 'low', 'gemini-3.5-flash-lite', 0.3, 2.5]].map(([k, label, priority, model, i, o]) => [k, { model, ladder: model.includes('lite') ? [model, 'gemini-3.1-flash-lite'] : [model, 'gemini-3.7-flash', 'gemini-3.6-flash'], label, priority, price: { in: i, out: o } }])), blocked: { high: false, low: !!process.env.SLOW } };
// CLAUDE=own|team|credits|none (Dec 10 2026): the Claude card and spending panel — the owner with their key and team
// use (a 200-character member name), a member on the owner's team key, a key out of credits, no key at all.
const CL = process.env.CLAUDE || 'own';
const claudeReport = CL === 'none' ? null : { cfg: { monthly: 10, share: true }, shared: CL === 'team', month: CL === 'team' ? 6.1234 : 3.4217, today: 0.2135, days: 31, elapsed: 10, ceiling: 0.62, projected: 10.6, tasks: { prices: { month: 1.2, today: 0.05, calls: 1880 }, replies: { month: 0.9, today: 0.04, calls: 4210 }, guard: { month: 0.31, today: 0.01, calls: 212 }, kits: { month: 0.71, today: 0.05, calls: 88 }, decide: { month: 0.31, today: 0, calls: 10422 } }, team: CL === 'own' ? { '22222222-2222-4222-8222-222222222222': { month: 1.4521, calls: 2104 }, '33333333-3333-4333-8333-333333333333': { month: 0.004, calls: 3 } } : {}, mine: CL === 'team' ? { month: 1.4521, calls: 2104 } : null, names: { '22222222-2222-4222-8222-222222222222': 'Alexandria Montgomery-Vanderbilt of the partnerships and sponsorships team, EMEA and North America, paid social and creator launches', '33333333-3333-4333-8333-333333333333': 'Ben' }, blocked: { high: CL === 'credits', low: !!process.env.SLOW } };
spendReport.claude = claudeReport;
spendReport.models.guard = { model: 'gemini-3.8-flash', ladder: ['gemini-3.8-flash'], label: 'Checking Roster moves', priority: 'high', price: { in: 0.75, out: 3.75 } };
spendReport.models.decide = { model: 'gemini-decision-1', ladder: ['gemini-decision-1'], label: 'Quick yes / no checks', priority: 'low', price: { in: 0.1, out: 0 } };
const claudeRow = { service: 'anthropic', max: 1, keys: CL === 'own' || CL === 'credits' ? [{ slot: 0, hint: 'Q9xA', label: 'Anthropic API · Claude Haiku 5.5', status: 'ok', checked_at: iso(now - day), saved_at: iso(now - 2 * day) }] : [], workspace: false, left: null, paused_until: null, claude: { team: CL === 'team', health: CL === 'credits' ? 'credits' : 'ok', paused_until: CL === 'credits' ? iso(now + 5 * 3600000) : null, month: CL === 'none' ? 0 : CL === 'team' ? 6.1234 : 3.4217, cap: 10 } };
const deal = (i, brand_id, brand_name, creator_id, videos, d) => ({ id: `cb${i}`, user_id: U, creator_id, brand_key: brand_name.toLowerCase(), brand_name, domain: '', brand_id, kind: 'sponsored', confidence: 0.9, store: false, videos, first_at: iso(now - (d + 40) * day), last_at: iso(now - d * day), evidence: [], by_ai: false, manual: false, verdict: 'yes', verdict_kind: 'sponsored', verdict_at: iso(now - d * day), updated_at: iso(now - d * day), video_ids: [], sig: '' });
// A creator's deals on their profile (CreatorDeals): this year, over a year ago (pitch back), likely (said once).
const proofEv = (video, title, d, quote, signals) => ({ video, title, at: iso(now - d * day), kind: 'sponsored', confidence: 0.9, signals, quote });
const c1Deals = [
  { ...deal(90, 'b1', 'Northstar Labs', 'c1', 2, 20), verdict: '', verdict_kind: null, evidence: [proofEv('abcDEF12345', 'Building the ultimate handheld dock', 20, 'Huge thanks to Northstar Labs for sponsoring today\'s video!', ['paid_label', 'description'])] },
  { ...deal(91, 'b2', 'Kuchenwerk Haushaltsgeräte und Küchentechnik GmbH Deutschland', 'c1', 3, 520), verdict: '', verdict_kind: null, evidence: [proofEv('bcdEFG23456', 'Kitchen tech that is actually worth it in 2025', 520, 'This video is sponsored by Kuchenwerk — link below', ['paid_label', 'description'])] },
  { ...deal(92, 'b3', 'Lumen Audio', 'c1', 1, 64), verdict: '', verdict_kind: null, evidence: [proofEv('cdeFGH34567', 'The quietest headphones I have ever tested — a long title to see how it wraps on a phone screen', 64, 'Thanks to Lumen Audio for sponsoring this one.', ['description'])] },
];
const creatorWeb = process.env.FIX ? [{ creator_id: 'c1', user_id: U, checked_at: iso(now - 2 * day), deep: { done: true, read: 312 }, searches: 2, web: '', read: 312, found: 3, deals: 2, single: 4, sites: [{ site: 'sponsorradar.com', url: 'https://sponsorradar.com/c/pixel', title: 'Pixel Forge Reviews sponsors' }, { site: 'meetsponsors.com', url: 'https://meetsponsors.com/creator/pixel', title: 'Pixel Forge Reviews' }],
  likely: [{ key: 'helio.com', name: 'Helio Energy Drinks', domain: 'helio.com', sources: [{ site: 'sponsorradar.com', url: 'https://sponsorradar.com/c/pixel', title: 'Pixel Forge Reviews sponsors', quote: 'Pixel Forge Reviews was sponsored by Helio Energy Drinks in a March 2025 handheld review.' }, { site: 'meetsponsors.com-with-a-very-long-subdomain-name.example.org', url: 'https://meetsponsors.com/creator/pixel', title: 'Pixel Forge Reviews', quote: 'Helio Energy Drinks sponsorship — Pixel Forge Reviews' }] }] }] : [];
const creatorBrands = process.env.FIX ? [
  ...c1Deals,
  ...Array.from({ length: 12 }, (_, i) => deal(i, 'b1', 'Northstar Labs', `cx${i}`, 1 + (i % 3), 5 + i * 9)),
  ...Array.from({ length: 4 }, (_, i) => deal(20 + i, 'b4', 'Vortex Peripherals', `cy${i}`, 2, 12 + i * 20)),
] : [];
const inbound = process.env.FIX ? [
  { id: 'il1', user_id: U, email: 'drosenstein@ds18.com', name: 'Daniel Rose', company: 'DS18', mailbox: 'granit@agency.com', kind: 'brand', category: 'brand_needs_creators', score: 11, reasons: ['A filled-in enquiry (name, company, objective)', 'Filled in as a brand / manufacturer', 'Wants creators — a campaign, review or sponsored video', 'Company email · ds18.com', 'Asks for a quote / mentions budget', 'AI: wants to work with you — brand pilot with three installers'], subject: 'New project', snippet: 'Hi Grannset, Name: Daniel Rose Company: DS18', summary: 'We are looking to Recruit three working car audio installers for a DS18 pilot.', gmail_id: 'g-in1', thread_id: 't-in1', via_form: false, messages: 1, first_at: iso(now - 2 * 3600000), last_at: iso(now - 2 * 3600000), status: 'new', entity_type: null, entity_id: null, ai_verdict: 'yes', ai_why: 'brand pilot with three installers', confidence: 0.92, found_by: 'both' },
  { id: 'il2', user_id: U, email: 'maximilian.alexander.vonhohenzollern@creatormail-longdomain-example.com', name: 'Maximilian-Alexander von Hohenzollern-Sigmaringen', company: '', mailbox: 'granit@agency.com', kind: 'creator', category: 'creator_management', score: 7, reasons: ['Introduces themselves as a creator', 'Wants management, your roster or help with brand deals', 'AI: not sure — could be a one-off collab ask'], subject: 'collab?', snippet: 'Hey, I make car videos and I am looking for an agency to help me land brand deals', summary: 'Hey, I make car videos and I am looking for an agency to help me land brand deals with tyre and audio brands.', gmail_id: 'g-in2', thread_id: 't-in2', via_form: false, messages: 2, first_at: iso(now - 30 * 3600000), last_at: iso(now - 5 * 3600000), status: 'unsure', entity_type: null, entity_id: null, ai_verdict: 'unsure', ai_why: 'could be a one-off collab ask', confidence: 0.55, found_by: 'rules' },
] : [];
// AUD: audience numbers — c1 has your own numbers and a newer media kit waiting for a yes/no; c2 only a kit (long
// names, 4-digit counts); c3 nothing yet. Files are listed under each profile's Audience section.
const files = [];
if (process.env.FIX && process.env.AUD) {
  const kit = (at, fid, name, extra = {}) => ({ top_countries: [{ country: 'United States', pct: 41.2 }, { country: 'United Kingdom', pct: 12.5 }, { country: 'Germany', pct: 8.1 }, { country: 'Bosnia and Herzegovina', pct: 4.4 }], age_ranges: [{ range: '18-24', pct: 31 }, { range: '25-34', pct: 44.5 }, { range: '35-44', pct: 15 }], gender_female_pct: 22, avg_views: 1250000, followers: [{ platform: 'YouTube', count: 1820000 }, { platform: 'Instagram', count: 4200 }, { platform: 'TikTok', count: 9100000 }], engagement_rate: 4.25, at: iso(at), file_id: fid, filename: name, kind: 'media_kit', ...extra });
  const mine = { top_countries: [{ country: 'United States', pct: 52 }, { country: 'Canada', pct: 9 }], age_ranges: [{ range: '25-34', pct: 48 }, { range: '18-24', pct: 30 }], gender_female_pct: 18, avg_views: 42000, followers: [{ platform: 'YouTube', count: 182000 }], engagement_rate: 3.1, at: iso(now - 9 * day), based_on: 'youtube' };
  creators.find((c) => c.id === 'c1').audience = { manual: mine, verified: kit(now - day, 'f1', 'PixelForge_MediaKit_2027_FINAL_v3 (updated rates and audience).pdf'), claimed: { ...kit(now - 20 * day, '', ''), file_id: undefined, filename: undefined, kind: undefined, subject: 'Re: Paid partnership idea for Pixel Forge Reviews' }, seen: [] };
  creators.find((c) => c.id === 'c2').audience = { verified: kit(now - 3 * day, 'f2', 'kit.pdf') };
  // AUD=shots (Dec 8 2026 — Ancient Gameplays): four YouTube Studio screenshots in Portuguese joined into one reading.
  if (process.env.AUD === 'shots') creators.find((c) => c.id === 'c3').audience = { verified: { top_countries: [{ country: 'United States', pct: 14.6 }, { country: 'Germany', pct: 5.7 }, { country: 'Brazil', pct: 5.6 }, { country: 'India', pct: 4.9 }, { country: 'United Kingdom', pct: 4.3 }, { country: 'Poland', pct: 3.3 }, { country: 'France', pct: 3.1 }, { country: 'Philippines', pct: 3 }], age_ranges: [{ range: '13–17', pct: 2.3 }, { range: '18–24', pct: 13.8 }, { range: '25–34', pct: 40.1 }, { range: '35–44', pct: 25.9 }, { range: '45–54', pct: 12.4 }, { range: '55–64', pct: 3.8 }, { range: '65+', pct: 1.7 }], gender_female_pct: 1.6, gender_male_pct: 97.8, avg_views: 0, followers: [], engagement_rate: 0, at: iso(now - day), filename: 'Studio — Geografia.png', files: ['Studio — Idade do visitante.png', 'Studio — Género do visitante.png', 'Studio — Geografia.png', 'Studio — Conteúdo.png'], kind: 'stats_screenshot' } };
  // AUD=owner (Dec 10 2026 — More Reaxtion): files the check left out get "It's theirs — use it"; long verdicts wrap.
  if (process.env.AUD === 'owner') {
    const f = (id, filename, status, verdict, extra = {}) => ({ id, creator_id: 'c3', path: `u/c3/${id}.jpg`, filename, mime: 'image/jpeg', size: 25600, source: 'gmail', mailbox: 'dhurim@mimibridge.com', received_at: iso(now - 14 * 3600000), kind: 'stats_screenshot', status, verdict, storage: 'bucket', url: '', ai_attempts: 9, ...extra });
    files.push(
      f('o1', 'geo.JPG', 'stored', "No name on it, and that email also had other creators' files — check it's Ana Tech's"),
      f('o2', 'age.JPG', 'rejected', 'Belongs to someone else (The Space Race Network Official Channel)'),
      f('o3', 'YouTube Studio — Audience demographics, last 28 days (Ana Tech main channel).png', 'analyzed', 'YouTube Studio analytics screenshot showing top geographies by views for the last 28 days (no name on it — it came in their email)', { ai_attempts: 1 }),
      f('o4', 'rates.pdf', 'stored', 'Shows “Ana T.” — check it\'s Ana Tech\'s', { kind: 'rate_card', mime: 'application/pdf', size: 1820000 }),
      f('o5', 'contract.pdf', 'rejected', 'Not a media kit: A signed sponsorship contract.', { kind: 'other', mime: 'application/pdf' }),
    );
  }
  if (process.env.AUD === 'many') for (const c of creators.slice(3, 6)) c.audience = { manual: mine, verified: kit(now - 2 * day, 'f-' + c.id, c.id + '.pdf') };
  files.push({ id: 'f1', creator_id: 'c1', path: 'u/c1/kit.pdf', filename: 'PixelForge_MediaKit_2027_FINAL_v3 (updated rates and audience).pdf', mime: 'application/pdf', size: 2400000, source: 'gmail', mailbox: 'dhurim@agency.com', received_at: iso(now - day), kind: 'media_kit', status: 'done', verdict: '', storage: 'bucket', url: '', ai_attempts: 1 }, { id: 'f2', creator_id: 'c2', path: 'u/c2/kit.pdf', filename: 'kit.pdf', mime: 'application/pdf', size: 800000, source: 'upload', mailbox: '', received_at: iso(now - 3 * day), kind: 'media_kit', status: 'done', verdict: '', storage: 'bucket', url: '', ai_attempts: 1 });
}
// SPLIT=1: two mailboxes this week plus one email you logged by hand (no mailbox) — the "who sent it" split names it.
const handLogged = [];
if (process.env.SPLIT) {
  events.push(ev('out', 0.2, 'b4', 'kai@vortexgear.com', 'tx1', { mailbox: 'dhurimi@agency.com' }), ev('out', 0.3, 'b9', 'mo@brightline.io', 'tx2', { mailbox: 'dhurimi@agency.com' }), ev('out', 0.25, 'b10', 'lee@quietfox.com', 'tx3'));
  handLogged.push({ id: 'fh1', user_id: U, creator_id: null, brand_id: 'b3', contact_id: null, kind: 'followup', channel: 'email', note: '', at: iso(now - 0.1 * day) });
}
// NEWTHREAD=wa|email|long (Dec 8 2026 — Nicholas): said no in an old thread four weeks ago, then you started a NEW
// thread today. wa = he's on WhatsApp with email reminders off (a WhatsApp ping before the no); long = a 200-character
// subject. Also gives Dev at Lumen Audio (b3) a second thread, so the brand strip shows. Open /#/app/influencers/nt1.
// FX=wait|mixed|won (Dec 8 2026 — Ancient Gameplays asked €850, you offered €700; your card is in USD). wait = one price
// in euros waiting for yours; mixed = a € counter, a CHF price you already set, $ prices, a long A$ amount and a € add-on;
// won = on the roster with your € offer never confirmed. Open /#/app/influencers/fx1.
if (process.env.FX) {
  const fx = process.env.FX;
  const m = (status, cur, amount, list, extra = {}) => ({ list: 0, status, pct: list && list !== amount ? Math.round(((amount - list) / list) * 1000) / 10 : 0, at: iso(now - 2 * day), source: 'email', note: status === 'counter' ? `Their counter from ${list}` : 'Their asking price', fx: { cur, amount, list }, ...extra });
  const hist = [
    { id: 'fxo', at: iso(now - day), source: 'email', summary: 'You offered €700 for Integrated (-17.6% from €850)', changes: [], offer: { key: 'video', amount: 700, cur: 'EUR' }, evidence: '“we can offer €700 for an integration”' },
    { id: 'fxa', at: iso(now - 3 * day), source: 'email', summary: 'New asking prices: Integrated €850', changes: [{ key: 'video', from: 0, to: 850, list: 850, kind: 'list', note: 'Their asking price', prev: null, cur: 'EUR' }], evidence: 'Read by rules: “Our value is €850.”' },
  ];
  const c = { id: 'fx1', user_id: U, name: 'Ancient Gameplays', contact_email: 'fx1@mail.com', channel_link: 'https://youtube.com/@ancientgameplays', niche: 'Gaming', avg_views: 61000, platform: 'YouTube', pipeline_status: fx === 'won' ? 'roster' : 'negotiating', status_source: 'gmail', on_roster: fx === 'won', date_contacted: iso(now - 12 * day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - 30 * day), updated_at: iso(now - day), status_updated_at: iso(now - day), priority: 'none', rates: { video: 0, short: 300 }, rate_meta: { video: m('list', 'EUR', 850, 850) }, rate_history: hist, socials: [], country: 'Portugal' };
  if (fx === 'mixed') {
    hist.unshift({ id: 'fxc', at: iso(now - 0.5 * day), source: 'email', summary: 'They came down: Integrated €850 → €800 (-5.9%)', changes: [{ key: 'video', from: 0, to: 800, list: 850, kind: 'counter', note: 'Their counter -5.9% from €850', prev: null, cur: 'EUR' }] });
    Object.assign(c, { rates: { video: 0, dedicated: 2100, short: 300, post: 1450, carousel: 0, usage_rights: 0 }, rate_meta: { video: m('counter', 'EUR', 800, 850), dedicated: { list: 2100, status: 'list', pct: 0, at: iso(now - 4 * day), source: 'media_kit', note: 'From their media kit', fx: { cur: 'CHF', amount: 1900, list: 1900, rate: 1.1053 } }, carousel: m('list', 'AUD', 12500, 12500), usage_rights: m('list', 'EUR', 1000, 1000) } });
  }
  creators.push(c);
}
// SHEET=1 (Dec 9 2026 — TMT): his team answered the November thread; your December thread moved him back to Contacted
// (statusRules.ts) and has no answer, so it's Autopilot's — "Send 2nd follow-up". Open /#/app/influencers/sh1, click .write-auto.
if (process.env.SHEET) {
  creators.push({ id: 'sh1', user_id: U, name: 'TMT', contact_email: 'tmt@mail.com', channel_link: 'https://youtube.com/@tmt', niche: 'Tech', avg_views: 88000, platform: 'YouTube', pipeline_status: 'contacted', status_source: 'gmail', status_updated_at: iso(now - 6 * day), on_roster: false, date_contacted: iso(now - 40 * day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - 60 * day), contact_channel: 'email', email_followups: true });
  const se = (dir, d, thread, extra = {}) => ({ ...ev(dir, d, 'sh1', 'tmt@mail.com', thread), entity_type: 'creator', mailbox: 'dhurim@agency.com', subject: dir === 'in' ? 'Re: Brand deal' : 'Brand deal', snippet: dir === 'in' ? 'Hi, this is Bojana from his team — can you send details?' : 'Hey TMT, quick idea…', ...extra });
  events.push(se('out', 40, 'sh00000000000001'), se('in', 33, 'sh00000000000001', { reply_kind: 'team', counterpart: 'bojana@itbm.com' }), se('out', 21, 'sh00000000000001', { snippet: 'Is this a bad time?' }), se('out', 6, 'sh00000000000002', { subject: 'not that easy?' }), se('out', 4, 'sh00000000000002', { subject: 'Re: not that easy?', snippet: 'In case you missed our email…' }));
}
if (process.env.NEWTHREAD) {
  const nt = process.env.NEWTHREAD;
  const subj = nt === 'long' ? 'Do they work? A quick question about the two handheld reviews you posted last month, the sponsor slots in your next upload, and whether a three-video package for January could fit your schedule at all' : 'do they work?';
  creators.push({ id: 'nt1', user_id: U, name: 'Nicholas Garofola', contact_email: 'nicholas@mail.com', channel_link: 'https://youtube.com/@nicholasgarofola', niche: 'Tech', avg_views: 141800, platform: 'YouTube', pipeline_status: 'contacted', status_source: 'gmail', on_roster: false, date_contacted: iso(now - 49 * day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - 60 * day), updated_at: iso(now - 0.01 * day), status_updated_at: iso(now - 0.01 * day), priority: 'none', rates: {}, rate_meta: {}, rate_history: [], socials: [], country: 'United States', ...(nt === 'wa' ? { contact_channel: 'whatsapp', email_followups: false } : {}) });
  const ce = (dir, d, thread, extra = {}) => ({ ...ev(dir, d, 'nt1', 'nicholas@mail.com', thread), entity_type: 'creator', subject: dir === 'in' ? 'Re: Its that obvious?' : 'Its that obvious?', snippet: dir === 'in' ? 'Not at the moment, thanks.' : 'Hi Nicholas — quick idea for your channel…', ...extra });
  events.push(ce('out', 49, 'aa00000000000001'), ce('out', 47, 'aa00000000000001'), ce('out', 35, 'aa00000000000001'), ce('out', 27.01, 'aa00000000000001'), ce('in', 27, 'aa00000000000001', { reply_kind: 'no' }), ce('out', 0.01, 'aa00000000000002', { subject: subj, snippet: 'Hey Nicholas, long time — a new idea…' }));
  if (nt === 'wa') handLogged.push({ id: 'fh-nt', user_id: U, creator_id: 'nt1', brand_id: null, contact_id: null, kind: 'followup', channel: 'whatsapp', note: '', at: iso(now - 33 * day) });
  events.push(ev('out', 0.02, 'b3', 'dev@lumenaudio.co.uk', 'dd00000000000002', { subject: subj, snippet: 'Hi Dev — a fresh idea for your spring launch…' }));
}
// MANY=<n> (Dec 10 2026 — owner: "even if I make 5 or 10000 new threads"): Many Threads Co has n email threads, the
// newest started today, one with a 200-character subject. Open /#/app/influencers/mt1; click '.thread-note button'
// (the thread chooser) or '.conv-history' (Read all emails).
if (process.env.MANY) {
  const n = Math.max(2, Number(process.env.MANY) || 40);
  creators.push({ id: 'mt1', user_id: U, name: 'Many Threads Co', contact_email: 'many@mail.com', channel_link: 'https://youtube.com/@manythreads', niche: 'Tech', avg_views: 52000, platform: 'YouTube', pipeline_status: 'contacted', status_source: 'gmail', on_roster: false, date_contacted: iso(now - (n + 1) * day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - (n + 2) * day), updated_at: iso(now - day), status_updated_at: iso(now - day), priority: 'none', rates: {}, rate_meta: {}, rate_history: [], socials: [], country: 'United States', contact_channel: 'email', email_followups: true });
  for (let i = n - 1; i >= 0; i--) {
    const th = `mt${String(i).padStart(14, '0')}`;
    const subject = i === 3 ? 'A quick question about the two handheld reviews you posted last month, the sponsor slots in your next upload, and whether a three-video package for January could fit your schedule' : `Idea #${n - i} for your channel`;
    events.push({ ...ev('out', i + 0.01, 'mt1', 'many@mail.com', th), entity_type: 'creator', subject, snippet: 'Hi — a fresh idea for your channel…' });
    if (i % 5 === 2) events.push({ ...ev('in', i, 'mt1', 'many@mail.com', th), entity_type: 'creator', subject: `Re: ${subject}`, reply_kind: 'no', snippet: 'Not right now, thanks.' });
  }
}
// PLACE=1 with FIX (Dec 10 2026 — cities and regions): Logitech's people with a city (the owner's Alaska example), one
// in the US with no city ("Which city?"), and influencers / brands spread over regions for the region → country chips.
// Open /#/app/brands/b11 (People), /#/app/influencers, /#/app/brands.
if (process.env.PLACE && process.env.FIX) {
  const set = (id, o) => { const c = contacts.find((x) => x.id === id); if (c) Object.assign(c, o); };
  set('l1', { city: 'Anchorage, Alaska' });
  set('l2', { city: 'Lausanne, Vaud' });
  set('l5', { city: 'San Francisco Bay Area' });
  set('l8', { city: 'Kirkland, Washington' });
  set('l7', { country: 'Australia', city: 'Perth, Western Australia' });
  // l6 Erin: United States, no city → "Which city?"; l9 Diana: China (one zone) → her time without a city.
  // Where each brand is based comes from its country website here (geo.ts tldCountry): Europe, Latin America, Asia.
  const doms = { b4: 'vortexgear.fr', b6: 'pinecrest.ca', b7: 'glimmer.com.br', b8: 'atlasvpn.jp', b9: 'brightline.com.mx', b10: 'quietfox.it', b13: 'lg.co.kr' };
  for (const b of brands) if (doms[b.id]) b.domain = doms[b.id];
  const where = ['United States', 'Germany', 'Brazil', 'Japan', 'United Kingdom', 'Mexico', 'France', 'Canada', 'India', 'Spain', 'Nigeria', 'Australia', 'United Arab Emirates', 'Poland', 'Argentina', 'South Korea', 'Italy', 'Netherlands'];
  creators.forEach((c, i) => { c.country = where[i % where.length]; });
  // PLACE=edge (Dec 10 2026 — the country in every view): the longest listed name on the longest creator name, one
  // with no country, one typed by hand that the list doesn't know.
  if (process.env.PLACE === 'edge') { creators[1].country = 'Saint Vincent and the Grenadines'; creators[2].country = ''; creators[3].country = 'Kurdistan'; creators[4].country = ''; creators[4].youtube = { country: 'DE' }; }
}
// SOON=1 (Dec 10 2026 — "Coming up"): every-day ("Same time") rules; follow-ups that open later today at a clock time
// and tomorrow, for influencers and for brands (per person). Run with FIXNOW and CLOCK at the same moment, e.g.
// FIXNOW=2026-12-10T09:00:00+01:00 CLOCK=2026-12-10T09:00:00+01:00. Open /#/app/influencers, /#/app/brands, /#/app/dashboard.
if (process.env.SOON) {
  profile.preferences.followup_rules = { gaps: [1, 1, 1], then: 1, gap_unit: 'calendar' };
  profile.preferences.brand_followup_rules = { gaps: [1, 1, 1], then: 1, gap_unit: 'calendar' };
  const sc = (id, name) => creators.push({ id, user_id: U, name, contact_email: `${id}@mail.com`, channel_link: `https://youtube.com/@${id}`, niche: 'Tech', avg_views: 42000, platform: 'YouTube', pipeline_status: 'contacted', on_roster: false, date_contacted: iso(now - day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - 30 * day), updated_at: iso(now - day), status_updated_at: iso(now - day), priority: 'none', rates: {}, rate_meta: {}, rate_history: [], socials: [], country: 'United States', contact_channel: 'email', email_followups: true });
  const out = (type, id, who, hoursAgo) => events.push({ ...ev('out', hoursAgo / 24, id, who, `so${id}${who.length}`.padEnd(16, '0')), entity_type: type });
  sc('s1', 'Morning Max'); out('creator', 's1', 's1@mail.com', 20);
  sc('s2', 'Benchmark Bros — Ultra Long Channel Name For Wrapping Tests'); out('creator', 's2', 's2@mail.com', 16);
  sc('s3', 'Ana Tech'); out('creator', 's3', 's3@mail.com', 2);
  sc('s4', 'Six Minutes Sam'); out('creator', 's4', 's4@mail.com', 23.9);
  const b2 = brands.find((b) => b.id === 'b2'); b2.pipeline_status = 'contacted'; b2.date_contacted = iso(now - day).slice(0, 10);
  contacts.push(contact('k1', 'b2', 'Greta', 'Hoffmann-Lindqvist', 'Head of Marketing', 'greta@kuchenwerk.de'), contact('k2', 'b9', 'Rina', 'Nagashima', 'Influencer lead', 'rina@brightline.io'), contact('k3', 'b9', 'Jenna', 'Ortiz', 'Partnerships', 'jenna@brightline.io'), contact('k4', 'b10', 'Cam', 'Lee', 'Marketing', 'cam@quietfox.com'));
  brands.find((b) => b.id === 'b9').pipeline_status = 'contacted'; brands.find((b) => b.id === 'b10').pipeline_status = 'contacted';
  out('brand', 'b2', 'greta@kuchenwerk.de', 21); out('brand', 'b9', 'rina@brightline.io', 18); out('brand', 'b9', 'jenna@brightline.io', 3); out('brand', 'b10', 'cam@quietfox.com', 1);
}
// MOVE=1 (Dec 11 2026 — an influencer asked to be written to at a new business address; Gmail had linked it as "team"):
// mv1 shows the "writing from a new address" question; mv2 has a 74-character name, long addresses, four earlier
// emails (two shown + "Show all 4") and a real manager on the team (no question, "Make main" on the row).
// Open /#/app/influencers/mv1 (check '.own-hint', '.contact-block'); click the profile's Edit and change the email
// to see '.main-email-note'.
if (process.env.MOVE) {
  const mv = (id, name, extra) => ({ id, user_id: U, name, channel_link: `https://youtube.com/@${id}`, niche: 'Tech', avg_views: 48000, platform: 'YouTube', pipeline_status: 'negotiating', status_source: 'gmail', on_roster: false, date_contacted: iso(now - 70 * day).slice(0, 10), notes: '', archived_at: null, created_at: iso(now - 80 * day), updated_at: iso(now - day), status_updated_at: iso(now - day), priority: 'none', rates: {}, rate_meta: {}, rate_history: [], socials: [], country: 'India', contact_channel: 'email', email_followups: true, secondary_email: '', secondary_email_label: '', past_emails: [], team: [], ...extra });
  creators.push(mv('mv1', 'Nova', { contact_email: 'nova.k2004@bk.ru', channel_link: 'https://youtube.com/@novaorbit', youtube: { handle: 'novaorbit', title: 'Nova' }, socials: [{ platform: 'YouTube', handle: 'novaorbit', url: 'https://youtube.com/@novaorbit' }], team: [{ email: 'business@novaorbit.com', role: 'team', name: '', source: 'gmail', why: 'answered in your thread “Re: Quick idea for your channel”', at: iso(now - 0.25 * day) }] }));
  creators.push(mv('mv2', 'Hardware Haven Weekly — Deep Dives, Teardowns and Long-Form Repair Marathons', { contact_email: 'partnerships.and.sponsorships@hardwarehavenweeklydeepdives.com', secondary_email: 'bookings@hardwarehavenweekly.tv', secondary_email_label: 'Bookings', past_emails: [{ email: 'hardwarehavenweekly.original.channel.inbox@gmail.com', until: iso(now - 20 * day), why: 'Changed by you' }, { email: 'hhw@outlook.com', until: iso(now - 60 * day) }, { email: 'teardowns@hhw.io', until: iso(now - 120 * day) }, { email: 'old@hhw.io', until: iso(now - 300 * day) }], team: [{ email: 'jane.alexandra.montgomery-smythe@talentrepresentationgroup.com', role: 'manager', name: '', source: 'gmail', why: 'they pointed you to them in “Re: Sponsorship for January — three videos”', at: iso(now - 9 * day) }] }));
  const me = (dir, d, who) => ({ ...ev(dir, d, 'mv1', who, 'mv00000000000001'), entity_type: 'creator', subject: 'Re: Quick idea for your channel', snippet: dir === 'in' ? 'Hi Dhurim, Yes, I\'m interested. Please pitch me at my listed rates.' : 'Hey Nova, we are looking to pitch to two brands. Are you interested?' });
  events.push(me('out', 1, 'nova.k2004@bk.ru'), { ...me('in', 0.25, 'business@novaorbit.com'), reply_kind: 'team' });
}
const tables = { inbound_leads: inbound, creator_files: files, creator_brands: creatorBrands, creator_web: creatorWeb, profiles: [profile], brands, brand_contacts: contacts, email_events: events, creators, brand_people: people, campaigns: [{ id: 'k1', user_id: U, brand_id: 'b8', name: 'Atlas Q1', status: 'active', agreed_payment: 12000, archived_at: null, created_at: iso(now - 5 * day), start_date: '', due_date: '', creator_ids: [] }], meetings: [], activities, followups: handLogged };

(async () => {
  const browser = await chromium.launch();
  const out = process.argv[2];
  const targets = JSON.parse(process.argv[3]);
  const widths = (process.env.WIDTHS || '390,820,1440').split(',').map(Number);
  for (const w of widths) {
    // UA=ios / UA=android: a phone's browser (the mail-app chooser and phone-only paths); default = a computer.
    const UAS = { ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' };
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1, ...(UAS[process.env.UA] ? { userAgent: UAS[process.env.UA] } : {}), ...(process.env.CLOCK ? { timezoneId: 'Europe/Budapest' } : {}) });
    if (process.env.CLOCK) await ctx.clock.setFixedTime(new Date(process.env.CLOCK));
    // SIGNEDOUT=1: nothing saved (the login page). EXPIRED=1: a saved sign-in whose access token ran out while the
    // phone slept — the app must refresh it before opening (with LAG=ms, a phone network).
    if (!process.env.SIGNEDOUT) await ctx.addInitScript(([tok, u, exp]) => { localStorage.setItem('sb-fake-auth-token', JSON.stringify({ access_token: tok, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp ? Math.floor(Date.now() / 1000) - 60 : Math.floor(Date.now() / 1000) + 86400, user: u })); }, [jwt, user, !!process.env.EXPIRED]);
    // NEVER='sel,sel': a screen that must not appear even for a frame (Dec 7 2026: the login form flashed before the
    // CRM on a phone). Watched from the first byte; printed as FLASH lines with when it showed. Also BOOT: when the
    // boot screen left and the workspace was there.
    if (process.env.NEVER) await ctx.addInitScript((sels) => {
      const t0 = performance.now(); window.__flash = []; window.__boot = {};
      const look = () => {
        for (const sel of sels) if (!window.__flash.some((f) => f.sel === sel)) { const el = document.querySelector(sel); if (el && el.getClientRects().length) window.__flash.push({ sel, ms: Math.round(performance.now() - t0) }); }
        if (!window.__boot.gone && document.readyState !== 'loading' && !document.getElementById('boot')) window.__boot.gone = Math.round(performance.now() - t0);
        if (!window.__boot.shell && document.querySelector('.app-shell')) window.__boot.shell = Math.round(performance.now() - t0);
        const r = document.getElementById('root'); const top = r && r.firstElementChild ? String(r.firstElementChild.className || r.firstElementChild.tagName).slice(0, 30) : '(empty)';
        const on = (document.getElementById('boot') ? 'boot+' : '') + top + '@' + location.hash;
        if (!window.__boot.steps) window.__boot.steps = [];
        if (window.__boot.steps[window.__boot.steps.length - 1]?.[0] !== on) window.__boot.steps.push([on, Math.round(performance.now() - t0)]);
      };
      new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true });
    }, String(process.env.NEVER).split(','));
    // The night-fill warning depends on the time of day — it would cover every screenshot taken in the evening.
    await ctx.addInitScript(([u, day]) => { localStorage.setItem(`if.fillwarn.${u}.${day}`, 'off'); }, [U, new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(new Date())]);
    // The AI prompt (Dec 3 2026): an answer pasted on Logitech; Onxmaps gets a cut-off answer for another brand with
    // no decision maker.
    await ctx.addInitScript(([a, b, c]) => { sessionStorage.setItem('if.session.ai-answer.b11', JSON.stringify(a)); sessionStorage.setItem('if.session.ai-answer.b15', JSON.stringify(b)); sessionStorage.setItem('if.session.ai-answer.b12', JSON.stringify(c)); }, [AI_LOGI, AI_CUT, AI_PROSE]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    await page.route('https://fake.local/**', async (route) => {
      const url = new URL(route.request().url());
      const p = url.pathname;
      const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-range': '0-0/0', ...headers }, body: JSON.stringify(body) });
      if (route.request().method() === 'OPTIONS') return json({});
      if (process.env.LAG) await new Promise((r) => setTimeout(r, Number(process.env.LAG)));
      if (p.startsWith('/auth/v1/token')) return json({ access_token: jwt, refresh_token: 'r2', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user });
      if (p.startsWith('/auth/v1/user')) return json(user);
      if (p.startsWith('/auth/v1/')) return json({});
      if (p.endsWith('/rpc/outreach_scores') && process.env.SCORES) return json(scoresFixture());
      if (p.startsWith('/rest/v1/rpc/')) return json(p.endsWith('workspace_stamps') ? null : []);
      if (p.startsWith('/rest/v1/')) {
        const t = p.slice(9);
        let rows = tables[t] || [];
        // Per-record reads (an influencer's files, one creator's audience) filter on eq.; lists stay whole.
        if (t === 'creator_files' || t === 'creators') for (const [k, v] of url.searchParams) if (v.startsWith('eq.') && k !== 'user_id') rows = rows.filter((r) => String(r[k]) === v.slice(3));
        const accept = route.request().headers()['accept'] || '';
        if (accept.includes('vnd.pgrst.object')) return json(rows[0] || null);
        if (route.request().method() !== 'GET') return json(route.request().method() === 'POST' ? [] : {});
        const off = Number(url.searchParams.get('offset') || 0);
        return json(rows.slice(off, off + 1000));
      }
      if (p.startsWith('/functions/v1/')) {
        let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch { /* */ }
        if (process.env.FIX && p.endsWith('/gmail-sync') && (!body.action || body.action === 'status')) return json({ configured: true, connected: true, mailboxes: [{ id: 'm1', email: 'dhurim@agency.com', canRead: true, canSend: true, canModify: true, lastSyncAt: iso(now - 60000), error: '', connectedAt: iso(now - 40 * day), sentToday: 3 }, ...(process.env.RAMP ? ['dhurimi@agency.com', 'partnerships.and.sponsorships.team@mimibridge-creators.com'].slice(0, process.env.RAMP === 'two' ? 1 : 2).map((email, i) => ({ id: 'm' + (i + 2), email, canRead: true, canSend: true, canModify: true, lastSyncAt: iso(now - 60000), error: '', connectedAt: iso(now - 40 * day), sentToday: 0 })) : [])], maxMailboxes: 5, ai: true });
          // read_mail (Dec 8 2026): whole emails for the reader — long bodies, a quote, a link, an attachment, a 200-char name.
          // MAILERR=1: the first thread's mailbox isn't connected (the reader shows what sync saw, with the fix).
        // SHEET=1 (Dec 9 2026): the follow-up sheet's ranked templates — one they already got in an earlier thread
        // ("Sent to them in an earlier thread"), one that asks the last question again, one that clashes, a long one.
        if (process.env.SHEET && p.endsWith('/gmail-sync') && body.action === 'autopilot_prepare') return json({ ok: true, round: 2, mailbox: 'dhurim@agency.com', threadId: 'th-sheet', subject: 'Paid partnership idea', zones: ['America/New_York'], country: 'United States', asked: 'Would you be interested in this brand partnership opportunity?', ai: false,
          question: { text: 'Would you be interested in this brand partnership opportunity?', kind: 'interested' }, noAnswer: false,
          templates: [
            { id: 'a', name: '2nd · Different words', text: 'Is this bad timing? Happy to come back after the holidays.', score: 0.78, echo: false, clash: false, again: false, why: 'asks it differently', by: 'rules' },
            { id: 'b', name: '2nd · The long-form version we send to channels that already worked with two of our brands last year', text: 'We are close to finalizing the influencer list for the spring campaign and would hate for you to miss it — the brand asked for your channel by name.', score: 0.66, echo: false, clash: false, again: false, why: '', by: 'rules' },
            { id: 'c', name: '2nd · Bad time', text: 'Is this a bad time?', score: 0.4, echo: false, clash: false, again: true, why: 'they got these words in an earlier thread', by: 'rules' },
            { id: 'd', name: '2nd · Again', text: 'Would you be interested in this?', score: 0.05, echo: true, clash: false, again: false, why: 'asks your last question again', by: 'rules' },
          ], smart: { at: now + 3 * 3600000, theirClock: '10:41', offBy: 12 }, asleep: null, firstAt: now - 3 * day, lastAt: now - 2 * day, window: { from: now, until: now + 8 * 3600000 }, theirNow: '7:41' });
        // IMPORT=ok|slow|fail (Dec 10 2026): Smart Import's AI pass on a Spanish sheet under a title row — the header row,
        // every column, the status words and the cells the rules couldn't read ("1,2 mil", "CDMX", "quinientos").
        if (process.env.IMPORT && p.endsWith('/gmail-sync') && body.action === 'import_assist') {
          if (process.env.IMPORT === 'fail') return json({ error: 'Every AI provider is out of quota for now — the rules\' plan is kept.' }, 429);
          if (process.env.IMPORT === 'slow') await new Promise((r) => setTimeout(r, 60000));
          const F = { firma: 'name', webseite: 'domain', 'e-mail': 'email', branche: 'brand_type', land: 'markets', stand: 'status', wer: 'name', kontakt: 'email', kanal: 'social:YouTube', abos: 'followers', ort: 'country', phase: 'status', nombre: 'name', correo: 'email', canal: 'social:YouTube', seguidores: 'followers', 'ubicación': 'country', estado: 'status', 'último contacto': 'date_contacted', tarifa: 'rate:video', 'notas internas': 'extra' };
          const S = { 'angebot geschickt': 'interested', 'kein interesse': 'denied', angeschrieben: 'contacted', geantwortet: 'replied', abgesagt: 'denied', contactado: 'contacted', 'respondió': 'replied', 'en negociación': 'negotiating', 'sin respuesta': 'no_reply', firmado: 'roster' };
          const V = { hamburg: 'Germany', '12 tsd.': '12000', 'ca. 80 tausend': '80000', 'münchen': 'Germany', 'wien': 'Austria', '1,2 mil': '1200000', '45 mil': '45000', 'medio millón': '500000', cdmx: 'Mexico', 'bay area': 'United States', quinientos: '500', 'mil doscientos': '1200', '5 oct 2026': '2026-10-05', 'principios de oct': '' };
          const top = body.top || [];
          const hr = top.findIndex((r) => ['nombre', 'wer', 'firma'].includes((r[0] || '').toLowerCase()));
          const head = hr >= 0 ? top[hr] : body.allHeaders || [];
          return json({ ok: true, by: 'claude', headerRow: top.length ? hr : null,
            columns: (body.columns || []).map((c) => ({ index: c.index, field: F[String(head[c.index] || c.header || '').toLowerCase()] || 'extra', confidence: 0.9 })),
            statuses: (body.statuses || []).map((w) => ({ raw: w, status: S[w.toLowerCase()] || 'unknown' })).filter((x) => x.status !== 'unknown'),
            values: (body.values || []).map((v) => ({ field: v.field, raw: v.raw, value: V[v.raw.toLowerCase()] ?? '' })) });
        }
        if (p.endsWith('/gmail-sync') && body.action === 'read_mail') {
            if (process.env.MAILLOG) console.log(`READ_MAIL ${(body.threadIds || []).length} threads`);
            const long = ['Thanks so much for reaching out — we love the channel and the way you walk people through a build.', '', 'Before we lock anything in, a few things from our side:', '• We plan a 60–90 second integration in the first third of the video', '• Usage rights for 30 days on our paid social', '• Draft due 5 business days before publishing', '', 'Our brief is here: https://www.northstarlabs.com/creators/briefs/2026/winter-launch/gpu-dock?utm_source=email&utm_campaign=creator-outreach', '', ...Array.from({ length: 18 }, (_, i) => `Point ${i + 1}: details on deliverables, timing and the talking points we would love you to cover in your own words.`), '', 'Looking forward to hearing back,', 'Anna Berg-Lindqvist', 'Brand partnerships lead'].join('\n');
            const threads = (body.threadIds || []).map((id, ti) => {
              if (process.env.MAILERR && ti === 0) return { id, mailbox: 'dhurim@agency.com', error: 'Reconnect dhurim@agency.com in Settings to read these emails.', code: 'not_connected' };
              const evs = events.filter((e) => e.thread_id === id).sort((a, b) => (a.at < b.at ? -1 : 1));
              return { id, mailbox: 'dhurim@agency.com', messages: evs.map((e, i) => ({ id: e.gmail_id, at: Date.parse(e.at), from: e.direction === 'out' ? { name: 'Dhurim', email: 'dhurim@agency.com' } : { name: i === 1 ? 'Anna Berg-Lindqvist from the Northstar Labs creator partnerships and sponsorships team, EMEA and North America, product launches and paid social' : 'Anna Berg', email: e.counterpart || 'anna@brand.com' }, to: [e.direction === 'out' ? (e.counterpart || 'anna@brand.com') : 'dhurim@agency.com'], cc: i === 1 ? ['ben@brand.com', 'cara@brand.com', 'dev@brand.com', 'eli@brand.com'] : [], subject: e.subject || 'Collab', mine: e.direction === 'out', text: e.direction === 'in' ? long : `Hi Anna,\n\n${e.snippet || 'Following up on my last email about a sponsored video.'}\n\nBest,\nDhurim`, quoted: i > 0 ? `On Mon, Dec 1, 2026 at 10:00 AM Dhurim <dhurim@agency.com> wrote:\n> Hi Anna,\n> Would you be open to a sponsored video?\n> Best, Dhurim` : '', attachments: e.direction === 'in' ? [{ name: 'Northstar Labs — Winter launch creator brief (final, v3).pdf', size: 2400000, mime: 'application/pdf' }] : [], ...(e.scheduled ? { scheduled: true } : {}) })) };
            });
            return json({ threads });
          }
        // The reply sheet (MailSheet): what you answer, with a long message and a long subject.
        if (process.env.FIX && p.endsWith('/brand-match')) {
          if (body.action === 'ai_spend') return json(spendReport);
          if (body.action === 'people_plan') return json({ ok: true, ai: true, at: iso(now), plans: [['l2', 'lead', 'Owns community & influencer budget for main Logitech', '', 0], ['l8', 'lead', 'Runs Logitech G social, creator & community team', 'Logitech G', 1], ['l3', 'backup', 'Global social head — can forward to Mary', '', 0], ['l6', 'backup', 'Above Amanda at Logitech G', 'Logitech G', 1], ['l7', 'backup', 'Mobile & audio marketing — only for mobile creators', '', 2], ['l1', 'skip', 'Broad digital lead, not a creator buyer', '', 0], ['l4', 'skip', 'Runs owned social; works beside Mary', '', 1], ['l5', 'skip', 'Brand strategy for Logitech G', 'Logitech G', 2]].map(([id, role, why, team, order]) => ({ id, role, why, team, order, ai: true })) });
          if (body.action === 'scan_creator') return json({ ok: true, videos: 24, newVideos: 0, links: 2, status: 'ok' });
          if (body.action === 'status') return json({ ok: true, videos: 5120, paidVideos: 910, transcripts: 3010, noCaptions: 80, transcriptWaiting: 2814, listened: 266, listenQueue: 114, tx: { services: ['ytai', 'transcriptapi'], left: 6, out: process.env.TXOUT ? [{ name: 'transcriptapi', why: 'credits', until: iso(now + 6 * day) }] : [] }, creators: 3, read: 3, brands: brands.length, researched: 2, youtube: true, clef: { configured: true, left: 5000, cap: 8000, pausedUntil: null }, listen: { configured: true, secondsLeft: 3000 }, hunter: { configured: !process.env.NOKEYS, left: 40 }, clay: { configured: false, left: 0 }, apollo: { configured: false, used: 0, paused: false }, web: { brave: false, gemini: !process.env.NOKEYS } });
          if (body.action === 'keys_status') return json({ ok: true, owner: CL !== 'team', keys: [...['youtube', 'gemini', 'gemini_paid', 'groq', 'cloudflare', 'openrouter'].map((service) => ({ service, max: service === 'youtube' ? 3 : 1, keys: [], workspace: CL !== 'team' && (service === 'gemini' || service === 'youtube'), left: null, paused_until: null })), claudeRow, ...['apollo', 'hunter', 'clay', 'brave'].map((service) => ({ service, max: 1, keys: service === 'hunter' ? [{ slot: 0, hint: 'a1b2', label: 'Free plan', status: 'ok', checked_at: iso(now - day), saved_at: iso(now - 9 * day) }] : [], workspace: false, left: service === 'hunter' ? 38 : null, paused_until: null }))] });
        }
        return json({ connected: false, mailboxes: [] });
      }
      return json({});
    });
    for (const t of targets) {
      const t0 = Date.now();
      await page.goto(`http://localhost:4199${t.path}`, { waitUntil: 'networkidle' }).catch(() => {});
      // Smooth scrolling animates: measure and click only after a jump, never mid-scroll.
      await page.addStyleTag({ content: '*, html { scroll-behavior: auto !important; }' }).catch(() => {});
      if (t.wait) { await page.waitForFunction((n) => document.querySelectorAll('.data-table tbody tr').length >= n, t.wait, { timeout: 60000 }).catch(() => {}); console.log('rendered', t.name, w, Date.now() - t0, 'ms'); const lt = await page.evaluate(async () => { const box = document.querySelector('.entity-toolbar input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; const s = performance.now(); set.call(box, 'Brand 1'); box.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const a = performance.now() - s; const s2 = performance.now(); set.call(box, ''); box.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); return [Math.round(a), Math.round(performance.now() - s2)]; }); console.log('search', w, JSON.stringify(lt)); if (process.env.PROF && w === 1440) { const cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); await page.evaluate(async () => { const box = document.querySelector('.entity-toolbar input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; for (const v of ['Brand 1', '']) { set.call(box, v); box.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 400)); } }); const { profile } = await cdp.send('Profiler.stop'); const self = new Map(); const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n])); profile.samples.forEach((id, i) => { const n = byId.get(id); const k = n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop() + ':' + n.callFrame.lineNumber; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); }); const parent = new Map(); for (const n of profile.nodes) for (const c of (n.children || [])) parent.set(c, n); const qs = new Map(); profile.samples.forEach((id, i) => { const n = byId.get(id); if (n.callFrame.functionName !== 'querySelector') return; let p = parent.get(n.id); const chain = []; while (p && chain.length < 4) { chain.push(p.callFrame.functionName + '@' + p.callFrame.url.split('/').pop() + ':' + p.callFrame.lineNumber + ':' + p.callFrame.columnNumber); p = parent.get(p.id); } const k = chain.join(' < '); qs.set(k, (qs.get(k) || 0) + (dt[i] || 0)); }); console.log('QS', [...qs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => Math.round(v / 1000) + 'ms ' + k).join('\n')); console.log([...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => Math.round(v / 1000) + 'ms ' + k).join('\n')); } }
      await page.waitForTimeout(1500);
      // The Monday goal popup covers every screen: closed unless the target is about it (RAMP=… or keepGoal).
      if (!process.env.RAMP && !t.keepGoal && await page.locator('.gr-x').count()) { await page.click('.gr-x').catch(() => {}); await page.waitForTimeout(400); }
      for (const c of [].concat(t.click || [])) { await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), c); await page.click(c).catch((e) => errors.push('click ' + e.message.slice(0, 80))); await page.waitForTimeout(500); }
      // upload: {sel, file} — a file chosen in a file input (Smart Import's .xlsx), after the clicks.
      if (t.upload) { await page.setInputFiles(t.upload.sel, t.upload.file).catch((e) => errors.push('upload ' + e.message.slice(0, 80))); await page.waitForTimeout(800); }
      if (t.fill) { await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), t.fill.sel); await page.fill(t.fill.sel, t.fill.text).catch((e) => errors.push('fill ' + e.message.slice(0, 80))); await page.waitForTimeout(300); }
      // press: keys sent to the focused element after click/fill (e.g. ["ArrowDown","Enter"] to pick from a combobox).
      for (const k of [].concat(t.press || [])) { await page.keyboard.press(k); await page.waitForTimeout(200); }
      // then: clicks after the fill and keys (a flow that types first, then goes on — e.g. Smart Import's "Clean & preview").
      for (const c of [].concat(t.then || [])) { await page.waitForTimeout(t.thenWait || 0); await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), c); await page.click(c).catch((e) => errors.push('then ' + e.message.slice(0, 80))); await page.waitForTimeout(500); }
      // probe: a JS expression read after the clicks (waitMs first) — proves behaviour, not just layout.
      if (t.waitMs) await page.waitForTimeout(t.waitMs);
      if (process.env.NEVER) console.log('FLASH', w, t.name, JSON.stringify(await page.evaluate(() => ({ seen: window.__flash, boot: window.__boot })).catch(() => null)));
      // A target that isn't on screen is a failure, never 'clean' (Dec 2026: a settings check passed with nothing rendered).
      if (t.check) await page.waitForSelector(t.check, { state: 'attached', timeout: 5000 }).catch(() => {});
      if (t.probe) { console.log('PROBE', w, t.name, JSON.stringify(await page.evaluate(t.probe).catch((e) => 'probe error ' + e.message.slice(0, 80)))); }
      if (t.scroll) { await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), t.scroll); await page.waitForTimeout(300); }
      const over = await page.evaluate(() => { const W = document.documentElement.clientWidth; const bad = []; for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (r.width && r.right > W + 1 && getComputedStyle(el).position !== 'fixed') { bad.push((el.className && el.className.baseVal === undefined ? el.className : el.tagName).toString().slice(0, 60)); if (bad.length > 5) break; } } return { scrollW: document.documentElement.scrollWidth, W, bad }; });
      if (t.check) { const issues = await page.evaluate((sel) => {
        const roots = [...document.querySelectorAll(sel)]; const found = [];
        if (!roots.length) return ['missing: nothing matches ' + sel];
        if (!roots.some((r) => { const b = r.getBoundingClientRect(); return b.width > 0 && b.height > 0; })) return ['missing: ' + sel + ' is hidden (closed group, tab or details)'];
        const fixedUp = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { if (getComputedStyle(e).position === 'fixed') return true; } return false; };
        const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const closedDetails = (() => { for (let e = el.parentElement; e; e = e.parentElement) { if (e.tagName === 'DETAILS' && !e.open && !el.closest('summary')) return true; } return false; })(); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.opacity !== '0' && !el.closest('.sr-only') && !closedDetails && !(el.tagName.toLowerCase() === 'svg' && cs.pointerEvents === 'none'); };
        const label = (el) => (el.tagName + '.' + (typeof el.className === 'string' ? el.className.split(' ')[0] : '') + ' "' + (el.textContent || '').trim().slice(0, 24) + '"');
        for (const root of roots) {
          const leaves = [...root.querySelectorAll('*')].filter((el) => visible(el) && !fixedUp(el) && (el.matches('svg,img,input,select,button,a,b,strong,small,em,span,i,h1,h2,h3,p,th,td,label,time,q,mark') ) && !el.closest('svg *'));
          const textual = leaves.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.matches('svg,img,input,select'));
          for (let a = 0; a < textual.length; a++) for (let b = a + 1; b < textual.length; b++) {
            const A = textual[a], B = textual[b]; if (A.contains(B) || B.contains(A)) continue;
            // A drawn meter (role="img": a ring with its number in the middle) is one picture on purpose.
            { const ra = A.closest('[role="img"]'); if (ra && ra === B.closest('[role="img"]')) continue; } if (A.closest('.bpp-stack, .avatar-btn-badge') && B.closest('.bpp-stack, .avatar-btn-badge, .avatar')) continue; if (B.closest('.avatar-btn-badge') || A.closest('.avatar-btn-badge')) continue; { const pa = A.closest('.pk-chosen-av'); if (pa && pa === B.closest('.pk-chosen-av')) continue; }
            // The app's top bar stays put while the page scrolls under it, on purpose (like a fixed bar): only what's inside it is checked against itself.
            if (!!A.closest('.topbar') !== !!B.closest('.topbar')) continue;
            // An open popup menu floats over the page on purpose: only what's INSIDE one menu is checked against itself.
            { const ma = A.closest('[role="menu"]'), mb = B.closest('[role="menu"]'); if ((ma || mb) && ma !== mb) continue; }
            // A brand person's place in the email order sits on their avatar's corner on purpose (like the avatar badge).
            { const fa = A.closest('.bpl-face'); if (fa && fa === B.closest('.bpl-face') && (A.closest('.bpl-rank') || B.closest('.bpl-rank'))) continue; }
            // The board's scroll arrows float over the column the scroller cuts off at its edge, on purpose (a scroll hint, like a menu).
            if (A.closest('.kanban-edge') || B.closest('.kanban-edge')) continue;
            // A password box's show/hide eye sits inside the box on purpose (the input reserves room for it on the right).
            { const pa = A.closest('.password-input'); if (pa && pa === B.closest('.password-input')) continue; }
            // A chart's own svg spans its legend on purpose (Recharts reserves the space); its labels are checked apart below.
            { const wa = A.closest('.recharts-wrapper'); if (wa && wa === B.closest('.recharts-wrapper')) continue; }
            // Each line box on its own: a phrase that wraps is two boxes, not one box spanning both lines.
            // Only the part a scroll box / clipping parent actually shows (rows scrolled out of a list are not on screen).
            const clipOf = (el) => { let c = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }; for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const r = e.getBoundingClientRect(); c = { left: Math.max(c.left, r.left), top: Math.max(c.top, r.top), right: Math.min(c.right, r.right), bottom: Math.min(c.bottom, r.bottom) }; } } return c; };
            const clipBox = (r, c) => ({ left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) });
            const boxes = (el) => { const list = getComputedStyle(el).display === 'inline' ? [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0) : []; const c = clipOf(el); return (list.length ? list : [el.getBoundingClientRect()]).map((r) => clipBox(r, c)).filter((r) => r.right - r.left > 0 && r.bottom - r.top > 0); };
            const hit = boxes(A).some((r1) => boxes(B).some((r2) => { const x = Math.min(r1.right, r2.right) - Math.max(r1.left, r2.left), y = Math.min(r1.bottom, r2.bottom) - Math.max(r1.top, r2.top); return x > 2 && y > 2; }));
            if (hit) found.push('overlap: ' + label(A) + ' × ' + label(B));
          }
          for (const el of textual) { for (const n of el.childNodes) { if (n.nodeType !== 3) continue; const txt = n.textContent; const re = /[A-Za-z\u00C0-\u024F]{4,}|[A-Za-z0-9\u00C0-\u024F]{3,}/g; let m; while ((m = re.exec(txt))) { const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); const rs = [...rg.getClientRects()].filter((r) => r.width > 0); if (rs.length > 1 && Math.abs(rs[0].top - rs[rs.length - 1].top) > 2 && !(el.closest('a[href]') && /^\S*[./]\S*$/.test(txt.trim()))) found.push('split word: ' + m[0] + ' in ' + label(el)); } } } // A date is one thing: "Dec 7, 2026" / "7 Dec" broken over two lines reads as two (Dec 8 2026, audience card at 390).
          for (const el of textual) { for (const n of el.childNodes) { if (n.nodeType !== 3) continue; const txt = n.textContent; const re = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}(?:, \d{4})?|\b\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?: \d{4})?/g; let m; while ((m = re.exec(txt))) { const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); const rs = [...rg.getClientRects()].filter((r) => r.width > 0); if (rs.length > 1 && Math.abs(rs[0].top - rs[rs.length - 1].top) > 2) found.push('split date: ' + m[0] + ' in ' + label(el)); } } }
          // Chart axis labels: two tick labels on one axis must never touch (six round names ran together on a phone).
          for (const axis of root.querySelectorAll('.recharts-cartesian-axis-tick-labels, .recharts-cartesian-axis-ticks')) { const ticks = [...axis.querySelectorAll('.recharts-cartesian-axis-tick-value')].filter(visible).map((t) => ({ t, r: t.getBoundingClientRect() })); for (let a = 0; a < ticks.length; a++) for (let b = a + 1; b < ticks.length; b++) { const r1 = ticks[a].r, r2 = ticks[b].r; if (Math.min(r1.right, r2.right) - Math.max(r1.left, r2.left) > 1 && Math.min(r1.bottom, r2.bottom) - Math.max(r1.top, r2.top) > 1) found.push('overlap: axis label "' + ticks[a].t.textContent.trim().slice(0, 20) + '" × "' + ticks[b].t.textContent.trim().slice(0, 20) + '"'); } }
          for (const el of textual) { const cs = getComputedStyle(el); if (el.scrollWidth > el.clientWidth + 1 && cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis' && el.clientWidth > 0) found.push('clipped: ' + label(el)); }
          { const seen = new Map(); for (const btn of root.querySelectorAll('button, a.btn')) { if (!visible(btn) || fixedUp(btn)) continue; const k = (btn.textContent || '').trim().toLowerCase(); if (k.length < 2) continue; const box = btn.closest('.ob-side, .bj-actions, .bpl-actions, .bpp-decide-btns, .modal-actions, footer, .page-actions, article, li, .bpl-suggest, .pf-lane, fieldset, [role="group"], [role="radiogroup"], [role="tablist"], .seg, .segmented') || root; const key = k + '@' + [...document.querySelectorAll('*')].indexOf(box); if (seen.has(key)) found.push('same button twice: ' + k); seen.set(key, 1); } }
          // A bordered box (a card, a field) whose own content spills past its border: the box looks cut, even when the outer card is fine.
          for (const box of root.querySelectorAll('*')) { if (!visible(box) || fixedUp(box)) continue; const bs = getComputedStyle(box); if (!(parseFloat(bs.borderRightWidth) > 0 && parseFloat(bs.borderLeftWidth) > 0) || bs.overflowX !== 'visible') continue; const B = box.getBoundingClientRect(); for (const el of box.children) { if (!visible(el) || getComputedStyle(el).position === 'absolute') continue; const r = el.getBoundingClientRect(); if (r.right > B.right + 1 || r.left < B.left - 1) { found.push('spills out of its box: ' + label(el) + ' in ' + label(box)); break; } } }
          const R = root.getBoundingClientRect(); for (const el of textual) { const r = el.getBoundingClientRect(); if (r.right > R.right + 1 || r.left < R.left - 1) { let sc = false; for (let e = el.parentElement; e; e = e === root ? null : e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { sc = true; break; } } if (!sc) found.push('outside: ' + label(el)); } }
        }
        return [...new Set(found)].slice(0, 12);
      }, t.check); console.log('CHECK', w, t.name, issues.length ? JSON.stringify(issues) : 'clean'); }
      if (t.el) { for (const [k, sel] of Object.entries(t.el)) { const loc = page.locator(sel).first(); if (await loc.count()) { await page.evaluate(() => document.querySelectorAll('.coach-slide,.coach-pop,[class*="coach"],[class*="toast"]').forEach((e) => { if (getComputedStyle(e).position === 'fixed') e.style.display = 'none'; })); await loc.screenshot({ path: `${out}/${t.name}-${k}-${w}.png` }).catch((e) => console.log('shot fail', k, e.message.slice(0, 600))); } } } else
      await page.screenshot({ path: `${out}/${t.name}-${w}.png`, fullPage: !!t.full });
      console.log(w, t.name, JSON.stringify(over));
    }
    if (errors.length) console.log('errors', w, JSON.stringify([...new Set(errors)].slice(0, 6)));
    await ctx.close();
  }
  await browser.close();
})();
