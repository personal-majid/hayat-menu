/* v410 TELEGRAM ALERTS — a Telegram message for every new bill, every add-on KOT and every void, even when nobody has the
   owner app open. Run by the Worker's 1-minute cron (scheduled() in worker.js, cron "* * * * *").

   Same rules as the owner app's in-app banners (owner.html alCheck, v246 / v254):
     new bill  = a record key not seen before, once it carries an amount (a KOT opened at ₹0 waits for its first amount)
     add-on    = more KOTs or an item's qty up, AND the bill total up (voids never count as add-ons)
     void      = more entries in the record's edits[]
     online    = a website order in `orders` (no source / source "ticket"; counter, captain and sim bills are left out)
   Staff food (owner rules: remark that is not an order word, ≤ ₹300 one word, or a counter note ≤ ₹600) is off by default.

   Kept inside the FREE plan (10 ms CPU, 50 outside requests per run):
   - Nothing at all runs until the TG_TOKEN secret exists.
   - Every minute: 1 read of settings/telegram + settings/tg_state (one batchGet), 1 tiny read of today's day log that asks
     only for each bill's `ver` / `updated` (field mask, not the ~800 KB day), 1 query for new website orders.
   - Only bills whose `ver` changed are read in full (usually 0–3). Then ≤ 5 Telegram messages (more = ONE message with a
     line each) and one state write. Telegram allows ~1 message a second to one chat; 5 a minute is far inside it.
   - State: settings/tg_state {day, M (highest KOT number seen), r:{kN:{v, e, k, s, q:{dish:qty}, w}}, webAt, hAt}.
     A message that Telegram refuses with 429 / 5xx is NOT marked as sent: the state is not saved and the next minute retries.
   - Health: settings/tg_health {at, ok, sent, err, day} after anything was sent / went wrong, else every 30 minutes.

   Set up (Majid, once):
     1. Telegram → @BotFather → /newbot → a name → copy the token it gives.
     2. In cloudflare/traffic:  npx.cmd wrangler secret put TG_TOKEN   → paste the token (it never goes in the repo or the app).
     3. Open the new bot in Telegram and send it any message ("hi"). Within a minute the Worker finds the chat, saves
        settings/telegram {chat, chatName, on:true} and replies "✅ Hayat alerts connected".
   Owner app → More → "📨 Telegram alerts": on / off, which kinds, send a test (settings/telegram.test = true). */

export const TG_KINDS0 = { bill: true, addon: true, void: true, web: true, staff: false, missnow: true, calls: true, spend: true, payin: true, payout: true, pc: true, billpic: true };   /* calls (v428): missed shop-phone calls nobody returned, from hayat-phones. billpic (v520): bill photos from the cashier phone. */
const ORDER_WORDS = /^(co|c\/o|c\.o|d\.?m+\w*|hd|h\.d|cnt|cntr|counter|parcel|take ?away|ta|pack\w*|deliver\w*|home ?del\w*|zomato|swiggy|online)\b/i;
const DELIV_WORDS = /^(d\.?m+\w*|hd|h\.d|deliver\w*|home ?del\w*|zomato|swiggy)\b/i;
const NOT_WEB = { counter: 1, captain: 1, sim: 1, pos: 1 };

export const sumR = r => r.total != null ? +r.total || 0 : (r.items || []).reduce((n, i) => n + (+i.a || 0), 0);
/* the owner app's kind (prep + isStaff, without the floor plan's staff-name list) */
export function kindOf(r){ const k = r.kind || '', rem = String(r.remarks || '').trim();
  if(k !== 'delivery' && k !== 'dine' && DELIV_WORDS.test(rem)) return 'delivery';
  if(rem && rem.toLowerCase() !== 'null' && !ORDER_WORDS.test(rem)){
    if(/\bstaff\b/i.test(rem)) return 'staff';
    if(/^[a-z]{2,14}$/i.test(rem) && sumR(r) <= 300) return 'staff';
    if(k === 'counter' && !/\d{6,}/.test(rem) && /[a-z]/i.test(rem) && sumR(r) <= 600) return 'staff'; }
  return k; }
