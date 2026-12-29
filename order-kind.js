/* v805 WHAT IS A DELIVERY: one rule for every page (Majid, 26 Dec: "ensure there is a single engine for all those apps"). Before, the same words stood in five files and had to be
   changed five times. The cashier writes dm (or nothing but a time or a phone number) in the note of a bill.
     ORDER  words that say how an order goes out, so the note is not a name        DELIV  the ones that say delivery
     note() no such word, but a time or a mobile number: a delivery typed without dm (KOT 8, 25 Dec)
     staff(note, kind, amount, names)  the note says which of the staff ate: staff food. A note of one letter and an ordering app are no names (v843: five copies of this rule became one)
     is(r)  a bill or its short form {kind, remarks} is a delivery
     fix(recs, K)  the owner's word goes before the note (v855: "delivery guy said it's counter sales but they entered dm"). K {bill key: counter|delivery}, kept in cash_exp/{day}.kinds
   The two servers (cloudflare/phones/push.js, cloudflare/traffic/telegram.js) are sent on their own; a test compares the first with this file. */
(function(root){
  "use strict";
  var ORDER = /^(co+p*|cpo|c0|c|c\/o|c\.o|d\.?m+\w*|hd|h\.d|cnr?t\w*|counter|parcel|take ?away|ta|pack\w*|deliv\w*|home ?del\w*|zomato|swiggy|online|tbl|table)\b/i,
    DELIV = /^(d\.?m+\w*|hd|h\.d|deliv\w*|home ?del\w*|zomato|swiggy)\b/i,
    COUNTER = /(^|[^a-z])(c|co+p*|cpo|c0|c\/o|c\.o|cnr?t\w*|counter|take ?away|parcel|pack\w*|online|tbl|table)(?![a-z])/i,
    TIME = /(?:^|\D)\d{1,2}(?:\s*[.:;]\s*\d{2}(?!\d)|\s*\.?\s*(?:am|pm)\b)/i, PHONE = /(?:^|\D)[6-9]\d{9}(?!\d)/;
  function note(n){ n = String(n || "").trim(); return !!n && !COUNTER.test(n) && (TIME.test(n) || PHONE.test(n.replace(/[\s-](?=\d)/g, ""))); }
  function says(n){ return DELIV.test(String(n || "").trim()) || note(n); }
  function is(r){ if(r && r.kindFix) return r.kindFix === "delivery"; return !!r && (r.kind === "delivery" || (r.kind !== "dine" && says(r.remarks))); }
  function staff(n, kind, v, names){ n = String(n || "").trim(); if(!n || /^(null|.|foo?d ?oo?r.*)$/i.test(n) || ORDER.test(n)) return false; if(names && names.has(n.split(/\s+/)[0].toUpperCase())) return true;
    return /\bstaff\b/i.test(n) || (/^[a-z]{2,14}$/i.test(n) && v <= 300) || (kind === "counter" && !/\d{6,}/.test(n) && /[a-z]/i.test(n) && v <= 600); }
  function fix(recs, K){ Object.keys(recs || {}).forEach(function(k){ var r = recs[k]; if(!r) return; var m = K && K[r.key || k], w = m && (m.m || m); if(!w && !r.kindFix) return; if(r.kindWas === undefined){ r.kindWas = r.kind; r.viaWas = r.viaNote; } if(w && r.kindWas !== "dine" && r.kindWas !== "staff"){ r.kindFix = w; r.kind = w; r.viaNote = false; } else { r.kind = r.kindWas; r.viaNote = r.viaWas; delete r.kindFix; } }); return recs; }
  /* dine = at a table, ctr = counter or parcel, dlv = delivery */
  function type(r){ return r && r.kind === "dine" ? "dine" : is(r) ? "dlv" : "ctr"; }
  /* how a bill is called everywhere: its table or token, and the number on the paper */
  function name(r){ return (r.table ? "Table " + r.table : r.token ? "Token " + r.token : "KOT " + (r.kot || "?")) + (r.billNo ? ", bill " + r.billNo : ""); }
  var api = { name: name, type: type, ORDER: ORDER, DELIV: DELIV, note: note, says: says, is: is, fix: fix, staff: staff };
  if(typeof module !== "undefined" && module.exports) module.exports = api; else root.OrderKind = api;
})(typeof window !== "undefined" ? window : globalThis);
