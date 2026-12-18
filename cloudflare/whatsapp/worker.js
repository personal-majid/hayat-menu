/* HAYAT WHATSAPP BOT — Meta WhatsApp Cloud API + the live website menu + free Workers AI.

   Hybrid:
   - Buttons and lists do the common things with no AI at all: Menu (category → dishes → one dish with every size and price),
     Order (opens the website menu, where the order, map pin and live tracking already work), Location & hours, Talk to staff.
   - A message that names a dish ("alfaham mandi price", "beef mandi half") is answered straight from the menu (free, instant).
   - Anything else ("do you have a family room?", "is it spicy?") goes to Workers AI with the live menu, hours and address in
     the prompt. FREE ONLY (Majid's rule): Workers Free plan + the AI binding. Past the free daily limit the AI answers 429 and
     the bot replies with the buttons instead. No paid API, no key.

   Cost on Meta's side: the bot only ever REPLIES inside the 24-hour window a customer opens = service messages, free.
   It never starts a conversation and never sends a template (those are paid).

   Menu = exactly what the website shows: Firestore menus/active → menus/{id}.json (sections as a JSON string) and
   menus/layout (hidden sections, "hide today" dishes). Shop facts (hours, address, map pin, WhatsApp / site links) come
   from the public config.js, so nothing is typed twice.

   Talk to staff:
   - Bot on its own number (Meta test number / a second SIM): a button that opens a chat with the shop's WhatsApp
     (config.whatsapp, 8296 786 116) + the phone number to call.
   - Bot on the shop's own number (WhatsApp Business app "coexistence"): the bot goes quiet for that customer for 2 hours so
     staff reply in the app; a staff reply from the app (smb_message_echoes) also quiets it. "menu" brings it back.
   Either way a Telegram alert goes to the owner's chat when TG_TOKEN is set (same chat as the bill alerts).

   Kept private: chat state (last turns, quiet-until, seen message ids) lives in Cloudflare KV (binding KV), never in
   Firestore (its rules are open). Firestore gets only counts: settings/wa_health {day, in, out, ai, aiFail, dish, staff, err, at}.

   Secrets (Majid types them; never in the repo):  WA_TOKEN (System User / temporary access token), WA_APP_SECRET (App secret,
   checks every webhook is really from Meta), WA_VERIFY_TOKEN (any word, the same one pasted in Meta's webhook box).
   Optional: TG_TOKEN, FIREBASE_API_KEY (else read from config.js), MODEL (Workers AI model id), GRAPH ("v23.0"). */

const SITE = 'https://personal-majid.github.io/hayat-menu/';
const MODEL0 = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const QUIET_MS = 2 * 3600e3;
const MEM = { menu: null, menuAt: 0, site: null, siteAt: 0, cfg: null, cfgAt: 0 };