const nz = v => v != null && String(v).trim() !== '' && String(v).trim().toLowerCase() !== 'null';
const title = s => String(s || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
export const rs = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
export function whereOf(r, kind){ if(kind === 'dine') return nz(r.table) ? 'Table ' + r.table + (nz(r.section) ? ' · ' + title(r.section) : '') : nz(r.section) ? title(r.section) + ' · no table' : 'Dine-in';
  if(kind === 'delivery') return 'Delivery'; if(kind === 'staff') return 'Staff food'; return nz(r.token) ? 'Counter · token ' + r.token : 'Counter'; }
const qmap = r => { const m = {}; (r.items || []).forEach(i => { if(i && i.n) m[i.n] = (m[i.n] || 0) + (+i.q || 0); }); return m; };
const itemsTxt = (L, n = 4) => L.slice(0, n).map(i => title(i.n) + ' ×' + i.q).join(', ') + (L.length > n ? ', +' + (L.length - n) + ' more' : '');
const tail = r => [nz(r.kot) ? 'KOT ' + r.kot : '', nz(r.waiter) ? title(r.waiter) : ''].filter(Boolean).join(' · ');
export const snapOf = (r, w) => { const o = { v: String(r.ver || r.updated || ''), e: (r.edits || []).length, k: (r.kots || []).length, s: sumR(r), q: qmap(r) }; if(w) o.w = 1; return o; };

/* one record against what was saved -> {events, snap}. Pure, so the test can drive it. */
export function diffRec(r, was, kinds){ const ev = [], kind = kindOf(r), staffOk = kind !== 'staff' || kinds.staff, s = sumR(r), where = whereOf(r, kind);
  if(!was){ if(s > 0){ if(staffOk && kinds.bill) ev.push({ t: 'bill', txt: `🧾 New · ${where} · ${rs(s)}\n${itemsTxt((r.items || []).map(i => ({ n: i.n, q: +i.q || 0 })))}${tail(r) ? '\n' + tail(r) : ''}`, line: `🧾 ${where} ${rs(s)}` }); return { ev, snap: snapOf(r) }; }
    return { ev, snap: snapOf(r, 1) }; }
  const E = r.edits || [];
  if(E.length > was.e && kinds.void && staffOk){ const nE = E.slice(was.e);
    ev.push({ t: 'void', txt: `✂ Void · ${where}${nz(r.kot) ? ' · KOT ' + r.kot : ''}\n` + nE.map(e => `${title(e.item || '')} ${e.from != null ? e.from + '→' + (e.void || e.from === e.to ? 0 : e.to) : ''}${nz(e.reason) ? ' (' + e.reason + ')' : ''}${nz(e.by) ? ' · by ' + title(e.by) : ''}`.trim()).join('\n') + `\nBill now ${rs(s)}`, line: `✂ Void ${where} · ${nE.map(e => title(e.item || '')).join(', ')}` }); }
  if(was.w){ if(s > 0){ if(staffOk && kinds.bill) ev.push({ t: 'bill', txt: `🧾 New · ${where} · ${rs(s)}\n${itemsTxt((r.items || []).map(i => ({ n: i.n, q: +i.q || 0 })))}${tail(r) ? '\n' + tail(r) : ''}`, line: `🧾 ${where} ${rs(s)}` }); return { ev, snap: snapOf(r) }; }
    return { ev, snap: snapOf(r, 1) }; }
  if(r.status !== 'void' && r.status !== 'cancelled'){ const q = qmap(r), was_q = was.q || {}, up = Object.keys(q).filter(n => q[n] > (was_q[n] || 0)).map(n => ({ n, q: q[n] - (was_q[n] || 0) })), d = s - (was.s || 0), kn = (r.kots || []).length > (was.k || 0);
    if((up.length || kn) && d > 0 && kinds.addon && staffOk) ev.push({ t: 'addon', txt: `➕ Add-on ${rs(d)} · ${where} · now ${rs(s)}${up.length ? '\n' + itemsTxt(up) : ''}${tail(r) ? '\n' + tail(r) : ''}`, line: `➕ ${where} +${rs(d)}` }); }
  return { ev, snap: snapOf(r) }; }

export function webTxt(o){ const L = (o.lines || []).map(l => ({ n: [l.name || l.n || '', l.label && l.label !== 'Full' ? l.label : ''].filter(Boolean).join(' '), q: +l.q || 1 }));
  const tot = +o.total || (o.lines || []).reduce((n, l) => n + (+l.price || 0) * (+l.q || 1), 0);
  if(o.kind === 'ticket' || o.source === 'ticket') return { t: 'web', txt: `📞 Call-me request (website) · ${o.name || 'no name'}\n${o.phone || ''}${o.addr ? '\n' + String(o.addr).slice(0, 80) : ''}`, line: `📞 Call-me ${o.name || ''}` };
  return { t: 'web', txt: `🌐 Online order · ${rs(tot)} · ${o.name || 'customer'}\n${itemsTxt(L)}${o.addr ? '\n' + String(o.addr).slice(0, 80) : ''}`, line: `🌐 Online ${rs(tot)} ${o.name || ''}` }; }

/* Telegram: one sendMessage. Returns 'ok' | 'retry' (429 / 5xx / network: try again next minute) | 'drop' (4xx: never retry) */
export async function tgSend(token, chat, text){ try{ const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: String(text).slice(0, 4000), disable_web_page_preview: true }) });
    if(r.ok) return 'ok'; return r.status === 429 || r.status >= 500 ? 'retry' : 'drop'; }catch(e){ return 'retry'; } }

