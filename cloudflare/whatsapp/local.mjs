/* Hayat WhatsApp bot, LOCAL chat in the terminal — no Meta account, no secrets, nothing sent.
   Run:  node cloudflare/whatsapp/local.mjs        (or WA-LOCAL.bat in this folder)
   Type like a customer ("hi", "menu", "alfaham mandi", "where are you").
   When the bot shows buttons or a list, type the number to tap it.
   Reads the REAL live menu + config.js from the site. Messages to WhatsApp are printed, not sent.
   Firestore writes (wa_health counts) and Telegram are dropped. AI answers are off (no Workers AI here),
   so real questions fall back to buttons — exactly what customers see when the free AI runs out. */
import readline from 'node:readline';
import { handle } from './worker.js';

const realFetch = globalThis.fetch;
let taps = [];   // numbered choices from the last bot message

function show(m){
  if(m.status === 'read') return;   // read receipt
  const line = '─'.repeat(50);
  console.log('\n\x1b[32m' + line + '\x1b[0m');
  if(m.type === 'text') console.log(m.text.body);
  else if(m.type === 'location') console.log(`📍 [map pin] ${m.location.name} — ${m.location.address} (${m.location.latitude}, ${m.location.longitude})`);
  else if(m.type === 'interactive'){
    const i = m.interactive;
    if(i.header) console.log('\x1b[1m' + i.header.text + '\x1b[0m');
    console.log(i.body.text);
    if(i.footer) console.log('\x1b[2m' + i.footer.text + '\x1b[0m');
    if(i.type === 'button') for(const b of i.action.buttons){ taps.push(b.reply); console.log(`  [${taps.length}] ${b.reply.title}`); }
    if(i.type === 'list'){ console.log(`  (list button: ${i.action.button})`);
      for(const s of i.action.sections){ console.log('  — ' + s.title);
        for(const r of s.rows){ taps.push(r); console.log(`  [${taps.length}] ${r.title}${r.description ? '  · ' + r.description : ''}`); } } }
    if(i.type === 'cta_url') console.log(`  [link button] ${i.action.parameters.display_text} → ${i.action.parameters.url}`);
  } else console.log(JSON.stringify(m));
  console.log('\x1b[32m' + line + '\x1b[0m');
}

globalThis.fetch = async (url, opt = {}) => {
  const u = String(url);
  if(u.startsWith('https://graph.facebook.com/')){ show(JSON.parse(opt.body)); return new Response('{"messages":[{"id":"local"}]}', { status: 200 }); }
  if(u.startsWith('https://api.telegram.org/')){ console.log('\x1b[2m(would send a Telegram alert to the owner)\x1b[0m'); return new Response('{}'); }
  if(u.includes('firestore.googleapis.com') && (opt.method === 'PATCH' || opt.method === 'DELETE' || u.includes(':commit'))) return new Response('{}');   // never write (batchGet reads stay)
  return realFetch(url, opt);
};

const env = { WA_TOKEN: 'local', WA_PHONE_ID: 'local' };   // no AI, no KV → chat memory kept in this process
const me = { phone_number_id: 'local', display_phone_number: process.env.WA_SHOP ? '918296786116' : '15550000000' };
const who = '919000000001';
let n = 0;

async function say(input){
  const t = input.trim(); if(!t) return;
  let msg;
  const k = /^\d{1,2}$/.test(t) ? +t : 0;
  if(k && taps[k - 1]){ const x = taps[k - 1]; console.log(`\x1b[36m(you tapped: ${x.title})\x1b[0m`);
    msg = { type: 'interactive', interactive: { type: x.description !== undefined || !x.id.match(/^(menu|order|loc|staff)$/) ? 'list_reply' : 'button_reply', list_reply: x, button_reply: x } }; }
  else msg = { type: 'text', text: { body: t } };
  taps = [];
  const body = { entry: [{ changes: [{ field: 'messages', value: { metadata: me, contacts: [{ wa_id: who, profile: { name: 'Test Customer' } }],
    messages: [Object.assign({ from: who, id: 'local-' + (++n) + '-' + Date.now(), timestamp: String(Date.now() / 1000 | 0) }, msg)] } }] }] };
  const r = await handle(body, env);
  const e = r[0] && r[0].err; if(e) console.log('\x1b[31mbot error: ' + e + '\x1b[0m');
}

console.log('Hayat WhatsApp bot — local test chat. Type like a customer; a number taps a button. Ctrl+C to quit.');
console.log(process.env.WA_SHOP ? '(pretending the bot runs on the SHOP number: "talk to staff" makes it go quiet)' : '(pretending the bot runs on its own test number)');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '\nyou › ' });
const lines = []; let busy = false;
async function pump(){ if(busy) return; busy = true; while(lines.length){ try{ await say(lines.shift()); }catch(e){ console.log('error', e.message); } } busy = false; if(!closed) rl.prompt(); }
rl.on('line', l => { lines.push(l); pump(); });
let closed = false;
rl.on('close', () => { closed = true; const wait = () => busy ? setTimeout(wait, 100) : process.exit(0); wait(); });
rl.prompt();