export default {
  async fetch(req, env, ctx){
    const u = new URL(req.url);
    if(req.method === 'GET' && u.searchParams.get('hub.mode') === 'subscribe'){
      if(env.WA_VERIFY_TOKEN && u.searchParams.get('hub.verify_token') === env.WA_VERIFY_TOKEN) return new Response(u.searchParams.get('hub.challenge') || '', { status: 200 });
      return new Response('wrong verify token', { status: 403 }); }
    if(req.method === 'GET') return J({ ok: true, bot: 'hayat-whatsapp', ready: !!(env.WA_TOKEN && env.WA_APP_SECRET && env.WA_VERIFY_TOKEN), ai: !!env.AI, kv: !!env.KV });
    if(req.method !== 'POST') return new Response('method', { status: 405 });
    const raw = await req.text();
    if(!env.WA_APP_SECRET || !(await sigOk(raw, req.headers.get('x-hub-signature-256'), env.WA_APP_SECRET))) return new Response('bad signature', { status: 401 });
    let body; try{ body = JSON.parse(raw); }catch(e){ return new Response('bad json', { status: 400 }); }
    const p = handle(body, env).catch(e => console.log('handle', e && e.stack || e));
    if(ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
    return new Response('ok');   /* Meta wants a quick 200; the reply goes out in the background */
  }
};

export async function sigOk(raw, header, secret){
  if(!header || !header.startsWith('sha256=')) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const got = header.slice(7).toLowerCase(); if(got.length !== mac.length) return false;
  let d = 0; for(let i = 0; i < mac.length; i++) d |= mac.charCodeAt(i) ^ got.charCodeAt(i); return d === 0; }

/* ---------------------------------------------------------------- webhook → messages */
export async function handle(body, env){
  const out = [];
  for(const e of (body.entry || [])) for(const ch of (e.changes || [])){
    const v = ch.value || {};
    if(ch.field === 'smb_message_echoes'){   /* staff replied from the WhatsApp Business app → bot steps back */
      for(const m of (v.message_echoes || [])) if(m.to){ const S = await load(env, m.to); S.quiet = Date.now() + QUIET_MS; await save(env, m.to, S); }
      continue; }
    if(ch.field !== 'messages' || !v.messages) continue;
    const me = (v.metadata || {}), names = {}; (v.contacts || []).forEach(c => names[c.wa_id] = c.profile && c.profile.name);
    for(const m of v.messages) out.push(await onMessage(env, me, m, names[m.from] || ''));
  }
  return out; }

async function onMessage(env, me, m, name){
  const from = m.from, S = await load(env, from), H = { in: 1 };
  if(S.ids.includes(m.id)) return { dup: m.id };   /* Meta retries deliveries */
  S.ids = [m.id, ...S.ids].slice(0, 20);
  const ctx = { env, to: from, pid: me.phone_number_id || env.WA_PHONE_ID, mine: (me.display_phone_number || '').replace(/\D/g, ''), name, sent: 0, S };
  try{
    const cfg = await botCfg(env);
    if(cfg.on === false){ await save(env, from, S); return { off: true }; }
    markRead(ctx, m.id);
    const t = inputOf(m), low = (t.text || '').toLowerCase().trim();
    const wake = t.id || /^(menu|start|bot|hi|hai|hello|hey)\b/.test(low);
    if(S.quiet > Date.now() && !wake){ await save(env, from, S); return { quiet: true }; }
    if(wake) S.quiet = 0;
    const r = await route(ctx, t, low, S, cfg, H);
    S.turns = [...S.turns, { u: (t.text || t.title || '[' + m.type + ']').slice(0, 300), b: (r || '').slice(0, 400) }].slice(-6);
  }catch(e){ H.err = String(e && e.message || e).slice(0, 160); console.log('reply', e && e.stack || e); }
  H.out = ctx.sent; await save(env, from, S); await health(env, H);
  return { to: from, sent: ctx.sent, err: H.err }; }

/* what the customer did: typed text, tapped a button / list row, or sent something else */
export function inputOf(m){
  if(m.type === 'text') return { text: (m.text && m.text.body) || '' };
  if(m.type === 'interactive'){ const i = m.interactive || {}, x = i.button_reply || i.list_reply || {}; return { id: x.id || '', title: x.title || '' }; }
  if(m.type === 'button') return { text: (m.button && m.button.text) || '' };
  return { other: m.type }; }

/* ---------------------------------------------------------------- the conversation */
async function route(c, t, low, S, cfg, H){
  const menu = await getMenu(c.env), site = await siteFacts(c.env);
  if(t.id) return tap(c, t.id, menu, site, H);
  if(t.other){
    if(t.other === 'location') return send(c, buttons(`Thanks! To order to that spot, open our menu and drop the pin there — we deliver around ${site.km || 'a few'} km from the shop.`, MAIN));
    return send(c, buttons(`I can read text messages only 🙏 Pick one below, or type what you need.`, MAIN)); }
  if(!low) return send(c, welcome(site, c.name));
  if(/^(hi+|hai+|hello+|hey+|hlo+|start|salam|assalamu|namaskaram)\b[\s!.]*$/i.test(low)) return send(c, welcome(site, c.name));
  if(/^(menu|price ?list|rate ?list|card)\b/.test(low)) return sendCats(c, menu, 0);
  if(/\b(order|book ?now|delivery|deliver|parcel|home ?delivery)\b/.test(low) && !/\b(status|where is my|late|not (yet )?(come|arrived|received))\b/.test(low)) return send(c, orderMsg(site));
  if(/\b(location|where are you|address|map|route|direction|reach|how to come)\b/.test(low)){ await send(c, locMsg(site)); return send(c, buttons(hoursLine(site), MAIN)); }
  if(/\b(timing|time|open|close|closing|hours|working)\b/.test(low) && low.length < 60) return send(c, buttons(hoursLine(site), MAIN));
  if(/\b(staff|human|person|manager|agent|talk to|call me|complain|complaint|someone)\b/.test(low)) return staff(c, site, t.text, H);
  const hit = findDishes(menu, low);
  if(!isQuestion(low)){   /* "alfaham mandi", "beef mandi price" → straight from the menu, no AI */
    const top = hit[0], clear = top && ((top.score >= 0.99 && !(hit[1] && hit[1].score >= 0.99)) || (hit.length === 1 && top.score >= 0.75));
    if(clear){ H.dish = 1; return send(c, dishMsg(top.it, top.cat)); }
    if(hit.length > 1 && top.score >= 0.6 && low.length <= 40){ H.dish = 1; return send(c, dishList(hit.slice(0, 10), `Here's what I found for “${t.text.trim().slice(0, 30)}” 👇`)); }
  }
  return ai(c, t.text, menu, site, S, cfg, H, hit); }

/* a real question (needs an answer, not a price card) → AI. Price questions stay on the menu path. */
export const isQuestion = low => /\b(spicy|how many|serves?|people|persons?|pax|members|enough|which|best|suggest|recommend|difference|boneless|veg|vegetarian|halal|fresh|kids?|parking|family|ac\b|booking|book|reserve|party|birthday|offer|discount|upi|card|gpay|deliver to|km|far|ingredients?|made)\b/.test(low) ||
  (/\?$/.test(low) && !/\b(price|rate|how much|cost|rs)\b/.test(low));

const MAIN = [{ id: 'menu', title: '🍽 Menu' }, { id: 'order', title: '🛵 Order' }, { id: 'loc', title: '📍 Location & time' }];

async function tap(c, id, menu, site, H){
  if(id === 'menu') return sendCats(c, menu, 0);
  if(id.startsWith('cats:')) return sendCats(c, menu, +id.slice(5) || 0);
  if(id.startsWith('cat:')){ const [, cid, pg] = id.split(':'); return sendItems(c, menu, cid, +pg || 0); }
  if(id.startsWith('dish:')){ const f = find(menu, id.slice(5)); if(f){ H.dish = 1; return send(c, dishMsg(f.it, f.cat)); } return sendCats(c, menu, 0); }
  if(id === 'order') return send(c, orderMsg(site));
  if(id === 'loc'){ await send(c, locMsg(site)); return send(c, buttons(hoursLine(site), [{ id: 'menu', title: '🍽 Menu' }, { id: 'order', title: '🛵 Order' }, { id: 'staff', title: '🙋 Talk to staff' }])); }
  if(id === 'staff') return staff(c, site, '(tapped Talk to staff)', H);
  return send(c, welcome(site, c.name)); }

function welcome(site, name){
  const hi = name ? `Hi ${name.split(' ')[0].slice(0, 20)}! ` : 'Hi! ';
  return buttons(`${hi}Welcome to *Hayat Fish & Mandi* 🍗🐟\n${openLine(site)}\n\nPick one below, or just type a dish (“alfaham mandi”) or any question.`, MAIN, 'Hayat Fish & Mandi', 'Tap “Talk to staff” anytime in Location & time'); }

async function staff(c, site, said, H){
  H.staff = 1;
  const sameNo = site.wa && c.mine && site.wa === c.mine;
  if(sameNo){   /* bot runs on the shop's own number: hand the chat to the people on the phone app */
    c.S.quiet = Date.now() + QUIET_MS;   /* saved with the rest of this chat at the end of the message */
    await notify(c.env, `💬 WhatsApp: +${c.to}${c.name ? ' (' + c.name + ')' : ''} wants a person.\n“${String(said || '').slice(0, 200)}”\nReply from the WhatsApp Business app.`);
    return send(c, text(`Sure 🙏 Someone from Hayat will reply here shortly.${site.phone ? `\nIn a hurry? Call ${site.phone}.` : ''}\n(Type *menu* anytime to get the bot back.)`)); }
  await notify(c.env, `💬 WhatsApp bot: +${c.to}${c.name ? ' (' + c.name + ')' : ''} asked for staff and was sent to the shop's WhatsApp.\n“${String(said || '').slice(0, 200)}”`);
  if(site.wa) return send(c, ctaUrl(`Our team answers on the shop's WhatsApp 🙋 Tap below to chat with them${site.phone ? `, or call ${site.phone}` : ''}.`, 'Chat with staff', `https://wa.me/${site.wa}?text=${encodeURIComponent('Hi Hayat')}`));
  return send(c, text(site.phone ? `Please call us on ${site.phone} 🙏` : 'Please call the shop 🙏')); }

function orderMsg(site){
  return ctaUrl(`🛵 Order on our menu page: pick your dishes, drop your map pin, pay cash or UPI to the rider, and follow the rider live.\n${site.eta ? site.eta + '\n' : ''}${openLine(site)}`, 'Open menu & order', site.url || SITE); }

function locMsg(site){ return { type: 'location', location: { latitude: site.lat || 11.0065785, longitude: site.lng || 76.1270507, name: 'Hayat Fish & Mandi', address: site.address || 'NH 966, Makkaraparamba, Kerala' } }; }
function hoursLine(site){ return `🕐 Open every day ${fmtT(site.open)} – ${fmtT(site.close)}.\n${openLine(site)}${site.address ? '\n📍 ' + site.address : ''}`; }

/* ---------------------------------------------------------------- menu screens */
async function sendCats(c, menu, pg){
  if(!menu.length) return send(c, ctaUrl('Our full menu is here 👇', 'Open menu', SITE));
  const per = 9, cats = menu.slice(pg * per, pg * per + per), more = menu.length > (pg + 1) * per;
  const rows = cats.map(k => ({ id: 'cat:' + k.id + ':0', title: cut((k.ic ? k.ic + ' ' : '') + k.name, 24), description: cut(k.items.length + ' dishes' + (k.items[0] ? ' · ' + k.items.slice(0, 3).map(i => i.name).join(', ') : ''), 72) }));
  if(more) rows.push({ id: 'cats:' + (pg + 1), title: 'More sections ›', description: cut(menu.slice((pg + 1) * per).map(k => k.name).join(', '), 72) });
  else if(pg > 0) rows.push({ id: 'cats:0', title: '‹ Back to the start' });
  return send(c, list('Our menu — pick a section 👇', 'Sections', [{ title: cut('Menu' + (menu.length > per ? ` ${pg + 1}/${Math.ceil(menu.length / per)}` : ''), 24), rows }], 'Hayat Fish & Mandi')); }

async function sendItems(c, menu, cid, pg){
  const k = menu.find(x => x.id === cid); if(!k) return sendCats(c, menu, 0);
  const per = 9, its = k.items.slice(pg * per, pg * per + per), more = k.items.length > (pg + 1) * per;
  const rows = its.map(it => ({ id: 'dish:' + it.id, title: cut(it.name, 24), description: cut(priceShort(it), 72) }));
  if(more) rows.push({ id: 'cat:' + cid + ':' + (pg + 1), title: 'More dishes ›', description: cut(k.items.slice((pg + 1) * per).map(i => i.name).join(', '), 72) });
  else rows.push({ id: 'menu', title: '‹ All sections' });
  return send(c, list(cut(`${k.ic ? k.ic + ' ' : ''}*${k.name}*${k.tagline ? '\n' + k.tagline : ''}\nTap a dish for every size and price.`, 1024), 'Dishes', [{ title: cut(k.name, 24), rows }])); }

function dishMsg(it, cat){
  const ch = choices(it), lines = ch.length ? ch.map(x => `• ${x.label ? x.label + ' — ' : ''}₹${x.price}`).join('\n') : (it.note || 'Priced by the day — please ask');
  const body = cut(`*${it.name}*${it.sub && /[a-z]/i.test(it.sub) ? ' · ' + it.sub : ''}\n${it.desc ? it.desc.trim() + '\n' : ''}\n${lines}${it.note && ch.length ? '\n_' + it.note + '_' : ''}`, 1000);
  return buttons(body, [{ id: 'order', title: '🛵 Order' }, { id: 'cat:' + cat.id + ':0', title: cut('‹ ' + cat.name, 20) }, { id: 'menu', title: '🍽 Menu' }]); }

function dishList(hits, intro){
  return list(intro, 'See dishes', [{ title: 'Dishes', rows: hits.map(h => ({ id: 'dish:' + h.it.id, title: cut(h.it.name, 24), description: cut(priceShort(h.it), 72) })) }]); }

const SZ = { quarter: 'Qtr', half: 'Half', full: 'Full' };
export function choices(it){
  const out = [], lab = k => SZ[String(k).toLowerCase()] || String(k).replace(/_/g, ' ');
  if(typeof it.price === 'number') out.push({ label: '', price: it.price });
  (it.opts || []).forEach(o => { if(typeof o[1] === 'number') out.push({ label: lab(o[0]), price: o[1] }); });
  if(it.matrix){ const many = it.matrix.rows.length > 1;
    it.matrix.rows.forEach(r => (r[1] || []).forEach((p, i) => { if(typeof p === 'number') out.push({ label: many ? lab(r[0]) + ' · ' + lab(it.matrix.cols[i]) : lab(it.matrix.cols[i]), price: p }); })); }
  return out; }
export function priceShort(it){ const ch = choices(it); if(!ch.length) return it.ask ? 'Ask for today’s price' : '';
  if(ch.length <= 3) return ch.map(x => (x.label ? x.label + ' ' : '') + '₹' + x.price).join(' · ');
  return 'from ₹' + Math.min(...ch.map(x => x.price)) + ' · ' + ch.length + ' choices'; }

/* dish lookup from typed words: whole name inside the message = 1, else share of the name's words found (spelling-tolerant) */
const STOP = new Set(['price', 'rate', 'how', 'much', 'the', 'a', 'is', 'what', 'of', 'for', 'and', 'with', 'available', 'have', 'you', 'do', 'please', 'pls', 'plz', 'one', 'want', 'need', 'today', 'menu', 'qtr', 'quarter', 'half', 'full', 'rs', 'cost']);
export const norm = s => String(s || '').toLowerCase().replace(/mandhi/g, 'mandi').replace(/kuzhimanthi|kuzhi mandi|kuzhimandi/g, 'mandi').replace(/alfahm|al faham|alfam/g, 'alfaham').replace(/brost/g, 'broast').replace(/biri?y?a?ni|biryani/g, 'biriyani').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
export function findDishes(menu, q){
  const Q = norm(q), words = Q.split(' ').filter(w => w.length > 1 && !STOP.has(w)); if(!words.length) return [];
  const out = [];
  for(const cat of menu) for(const it of cat.items){
    const n = norm(it.name), nw = n.split(' ').filter(w => !STOP.has(w)); if(!nw.length) continue;
    let score = (' ' + Q + ' ').includes(' ' + n + ' ') ? 1 : nw.filter(w => words.some(x => x === w || (w.length > 4 && x.length > 4 && (lev(w, x) <= 1 || w.startsWith(x) || x.startsWith(w))))).length / nw.length;
    const extra = words.filter(x => !nw.some(w => w === x || (w.length > 4 && lev(w, x) <= 1))).length;   /* words that are not this dish */
    if(score < 1 && extra) score *= 0.9;
    if(score >= 0.5) out.push({ it, cat, score: score - nw.length * 0.001 });
  }
  return out.sort((a, b) => b.score - a.score); }
function lev(a, b){ if(Math.abs(a.length - b.length) > 1) return 2; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for(let j = 1; j <= b.length; j++) d[0][j] = j;
  for(let i = 1; i <= a.length; i++) for(let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length]; }
function find(menu, id){ for(const cat of menu) for(const it of cat.items) if(it.id === id) return { it, cat }; return null; }

/* ---------------------------------------------------------------- AI (free Workers AI) */
async function ai(c, said, menu, site, S, cfg, H, hit){
  if(!c.env.AI) return send(c, buttons(`Sorry, I didn't catch that 🙏 Try a dish name (“chicken mandi”) or pick one below.`, MAIN));
  const sys = prompt(menu, site, cfg, hit), msgs = [{ role: 'system', content: sys }];
  S.turns.slice(-4).forEach(t => { msgs.push({ role: 'user', content: t.u }); if(t.b) msgs.push({ role: 'assistant', content: t.b }); });
  msgs.push({ role: 'user', content: String(said).slice(0, 800) });
  let ans = '';
  try{ const r = await c.env.AI.run(c.env.MODEL || MODEL0, { messages: msgs, max_tokens: 350, temperature: 0.3 }); ans = String((r && (r.response || r.result && r.result.response)) || '').trim(); H.ai = 1; }
  catch(e){ H.aiFail = 1; H.err = 'ai: ' + String(e && e.message || e).slice(0, 120); }
  if(!ans) return send(c, buttons(`Sorry, I can't answer that right now 🙏 Pick one below, or tap Location & time → Talk to staff.`, MAIN));
  const wantStaff = /\[STAFF\]/.test(ans); ans = ans.replace(/\[STAFF\]/g, '').trim();
  if(wantStaff){ await send(c, text(cut(ans, 1500))); return staff(c, site, said, H); }
  return send(c, buttons(cut(ans, 1000), MAIN)); }

export function prompt(menu, site, cfg, hit){
  const lines = menu.map(k => `## ${k.name}\n` + k.items.map(it => `- ${it.name}: ${priceShort(it) || 'ask'}`).join('\n')).join('\n');
  const near = (hit || []).slice(0, 4).map(h => `${h.it.name}: ${(h.it.desc || '').replace(/\s+/g, ' ').slice(0, 220)}`).join('\n');
  return `You are the WhatsApp assistant of Hayat Fish & Mandi, a restaurant on NH 966 at Makkaraparamba (near Perinthalmanna / Malappuram, Kerala).
Reply in the customer's language (English, Malayalam or Manglish), short and warm: 1-4 short lines, WhatsApp style, at most 1 emoji.
Facts:
- Open every day ${fmtT(site.open)} to ${fmtT(site.close)}. ${openLine(site)}
- Address: ${site.address || 'NH 966, Makkaraparamba'}. Phone: ${site.phone || 'see the menu page'}.
- Dine-in (AC and non-AC halls), takeaway and home delivery. Orders are placed on our menu page ${site.url || SITE} (cash or UPI to the rider, live rider tracking). The customer can also tap the 🛵 Order button below your message.
- Parties, birthdays and big orders: the staff plan them - say so and add [STAFF].
${cfg.note ? '- ' + String(cfg.note).slice(0, 1500) + '\n' : ''}Rules:
- Prices ONLY from the menu below, exactly as written (Qtr / Half / Full sizes). Never invent a dish, price, offer, discount, delivery charge or time.
- If it is not on the menu or not in these facts, say you are not sure and add the tag [STAFF] at the end.
- Complaints, refunds, a late or wrong order, table booking, or anyone asking for a person: apologise briefly and add [STAFF].
- You cannot take orders or payments in this chat; point to the 🛵 Order button.
${near ? 'Dishes the customer may mean:\n' + near + '\n' : ''}MENU (₹):
${lines}`.slice(0, 24000); }

/* ---------------------------------------------------------------- live data */
export async function getMenu(env){
  if(MEM.menu && Date.now() - MEM.menuAt < 10 * 60e3) return MEM.menu;
  const fs = await store(env);
  let cats = [];
  try{
    const [act, lay] = await fs.batch(['menus/active', 'menus/layout']);
    const m = act && act.id ? await fs.get('menus/' + act.id) : null;
    if(m && m.json) cats = JSON.parse(m.json);
    const L = lay || {}, hide = L.hide || {}, off = L.off || {}, order = L.cats || [], today = bizDay(new Date());
    const offNow = id => off[id] === true || (!!off[id] && off[id] === today);
    const onSale = it => it && it.off !== true && !offNow(it.id) && (choices(it).length > 0 || !!it.ask);
    const ix = (arr, id) => { const i = arr.indexOf(id); return i < 0 ? 1e6 : i; };
    cats = cats.filter(k => k && k.id && k.active !== false && !hide[k.id]).sort((a, b) => ix(order, a.id) - ix(order, b.id))
      .map(k => { const want = (L.items || {})[k.id] || []; return Object.assign({}, k, { items: (k.items || []).filter(onSale).sort((a, b) => ix(want, a.id) - ix(want, b.id)) }); })
      .filter(k => k.items.length);
  }catch(e){ console.log('menu', e.message); if(MEM.menu) return MEM.menu; }
  if(cats.length){ MEM.menu = cats; MEM.menuAt = Date.now(); }
  return cats; }

export async function siteFacts(env){
  if(MEM.site && Date.now() - MEM.siteAt < 60 * 60e3) return MEM.site;
  let t = ''; try{ t = await (await fetch(env.SITE_CONFIG || SITE + 'config.js', { cf: { cacheTtl: 3600 } })).text(); }catch(e){}
  const g = re => { const x = t.match(re); return x ? x[1] : ''; };
  const wa = g(/\bwhatsapp\s*:\s*["'](\d{8,15})["']/);
  const s = { fb: g(/apiKey\s*:\s*["']([^"']+)["']/), wa, phone: wa ? '+' + wa.replace(/^91(\d{5})(\d{5})$/, '91 $1 $2') : '',
    address: g(/\baddress\s*:\s*["']([^"']+)["']/), lat: +g(/\blat\s*:\s*([\d.]+)/) || 11.0065785, lng: +g(/\blng\s*:\s*([\d.]+)/) || 76.1270507,
    open: g(/hours\s*:\s*\{\s*open\s*:\s*["'](\d\d:\d\d)["']/) || '11:30', close: g(/hours\s*:\s*\{\s*open\s*:\s*["']\d\d:\d\d["']\s*,\s*close\s*:\s*["'](\d\d:\d\d)["']/) || '00:30',
    km: g(/homeRadiusKm\s*:\s*([\d.]+)/), url: env.MENU_URL || SITE };
  s.eta = 'Delivery usually takes 35–50 min.';
  if(t){ MEM.site = s; MEM.siteAt = Date.now(); }
  return s; }

async function botCfg(env){   /* settings/wa_bot {on:false = bot silent, note: extra facts for the AI} — optional */
  if(MEM.cfg && Date.now() - MEM.cfgAt < 2 * 60e3) return MEM.cfg;
  let c = {}; try{ c = (await (await store(env)).get('settings/wa_bot')) || {}; }catch(e){}
  MEM.cfg = c; MEM.cfgAt = Date.now(); return c; }

/* open now? hours in India time; closing after midnight belongs to the same business day */
export function openLine(site, now){
  const ist = new Date((now || new Date()).getTime() + 330 * 60e3), m = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const mm = s => { const [h, x] = String(s).split(':').map(Number); return h * 60 + x; }, o = mm(site.open || '11:30'); let cl = mm(site.close || '00:30'); if(cl <= o) cl += 1440;
  const t = m < o && m + 1440 < cl ? m + 1440 : m;
  if(t >= o && t < cl) return cl - t <= 45 ? `🟡 Closing soon (${fmtT(site.close)}).` : `🟢 Open now till ${fmtT(site.close)}.`;
  return `🔴 Closed now · opens ${fmtT(site.open)}.`; }
function fmtT(s){ const [h, m] = String(s || '00:00').split(':').map(Number), ap = h >= 12 && h < 24 ? 'pm' : 'am', hh = h % 12 || 12; return hh + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + ap; }
function bizDay(d){ const ist = new Date(d.getTime() + 330 * 60e3); return new Date(ist.getTime() - (ist.getUTCHours() < 5 ? 864e5 : 0)).toISOString().slice(0, 10); }

/* ---------------------------------------------------------------- WhatsApp message builders + send */
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const text = body => ({ type: 'text', text: { body: cut(body, 4000), preview_url: false } });
export const buttons = (body, btns, header, footer) => ({ type: 'interactive', interactive: Object.assign({ type: 'button', body: { text: cut(body, 1024) },
  action: { buttons: btns.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id, title: cut(b.title, 20) } })) } }, header ? { header: { type: 'text', text: cut(header, 60) } } : {}, footer ? { footer: { text: cut(footer, 60) } } : {}) });