/* Telegram: send one photo (bill image) with a caption. bytes = ArrayBuffer. Returns 'ok' | 'retry' | 'drop'. */
export async function tgPhoto(token, chat, bytes, caption){ try{
    const fd = new FormData(); fd.append('chat_id', String(chat)); if(caption) fd.append('caption', String(caption).slice(0, 1000));
    fd.append('photo', new Blob([bytes], { type: 'image/jpeg' }), 'bill.jpg');
    const r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: fd });
    if(r.ok) return 'ok'; return r.status === 429 || r.status >= 500 ? 'retry' : 'drop'; }catch(e){ return 'retry'; } }

const docName = (P, path) => `projects/${P}/databases/(default)/documents/${path}`;

export async function tg(env, fsx, day, now){
  const token = env.TG_TOKEN; if(!token) return { off: 'no TG_TOKEN secret' };
  const at = now.toISOString(), out = { at, day, sent: 0, ev: 0, err: '' };
  const [cfg0, st0] = await fsx.batch(['settings/telegram', 'settings/tg_state']);
  const cfg = cfg0 || {}, kinds = Object.assign({}, TG_KINDS0, cfg.kinds || {});
  /* 1. no chat yet: find the person who messaged the bot */
  if(!cfg.chat){ try{ const j = await (await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=20`)).json();
      const m = ((j && j.result) || []).map(u => u.message || u.edited_message).filter(x => x && x.chat && x.chat.type === 'private').pop();
      if(!m){ out.err = 'waiting: send the bot any message in Telegram'; await fsx.patch('settings/tg_health', { at, ok: false, err: out.err, day }, null); return out; }
      const chat = m.chat.id, chatName = [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || 'you';
      await fsx.patch('settings/telegram', { chat, chatName, on: true, kinds, at }, ['chat', 'chatName', 'on', 'kinds', 'at']);
      await tgSend(token, chat, `✅ Hayat alerts connected, ${chatName}.\nYou will get a message for every new bill, add-on and void (and online orders). Turn kinds on or off in the owner app → More → 📨 Telegram alerts.`);
      out.connected = chatName; return out; }catch(e){ out.err = 'getUpdates: ' + e.message; return out; } }
  const chat = cfg.chat, on = cfg.on !== false;
  if(cfg.test){ await tgSend(token, chat, `🔔 Test from Hayat · ${new Date(now.getTime() + 330 * 60000).toISOString().slice(11, 16)}\nAlerts are ${on ? 'ON' : 'OFF'}: ${Object.keys(kinds).filter(k => kinds[k]).join(', ')}`); await fsx.patch('settings/telegram', { test: false }, ['test']); out.test = 1; }
  /* 2. today's bills: only ver / updated per bill (keys are "k" + KOT number) */
  const st = st0 && st0.day === day ? st0 : { day, M: 0, r: {}, base: 1, webAt: st0 && st0.webAt }, R = st.r || (st.r = {});
  const scan = async (from, to) => { const p = ['updatedAt', 'count']; for(let i = from; i <= to; i++) p.push(`records.k${i}.ver`, `records.k${i}.updated`); return (await fsx.batch(['vm_daylog/' + day], p))[0]; };
  let M = st.M || 0, d = await scan(1, M + 20), recs = (d && d.records) || {};
  const maxOf = o => Object.keys(o).reduce((m, k) => Math.max(m, +k.slice(1) || 0), 0);
  if(d && d.count > Object.keys(recs).length){ const d2 = await scan(maxOf(recs) + 21, maxOf(recs) + 300); Object.assign(recs, (d2 && d2.records) || {}); }
  M = Math.max(M, maxOf(recs));
  const changed = Object.keys(recs).filter(k => !R[k] || R[k].v !== String(recs[k].ver || recs[k].updated || ''));
  const events = []; let dirty = false;
  if(changed.length){ const full = (await fsx.batch(['vm_daylog/' + day], changed.map(k => 'records.' + k)))[0], F = (full && full.records) || {};
    for(const k of changed){ const r = F[k]; if(!r) continue; const x = diffRec(r, R[k], kinds); R[k] = x.snap; dirty = true; if(!st.base) events.push(...x.ev); } }
  /* 3. website orders since the last one seen */
  { try{ const first = !st.webAt, since = st.webAt || now.getTime(), L = await fsx.query('orders', 'at', since, ['at', 'source', 'kind', 'name', 'phone', 'addr', 'lines', 'total']);
      for(const o of L){ if(o.at > (st.webAt || 0)){ st.webAt = o.at; dirty = true; } if(!first && kinds.web && !NOT_WEB[o.source || '']) events.push(webTxt(o)); }
      if(!st.webAt){ st.webAt = since; dirty = true; } }catch(e){ out.err = 'orders: ' + e.message; } }
  out.ev = events.length;
  /* 4. send: ≤ 5 one by one, more in ONE message */
  let retry = false;
  if(on && events.length){ const msgs = events.length <= 5 ? events.map(e => e.txt) : [`📋 ${events.length} updates since the last check\n` + events.map(e => e.line).join('\n')];
    for(const m of msgs){ const r = await tgSend(token, chat, m); if(r === 'ok') out.sent++; else if(r === 'retry'){ retry = true; out.err = 'Telegram busy, retrying at the next check'; break; } else out.err = 'Telegram refused a message'; } }
  if(retry && out.sent === 0) dirty = false;   /* nothing went out: keep the old state so the next run sends the same alerts */
  if(st.base){ delete st.base; dirty = true; }
  st.M = M; st.r = R;
  if(dirty || out.test){ st.at = at; await fsx.patch('settings/tg_state', st, null); }
  if(out.sent || out.err || !st.hAt || now.getTime() - st.hAt > 30 * 60000){ await fsx.patch('settings/tg_health', { at, ok: !out.err, sent: out.sent, ev: out.ev, err: out.err, day, chatName: cfg.chatName || '' }, null);
    if(!(out.sent || out.err)){ st.hAt = now.getTime(); await fsx.patch('settings/tg_state', { hAt: st.hAt }, ['hAt']); } }
  return out; }