export const list = (body, btn, sections, header) => ({ type: 'interactive', interactive: Object.assign({ type: 'list', body: { text: cut(body, 1024) },
  action: { button: cut(btn, 20), sections: sections.map(s => ({ title: cut(s.title, 24), rows: s.rows.slice(0, 10).map(r => Object.assign({ id: cut(r.id, 200), title: cut(r.title, 24) }, r.description ? { description: cut(r.description, 72) } : {})) })) } }, header ? { header: { type: 'text', text: cut(header, 60) } } : {}) });
export const ctaUrl = (body, label, url) => ({ type: 'interactive', interactive: { type: 'cta_url', body: { text: cut(body, 1024) }, action: { name: 'cta_url', parameters: { display_text: cut(label, 20), url } } } });

async function send(c, msg){
  const r = await fetch(`https://graph.facebook.com/${c.env.GRAPH || 'v23.0'}/${c.pid}/messages`, { method: 'POST', headers: { authorization: 'Bearer ' + c.env.WA_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ messaging_product: 'whatsapp', recipient_type: 'individual', to: c.to }, msg)) });
  if(!r.ok){ const j = await r.json().catch(() => ({})); throw new Error('send ' + r.status + ': ' + ((j.error && j.error.message) || '')); }
  c.sent++;
  return msg.type === 'text' ? msg.text.body : (msg.interactive ? msg.interactive.body.text : '[location]'); }
function markRead(c, id){ fetch(`https://graph.facebook.com/${c.env.GRAPH || 'v23.0'}/${c.pid}/messages`, { method: 'POST', headers: { authorization: 'Bearer ' + c.env.WA_TOKEN, 'content-type': 'application/json' },
  body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: id, typing_indicator: { type: 'text' } }) }).catch(() => {}); }

/* ---------------------------------------------------------------- state (KV, private), health (Firestore, counts only), Telegram */
const LOCAL = new Map();
async function load(env, who){ let s = null;
  try{ s = env.KV ? await env.KV.get('c:' + who, 'json') : LOCAL.get(who); }catch(e){}
  return Object.assign({ ids: [], turns: [], quiet: 0 }, s || {}); }
async function save(env, who, s){ try{ if(env.KV) await env.KV.put('c:' + who, JSON.stringify(s), { expirationTtl: 3 * 86400 }); else LOCAL.set(who, s); }catch(e){ console.log('kv', e.message); } }

let FS = null;
async function store(env){ if(FS) return FS; const k = env.FIREBASE_API_KEY || (await siteFacts(env)).fb; FS = firestore(Object.assign({}, env, { FIREBASE_API_KEY: k })); return FS; }
async function health(env, H){ try{ const fs = await store(env), day = bizDay(new Date()), old = (await fs.get('settings/wa_health')) || {}, same = old.day === day, n = k => (same ? old[k] || 0 : 0) + (H[k] || 0);
    await fs.patch('settings/wa_health', { day, at: new Date().toISOString(), in: n('in'), out: n('out'), ai: n('ai'), aiFail: n('aiFail'), dish: n('dish'), staff: n('staff'), err: H.err || (same ? old.err || '' : '') }, null); }catch(e){} }
async function notify(env, msg){ if(!env.TG_TOKEN) return; try{ const t = (await (await store(env)).get('settings/telegram')) || {}; if(!t.chat || t.on === false) return;
    await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: t.chat, text: msg }) }); }catch(e){} }

function firestore(env){ const P = env.FIREBASE_PROJECT || 'h-menu', K = env.FIREBASE_API_KEY, base = `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents/`;
  if(!K) throw new Error('FIREBASE_API_KEY is missing');
  return {
    async get(path){ const r = await fetch(base + path + '?key=' + K); if(r.status === 404) return null; const j = await r.json(); if(!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); return dec({ mapValue: { fields: j.fields || {} } }); },
    async patch(path, obj, mask){ const fields = enc(obj).mapValue.fields, q = (mask || Object.keys(obj)).map(f => 'updateMask.fieldPaths=' + encodeURIComponent(f)).join('&');
      const r = await fetch(base + path + '?' + q + '&key=' + K, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields }) });
      if(!r.ok){ const j = await r.json().catch(() => ({})); throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); } },
    async batch(paths){ const name = p => `projects/${P}/databases/(default)/documents/${p}`;
      const r = await fetch(base.replace(/documents\/$/, 'documents:batchGet') + '?key=' + K, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ documents: paths.map(name) }) });
      const j = await r.json(); if(!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
      const by = {}; (Array.isArray(j) ? j : []).forEach(x => { if(x.found) by[x.found.name] = dec({ mapValue: { fields: x.found.fields || {} } }); });
      return paths.map(p => by[name(p)] || null); } }; }
function enc(v){ if(v === null || v === undefined) return { nullValue: null }; if(typeof v === 'boolean') return { booleanValue: v };
  if(typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }; if(typeof v === 'string') return { stringValue: v };
  if(Array.isArray(v)) return { arrayValue: { values: v.map(enc) } }; const f = {}; Object.keys(v).forEach(k => f[k] = enc(v[k])); return { mapValue: { fields: f } }; }
function dec(v){ if('mapValue' in v){ const o = {}; Object.entries(v.mapValue.fields || {}).forEach(([k, x]) => o[k] = dec(x)); return o; }
  if('arrayValue' in v) return (v.arrayValue.values || []).map(dec); if('integerValue' in v) return +v.integerValue; if('doubleValue' in v) return v.doubleValue;
  if('stringValue' in v) return v.stringValue; if('booleanValue' in v) return v.booleanValue; return null; }
const J = o => new Response(JSON.stringify(o, null, 1), { headers: { 'content-type': 'application/json' } });
