/* ============================================================
   HAYAT — CART, ORDERS, RIDERS
   ------------------------------------------------------------
   Three consoles share one store:

     customer   #/cart  #/checkout  #/o/<id>
     business   #/admin            (orders + riders)
     rider      #/drive/<id>

   STORAGE
   Right now everything lives in this browser (localStorage) and
   syncs between tabs, so the whole flow can be tried on one
   machine with three tabs open. Nothing leaves the device.

   To go live, replace the STORE object below with Firestore. The
   rest of this file only ever calls STORE.* and never touches
   localStorage directly, so nothing else has to change.
   ============================================================ */
(function(){
"use strict";

/* ---------- the store -------------------------------------
   One shape, two backings.

     no firebase in config.js  -> this browser only (localStorage),
                                  synced between tabs. Good for a demo
                                  on one machine.
     firebase in config.js     -> Firestore. The three screens can then
                                  be three different phones.

   Everything below the store only ever calls STORE.*, so nothing else
   in this file knows or cares which one is running.
   ----------------------------------------------------------- */
/* The fallback way in.

   This is readable by anyone who views the page source, so it is
   a stopgap, not a lock. It exists so the office is never shut
   out - offline, or before the crew list has been set up in the
   console. The real login is crew/<id> in Firestore, where the
   code never reaches the browser at all and the rules do the
   checking. Set that up and this stops mattering. */
function PASSCODE(){
  /* read when needed, not at parse time: C is a function
     expression defined further down, so it does not exist yet
     up here - which is exactly how this broke once already */
  return ((window.CONFIG || {}).adminCode) || "112233";
}
var KEY = "hayat_shop_v1";
var CH  = null;
try{ CH = new BroadcastChannel("hayat_shop"); }catch(e){}

var watchers = [];
function fire(){ watchers.slice().forEach(function(f){ try{ f(); }catch(e){} }); }

/* the working copy every view reads from */
var DB = { orders:{}, riders:{}, customers:{}, verify:{}, pings:{}, menus:{}, crowd:{}, settings:{}, prints:{}, pos:{}, seq:100 };
var LIVE  = false;             /* true only once the SERVER has answered */
var POS_LOADED = false;        /* pos_days has arrived from the server; the drawer saves only after */
var ORDERS_LOADED = false;     /* the first server snapshot of orders; the counter's usual freezes only after */
var FAULT = null;              /* why it is not live, in one word */

/* ----- local backing ----- */
function lsRead(){
  try{ var d = JSON.parse(localStorage.getItem(KEY)) || {};
    return { orders:d.orders||{}, riders:d.riders||{}, customers:d.customers||{},
             verify:d.verify||{}, pings:d.pings||{}, menus:d.menus||{}, crowd:d.crowd||{},
             settings:d.settings||{}, prints:d.prints||{}, pos:d.pos||{}, seq:d.seq||100 }; }
  catch(e){ return { orders:{}, riders:{}, customers:{}, verify:{}, pings:{}, menus:{}, crowd:{}, settings:{}, prints:{}, pos:{}, seq:100 }; }
}
function lsWrite(){
  try{ localStorage.setItem(KEY, JSON.stringify(DB)); }catch(e){}
  try{ if(CH) CH.postMessage("x"); }catch(e){}
  fire();
}
DB = lsRead();

/* ---- the customer book lives on this device ------------------
   Firestore used to stream the whole customers collection to every
   phone that opened the site: a read per customer, per device, per
   visit. Now the book is a file on the office PC (localStorage), the
   lookup while typing is local, and the cloud is asked for ONE
   document only when a full number is in - and what it answers is
   written back into the file, so the file is never older than the
   last number looked up. */
var CUST_KEY = "hayat_custbook";
function custLoad(){
  try{ return JSON.parse(localStorage.getItem(CUST_KEY)) || {}; }catch(e){ return {}; }
}
function custSave(){
  try{ localStorage.setItem(CUST_KEY, JSON.stringify(DB.customers)); }catch(e){}
}
var CUST_PULLED = false;        /* the one-time full pull, when the file is empty */

window.addEventListener("storage", function(e){
  if(e.key === KEY && !LIVE){ DB = lsRead(); fire(); }
  if(e.key === CUST_KEY && LIVE){ DB.customers = custLoad(); fire(); }
});
if(CH) { CH.onmessage = function(){ if(!LIVE) DB = lsRead(); fire(); }; }

/* ----- Firestore backing ----- */
var FB = null;                 /* { db, api } once loaded */
var AU = null;                 /* { auth, api } once loaded */

/* ---------- who is holding this phone ----------------------
   office    signed in with Google, and listed in staff/<uid>
   rider     signed in silently, then proved a 6-digit code
   guest     signed in silently, nothing more

   Riders and customers never see a login screen. The silent
   sign-in exists only so the rules can tell one phone from
   another; without it every phone looks identical to the
   database and no rule can protect anything.
   ----------------------------------------------------------- */
var ME = { uid:null, role:"guest", name:"", crew:"", riderPhone:null, ready:false };
var mewatch = [];
function onMe(f){ mewatch.push(f); if(ME.ready) try{ f(); }catch(e){} }
function meFire(){ mewatch.slice().forEach(function(f){ try{ f(); }catch(e){} }); fire(); }

function digitsOnly(v){ return String(v || "").replace(/[^0-9]/g, ""); }

/* ------------------------------------------------------------
   ONE PERSON, ONE KEY

   The same number gets typed four ways:

     9844326842        as they say it
     09844326842       with the trunk zero
     +91 98443 26842   as the phone book has it
     91 9844326842     as WhatsApp shows it

   digitsOnly gave four different strings, so it gave four
   different customers - four sets of orders, four addresses, and
   a checkout that prefilled nothing because the number "had
   never ordered before".

   The key is the ten digits that actually identify an Indian
   mobile. Country code and trunk zero are spelling, not
   identity, so they come off. Anything that is not a ten-digit
   number is left exactly as typed rather than mangled into one -
   a landline or a foreign number should stay wrong-looking
   rather than silently become somebody else.
   ------------------------------------------------------------ */
function phoneKey(v){
  var d = digitsOnly(v);
  if(d.length === 12 && d.indexOf("91") === 0) d = d.slice(2);   /* +91... */
  else if(d.length === 11 && d.charAt(0) === "0") d = d.slice(1); /* 0...  */
  else if(d.length === 13 && d.indexOf("091") === 0) d = d.slice(3);
  return d;
}

/* For dialling and for wa.me, which want the country code back. */
function phoneWa(v){
  var d = digitsOnly(v);
  if(d.length === 10) return "91" + d;
  if(d.length === 11 && d.charAt(0) === "0") return "91" + d.slice(1);
  return d;
}

/* A name for this browser, so a customer who never signs in
   still has an identity the office can link orders to. Made once
   and kept; it is not a login and proves nothing on its own,
   which is why the office does the approving. */
function deviceId(){
  try{
    var d = localStorage.getItem("hayat_device");
    if(!d){
      d = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      localStorage.setItem("hayat_device", d);
    }
    return d;
  }catch(e){ return null; }
}

/* who this browser is, signed in or not */
function meId(){ return ME.uid || deviceId(); }

/* What this browser has ordered. Kept locally, because somebody
   who never signs in still deserves to find their own order. */
function localOrderIds(){
  try{ return JSON.parse(localStorage.getItem("hayat_mine")) || []; }catch(e){ return []; }
}
function rememberOrderId(id){
  try{
    var all = localOrderIds();
    if(all.indexOf(id) < 0) all.push(id);
    localStorage.setItem("hayat_mine", JSON.stringify(all.slice(-40)));
  }catch(e){}
}

/* six digits, never starting with a zero so it cannot be
   mistyped as five, and never a run the eye will slip on */
function sixDigits(){
  var n = Math.floor(Math.random() * 900000) + 100000;
  return String(n);
}

/* where this site lives, so an invite link works from any host */
function siteRoot(){
  return location.href.split("#")[0].replace(/[^\/]*$/, "");
}
function riderLink(id){ return siteRoot() + "rider.html#join=" + id; }

/* the message the office sends a new rider on WhatsApp */
function riderInvite(r){
  if(!r.code) STORE.newCode(r.id);          /* never send "code: undefined" */
  var t = "*Hayat Fish and Mandi*\n\n" +
          "You are set up as a rider" + (r.name ? ", " + r.name : "") + ".\n\n" +
          "Open this once and add it to your home screen:\n" +
          riderLink(r.id) + "\n\n" +
          "Your code: *" + r.code + "*\n\n" +
          "Type your number and that code the first time. " +
          "After that it just opens.";
  return "https://wa.me/" + phoneWa(r.phone) + "?text=" + encodeURIComponent(t);
}

/* Which of the three is speaking.

   When Firebase is connected this comes from who is signed in,
   so a rider cannot post as the restaurant however they reach
   the page. With no Firebase there is no identity to check at
   all — the whole thing is one device in demo mode — so the
   console you are standing in is the only answer available. */
/* The five people who work here. Anyone else holding the phone
   is a customer, and that is the only other thing to be. */
var CREW_ROLES = ["office", "captain", "waiter", "kitchen", "cleaner"];
function isCrewRole(r){ return CREW_ROLES.indexOf(r) >= 0; }

function myVoice(){
  if(LIVE || ME.uid){
    /* A waiter is not a customer. Before roles existed only the
       office was told apart, so a captain ringing up a sale had
       it filed under their own past orders and was offered the
       cancel button meant for the person who ordered it. */
    if(isCrewRole(ME.role)) return "office";
    if(ME.role === "rider")  return "rider";
    return "customer";
  }
  try{ if(sessionStorage.getItem("hayat_admin") === "1") return "office"; }catch(e){}
  if(riderPhone()) return "rider";
  return "customer";
}

/* The phone this device claimed as a rider lives in one place
   only: riderPhone() / setRiderPhone(), defined with the rider
   console further down. Declaring a second pair here shadowed
   those and quietly broke the rider's identity. One store. */

function orderId(){
  /* short, readable, and unique enough for a restaurant's day */
  var d = new Date();
  return "H" + String(d.getDate()).padStart(2,"0") +
         Math.random().toString(36).slice(2,5).toUpperCase();
}

async function connectFirebase(cfg){
  var appMod  = await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js");
  var fsMod   = await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js"); if(window.DBCount) fsMod = window.DBCount.wrap(fsMod);   /* every read is counted (db-count.js) */
  var auMod   = await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js");
  var app = appMod.initializeApp(cfg);
  var db  = fsMod.getFirestore(app);
  var auth = auMod.getAuth(app);
  FB = { db: db, api: fsMod };
  if(window.HayatCall) window.HayatCall.attach(FB);   /* in-app voice calls (call.js) ride on the same Firestore */
  AU = { auth: auth, api: auMod };

  /* Everyone gets an identity, quietly. A customer never notices;
     the office replaces theirs with Google when they sign in. */
  auMod.onAuthStateChanged(auth, function(user){
    if(!user){
      ME.uid = null; ME.role = "guest"; ME.name = ""; ME.ready = true;
      meFire();
      auMod.signInAnonymously(auth).catch(function(e){
        FAULT = (e && e.code) || "no-anon-signin"; meFire();
      });
      return;
    }
    ME.uid  = user.uid;
    ME.name = user.displayName || "";
    ME.riderPhone = riderPhone() || null;

    if(user.isAnonymous){
      ME.role = ME.riderPhone ? "rider" : "guest";
      /* Crew sign in anonymously and are told apart by the record
         they wrote at staff/<uid>, which the rules let them read
         back and nobody else. Without this read a waiter was a
         waiter until the tab closed and a guest afterwards. */
      if(ME.riderPhone){ ME.ready = true; meFire(); return; }
      fsMod.getDoc(fsMod.doc(db, "staff", user.uid)).then(function(d){
        if(d.exists()){
          var x = d.data();
          if(x.role){ ME.role = x.role; }
          ME.crew = x.crew || "";
          ME.name = x.name || x.crew || ME.name;
          if(ME.role === "office"){ try{ sessionStorage.setItem("hayat_admin","1"); }catch(e){} }
        }
        ME.ready = true; meFire();
      }).catch(function(){ ME.ready = true; meFire(); });
      return;
    }

    /* a real Google account: the office only if the console says so */
    fsMod.getDoc(fsMod.doc(db, "staff", user.uid)).then(function(d){
      var r = d.exists() ? (d.data().role || "") : "";
      ME.role = r || "signed-in";
      ME.crew = (d.exists() && d.data().crew) || "";
      ME.name = (d.exists() && d.data().name) || ME.name;
      ME.ready = true; meFire();
    }).catch(function(){
      ME.role = "signed-in"; ME.ready = true; meFire();
    });
  });

  /* A snapshot straight from the local cache is NOT proof the database
     exists — Firestore answers offline and queues the writes forever.
     Only a snapshot the server actually sent counts as live. */
  /* Orders: only the recent window. Everything older lives in the
     archive files in the repo (archive/YYYY-MM.json), read only when
     the Day ledger asks for such a day. Reads stop growing with age. */
  function watch(name, into){
    fsMod.onSnapshot(fsMod.collection(db, name), function(snap){
      var next = {};
      snap.forEach(function(d){ next[d.id] = Object.assign({ id:d.id }, d.data()); });
      DB[into] = next;
      if(!snap.metadata.fromCache){ LIVE = true; if(into === "pos") POS_LOADED = true; if(into === "orders") ORDERS_LOADED = true; }
      fire();
    }, function(err){ FAULT = err && (err.code || err.message); LIVE = false; fire(); });
  }
  DB.customers = custLoad();       /* the book is local; see custLoad */
  watch("menus",  "menus");        /* everyone: the live menu and its layout */
  /* v688: a GUEST (the public menu site) reads only the menu, their own orders (the ids this browser remembers + any that carry
     their sign-in id), the rider of their own order and their own "past orders" request. Before, every visitor's phone listened to
     the whole orders, riders, verify, pings, crowd and settings collections - other customers' names, phones and addresses, riders'
     codes, ~65 settings documents (some over 1 MB) - costing reads on every visit and slowing the first load on mobile data.
     Staff pages (office / counter / rider, #/admin, #/drive, rider.html) and any staff sign-in switch to the full reads at once. */
  var FULLW = false, GW = { key:"", un:[], o:{} };
  function staffCtx(){
    var h = location.hash || "";
    if(/^#\/(admin|drive)/.test(h) || window.HAYAT_RIDER_APP) return true;
    if(isCrewRole(ME.role) || ME.role === "rider") return true;
    try{ if(sessionStorage.getItem("hayat_admin") === "1") return true; }catch(e){}
    return !!riderPhone();
  }
  function fullWatch(){
    if(FULLW) return; FULLW = true;
    GW.un.forEach(function(u){ try{ u(); }catch(e){} }); GW.un = [];
    watch("orders", "orders");
    watch("riders", "riders");
    watch("verify", "verify");
    watch("pings",  "pings");
    watch("crowd",  "crowd");        /* the busy bars, from the extension */
    watch("settings", "settings");   /* one small doc per thing the office set up: printers, ... */
  }
  function guestSync(){
    if(FULLW) return;
    if(staffCtx()){ fullWatch(); return; }
    var ids = localOrderIds().slice(-29), uid = ME.uid || "", sk = SEEKING ? (phoneKey(SEEKING) || "") : "", rid = {};
    var oh = (/^#\/o\/([^\/?&#]+)/.exec(location.hash || "") || [])[1]; if(oh && ids.indexOf(oh) < 0) ids.push(decodeURIComponent(oh));   /* a tracking link opened on another phone */
    Object.keys(GW.o).forEach(function(k){ var o = GW.o[k]; if(o && o.riderId) rid[o.riderId] = 1; });
    var key = ids.join(",") + "|" + uid + "|" + Object.keys(rid).sort().join(",") + "|" + sk;
    if(key === GW.key) return; GW.key = key;
    GW.un.forEach(function(u){ try{ u(); }catch(e){} }); GW.un = [];
    var parts = {};
    function put(tag, m){
      parts[tag] = m; var all = {}; Object.keys(parts).forEach(function(t){ Object.assign(all, parts[t]); });
      var mine = localOrderIds(); Object.keys(DB.orders).forEach(function(k){ if(!all[k] && mine.indexOf(k) >= 0) all[k] = DB.orders[k]; });   /* an order just placed, before its listener answers */
      GW.o = all; DB.orders = all; fire();
    }
    function q(tag, qq){
      GW.un.push(fsMod.onSnapshot(qq, function(snap){
        var m = {}; snap.forEach(function(d){ m[d.id] = Object.assign({ id:d.id }, d.data()); });
        if(!snap.metadata.fromCache){ LIVE = true; ORDERS_LOADED = true; }
        put(tag, m);
      }, function(err){ FAULT = err && (err.code || err.message); fire(); }));
    }
    if(ids.length) q("ids", fsMod.query(fsMod.collection(db, "orders"), fsMod.where(fsMod.documentId(), "in", ids)));
    if(uid) q("uid", fsMod.query(fsMod.collection(db, "orders"), fsMod.where("custUid", "==", uid)));
    if(!ids.length && !uid) ORDERS_LOADED = true;
    Object.keys(rid).forEach(function(r){
      GW.un.push(fsMod.onSnapshot(fsMod.doc(db, "riders", r), function(d){ if(d.exists()){ DB.riders[r] = Object.assign({ id:r }, d.data()); fire(); } }, function(){}));
    });
    if(sk) GW.un.push(fsMod.onSnapshot(fsMod.doc(db, "verify", sk), function(d){
      if(d.exists()) DB.verify[sk] = Object.assign({ id:sk }, d.data()); else delete DB.verify[sk]; fire();
    }, function(){}));
  }
  watchers.push(guestSync); onMe(guestSync);
  window.addEventListener("hashchange", guestSync);
  guestSync();
  /* print_jobs is watched only once the office opens; see printWatch() */
  window.__printWatch = function(){ watch("print_jobs", "prints"); watch("pos_days", "pos"); };

  /* ask the REST endpoint once, so a missing database is named plainly
     instead of showing up later as writes that quietly disappear */
  fetch("https://firestore.googleapis.com/v1/projects/" + cfg.projectId +
        "/databases/(default)/documents/riders?pageSize=1&key=" + cfg.apiKey)
    .then(function(r){
      if(r.status === 404) FAULT = "no-database";
      else if(r.status === 403) FAULT = "rules-deny";
      else if(r.ok) { FAULT = null; LIVE = true; }
      fire();
    }).catch(function(){});
}

var STORE = {
  live:  function(){ return LIVE; },
  fault: function(){ return FAULT; },

  /* ---- who is holding this phone ---- */
  me:      function(){ return ME; },
  onMe:    onMe,
  isOffice:function(){ return ME.role === "office"; },

  /* the names for the dropdown - codes are never sent here */
  crew: function(){
    if(!FB) return Promise.resolve([]);
    return FB.api.getDoc(FB.api.doc(FB.db, "crew", "_list"))
      .then(function(d){ return (d.exists() && d.data().people) || []; })
      .catch(function(){ return []; });
  },

  /* Signing in to the office: pick a name, type the code.
     The browser never learns the code. It offers one, and the
     rules accept the sign-in only if it matches the one stored
     beside that name. A wrong code is simply a refused write. */
  /* Everyone who signs in is not an "office". A captain and a
     waiter have their own codes and their own role, and the
     rules check the role sent here against the one stored
     beside that name - so sending "office" for a waiter is a
     refused write, not a promotion. */
  signInCrew: function(who, code, roles, name){
    if(!FB || !AU) return Promise.reject(new Error("offline"));
    if(!ME.uid) return Promise.reject(new Error("no-identity"));
    var want = [].concat(roles || "office");
    var uid  = ME.uid;

    /* One attempt per role this door accepts. The rules compare
       the code AND the role against the crew record, so a wrong
       role is a refused write and not a quiet promotion - which
       is why trying them in turn is safe. */
    function attempt(i){
      if(i >= want.length) return Promise.reject(new Error("no-match"));
      var r = String(want[i]);
      return FB.api.setDoc(FB.api.doc(FB.db, "staff", uid), {
        crew: String(who),
        code: String(code).trim(),
        role: r,
        name: String(name || who),
        at: Date.now()
      }).then(function(){
        ME.role = r;
        ME.crew = String(who);
        ME.name = String(name || who);
        if(r === "office"){ try{ sessionStorage.setItem("hayat_admin", "1"); }catch(e){} }
        meFire();
        return r;
      }).catch(function(){ return attempt(i + 1); });
    }
    return attempt(0);
  },

  /* Shift change on a shared tablet. The staff record cannot be
     edited once written - that is what stops a waiter rewriting
     their own role - so the way out is a new anonymous identity,
     which is what signing out gives you. */
  signOutCrew: function(){
    try{ sessionStorage.removeItem("hayat_admin"); }catch(e){}
    ME.role = "guest"; ME.name = ""; ME.crew = "";
    if(AU){
      return AU.api.signOut(AU.auth)
        .then(function(){ location.reload(); })
        .catch(function(){ location.reload(); });
    }
    location.reload();
    return Promise.resolve();
  },

  /* A customer signing in with Google.

     Their orders are already tied to the quiet anonymous identity
     this browser was given. linkWithPopup keeps that same identity
     and simply attaches Google to it, so nothing they have ordered
     is orphaned - the orders do not move, the account grows.

     If that Google account was already linked on another phone,
     Firebase refuses the link. Then we sign in to the older
     account instead, which is the one carrying their history. */
  signInGoogle: function(){
    if(!AU) return Promise.reject(new Error("offline"));
    var api = AU.api, auth = AU.auth;
    var prov = new api.GoogleAuthProvider();
    var user = auth.currentUser;

    var finish = function(res){
      ME.uid  = res.user.uid;
      ME.name = res.user.displayName || "";
      meFire();
      return res.user;
    };

    if(user && user.isAnonymous){
      return api.linkWithPopup(user, prov).then(finish).catch(function(e){
        var code = e && e.code;
        if(code === "auth/credential-already-in-use" ||
           code === "auth/email-already-in-use" ||
           code === "auth/provider-already-linked"){
          return api.signInWithPopup(auth, prov).then(finish);
        }
        throw e;
      });
    }
    return api.signInWithPopup(auth, prov).then(finish);
  },

  /* The orders this person can see.

     Two ways to own an order: signed in, and it carries your id -
     which follows you to any phone; or this browser placed it,
     which it wrote down at the time. The second is what makes
     the app useful to somebody who never signs in at all. */
  myOrders: function(){
    var me = meId();
    var here = localOrderIds();
    return Object.keys(DB.orders).map(function(k){ return DB.orders[k]; })
      .filter(function(o){
        if(me && o.custUid && o.custUid === me) return true;
        return here.indexOf(o.id) >= 0;
      })
      .sort(function(a,b){ return b.at - a.at; });
  },

  signedInName: function(){ return ME.name || ""; },
  isGuest: function(){ return !ME.name; },
  signOut: function(){
    setRiderPhone(null);
    ME.role = "guest"; ME.name = "";
    try{ sessionStorage.removeItem("hayat_admin"); }catch(e){}
    meFire();
    if(!AU) return Promise.resolve();
    return AU.api.signOut(AU.auth);
  },

  /* A rider proves the 6-digit code without ever reading it.
     The write carries the code they typed; the rules compare it
     with the stored one and only then accept the claim. */
  claimRider: function(phone, code){
    var id = phoneKey(phone);
    if(!FB) return Promise.reject(new Error("offline"));
    if(!ME.uid) return Promise.reject(new Error("no-identity"));
    return FB.api.updateDoc(FB.api.doc(FB.db, "riders", id), {
      codeTry: String(code).trim(),
      uid: ME.uid,
      claimedAt: Date.now()
    }).then(function(){
      setRiderPhone(id);
      ME.role = "rider";
      meFire();
      return id;
    });
  },
  onChange: function(f){ watchers.push(f);
    return function(){ watchers = watchers.filter(function(g){ return g!==f; }); }; },

  orders: function(){
    return Object.keys(DB.orders).map(function(k){ return DB.orders[k]; })
      .sort(function(a,b){ return (b.at||0) - (a.at||0); });
  },
  order: function(id){ return DB.orders[id] || null; },

  place: function(o){
    /* The last line of defence. The checkout guards this too, but
       an order with nothing in it must never reach the kitchen
       however it got here - a stale tab, a double tap, a cart
       emptied in another window. */
    /* An empty order is a mistake - unless it is a ticket, which
       is somebody saying "call me, I will tell you what I want".
       Those are meant to arrive empty and be filled in by the
       office. Everything else must carry what it is for. */
    if(!o) return null;
    if(o.kind !== "ticket" && !(o.lines || []).length) return null;
    var id = orderId();
    /* who placed it, so it can be found again on another phone */
    o.custUid = meId();
    if(myVoice() === "customer") rememberOrderId(id);
    o.id = id; o.at = Date.now(); o.status = "placed";
    o.log = [{ s:"placed", at:o.at }];
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "orders", id), o)
        .catch(function(e){ console.warn("place", e); });
      DB.orders[id] = o; fire();                 /* show it at once */
    } else {
      DB.orders[id] = o; lsWrite();
    }
    return id;
  },

  setStatus: function(id, s, extra){
    var o = DB.orders[id];
    if(!o) return null;
    if(!statusMoveOk(o, s, extra)) return null;   /* forward only; a double tap is a no-op (no second KOT) */
    /* An order edited down to nothing cannot be sent out. A ticket
       may be accepted while still empty - that is the office
       picking up the phone - but nothing goes on a bike until
       somebody has written down what it is. */
    if(s === "cancelled") { /* always allowed */ }
    else if(!(o.lines || []).length){
      var justAccepting = (o.kind === "ticket" && s === "accepted");
      if(!justAccepting) return null;
    }
    /* v400: an accepted website / phone order goes on the kitchen screen by itself - one KOT, the shape the counter writes */
    if(s === "accepted" && !(o.kots && o.kots.length) && (o.lines || []).length && o.kind !== "ticket" &&
       o.source !== "counter" && o.source !== "captain" && o.type !== "counter" && STORE.dispatchSettings().kitchen !== false){
      var kNow = Date.now();
      extra = Object.assign({}, extra || {}, { kotN:1, kitchenAt:kNow,
        kots:[{ n:1, kind:"kot", at:kNow, by:"online", lines:o.lines.map(function(l){
          return { k:l.k || "", name:l.name, label:l.label || "", note:l.note || "", q:l.q, station:kotStation(l) }; }) }] });
    }
    o.status = s;
    if(extra) for(var k in extra) o[k] = extra[k];
    (o.log = o.log || []).push({ s:s, at:Date.now() });

    /* The job is over: stop holding on to where the rider was. */
    /* The rider is standing at the door right now and their phone
       knows where that is. This is the only moment in the whole
       flow when the address is a fact rather than a description,
       so it is the only moment worth learning from. */
    if(s === "delivered"){
      var fresh = staleness(o.rAt);
      if(o.rLat && fresh.state === "live"){
        /* The doorstep rides on the order, not straight into the
           book. A rider may write to their own delivery; nobody
           but the office may touch the customer records. The
           office promotes it the next time it looks. */
        o.doorLat = o.rLat; o.doorLng = o.rLng; o.doorAt = Date.now();
        (function(oid, la, ln){ revGeocode(la, ln).then(function(words){
          if(words && DB.orders[oid]) STORE.edit(oid, { doorAddr: words }); }); })(o.id, o.rLat, o.rLng);
      }
      if(ME.role === "office" || !LIVE) learnDoorsteps();
    }

    var done = (s === "delivered" || s === "cancelled");
    if(done){ o.rLat = null; o.rLng = null; o.rAt = null; }

    if(FB){
      var patch = { status:s, log:o.log };
      if(done){ patch.rLat = null; patch.rLng = null; patch.rAt = null; }
      if(extra) for(var j in extra) patch[j] = extra[j];
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id), patch)
        .catch(function(e){ console.warn("setStatus", e); });
      fire();
    } else lsWrite();
    return o;
  },

  /* the office corrected something: lines, discount, address, phone */
  edit: function(id, patch){
    var o = DB.orders[id];
    if(!o) return null;
    for(var k in patch) o[k] = patch[k];
    o.total = money(o).total;
    o.editedAt = Date.now();
    if(FB){
      patch.total = o.total; patch.editedAt = o.editedAt;
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id), patch)
        .catch(function(e){ console.warn("edit", e); });
      fire();
    } else lsWrite();
    return o;
  },

  cancel: function(id, by, why){
    var o = DB.orders[id];
    if(!o) return null;
    if(!statusMoveOk(o, "cancelled")) return null;  /* delivered and cancelled are final */
    o.status = "cancelled";
    o.cancelBy = by; o.cancelWhy = why || "";
    (o.log = o.log || []).push({ s:"cancelled", at:Date.now() });
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id),
        { status:"cancelled", cancelBy:by, cancelWhy:o.cancelWhy, log:o.log })
        .catch(function(e){ console.warn("cancel", e); });
      fire();
    } else lsWrite();
    return o;
  },

  /* a measured road distance, written once */
  setRoad: function(id, km, min){
    var o = DB.orders[id];
    if(!o) return;
    o.roadKm = +km.toFixed(2); o.roadMin = min;
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id), { roadKm:o.roadKm, roadMin:o.roadMin })
        .catch(function(e){ console.warn("setRoad", e); });
      fire();
    } else lsWrite();
  },

  /* the rider's phone, dropped onto the order every few seconds */
  ping: function(id, lat, lng){
    var o = DB.orders[id];
    if(!o) return;
    o.rLat = +lat.toFixed(6); o.rLng = +lng.toFixed(6); o.rAt = Date.now();
    /* v400: one bike, several parcels - every order out on this rider's trip carries the position, so each customer sees the rider */
    var mates = [];
    if(o.riderId) Object.keys(DB.orders).forEach(function(mk){ var x = DB.orders[mk];
      if(x !== o && x.riderId === o.riderId && x.status === "on_way"){ x.rLat = o.rLat; x.rLng = o.rLng; x.rAt = o.rAt; mates.push(x.id); } });
    /* The rider keeps their own last position too. An order's
       position is wiped when it is delivered; the rider is still
       somewhere, and the office wants to see where before the
       next job's first ping. */
    var r = o.riderId ? DB.riders[o.riderId] : null;
    if(r){ r.lat = o.rLat; r.lng = o.rLng; r.at = o.rAt; r.seen = o.rAt; if(r.offAuto){ r.offAuto = false; r.avail = true; } }
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id),
        { rLat:o.rLat, rLng:o.rLng, rAt:o.rAt })
        .catch(function(e){ console.warn("ping", e); });
      mates.forEach(function(mid){ FB.api.updateDoc(FB.api.doc(FB.db, "orders", mid), { rLat:o.rLat, rLng:o.rLng, rAt:o.rAt }).catch(function(){}); });
      if(r) FB.api.updateDoc(FB.api.doc(FB.db, "riders", r.id),
        { lat:r.lat, lng:r.lng, at:r.at, seen:r.at, offAuto:false, avail:r.avail })
        .catch(function(e){ console.warn("ping rider", e); });
      fire();
    } else lsWrite();
  },

  /* ---- the conversation on an order ----------------------
     One thread, three voices. The office, the rider and the
     customer all write into the same list, and all three see
     it. Nothing is deleted: an order's history should read
     the same to everyone later. */
  say: function(id, text){
    var o = DB.orders[id];
    var t = String(text || "").trim().slice(0, 600);
    if(!o || !t) return null;

    var n = { by: myVoice(), at: Date.now(), text: t,
              name: (ME.name || "").slice(0, 40) };

    o.notes = (o.notes || []).concat([n]);
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id),
        { notes: FB.api.arrayUnion(n) })
        .catch(function(e){ console.warn("say", e); });
      fire();
    } else lsWrite();
    return n;
  },

  /* ---- proving a number on a new phone ---------------------
     Somebody on a new device wants their old orders back. A
     phone number alone cannot prove that - anyone can type any
     number - so the shop decides, not the browser.

     The customer asks. The office either recognises them and
     approves, or WhatsApps them a code to read back. Either way
     the office does the approving, and the office is what links
     the orders to the new device afterwards - which is why no
     new read permission is needed anywhere. */
  askToSee: function(phone, uid){
    var id = phoneKey(phone);
    if(!id) return null;
    var row = { id:id, phone:phone, uid: uid || meId(),
                at: Date.now(), ok:false, code:null, codeTry:null };
    DB.verify[id] = row;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "verify", id), row)
        .catch(function(e){ console.warn("askToSee", e); });
      fire();
    } else lsWrite();
    return row;
  },

  waiting: function(){
    return Object.keys(DB.verify).map(function(k){ return DB.verify[k]; })
      .filter(function(v){ return !v.ok; })
      .sort(function(a,b){ return b.at - a.at; });
  },

  verifyRow: function(phone){
    var id = phoneKey(phone);
    return id ? (DB.verify[id] || null) : null;
  },

  /* the office issues a code to read back over WhatsApp */
  issueCode: function(id){
    var v = DB.verify[id];
    if(!v) return null;
    var code = String(Math.floor(Math.random() * 9000) + 1000);
    v.code = code; v.sentAt = Date.now();
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "verify", id),
        { code:code, sentAt:v.sentAt })
        .catch(function(e){ console.warn("issueCode", e); });
      fire();
    } else lsWrite();
    return code;
  },

  /* the customer types it back; they never get to read it */
  tryCode: function(id, code){
    var v = DB.verify[id];
    if(!v) return false;
    if(FB){
      return FB.api.updateDoc(FB.api.doc(FB.db, "verify", id),
        { codeTry: String(code).trim(), triedAt: Date.now() })
        .then(function(){ return true; })
        .catch(function(){ return false; });
    }
    /* offline: compare here, because there are no rules to do it -
       and link the orders, which is the whole point of the code */
    if(String(code).trim() === v.code){ v.codeTry = String(code).trim(); STORE.approveSight(id); return true; }
    return false;
  },

  /* The office says yes, and links every order on that number to
     the device that asked. Done here because the office may write
     orders and a customer may not - so nobody needs a new read
     permission for any of this to work. */
  approveSight: function(id){
    var v = DB.verify[id];
    if(!v || !v.uid) return 0;
    v.ok = true; v.okAt = Date.now();
    var n = 0;
    Object.keys(DB.orders).forEach(function(k){
      var o = DB.orders[k];
      if(phoneKey(o.phone) !== id) return;
      if(o.custUid === v.uid) return;
      o.custUid = v.uid; n++;
      if(FB) FB.api.updateDoc(FB.api.doc(FB.db, "orders", k), { custUid: v.uid })
              .catch(function(e){ console.warn("link", e); });
    });
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "verify", id), { ok:true, okAt:v.okAt })
        .catch(function(e){ console.warn("approveSight", e); });
      fire();
    } else lsWrite();
    return n;
  },

  dropSight: function(id){
    delete DB.verify[id];
    if(FB){
      FB.api.deleteDoc(FB.api.doc(FB.db, "verify", id))
        .catch(function(e){ console.warn("dropSight", e); });
      fire();
    } else lsWrite();
  },

  /* ---- the customer book ----------------------------------
     Every order teaches us something about a customer, and the
     most valuable lesson arrives at the end: the rider is
     standing at their door, and the phone in their pocket knows
     exactly where that is.

     So a delivered order writes the doorstep back. Next time
     the same number rings, the office already knows where to
     send somebody - no pin to drop, no landmark to describe.

     Keyed by phone, digits only, because that is the one thing
     a caller always gives you. */
  customer: function(phone){
    var id = phoneKey(phone);
    return id ? (DB.customers[id] || null) : null;
  },
  customers: function(){
    return Object.keys(DB.customers).map(function(k){ return DB.customers[k]; })
      .sort(function(a,b){ return (b.lastAt || 0) - (a.lastAt || 0); });
  },

  /* the lookup while a number is being typed: local only, never
     the cloud. Any customer whose number contains the digits, the
     ones it starts with first. */
  customerMatch: function(q, max){
    var d = digitsOnly(q);
    if(d.length < 4) return [];
    var all = STORE.customers(), starts = [], within = [];
    for(var i = 0; i < all.length; i++){
      var k = phoneKey(all[i].phone), at = k.indexOf(d);
      if(at === 0) starts.push(all[i]);
      else if(at > 0) within.push(all[i]);
    }
    return starts.concat(within).slice(0, max || 6);
  },

  /* a full number: one document from the cloud, written into the
     local file whatever it says. Resolves with the customer or null. */
  customerFetch: function(phone){
    var id = phoneKey(phone);
    if(!id || id.length < 10) return Promise.resolve(STORE.customer(phone));
    if(!FB) return Promise.resolve(DB.customers[id] || null);
    return FB.api.getDoc(FB.api.doc(FB.db, "customers", id)).then(function(d){
      if(!d.exists()) return DB.customers[id] || null;
      var row = Object.assign({ id:id }, d.data());
      var was = JSON.stringify(DB.customers[id] || null);
      DB.customers[id] = row;
      if(JSON.stringify(row) !== was){ custSave(); fire(); }
      return row;
    }).catch(function(e){ console.warn("customerFetch", e); return DB.customers[id] || null; });
  },

  /* the whole book, once: for the customer page on a PC whose file
     is empty, or when the office presses Refresh */
  customersRefresh: function(){
    if(!FB) return Promise.resolve(STORE.customers().length);
    return FB.api.getDocs(FB.api.collection(FB.db, "customers")).then(function(snap){
      var next = {};
      snap.forEach(function(d){ next[d.id] = Object.assign({ id:d.id }, d.data()); });
      /* what this device learned since is newer than the cloud only
         if the cloud has nothing at all for that number */
      Object.keys(DB.customers).forEach(function(k){ if(!next[k]) next[k] = DB.customers[k]; });
      DB.customers = next; custSave(); fire();
      return Object.keys(next).length;
    });
  },

  /* ---- where they were when they last opened the app -----
     Not the delivery address and never allowed to become it. A
     doorstep is a rider standing at a door; this is a phone
     saying roughly where its owner was, and it is only ever
     read as a hint. It rides in its own collection because a
     customer may not write to the customer book - the office
     promotes it, exactly like the doorstep. */
  pingSeen: function(phone, lat, lng){
    var id = phoneKey(phone);
    if(!id || lat == null || lng == null) return null;
    var row = { id:id, phone:phone, lat:+(+lat).toFixed(5),
                lng:+(+lng).toFixed(5), at:Date.now() };
    DB.pings[id] = row;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "pings", id), row, { merge:true })
        .catch(function(e){ console.warn("pingSeen", e); });
    } else lsWrite();
    return row;
  },

  pings: function(){ return DB.pings; },

  /* ---- how the menu is arranged --------------------------
     The dishes come from menu-data.js (and one day from a CSV).
     WHERE they sit and whether they show is the office's call,
     made from a phone, and kept here as one small document:

       menus/layout = { cats:[id...], hide:{catId:true},
                        items:{catId:[itemId...]}, off:{itemId:true} }

     Nothing about a dish is copied; only its order and its
     switch. A new CSV import keeps whatever arrangement is here
     and appends anything it has not seen. */
  layout: function(){ return (DB.menus && DB.menus.layout) || {}; },

  /* ---- imported menus ------------------------------------
     menus/{id} = { id, name, at, by, cats:[...] } from a CSV;
     menus/active = { id } says which one the shop is serving.
     No pointer, or a pointer to nothing, means the built-in file. */
  /* Firestore refuses an array inside an array, and a dish's sizes
     are exactly that, so the sections travel as one JSON string. */
  menus: function(){
    var m = DB.menus || {};
    return Object.keys(m).filter(function(k){ return k !== "layout" && k !== "active" && m[k] && m[k].json; })
      .map(function(k){ return Object.assign({}, m[k], { cats: menuCats(m[k]) }); })
      .sort(function(a,b){ return (b.at||0) - (a.at||0); });
  },
  activeMenuId: function(){ var a = (DB.menus || {}).active; return (a && a.id) || ""; },
  saveMenu: function(m){
    m = Object.assign({}, m, { at: Date.now(), by: myVoice(), json: JSON.stringify(m.cats || []) });
    delete m.cats;
    DB.menus = DB.menus || {};
    DB.menus[m.id] = m;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "menus", m.id), m)
        .catch(function(e){ console.warn("saveMenu", e); });
      fire();
    } else lsWrite();
    return m;
  },
  setActiveMenu: function(id){
    DB.menus = DB.menus || {};
    var a = { id: id || "", at: Date.now(), by: myVoice() };
    DB.menus.active = a;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "menus", "active"), a)
        .catch(function(e){ console.warn("setActiveMenu", e); });
      fire();
    } else lsWrite();
    return a;
  },
  dropMenu: function(id){
    if(!DB.menus || !DB.menus[id]) return;
    delete DB.menus[id];
    if(STORE.activeMenuId() === id) STORE.setActiveMenu("");
    if(FB){
      FB.api.deleteDoc(FB.api.doc(FB.db, "menus", id)).catch(function(e){ console.warn("dropMenu", e); });
      fire();
    } else lsWrite();
  },

  saveLayout: function(l){
    l = Object.assign({}, l, { at: Date.now(), by: myVoice() });
    DB.menus = DB.menus || {};
    DB.menus.layout = l;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "menus", "layout"), l)
        .catch(function(e){ console.warn("saveLayout", e); });
      fire();
    } else lsWrite();
    return l;
  },

  /* ---- is this really them? ------------------------------
     Two ways a number becomes trusted. Either they typed the
     code we WhatsApped them, which the verify row records, or
     somebody in the office rang them and said so. The office
     one is a judgement, so it is signed and dated. */
  isVerified: function(c){
    if(!c) return false;
    if(c.verified) return true;
    var v = DB.verify[c.id];
    return !!(v && v.ok);
  },

  setVerified: function(phone, yes, how){
    var id = phoneKey(phone);
    var c = DB.customers[id];
    if(!c) return null;
    var patch = {
      verified: !!yes,
      verifiedAt: yes ? Date.now() : null,
      verifiedBy: yes ? (myVoice() + (how ? " \u00b7 " + how : "")) : null
    };
    for(var k in patch) c[k] = patch[k];
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "customers", id), patch)
        .catch(function(e){ console.warn("setVerified", e); });
      custSave(); fire();
    } else lsWrite();
    return c;
  },

  /* what we know, merged with what we just learned */
  rememberCustomer: function(o, extra){
    var id = phoneKey(o && o.phone);
    if(!id) return null;

    var was = DB.customers[id] || { id:id, phone:o.phone, firstAt: o.at || Date.now() };
    /* An empty field on a new order is not news - it is somebody
       who did not retype what they already told us. Only real
       values replace what the book already holds. */
    var now = Object.assign({}, was, {
      id: id,
      phone: (o.phone || was.phone),
      name:  (o.name && o.name.trim()) || was.name || "",
      addr:  (o.addr && o.addr.trim()) || was.addr || "",
      lastAt: Math.max(was.lastAt || 0, o.at || Date.now()),
      orders: (was.orders || 0) + (extra && extra.counted ? 1 : 0)
    }, extra || {});

    /* a position the rider stood at beats a pin dropped from a
       sofa, so it is only overwritten by another delivery */
    if(!extra || !extra.lat){
      if(was.locFrom !== "delivered" && o.lat){
        now.lat = o.lat; now.lng = o.lng; now.locFrom = "pin";
      }
    }

    DB.customers[id] = now;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "customers", id), now, { merge:true })
        .catch(function(e){ console.warn("rememberCustomer", e); });
      custSave(); fire();
    } else lsWrite();
    return now;
  },

  /* ---- the money ------------------------------------------
     Marked by a person, never guessed. UPI cannot tell a web
     page that it was paid, so whoever saw the money says so. */
  setPaid: function(id, paid, mode, amt, t){
    var o = DB.orders[id];
    if(!o) return null;
    var who = myVoice(); t = t || {};
    var patch = {
      paid: !!paid,
      payMode: paid ? (mode || "cash") : null,
      paidAt: paid ? Date.now() : null,
      paidBy: paid ? who : null,
      paidAmt: paid && amt != null && amt !== o.total ? amt : null,  /* only when it differs */
      pays: paid ? (t.pays || null) : null,
      tendered: paid && t.tendered != null ? t.tendered : null,
      change: paid && t.change ? t.change : null,
      payParty: paid ? (t.party || null) : null,
      payRef: paid ? (t.ref || null) : null
    };
    for(var k in patch) o[k] = patch[k];
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "orders", id), patch)
        .catch(function(e){ console.warn("setPaid", e); });
      fire();
    } else lsWrite();
    return patch;
  },

  riders: function(){
    return Object.keys(DB.riders).map(function(k){ return DB.riders[k]; })
      .filter(function(r){ return !r.off; });
  },
  rider: function(id){ return DB.riders[id] || null; },

  /* The document id IS the phone, digits only. That is what lets a
     rider reach their own record without being able to list anyone
     else's — they address it directly, they never search for it. */
  addRider: function(name, phone){
    var id = phoneKey(phone);
    if(!id) return null;
    var r = { id:id, name:name, phone:phone,
              code: sixDigits(), uid:null, claimedAt:null };
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "riders", id), r)
        .catch(function(e){ console.warn("addRider", e); });
      DB.riders[id] = r; fire();
    } else { DB.riders[id] = r; lsWrite(); }
    return id;
  },

  /* A rider saying whether they are working.

     The office should never have to guess. A rider who has gone
     home is not "quiet", they are off, and an order assigned to
     them is an order nobody is carrying. */
  setAvailable: function(id, on, why){
    var r = DB.riders[id];
    if(!r) return null;
    r.avail = !!on;
    r.availAt = Date.now();
    r.offAuto = (!on && why === "auto");
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "riders", id),
        { avail: !!on, availAt: r.availAt, offAuto: r.offAuto })
        .catch(function(e){ console.warn("setAvailable", e); });
      fire();
    } else lsWrite();
    return r.avail;
  },

  /* The rider's phone, saying "still here" once a minute while the
     app is open, job or no job. This is what "available" is judged
     against; a rider the office cannot reach is not available,
     whatever the switch says. A phone the office switched off for
     silence switches itself back on the moment it speaks. */
  beat: function(id){
    var r = DB.riders[id];
    if(!r) return;
    var now = Date.now();
    if(r.seen && now - r.seen < 55000) return;
    r.seen = now;
    var patch = { seen: now };
    if(r.offAuto){ r.avail = true; r.offAuto = false; patch.avail = true; patch.offAuto = false; }
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "riders", id), patch)
        .catch(function(e){ console.warn("beat", e); });
      if(patch.avail) fire();
    } else lsWrite();
  },

  /* Sign a rider's phone out from the office.

     Clearing the claimed device is what actually ends a session:
     their app finds itself unknown and asks for the code again.
     The code survives, so an honest rider gets straight back in
     and a phone left in a drawer does not. */
  signOutRider: function(id, keepCode){
    var r = DB.riders[id];
    if(!r) return null;
    var patch = { uid:null, claimedAt:null, avail:false, kicked: Date.now() };
    if(!keepCode) patch.code = sixDigits();
    for(var k in patch) r[k] = patch[k];
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "riders", id), patch)
        .catch(function(e){ console.warn("signOutRider", e); });
      fire();
    } else lsWrite();
    return patch.code || r.code;
  },

  /* a fresh code, for a rider who lost the message or left */
  newCode: function(id){
    var r = DB.riders[id];
    if(!r) return null;
    var code = sixDigits();
    r.code = code; r.uid = null; r.claimedAt = null;
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "riders", id),
        { code:code, uid:null, claimedAt:null })
        .catch(function(e){ console.warn("newCode", e); });
      fire();
    } else lsWrite();
    return code;
  },

  invite: riderInvite,
  /* A name change is a plain edit. A phone change is a move:
     the phone is the document id, so the record is rewritten
     under the new number and every order pointing at the old
     one is repointed. The code survives, so a rider who has
     already claimed does not have to claim again — but their
     device did claim the OLD record, so they are asked once
     more. That is the honest trade for changing the number. */
  editRider: function(id, patch){
    var r = DB.riders[id];
    if(!r) return id;

    var moved = patch.phone && phoneKey(patch.phone) !== id;
    if(!moved){
      Object.keys(patch).forEach(function(k){ r[k] = patch[k]; });
      if(FB){
        FB.api.updateDoc(FB.api.doc(FB.db, "riders", id), patch)
          .catch(function(e){ console.warn("editRider", e); });
        fire();
      } else lsWrite();
      return id;
    }

    var nid = phoneKey(patch.phone);
    var moving = Object.assign({}, r, patch, { id:nid, uid:null, claimedAt:null });
    DB.riders[nid] = moving;
    delete DB.riders[id];

    var repoint = Object.keys(DB.orders).filter(function(k){
      return DB.orders[k].riderId === id;
    });
    repoint.forEach(function(k){ DB.orders[k].riderId = nid; });

    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "riders", nid), moving)
        .then(function(){ return FB.api.deleteDoc(FB.api.doc(FB.db, "riders", id)); })
        .catch(function(e){ console.warn("editRider move", e); });
      repoint.forEach(function(k){
        FB.api.updateDoc(FB.api.doc(FB.db, "orders", k), { riderId:nid })
          .catch(function(e){ console.warn("repoint", e); });
      });
      fire();
    } else lsWrite();
    return nid;
  },
  /* Riders from before the phone became the document id: a random
     id and no code. Such a rider cannot sign in (the app looks them
     up by phone) and the invite reads "code: undefined". Re-key them
     under the phone and mint a code. Runs once per office session,
     the moment the Riders page is opened. */
  mendRiders: function(){
    var fixed = 0;
    Object.keys(DB.riders).forEach(function(id){
      var r = DB.riders[id];
      if(!r || r.off) return;
      var pk = phoneKey(r.phone);
      if(pk && pk !== id){
        if(DB.riders[pk] && !DB.riders[pk].off){ STORE.dropRider(id); }
        else STORE.editRider(id, { phone: r.phone, code: r.code || sixDigits() });
        r = DB.riders[pk]; fixed++;
      } else if(r && !r.code){ STORE.newCode(r.id); fixed++; }
    });
    return fixed;
  },
  /* ---- delivery autopilot (v400): kitchen screen, ready step, auto-assign, grouping ---- */
  dispatchSettings: function(){ return Object.assign({ kitchen:true, assign:false, group:true, km:1.5, wait:4, max:3 }, DB.settings.dispatch || {}); },
  saveDispatchSettings: function(patch){
    var now = Object.assign({}, DB.settings.dispatch || {}, patch, { id:"dispatch", at: Date.now() });
    DB.settings.dispatch = now;
    if(FB){ FB.api.setDoc(FB.api.doc(FB.db, "settings", "dispatch"), now, { merge:true }).catch(function(e){ console.warn("saveDispatchSettings", e); }); fire(); }
    else lsWrite();
    return now;
  },
  /* a few fields on an order, nothing recomputed (trip tags, ready time) */
  tag: function(id, patch){
    var o = DB.orders[id]; if(!o) return null;
    for(var k in patch) o[k] = patch[k];
    if(FB){ FB.api.updateDoc(FB.api.doc(FB.db, "orders", id), patch).catch(function(e){ console.warn("tag", e); }); fire(); }
    else lsWrite();
    return o;
  },
  /* ---- rider app switches (v296): today strip, earnings per delivery, slide to confirm ---- */
  riderSettings: function(){ return Object.assign({ today:true, earn:0, slide:true }, DB.settings.rider || {}); },
  saveRiderSettings: function(patch){
    var now = Object.assign({}, DB.settings.rider || {}, patch, { id:"rider", at: Date.now() });
    DB.settings.rider = now;
    if(FB){ FB.api.setDoc(FB.api.doc(FB.db, "settings", "rider"), now, { merge:true }).catch(function(e){ console.warn("saveRiderSettings", e); }); fire(); }
    else lsWrite();
    return now;
  },
  /* ---- printing: what the office set up, and the jobs sent ---- */
  printSettings: function(){ return DB.settings.print || {}; },
  savePrintSettings: function(patch){
    var now = Object.assign({}, DB.settings.print || {}, patch, { id:"print", at: Date.now() });
    DB.settings.print = now;
    if(FB){
      FB.api.setDoc(FB.api.doc(FB.db, "settings", "print"), now, { merge:true })
        .catch(function(e){ console.warn("savePrintSettings", e); });
      fire();
    } else lsWrite();
    return now;
  },
  /* a ticket for the shop PC to print; resolves with the job id */
  sendPrint: function(job){
    var row = Object.assign({}, job, { done:false, tries:0, by: myVoice(), sentAt: Date.now() });
    if(FB){
      return FB.api.addDoc(FB.api.collection(FB.db, "print_jobs"), row).then(function(r){ return r.id; });
    }
    var id = "p" + Date.now().toString(36);
    DB.prints[id] = Object.assign({ id:id }, row); lsWrite();
    return Promise.resolve(id);
  },
  printJobs: function(){
    return Object.keys(DB.prints).filter(function(k){ return k.charAt(0) !== "_"; })
      .map(function(k){ return DB.prints[k]; })
      .sort(function(a,b){ return (b.sentAt || 0) - (a.sentAt || 0); });
  },
  printAgent: function(){ return DB.prints._agent || null; },
  dropRider: function(id){
    if(DB.riders[id]) DB.riders[id].off = true;
    if(FB){
      FB.api.updateDoc(FB.api.doc(FB.db, "riders", id), { off:true })
        .catch(function(e){ console.warn("dropRider", e); });
      fire();
    } else lsWrite();
  }
};

/* ---------- the steps an order goes through ---------------- */
var FLOW = ["placed","accepted","assigned","on_way","delivered"];
/* Status only moves forward. delivered/cancelled are final; cancelled is allowed from any open status.
   The same status again is ignored unless it carries a change (a new rider), and so is
   on_way -> assigned unless it hands the job to a different rider ("Give it to someone else"). */
function statusMoveOk(o, s, extra){
  var cur = o.status;
  if(cur === "delivered" || cur === "cancelled") return false;
  if(s === "cancelled") return true;
  var a = FLOW.indexOf(cur), b = FLOW.indexOf(s);
  if(b < 0) return false;
  if(b > a) return true;
  if(s === "assigned" && extra && extra.riderId && extra.riderId !== o.riderId) return a >= b;   /* reassign */
  return false;
}
/* A button is a verb. "Accepted" describes a card; "Accept" is what
   the finger is about to do. */
var DOING = { accepted:"Accept", assigned:"Assign a rider", on_way:"On the way", delivered:"Mark delivered" };
function doWord(st){ return DOING[st] || (STEP[st] && STEP[st].t) || st; }
var STEP = {
  placed:    { t:"Order placed",  s:"We have it. Confirming now." },
  accepted:  { t:"Accepted",      s:"The kitchen has started." },
  assigned:  { t:"Rider assigned",s:"Picking it up from us." },
  on_way:    { t:"On the way",    s:"Almost with you." },
  delivered: { t:"Delivered",     s:"Enjoy it." },
  /* cancelled is not a step along the way: it is where the order stops */
  cancelled: { t:"Cancelled",     s:"This order was cancelled." }
};

/* what an order costs once a discount is applied */
function money(o){
  var sub = (o.lines || []).reduce(function(n,l){ return n + l.q * l.price; }, 0);
  var d = o.discount || null, off = 0;
  if(d && d.value > 0){
    off = (d.type === "pct") ? sub * Math.min(d.value, 100) / 100 : Math.min(d.value, sub);
  }
  off = Math.round(off);
  var charge = Math.max(0, Math.round(+o.charge || 0));          /* delivery / packing */
  return { sub: sub, off: off, charge: charge, total: Math.max(0, sub - off) + charge };
}
function discountLabel(o){
  var d = o.discount;
  if(!d || !d.value) return "";
  return d.type === "pct" ? d.value + "% off" : rupee(d.value) + " off";
}

/* ---------- small helpers --------------------------------- */
var C = function(){ return window.CONFIG || {}; };
function esc(s){ return String(s==null?"":s)
  .replace(/[&<>"]/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]; }); }
function rupee(n){ return "₹" + Number(n||0).toLocaleString("en-IN"); }
function el(id){ return document.getElementById(id); }
function when(ts){ try{ return new Date(ts).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"}); }
                   catch(e){ return ""; } }
function base(){ return location.href.split("#")[0].split("?")[0]; }
function wa(number, text){
  /* wa.me will not accept a bare ten-digit Indian number - it
     needs the country code, which is exactly the part phoneKey
     strips off to decide identity. Same number, two spellings,
     each for its own job. */
  return "https://wa.me/" + phoneWa(number) +
         "?text=" + encodeURIComponent(text);
}

/* ---------- the cart (this browser only) ------------------- */
var CART = [];

/* ------------------------------------------------------------
   CHANGING AN ORDER THAT IS ALREADY IN

   Somebody forgot the bread. Until the kitchen has said yes, that
   is their order to change, and making them cancel and start
   again - or ring - is a small cruelty we do not need. So the
   order's lines come back into the cart, and when they send it
   the same order is updated. Once it is accepted the door shuts
   and the button becomes a phone number.
   ------------------------------------------------------------ */
var AMEND = null;
try{ AMEND = sessionStorage.getItem("hayat_amend") || null; }catch(e){}
function setAmend(id){
  AMEND = id || null;
  try{ if(AMEND) sessionStorage.setItem("hayat_amend", AMEND);
       else sessionStorage.removeItem("hayat_amend"); }catch(e){}
}
/* still allowed? the order must exist, be theirs, and be untouched */
function amendable(){
  if(!AMEND) return null;
  var o = STORE.order(AMEND);
  if(!o || o.status !== "placed"){ setAmend(null); return null; }
  return o;
}
try{ CART = JSON.parse(localStorage.getItem("hayat_cart")) || []; }catch(e){ CART = []; }
function saveCart(){
  try{ localStorage.setItem("hayat_cart", JSON.stringify(CART)); }catch(e){}
  paintFab();
}
function cartCount(){ return CART.reduce(function(n,l){ return n + l.q; }, 0); }
function cartTotal(){ return CART.reduce(function(n,l){ return n + l.q * l.price; }, 0); }
function addLine(id, name, label, price){
  var k = id + "|" + label;
  var hit = CART.filter(function(l){ return l.k===k; })[0];
  if(hit) hit.q++;
  else CART.push({ k:k, id:id, name:name, label:label, price:price, q:1 });
  funCount("add");
  saveCart();
}
function bump(k, d){
  CART = CART.map(function(l){ if(l.k===k) l.q += d; return l; })
             .filter(function(l){ return l.q > 0; });
  saveCart();
}

/* menu-data speaks in keys like QUARTER; lang.js turns them into words */
function label(k){
  try{ if(window.T){ var v = T(String(k)); if(v && v !== String(k)) return v; } }catch(e){}
  var t = String(k).replace(/_/g," ").toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/* every way a dish can be priced, flattened into buyable choices */
function choices(it){
  var out = [];
  if(it.price != null && typeof it.price === "number") out.push({ label:"", price:it.price });
  if(it.opts) it.opts.forEach(function(o){
    if(typeof o[1] === "number") out.push({ label:label(o[0]), price:o[1] });
  });
  if(it.matrix){
    /* One row means the row name carries nothing ("Price"), so the column
       alone is the label. Several rows and both halves matter. */
    var many = it.matrix.rows.length > 1;
    it.matrix.rows.forEach(function(r){
      (r[1]||[]).forEach(function(p,i){
        if(typeof p !== "number") return;
        var col = label(it.matrix.cols[i]);
        out.push({ label: many ? (label(r[0]) + " · " + col) : col, price:p });
      });
    });
  }
  return out;
}

/* ============================================================
   THE DISH FINDER
   ------------------------------------------------------------
   One flat list of everything that can be ordered, built once
   from the menu: every dish crossed with every size it comes
   in. Both the customer and the office search the same list,
   because a dish the office cannot find is a dish that never
   gets added to an order.
   ============================================================ */
var FIND = null;

/* ------------------------------------------------------------
   CALLING SOMEBODY

   tel: is right on a phone and wrong on a desktop, where it
   throws up "choose an app" for software nobody has installed.
   On a desktop the useful thing is the number itself, big
   enough to read out and one click to copy.
   ------------------------------------------------------------ */
function canDial(){
  try{
    if(navigator.maxTouchPoints > 1) return true;
    return window.matchMedia("(hover:none) and (pointer:coarse)").matches;
  }catch(e){ return false; }
}

function prettyPhone(v){
  var d = phoneKey(v);
  if(d.length === 10) return d.slice(0,5) + " " + d.slice(5);
  return v;
}

/* a call control that does the right thing on whatever it is on */
function callBtn(phone, text, cls){
  if(!phone) return "";
  var c = cls || "shopbtn small";
  if(canDial())
    return '<a class="' + c + '" href="tel:' + esc(phone) + '">' + esc(text || "Call") + '</a>';
  return '<button class="' + c + ' shownum" data-num="' + esc(phone) + '">' +
         esc(text || "Call") + '</button>';
}

/* Assigning from inside a map popup.

   Leaflet builds a popup when it is opened, long after the view
   was painted, so nothing wired at paint time can reach it. One
   delegated listener covers every popup there will ever be. */
document.addEventListener("change", function(e){
  var sel = e.target;
  if(!sel || !sel.dataset || !sel.dataset.massign) return;
  if(!sel.value) return;
  var id = sel.dataset.massign;
  var was0 = (STORE.order(id) || {}).riderId;
  var o = STORE.setStatus(id, "assigned", { riderId: sel.value });
  if(o){ tripResequence(sel.value); if(was0 && was0 !== sel.value) tripResequence(was0); }
  var r = STORE.rider(sel.value);
  if(o && r){
    shopToast(r.name + " is on " + id + ".");
    window.open(wa(r.phone, riderMsg(o, r)), "_blank");
  }
  try{ AMAP && AMAP.closePopup(); }catch(err){}
});

/* one delegated handler for every one of them */
document.addEventListener("click", function(e){
  var b = e.target.closest && e.target.closest("[data-num]");
  if(!b) return;
  e.preventDefault();
  var num = b.dataset.num;
  if(b.classList.contains("showing")){
    try{
      navigator.clipboard.writeText(num);
      shopToast("Number copied.");
    }catch(err){ shopToast(prettyPhone(num)); }
    return;
  }
  b.classList.add("showing");
  b.textContent = prettyPhone(num);
  b.title = "Click to copy";
});

/* ------------------------------------------------------------
   UPI

   upi://pay?... is a plain deep link every Indian payment app
   understands. Drawn as a QR the customer scans it from their
   own phone; tapped on a phone it opens their app directly.

   Free, no gateway, no percentage. The one thing it cannot do
   is tell this page the money arrived - so it never claims to.
   ------------------------------------------------------------ */
function upiCfg(){
  var u = (C().upi) || {};
  return (u.id && String(u.id).indexOf("@") > 0) ? u : null;
}

function upiLink(o){
  var u = upiCfg();
  if(!u) return "";
  var m = money(o);
  return "upi://pay" +
    "?pa=" + encodeURIComponent(u.id) +
    "&pn=" + encodeURIComponent(u.name || "Hayat") +
    "&am=" + encodeURIComponent(String(m.total)) +
    "&cu=INR" +
    "&tn=" + encodeURIComponent("Order " + o.id);
}

function payBlock(o, who){
  var u = upiCfg();
  var m = money(o);

  if(o.paid){
    return '<div class="paid on">' +
      '<span class="pdot">\u2713</span>' +
      '<div class="pt"><b>Paid</b><small>' +
        esc(payWord(o)) + (o.change ? ' \u00b7 change ' + rupee(o.change) : '') + ' \u00b7 ' + when(o.paidAt) +
        (o.paidBy ? ' \u00b7 ' + esc((VOICE[o.paidBy]||{}).t || o.paidBy) : '') +
      '</small></div>' +
      (who === "customer" ? '' :
        '<button class="linky" data-paid="' + esc(o.id) + '|0">Not paid</button>') +
    '</div>';
  }

  var qr = "";
  if(u){
    var link = upiLink(o);
    try{
      qr = '<div class="upi">' +
        '<img class="upiqr" alt="Scan to pay ' + esc(rupee(m.total)) + '" src="' +
          esc(window.qrSvg(link, 320)) + '">' +
        '<div class="upit"><b>' + esc(rupee(m.total)) + '</b>' +
          '<small>Scan with Google Pay, PhonePe or Paytm</small>' +
          (canDial() ? '<a class="shopbtn small" href="' + esc(link) + '">Open my UPI app</a>' : '') +
        '</div>' +
      '</div>';
    }catch(e){ qr = ""; }
  }

  return '<div class="paid off">' +
    '<div class="pt"><b>Not paid yet</b><small>' +
      (u ? "Scan the code, or hand over cash." : "Cash on delivery.") + '</small></div>' +
    (who === "customer" ? '' :
      '<div class="prow">' +
        '<button class="shopbtn small" data-settle="' + esc(o.id) + '">Take payment</button>' +
        '<button class="shopbtn small ghost" data-paid="' + esc(o.id) + '|1|cash">Cash, exact</button>' +
        (u ? '<button class="shopbtn small ghost" data-paid="' + esc(o.id) + '|1|upi">UPI</button>' : '') +
      '</div>') +
  '</div>' + qr;
}

/* one handler for every Paid button anywhere */
function wirePaid(main, after){
  main.querySelectorAll("[data-settle]").forEach(function(b){ b.onclick = function(){ settleSheet(b.dataset.settle, after); }; });
  main.querySelectorAll("[data-paid]").forEach(function(b){
    b.onclick = function(){
      var p = b.dataset.paid.split("|");
      STORE.setPaid(p[0], p[1] === "1", p[2]);
      shopToast(p[1] === "1" ? "Marked paid." : "Marked unpaid.");
      if(after) after();
    };
  });
}

/* an old order's lines against today's menu: today's price; dishes or sizes that are gone or hidden are left out */
function repriceLines(lines){
  var by = {}, ok = [], gone = 0;
  liveMenu().forEach(function(c){ (c.items || []).forEach(function(it){ if(onSale(it)) by[it.id] = it; }); });
  (lines || []).forEach(function(l){
    var it = by[l.id]; if(!it){ gone++; return; }
    var ch = choices(it), pick = ch.filter(function(c){ return c.label === (l.label || ""); })[0] || (ch.length === 1 ? ch[0] : null);
    if(!pick && !(it.ask && !ch.length)){ gone++; return; }
    ok.push(Object.assign({}, l, pick ? { label: pick.label, price: pick.price } : {}));
  });
  return { lines: ok, gone: gone };
}

function dishById(id){
  var menu = (window.MENU || []);
  for(var i = 0; i < menu.length; i++){
    var items = menu[i].items || [];
    for(var j = 0; j < items.length; j++){
      if(items[j].id === id) return items[j];
    }
  }
  return null;
}

function findIndex(){
  if(FIND) return FIND;
  FIND = [];
  var menu = (window.MENU || []);
  menu.forEach(function(cat){
    (cat.items || []).forEach(function(it){
      choices(it).forEach(function(c){
        FIND.push({
          id: it.id,
          name: label(it.name),
          sub: it.sub ? label(it.sub) : "",
          cat: label(cat.name),
          catId: cat.id,
          label: c.label,
          price: c.price,
          /* v657: matched like the landing search (exact first, then kuzhimandi, mandhi, porotta...) */
          f: [label(it.name), it.sub ? label(it.sub) : "", label(cat.name), cat.ml || "", c.label, sFishy(it, cat) ? "fish seafood" : ""]
        });
      });
    });
  });
  return FIND;
}

/* Words in any order, each one has to appear somewhere. Typing
   "mandi chicken" finds Chicken Mandi, which is how people
   actually remember a dish. */
function findDishes(q, cap){
  if(!sWords(q).length) return [];
  var idx = findIndex();
  /* a name that has what they typed belongs at the top */
  var hits = sMatch(idx.map(function(r){ return r.f; }), q)
    .sort(function(a,b){ return a.rank - b.rank || idx[a.j].name.localeCompare(idx[b.j].name); })
    .map(function(h){ return idx[h.j]; });
  return hits.slice(0, cap || 24);
}

function findRowHtml(r, action){
  return '<button class="findrow" data-find="' + esc(r.id + "|" + r.label + "|" + r.price) + '">' +
    '<span class="fnd">' +
      '<b>' + esc(r.name) + '</b>' +
      (r.label ? '<span class="fsize">' + esc(r.label) + '</span>' : '') +
      '<small>' + esc(r.cat) + '</small>' +
    '</span>' +
    '<span class="fpr">' + rupee(r.price) + '</span>' +
    '<span class="fadd">' + esc(action || "Add") + '</span>' +
  '</button>';
}

/* ------------------------------------------------------------
   THE SEARCH PALETTE

   A search box at the foot of a long form is a search box you
   scroll past. This opens over the page, in the middle of the
   screen, with the caret already in it - so adding a dish is
   one tap, type, one tap, and it stays open for the next one.

   Escape closes it. So does the backdrop. The arrow keys move
   through the results, because the office runs on a desktop
   with a keyboard and should not have to reach for the mouse.
   ------------------------------------------------------------ */
var PAL = null;

function openFinder(onPick, action){
  closeFinder();

  var wrap = document.createElement("div");
  wrap.className = "palette";
  wrap.innerHTML =
    '<div class="palbox" role="dialog" aria-label="Search the menu">' +
      '<div class="palhead">' +
        '<input class="palin" id="palIn" autocomplete="off" ' +
          'placeholder="Search the menu\u2026 chicken, mandi, juice">' +
        '<button class="palx" id="palX" aria-label="Close">\u00d7</button>' +
      '</div>' +
      '<div class="palout" id="palOut">' +
        '<p class="shopnote fnone">Start typing a dish.</p>' +
      '</div>' +
      '<div class="palfoot"><span>\u2191\u2193 to move \u00b7 Enter to add \u00b7 Esc to close</span></div>' +
    '</div>';
  document.body.appendChild(wrap);
  document.body.classList.add("palopen");
  PAL = wrap;

  var box = wrap.querySelector("#palIn");
  var out = wrap.querySelector("#palOut");
  var at  = 0;

  function rows(){ return [].slice.call(out.querySelectorAll("[data-find]")); }
  function mark(){
    rows().forEach(function(r, i){
      r.classList.toggle("on", i === at);
      if(i === at && r.scrollIntoView) r.scrollIntoView({ block:"nearest" });
    });
  }

  function draw(){
    var q = box.value.trim();
    if(!q){
      out.innerHTML = '<p class="shopnote fnone">Start typing a dish.</p>';
      return;
    }
    var hits = findDishes(q, 40);
    out.innerHTML = hits.length
      ? hits.map(function(r){ return findRowHtml(r, action || "Add"); }).join("")
      : '<p class="shopnote fnone">Nothing matches \u201c' + esc(q) + '\u201d.</p>';
    at = 0; mark();
    rows().forEach(function(r, i){
      r.onmouseenter = function(){ at = i; mark(); };
      r.onclick = function(){ take(r); };
    });
  }

  function take(r){
    var parts = r.dataset.find.split("|");
    var price = +parts[parts.length - 1];
    var lbl   = parts.slice(1, -1).join("|");
    onPick(parts[0], lbl, price, r);
    /* stay open: nobody adds exactly one thing to an order */
    r.classList.add("done");
    var tag = r.querySelector(".fadd");
    if(tag) tag.textContent = "Added \u2713";
    box.focus();
    box.select();
  }

  var job = null;
  box.addEventListener("input", function(){
    clearTimeout(job); job = setTimeout(draw, 100);
  });
  box.addEventListener("keydown", function(e){
    var list = rows();
    if(e.key === "Escape"){ e.preventDefault(); closeFinder(); return; }
    if(e.key === "ArrowDown"){ e.preventDefault(); at = Math.min(at + 1, list.length - 1); mark(); return; }
    if(e.key === "ArrowUp"){ e.preventDefault(); at = Math.max(at - 1, 0); mark(); return; }
    if(e.key === "Enter"){ e.preventDefault(); if(list[at]) take(list[at]); return; }
  });

  wrap.querySelector("#palX").onclick = closeFinder;
  wrap.addEventListener("mousedown", function(e){
    if(e.target === wrap) closeFinder();
  });

  setTimeout(function(){ box.focus(); }, 30);
}

function closeFinder(){
  if(!PAL) return;
  try{ PAL.remove(); }catch(e){}
  PAL = null;
  document.body.classList.remove("palopen");
}

/* Wires a search box to a results panel. onPick gets
   (dishId, sizeLabel, price, row). */

/* A way in for somebody who will not read a menu. It sits
   opposite the cart, disappears the moment there is anything in
   that cart - at which point they clearly are reading the menu -
   and never shows on the office or rider screens. */
function paintCallFab(){
  if(riderApp()) return;
  var f = el("callfab");
  if(!f){
    f = document.createElement("button");
    f.id = "callfab";
    f.innerHTML = '<span class="ci">\u260E</span> Order food';
    f.onclick = function(){ location.hash = "#/quick"; };
    document.body.appendChild(f);
  }
  var h = location.hash || "";
  /* The landing already has this as its one big button; a second
     copy floating over it is exactly the clutter it replaced. It
     shows only once they have gone into the menu. */
  var onLanding = (h === "" || h === "#" || h === "#/") && wantsLanding();
  f.hidden = cartCount() > 0 || onLanding ||
             /^#\/(admin|drive|o|quick|checkout|cart|orders|seen)\b/.test(h);
}

/* ---------- the floating cart button ----------------------- */
/* v282: how long it usually takes, from the shop to this pin (shop.prepMin + ~3 min a km) */
function etaRange(lat, lng){
  var prep = (((window.CONFIG || {}).shop) || {}).prepMin || 25;
  var km = (typeof lat === "number" && typeof lng === "number") ? kmFrom(lat, lng) : 3;
  var lo = Math.round((prep + km * 3) / 5) * 5; if(lo < 25) lo = 25;
  return [lo, lo + 10];
}
function etaLine(lat, lng){ var e = etaRange(lat, lng); return ((typeof L === "string" && L === "ml") ? "\u0D38\u0D3E\u0D27\u0D3E\u0D30\u0D23 " : "Usually ") + e[0] + "\u2013" + e[1] + " min"; }
/* the floating cart button must never sit on the row you just added to */
document.addEventListener("click", function(e){
  var t = e.target && e.target.closest && e.target.closest("button.add,[data-row] button,.mqty button");
  if(!t) return;
  setTimeout(function(){
    var f = el("cartfab"); if(!f || f.hidden) return;
    var row = t.closest(".msize,.mrow,[data-row]") || t, r = row.getBoundingClientRect(), fr = f.getBoundingClientRect();
    if(r.bottom > fr.top - 10) window.scrollBy({ top: r.bottom - fr.top + 18, behavior: "smooth" });
  }, 60);
}, true);

function paintFab(){
  paintCallFab();
  var f = el("cartfab");
  if(!f){
    f = document.createElement("button");
    f.id = "cartfab";
    f.onclick = function(){ location.hash = "#/cart"; };
    document.body.appendChild(f);
  }
  var n = cartCount();
  /* On the cart and the checkout it is not a way forward, it is
     a way back to where they already are - and on the address
     screen it reads as a second button competing with Place. */
  f.hidden = (n === 0) ||
    /^#\/(admin|drive|o|cart|checkout)\b/.test(location.hash||"");
  f.innerHTML = '<span class="b">' + n + '</span><span class="cft"><b>' + rupee(cartTotal()) + '</b><small>' + n + (n === 1 ? ' item' : ' items') + ' \u00b7 pay on delivery</small></span><span class="cfgo">View cart \u203a</span>';
  /* the button floats over the page, so the page has to end above it */
  try{ document.body.classList.toggle("hascart", !f.hidden); }catch(e){}
}

/* ============================================================
   CUSTOMER
   ============================================================ */

/* ------------------------------------------------------------
   YOUR ORDERS

   Someone who closes the tab has lost their order, and the only
   free way to hand it back on a new phone is an account they
   already have. Nearly every Android here has Google on it, so
   that is one tap and no SMS to pay for.

   It is only ever for finding your own orders. No lookup by
   phone number: a stranger who knew a customer's number would
   otherwise be reading their home address.
   ------------------------------------------------------------ */

/* (wireSignIn removed: no page renders #gIn any more) */

/* The customer's side of proving a number on a new phone. */
function seekPrefill(){
  try{ return sessionStorage.getItem("hayat_seek") || meRecord().phone || ""; }catch(e){ return ""; }
}
function viewSeeOld(main){
  var v = SEEKING ? STORE.verifyRow(SEEKING) : null;
  var asked = !!v;
  var sent  = !!(v && v.code);

  main.innerHTML = shell("Your past orders",
    (!asked
      ? '<p class="revsub">On a new phone? Two ways to get your ' +
        'orders back.</p>' +

        /* One way, not two. Google's popup drew as a black box on
           phones, and a code on WhatsApp is something everybody here
           understands. */
        '<input class="fld big" id="soPhone" type="tel" inputmode="tel" ' +
          'autocomplete="tel" placeholder="Phone number" value="' + esc(seekPrefill()) + '">' +
        '<button class="shopbtn' + (STORE.live() ? " ghost" : "") + '" id="soGo">' +
          'Ask the restaurant</button>' +
        '<p class="opt">We will check it is you and confirm.</p>'

      : '<div class="waitbox">' +
          '<b>' + (sent ? "We sent you a code on WhatsApp"
                        : "We are checking with the restaurant") + '</b>' +
          '<small>' + (sent
            ? "Type the four digits below."
            : "Someone will approve it in a moment. If it is busy, give us a ring.") +
          '</small>' +
        '</div>' +
        (sent
          ? '<input class="fld big" id="soCode" inputmode="numeric" ' +
              'autocomplete="one-time-code" maxlength="4" placeholder="4-digit code">' +
            '<button class="shopbtn" id="soCheck">That is the code</button>'
          : '<div class="waiting"><span></span><span></span><span></span></div>') +
        '<button class="shopbtn ghost" id="soStop">Start again</button>') +

    '<button class="shopbtn ghost" data-go="#/">Back</button>');

  var go = el("soGo");
  if(go) go.onclick = function(){
    var ph = el("soPhone").value.trim();
    if(!digitsOnly(ph)){ shopToast("A phone number, please."); return; }
    STORE.askToSee(ph);
    setSeeking(phoneKey(ph));
    shopToast("Asked. We will confirm in a moment.");
    viewSeeOld(main);
  };
  if(el("soPhone")) onEnter(el("soPhone"), function(){ go.onclick(); });

  var ck = el("soCheck");
  if(ck) ck.onclick = function(){
    var code = el("soCode").value.trim();
    if(code.length < 4){ shopToast("Four digits."); return; }
    Promise.resolve(STORE.tryCode(SEEKING, code)).then(function(){
      shopToast("Checking\u2026");
      setTimeout(function(){ viewSeeOld(main); }, 900);
    });
  };
  if(el("soCode")) onEnter(el("soCode"), function(){ ck.onclick(); });

  var st = el("soStop");
  if(st) st.onclick = function(){
    if(SEEKING) STORE.dropSight(SEEKING);
    setSeeking(null);
    viewSeeOld(main);
  };

  /* the moment the office says yes, their orders are theirs */
  if(v && v.ok){
    setSeeking(null);
    shopToast("That is you \u2014 here are your orders.");
    location.hash = "#/orders";
  }
}

/* the number they are trying to get back, kept across a reload -
   the code arrives while they are looking at WhatsApp, and coming
   back to a blank form would look like it had forgotten them */
var SEEKING = null;
try{ SEEKING = sessionStorage.getItem("hayat_seeking") || null; }catch(e){}
function setSeeking(v){
  SEEKING = v || null;
  try{ if(SEEKING) sessionStorage.setItem("hayat_seeking", SEEKING);
       else sessionStorage.removeItem("hayat_seeking"); }catch(e){}
}

function viewMyOrders(main){
  var mine = STORE.myOrders();
  var open = mine.filter(function(o){
    return o.status !== "delivered" && o.status !== "cancelled";
  });
  var past = mine.filter(function(o){
    return o.status === "delivered" || o.status === "cancelled";
  });

  var card = function(o){
    return '<a class="jobcard" href="#/o/' + esc(o.id) + '">' +
      '<div class="brow"><b>' + esc(o.id) + '</b>' +
        '<span class="status s-' + o.status + '">' + esc(STEP[o.status].t) + '</span>' +
        '<span class="btime">' + when(o.at) + '</span></div>' +
      '<div class="baddr">' + (o.lines||[]).map(function(l){
        return l.q + "\u00d7 " + esc(l.name);
      }).join(" \u00b7 ") + '</div>' +
      '<div class="brow"><span class="btot">' + rupee(o.total) + '</span>' +
        noteTag(o) + '</div></a>';
  };

  main.innerHTML = shell("Your orders",
    /* The sign-in strip used to sit here and on the cart, and its
       Google widget rendered as a black box. Google lives on one
       screen now - "ordered before on another phone" - where it
       is the answer to a question rather than an interruption. */
    /* Whether they signed in is beside the point; whether this
       phone has orders is the point. It used to check the first
       and hide the second - every phone-only customer saw an
       empty page over a full history. */
    (!mine.length
      ? '<p class="shopsub">Orders you place on this phone appear here.</p>' +
        '<button class="shopbtn ghost" data-go="#/seen">Ordered before on another phone?</button>'
      : (open.length
          ? '<h3 class="mini">Still going</h3>' + open.map(card).join("")
          : '<p class="shopsub">Nothing on the way right now.</p>') +
        (past.length ? '<h3 class="mini">Before this</h3>' + past.slice(0,20).map(card).join("") : '') +
        '<button class="linky center" data-go="#/seen">Missing an order from another phone?</button>'
    ) +
    '<button class="shopbtn ghost" data-go="#/">Browse the menu</button>');

}

/* Search sits at the top of the cart. Someone who has just
   added one thing usually knows exactly what the second thing
   is - making them walk back through the categories to find it
   is the slowest possible way to take their money. */
function cartFinder(){
  return '<button class="shopbtn ghost findbtn" id="ctFind">' +
    '<span class="fi">\uD83D\uDD0D</span> Search the menu' +
  '</button>';
}

function wireCartFinder(main){
  var b = el("ctFind");
  if(!b) return;
  b.onclick = function(){
    openFinder(function(did, lbl, price){
      var it = dishById(did);
      addLine(did, it ? label(it.name) : did, lbl, price);
      paintFab();
      viewCart(main);       /* the list behind keeps up */
    }, "Add");
  };
}

function viewCart(main){
  funCount("cart");
  if(!CART.length){
    main.innerHTML = shell("Your cart",
      '<p class="shopsub">Nothing in it yet.</p>' +
      cartFinder() +
      '<button class="shopbtn ghost" data-go="#/">Browse the menu</button>');
    wireCartFinder(main);
    return;
  }
  var am = amendable();
  main.innerHTML = shell(am ? "Changing order " + esc(am.id) : "Your cart",
    (am ? '<div class="amendbar"><b>You are changing order ' + esc(am.id) + '</b>' +
          '<small>Add or remove, then send it again. It replaces what we have.</small>' +
          '<button class="linky" id="amendNo">Leave it as it was</button></div>' : '') +
    cartFinder() +
    '<div class="lines cartlines">' + CART.map(function(l){
      var d = dishById(l.id), im = d && d.img;
      return '<div class="line">' +
        (im ? '<img class="lthumb" loading="lazy" alt="" src="' + esc(thumbOf(im)) + '" onerror="this.onerror=null;this.src=\'' + esc(im) + '\'">' : '') +
        '<div class="ln"><b>' + esc(orderName({ id: l.id, name: l.name })) + '</b>' +
          (l.label ? '<small>' + esc(l.label) + '</small>' : '') + '</div>' +
        '<div class="qty">' +
          '<button data-q="' + esc(l.k) + '|-1">−</button>' +
          '<span>' + l.q + '</span>' +
          '<button data-q="' + esc(l.k) + '|1">+</button>' +
        '</div>' +
        '<div class="lp">' + rupee(l.q * l.price) + '</div></div>';
    }).join("") + '</div>' +
    '<div class="billcard"><div class="brw"><span>Items</span><b>' + cartCount() + '</b></div>' +
      '<div class="brw"><span>' + (WAO.mode === "pickup" && !am ? "Pick up" : "Delivery") + '</span><b>' + (WAO.mode === "pickup" && !am ? "About 20\u201325 min" : esc(etaLine())) + '</b></div>' +
      '<div class="total"><span>To pay</span><b>' + rupee(cartTotal()) + '</b></div>' +
      '<small>Cash or UPI when you get it \u00b7 nothing to pay now</small></div>' +
    (am ? '' : waoHtml()) +
    '<button class="shopbtn ghost" data-go="#/">\uFF0B Add more dishes</button>' +
    '<div class="stickgo">' + (am
      ? '<button class="shopbtn" data-go="#/checkout">Update the order</button>'
      : '<a class="shopbtn wabtn" id="waoGo" href="' + esc(waoUrl()) + '" target="_blank" rel="noopener">' + '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-3.3-.8-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.7-.1 1.4z"/></svg>' +
          '<span>Order on WhatsApp \u00b7 ' + rupee(cartTotal()) + '</span></a>') + '</div>' +
    (am ? '' : '<button class="linky waoapp" data-go="#/checkout">or order here and follow the rider live</button>'));

  wireCartFinder(main);
  if(!am) waoWire(main);
  var an = el("amendNo");
  if(an) an.onclick = function(){
    var id = AMEND; setAmend(null);
    CART = []; saveCart(); paintFab();
    location.hash = "#/o/" + id;
  };
}

/* What we already know about the person ordering.

   Two sources, in order of trust. Their own last order, which
   follows them to any phone they sign in on - and which their
   browser is allowed to read, because it is theirs. Then this
   device's memory, for the far commoner case of somebody
   ordering again from the same phone.

   Never the customer book. That is the office's record of
   everyone, and a browser that could read it by typing a number
   would hand a stranger's home address to anybody who guessed
   their phone. The rules forbid it; so does this. */
/* ------------------------------------------------------------
   THE ADDRESS BOOK, ON THEIR OWN PHONE

   Home, work, mother's place. Kept in hayat_me on the device -
   never read from the office's customer book, because a browser
   that could look up addresses by typing a number would hand a
   stranger's home to anybody who guessed one. The office learns
   addresses from the orders themselves.

   Each entry: { label, text, lat, lng, last }. "last" is when it
   was last delivered to, so the default is the one they used
   most recently, which is nearly always right.
   ------------------------------------------------------------ */
function meRecord(){
  var dev = {};
  try{ dev = JSON.parse(localStorage.getItem("hayat_me")) || {}; }catch(e){}
  if(!Array.isArray(dev.addrs)) dev.addrs = [];
  /* an old single-address record becomes the first entry */
  if(!dev.addrs.length && (dev.addr || dev.lat != null)){
    dev.addrs.push({ label:"Home", text:dev.addr || "", lat:dev.lat, lng:dev.lng, last:0 });
  }
  return dev;
}
function saveMe(rec){
  try{ localStorage.setItem("hayat_me", JSON.stringify(rec)); }catch(e){}
}
function addrKey(a){
  return ((a.text || "").trim().toLowerCase()) + "|" +
         (a.lat != null ? (+a.lat).toFixed(4) : "") + "|" +
         (a.lng != null ? (+a.lng).toFixed(4) : "");
}
/* remember an address they just used; same place twice is one entry */
function bookAddrs(rec, a){
  var k = addrKey(a), hit = null;
  rec.addrs.forEach(function(x){ if(addrKey(x) === k) hit = x; });
  if(hit){
    hit.last = Date.now();
    if(a.label) hit.label = a.label;
  } else {
    rec.addrs.unshift({ label: a.label || nextLabel(rec), text: a.text || "",
                        lat: a.lat, lng: a.lng, last: Date.now() });
  }
  rec.addrs.sort(function(x,y){ return (y.last||0) - (x.last||0); });
  rec.addrs = rec.addrs.slice(0, 6);
  return rec;
}
function nextLabel(rec){
  var used = rec.addrs.map(function(a){ return (a.label||"").toLowerCase(); });
  var pool = ["Home","Work","Other"];
  for(var i = 0; i < pool.length; i++) if(used.indexOf(pool[i].toLowerCase()) < 0) return pool[i];
  return "Place " + (rec.addrs.length + 1);
}
function stepDots(n, of){
  var out = '<div class="stepdots">';
  for(var i = 1; i <= of; i++) out += '<i class="' + (i < n ? "done" : i === n ? "now" : "") + '"></i>';
  return out + '</div>';
}

function knownMe(){
  var mine = STORE.myOrders();
  var last = mine[0];
  var dev = {};
  try{ dev = JSON.parse(localStorage.getItem("hayat_me")) || {}; }catch(e){}

  if(!last) return dev;
  return {
    name:  last.name || dev.name || "",
    phone: last.phone || dev.phone || "",
    addr:  last.addr || dev.addr || "",
    lat:   last.lat != null ? last.lat : dev.lat,
    lng:   last.lng != null ? last.lng : dev.lng,
    from:  "last order"
  };
}

/* ------------------------------------------------------------
   ORDER FOOD, WITHOUT READING A MENU

   Plenty of people will not scroll a menu on a phone. They know
   what they want, or they want to be asked. So: a number, a
   place to send it, and the kitchen rings them back.

   The ticket lands on the board empty and says so. The office
   fills it in while they are on the phone, and the customer's
   own page fills in with it, live - so they can see what was
   written down without having to remember the call.
   ------------------------------------------------------------ */
/* ------------------------------------------------------------
   THE FRONT DOOR

   One file, two front doors.

   The tablet on a table is a menu: the intro, the gallery, the
   categories. Browsing is the job there, and a guest waiting for
   their food should be looking at pictures of it.

   A phone arriving from a WhatsApp link is not browsing. It is
   hungry. It wants to know you are open, how long you take, and
   how to order - in that order, without scrolling past eleven
   categories to find out.
   ------------------------------------------------------------ */
function kiosk(){ return !!window.HAYAT_KIOSK; }

function wantsLanding(){
  if(riderApp() || kiosk()) return false;
  /* There used to be a "browsing" flag here that, once set, handed
     #/ back to the tablet's home page - so a phone had two home
     screens, and an empty cart could land you on "Watch the
     intro". On a phone, #/ is this screen. Always. */
  /* a desk is for looking; a phone in a hand is for ordering */
  try{ return window.matchMedia("(max-width: 820px)").matches; }catch(e){ return false; }
}

/* "11:00" is a machine talking. People say eleven, and one in the
   morning, so that is what the landing page says. */
function clockWords(t){
  var p = String(t).split(":");
  var h = +p[0], m = +(p[1] || 0);
  var ampm = h >= 12 ? "pm" : "am";
  var hh = h % 12; if(hh === 0) hh = 12;
  return hh + (m ? ":" + String(m).padStart(2, "0") : "") + " " + ampm;
}

function openNow(){
  var h = C().hours;
  if(!h || !h.open || !h.close) return { open:true, txt:"" };
  var now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
  var toM = function(t){ var p = String(t).split(":"); return (+p[0]) * 60 + (+p[1] || 0); };
  var a = toM(h.open), b = toM(h.close);
  /* A kitchen that closes after midnight has a closing time
     smaller than its opening one, so the window wraps round. */
  var on = (b > a) ? (mins >= a && mins < b) : (mins >= a || mins < b);
  return { open: on,
           txt: on ? ("Open until " + clockWords(h.close))
                   : ("Opens at " + clockWords(h.open)) };
}

/* ------------------------------------------------------------
   THE FRONT DOOR ON A PHONE

   Two buttons of equal weight is a question, and a hungry person
   at ten at night did not come here to answer a question. So
   there is one obvious thing to press - tell us your number, we
   ring you back - and underneath it the categories, in words,
   for anybody who would rather pick for themselves.

   No photographs on this screen. Pictures sell a dish once
   somebody is looking at dishes; on the way in they are weight
   on a phone outside the shop, and they make ten categories
   look like a wall. The thumbnails start where they earn their
   keep, on the dish list.
   ------------------------------------------------------------ */
/* ------------------------------------------------------------
   THE MENU, ON ONE PAGE

   Zomato's lesson, applied: nobody should change page to order
   dinner. The whole menu is one list. Categories are closed by
   default and open where you tap; a dish with one price adds
   from its row; a dish with sizes opens a short list of sizes
   underneath, each with its own Add. Search filters the same
   list live, across every category, so the person who knows
   they want alfaham types three letters and is done.

   Data first, so the CSV import has somewhere to land:
     menu.active === false   the whole menu is hidden
     item.off    === true    the dish is hidden for the day
   Nothing else about the shape changes.
   ------------------------------------------------------------ */
var MQ = "";            /* what they typed in search */
var MOPEN = {};         /* category id -> open */
var MDISH = null;       /* the one dish whose sizes are showing */

/* ============================================================
   MENUS FROM A CSV
   section, section_ml, item, sub, sizes, price, note
   sizes: "Qtr=160|Half=320|Full=600" - label=price, | between.
   ============================================================ */
function csvRows(text){
  var rows = [], row = [], cell = "", q = false;
  text = String(text || "").replace(/^\uFEFF/, "");
  /* Excel in some locales writes semicolons; the first line says which */
  var first = text.split(/\r?\n/)[0] || "";
  var SEP = (first.split(";").length > first.split(",").length) ? ";" : ",";
  for(var i = 0; i < text.length; i++){
    var ch = text[i];
    if(q){
      if(ch === '"'){ if(text[i+1] === '"'){ cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if(ch === '"') q = true;
    else if(ch === SEP){ row.push(cell); cell = ""; }
    else if(ch === "\n" || ch === "\r"){
      if(ch === "\r" && text[i+1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if(cell.length || row.length){ row.push(cell); rows.push(row); }
  return rows.filter(function(r){ return r.some(function(c){ return String(c).trim(); }); });
}
function slugId(t){
  return String(t || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "x";
}
function menuCats(doc){
  if(!doc) return null;
  if(doc.cats) return doc.cats;
  try{ return JSON.parse(doc.json || "[]"); }catch(e){ return []; }
}
var BUILTIN_MENU = null;                 /* menu-data.js, kept whole */
function builtinMenu(){ if(!BUILTIN_MENU) BUILTIN_MENU = (window.MENU || []).slice(); return BUILTIN_MENU; }
function photoFor(name){
  var key = slugId(name), hit = null;
  builtinMenu().forEach(function(c){ (c.items || []).forEach(function(it){
    if(!hit && slugId(it.name) === key) hit = it; }); });
  return hit;
}
/* the tablet's rail wants a little picture per section */
function catIcon(name){
  var n = String(name || "").toLowerCase();
  var twin = builtinMenu().filter(function(c){ return slugId(c.name) === slugId(name); })[0];
  if(twin && twin.ic) return twin.ic;
  var pick = [["mandi","\uD83C\uDF57"],["alfaham","\uD83D\uDD25"],["shawaya","\uD83C\uDF56"],["beef","\uD83E\uDD69"],
    ["broast","\uD83C\uDF57"],["chicken","\uD83C\uDF57"],["starter","\uD83C\uDF62"],["chilli","\uD83C\uDF36"],
    ["curr","\uD83C\uDF5B"],["soup","\uD83C\uDF72"],["bread","\uD83E\uDED3"],["rice","\uD83C\uDF5C"],["noodle","\uD83C\uDF5C"],
    ["shawarma","\uD83C\uDF2F"],["salad","\uD83E\uDD57"],["sea","\uD83D\uDC1F"],["fish","\uD83D\uDC1F"],["meal","\uD83C\uDF5B"],
    ["juice","\uD83E\uDD64"],["mojito","\uD83C\uDF79"],["shake","\uD83E\uDD64"],["dessert","\uD83C\uDF68"],
    ["hot","\u2615"],["tea","\u2615"],["coffee","\u2615"]];
  for(var i = 0; i < pick.length; i++) if(n.indexOf(pick[i][0]) >= 0) return pick[i][1];
  return "\uD83C\uDF7D";
}
function parseMenuCsv(text){
  var rows = csvRows(text);
  if(!rows.length) throw new Error("The file is empty.");
  var head = rows[0].map(function(h){ return String(h).trim().toLowerCase(); });
  var col = function(n){ return head.indexOf(n); };
  if(col("section") < 0 || col("item") < 0) throw new Error("Needs at least the columns: section, item.");
  var cats = [], byId = {}, seen = {};
  rows.slice(1).forEach(function(r){
    var get = function(n){ var i = col(n); return i < 0 ? "" : String(r[i] || "").trim(); };
    var sec = get("section"), name = get("item");
    if(!sec || !name) return;
    var cid = slugId(sec);
    if(!byId[cid]){ byId[cid] = { id: cid, name: sec, ml: get("section_ml"), ic: catIcon(sec), items: [] }; cats.push(byId[cid]); }
    else if(!byId[cid].ml && get("section_ml")) byId[cid].ml = get("section_ml");
    var id = slugId(name); var n = 1; while(seen[id]){ id = slugId(name) + "-" + (++n); } seen[id] = 1;
    var it = { id: id, name: name };
    if(get("sub")) it.sub = get("sub");
    if(get("note")) it.note = get("note");
    var sizes = get("sizes");
    if(sizes){
      it.opts = sizes.split("|").map(function(x){ var kv = x.split("=");
          var lb = String(kv[0] || "").trim().replace(/\bQtr\b/i, "Quarter");
          return [lb, Number(String(kv[1] || "").replace(/[^\d.]/g, ""))]; })
        .filter(function(kv){ return kv[0] && !isNaN(kv[1]); });
    } else if(get("price") && !isNaN(Number(get("price").replace(/[^\d.]/g, "")))){
      it.price = Number(get("price").replace(/[^\d.]/g, ""));
    }
    if(!it.opts && it.price == null) it.ask = true;         /* listed, not buyable */
    var twin = photoFor(name);
    if(twin){ if(twin.img) it.img = twin.img; if(twin.ig) it.ig = twin.ig; if(twin.desc && !it.sub) it.desc = twin.desc; }
    byId[cid].items.push(it);
  });
  if(!cats.length) throw new Error("No rows with a section and an item.");
  return { cats: cats, count: cats.reduce(function(n,c){ return n + c.items.length; }, 0) };
}
/* what the shop serves right now: the active import, or the file.
   window.MENU is what every screen reads, so it is what changes. */
var MENU_APPLIED = "";
function applyMenu(){
  builtinMenu();
  var id = STORE.activeMenuId(), m = id && DB.menus && DB.menus[id];
  var cats = m ? menuCats(m) : null;
  var want = cats && cats.length ? id + ":" + (m.at || 0) : "";
  if(want === MENU_APPLIED) return false;
  MENU_APPLIED = want;
  FIND = null; POS_FAV = null;   /* both hold dishes and prices from the old menu */
  window.MENU = want ? cats.map(function(c){ return Object.assign({}, c, { items: (c.items || []).slice() }); }) : builtinMenu().slice();
  try{ if(window.MENU_CHANGED) window.MENU_CHANGED(); }catch(e){}
  return true;
}

function liveMenu(){
  var L = STORE.layout(), hide = L.hide || {}, order = L.cats || [];
  var cats = (window.MENU || []).filter(function(c){
    return c && c.id && c.active !== false && !hide[c.id] && (c.items || []).some(onSale);
  });
  /* the office's order first; anything it has not placed keeps
     the file's order after them */
  cats.sort(function(a,b){
    var ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    if(ia < 0) ia = 1e6; if(ib < 0) ib = 1e6;
    return ia - ib;
  });
  return cats.map(function(c){
    var want = (L.items || {})[c.id] || [];
    var items = (c.items || []).slice().sort(function(a,b){
      var ia = want.indexOf(a.id), ib = want.indexOf(b.id);
      if(ia < 0) ia = 1e6; if(ib < 0) ib = 1e6;
      return ia - ib;
    });
    return Object.assign({}, c, { items: items });
  });
}
/* "Hide today": layout.off[id] holds the business day it was hidden on; true (older data) still means hidden */
function offToday(off, id){ var v = (off || {})[id]; return v === true || (!!v && v === dayKey(Date.now())); }
function onSale(it){
  if(!it || it.off === true) return false;
  if(offToday(STORE.layout().off, it.id)) return false;
  return choices(it).length > 0 || !!it.ask;
}
function fromPrice(it){
  var ch = choices(it);
  if(!ch.length) return "";
  if(ch.length === 1) return rupee(ch[0].price);
  return "from " + rupee(Math.min.apply(null, ch.map(function(c){ return c.price; })));
}
/* v657: forgiving search. People here type kuzhimandi, mandhi, manthi,
   biriyani, porotta, alfahm, chiken, choorum meenum, meen - or Malayalam.
   Both sides are folded the same way (h dropped, y=i, d=t, o/u=a, c=k,
   doubled letters once) and every word must appear somewhere. */
function mlOn(){ try{ return localStorage.getItem("hayatLang") === "ml"; }catch(e){ return false; } }
var SYN = [
  [/\u0d15\u0d41\u0d34\u0d3f\s*/g, ""],
  [/kuzh?i\s*(?=man)/g, ""],
  [/cho+ru?m?\s*mee?n(um)?|cho+ru\b/g, "meals"],
  [/\bmee?n\b|sea ?food|\u0d2e\u0d40\u0d7b/g, "fish"],
  [/b[ao]rot+a|parat+ha|por+ot+a|porata/g, "parotta"],
  [/kub+o+s|khubus|khuboos/g, "kuboos"]
];
function sNorm(s){
  s = String(s || "").toLowerCase().replace(/[^a-z0-9\u0d00-\u0d7f]+/g, "");
  return s.replace(/h/g, "").replace(/y/g, "i").replace(/d/g, "t").replace(/[ou]/g, "a").replace(/w/g, "v")
          .replace(/c(?!k)/g, "k").replace(/ck/g, "k").replace(/(.)\1+/g, "$1");
}
/* exact first ("mango" = Mango Juice, not Mangalapuram); the folded
   spelling only when nothing matches exactly ("mandhi", "porotta") */
function sRaw(s){ return String(s || "").toLowerCase().replace(/[^a-z0-9\u0d00-\u0d7f]+/g, ""); }
function sPrep(q){
  var s = String(q || "").toLowerCase();
  SYN.forEach(function(r){ s = s.replace(r[0], r[1]); });
  return s.split(/\s+/).filter(Boolean);
}
function sWords(q){ return sPrep(q).map(sNorm).filter(Boolean); }
function sFishy(it, c){ return (c && c.id === "from-the-sea") || /prawn|squid|pomfret|mackerel|sole|bass|seer|fish/i.test((it && it.name) || ""); }
function sMatch(fields, q){
  var tries = [[sPrep(q).map(sRaw).filter(Boolean), sRaw], [sWords(q), sNorm]];
  for(var i = 0; i < tries.length; i++){
    var W = tries[i][0], f = tries[i][1];
    if(!W.length) continue;
    var rows = fields.map(function(x){ return x.map(f); }), out = [];
    rows.forEach(function(r, j){
      var has = function(n){ var t = r.slice(0, n).join("|"); return W.every(function(w){ return t.indexOf(w) >= 0; }); };
      if(has(r.length)) out.push({ j:j, rank: has(1) ? 0 : has(2) ? 1 : has(4) ? 2 : 3 });
    });
    if(out.length) return out;
  }
  return [];
}
function searchDishes(q){
  if(!sWords(q).length) return null;
  /* Name first, then subtitle, then section, then the story. */
  var list = [];
  liveMenu().forEach(function(c){
    (c.items || []).forEach(function(it){ if(onSale(it)) list.push({ it:it, c:c }); });
  });
  var hits = sMatch(list.map(function(x){
    return [x.it.name, x.it.sub, x.c.name, x.c.ml || CAT_ML[x.c.id] || "", x.it.desc, sFishy(x.it, x.c) ? "fish seafood" : ""];
  }), q);
  hits.sort(function(a,b){ return a.rank - b.rank || a.j - b.j; });
  return hits.map(function(h){ return { it: list[h.j].it, c: list[h.j].c, rank: h.rank }; });
}
/* which section a dish sits in (for the WhatsApp order: "Mango" + "Shake") */
function catOfId(id){
  var M = liveMenu();
  for(var i = 0; i < M.length; i++){ if((M[i].items || []).some(function(x){ return x.id === id; })) return M[i]; }
  return null;
}
function orderName(l){
  var c = catOfId(l.id), n = l.name || "", lb = l.label || "", low = n.toLowerCase();
  if(c){
    var cn = String(c.name || "");
    if(/^(mojito|shake)$/i.test(cn) && low.indexOf(cn.toLowerCase()) < 0) n += " " + cn;
    if(/fried rice|noodle/i.test(cn) && lb && low.indexOf(lb.toLowerCase()) < 0) return n + " " + lb;
  }
  return n + (lb ? " (" + lb + ")" : "");
}

function dishRow(it, c){
  var ch = choices(it);
  var open = MDISH === it.id;
  var inCart = CART.filter(function(l){ return l.id === it.id; })
                   .reduce(function(n,l){ return n + l.q; }, 0);
  var one = ch.length === 1;
  return '<div class="mrow' + (open ? " open" : "") + '" data-dish="' + esc(it.id) + '">' +
    '<div class="mrowhead">' +
      (it.img ? '<img class="mthumb" loading="lazy" src="' + esc(String(it.img).replace("photos/","photos/th/")) +
                '" alt="" onerror="this.onerror=null;this.src=\'' + esc(it.img) + '\'">' : '') +
      '<div class="mtext">' +
        '<b>' + esc(it.name) + '</b>' +
        (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') +
        '<span class="mprice">' + esc(ch.length ? fromPrice(it) : (it.note || "Ask")) + '</span>' +
      '</div>' +
      (!ch.length
        ? '<a class="mask maskwa" href="' + esc(wa(C().whatsapp || "918296786116", "Hi Hayat, what is today\u2019s price for " + it.name + "?")) + '" target="_blank" rel="noopener">Ask price</a>'
        : one
        ? '<span class="rowadd" data-row="' + esc(it.id) + '|' + esc(ch[0].label) + '">' +
            addControl(it.id, ch[0].label, ch[0].price) + '</span>'
        : '<button class="mpick" data-sizes="' + esc(it.id) + '">' +
            (inCart ? '<b class="mqty">' + inCart + '</b>' : '') +
            (open ? "Close" : "Choose") + '</button>') +
    '</div>' +
    (open && !one
      ? '<div class="msizes">' + ch.map(function(x){
          return '<div class="msize" data-row="' + esc(it.id) + '|' + esc(x.label) + '">' +
            '<span class="msl">' + esc(x.label || it.name) + '</span>' +
            '<span class="msp">' + rupee(x.price) + '</span>' +
            addControl(it.id, x.label, x.price) +
          '</div>';
        }).join("") + '</div>'
      : '') +
  '</div>';
}

/* The printed card sets every section name with its Malayalam
   beside it. Same here. A category without one simply has none. */
var CAT_ML = { mandi:"\u0d2e\u0d28\u0d4d\u0d24\u0d3f", alfaham:"\u0d05\u0d7d\u0d2b\u0d39\u0d02",
  shawaya:"\u0d37\u0d35\u0d3e\u0d2f", exotic:"\u0d2b\u0d4d\u0d30\u0d48\u0d21\u0d4d \u0d1a\u0d3f\u0d15\u0d4d\u0d15\u0d7b",
  biryani:"\u0d2c\u0d3f\u0d30\u0d3f\u0d2f\u0d3e\u0d23\u0d3f", seafood:"\u0d15\u0d1f\u0d7d \u0d35\u0d3f\u0d2d\u0d35\u0d19\u0d4d\u0d19\u0d7e",
  gravies:"\u0d15\u0d31\u0d3f\u0d15\u0d7e", breads:"\u0d2c\u0d4d\u0d30\u0d46\u0d21\u0d4d\u0d38\u0d4d", shawarma:"\u0d37\u0d35\u0d7c\u0d2e",
  sides:"\u0d38\u0d48\u0d21\u0d4d\u0d38\u0d4d", drinks:"\u0d1c\u0d4d\u0d2f\u0d42\u0d38\u0d4d", desserts:"\u0d21\u0d38\u0d47\u0d7c\u0d1f\u0d4d\u0d38\u0d4d" };

function catBlock(c){
  var open = !!MOPEN[c.id];
  var items = (c.items || []).filter(onSale);
  var ml = c.ml || CAT_ML[c.id];
  return '<section class="mcat' + (open ? " open" : "") + '">' +
    '<button class="mcathead" data-cat="' + esc(c.id) + '">' +
      (catImg(c) ? '<img class="mcover" loading="lazy" alt="" src="' + esc(thumbOf(catImg(c))) + '" onerror="this.onerror=null;this.src=\'' + esc(catImg(c)) + '\'">' : '') +
      '<span class="mcatname">' + esc(c.name) +
        (ml ? ' <span class="mml">' + ml + '</span>' : '') + '</span>' +
      '<span class="mrule"></span>' +
      '<span class="mcatn">' + items.length + '</span>' +
      '<span class="mcatchev">' + (open ? "⌄" : "›") + '</span>' +
    '</button>' +
    (open ? '<div class="mitems">' + items.map(function(it){ return dishRow(it, c); }).join("") + '</div>' : '') +
  '</section>';
}

/* v296 photo helpers: a section's picture = its first dish with a photo; the hero = the office's pick, else the first signature dish */
function thumbOf(img){ return String(img || "").replace("photos/", "photos/th/"); }
/* v650: which wall cartoon stands for a menu section (assets/art/*.webp, cut from the round 11 wall prints) */
function catArt(name){
  var n = String(name || "").toLowerCase();
  var R = [[/mandi rice|mandhi rice/, "friedrice"], [/chilli|manchurian/, "manchurian"], [/noodle|fried rice/, "noodles"], [/biryani|biriyani/, "friedrice"],
    [/kondattam|alfaham|alfahm/, "alfaham"], [/mandi|mandhi/, "mandi"], [/broast|fried chicken/, "broast"], [/starter|lollipop/, "lollipop"],
    [/shawarma/, "shawarma"], [/mangalapuram|fish fry/, "fishfry"], [/sea|fish|chorum|choorum/, "fish"], [/meal/, "meals"],
    [/curr/, "curry"], [/mojito/, "mojito"], [/shake|falooda/, "shake"], [/juice/, "juice"], [/dessert|ice ?cream/, "icecream"]];
  for(var i = 0; i < R.length; i++) if(R[i][0].test(n)) return R[i][1];
  return "";
}
function catImg(c){ var it = (c.items || []).filter(function(x){ return x.img && onSale(x); })[0]; return it ? it.img : ""; }
function heroImg(cats){ var h = C().heroImg; if(h) return h; for(var i = 0; i < (cats || []).length; i++){ var im = catImg(cats[i]); if(im) return im; } return "assets/og.png"; }

/* v653: the front door in the wall-art style (round 11 Mandi Caravan print):
   Kuzhimandi first, one tap to the mandi section, the caravan scene, the
   orange wave. wide=true is the laptop menu (index.html), which moves with
   data-go links; the phone landing moves with data-catgo. */
function kmHead(cats, wide, extra){
  var m = (cats || []).filter(function(c){ return catArt(c.name) === "mandi"; })[0];
  var go = m ? (wide ? 'data-go="#/c/' + esc(m.id) + '"' : 'data-catgo="' + esc(m.id) + '"') : 'data-go="#/"';
  var f = (cats || []).filter(function(c){ return catArt(c.name) === "fish"; })[0];
  var fgo = f ? (wide ? 'data-go="#/c/' + esc(f.id) + '"' : 'data-catgo="' + esc(f.id) + '"') : 'data-go="#/"';
  return '<div class="whead' + (wide ? " wide" : "") + '">' +
    '<div class="wtop"><img class="whayat" src="assets/art/hayat.webp" alt="Hayat" width="99" height="48">' +
      '<span class="wsub">Fish &amp; Mandi<br>Makkaraparamba \u00b7 NH 966</span>' + (extra && extra.top || "") +
      (wide ? '' : '<button class="wfind" data-wfind aria-label="Search dishes"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M15.5 15.5 21 21" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>') + '</div>' +
    '<div class="wbody"><div class="wtxt">' +
      '<span class="wkick">Mandi specialists</span>' +
      '<h1 class="wh1"><span class="wsr">Hayat Fish and Mandi \u2014 </span>Kuzhimandi</h1>' +
      '<p class="wml" lang="ml">\u0D15\u0D41\u0D34\u0D3F\u0D2E\u0D28\u0D4D\u0D24\u0D3F</p>' +
      '<p class="wdish">Chicken \u00b7 Alfaham \u00b7 King fish mandi</p>' +
      '<button class="wgo" ' + go + '>See the Kuzhimandi menu \u203A</button>' +
      (extra && extra.chips || "") + '</div>' +
      '<img class="wart" src="assets/art/caravan.webp" alt="" width="1200" height="394" fetchpriority="high"></div>' +
    '<div class="wband" lang="ml">\u0D15\u0D41\u0D34\u0D3F\u0D2E\u0D28\u0D4D\u0D24\u0D3F \u00b7 \u0D28\u0D46\u0D2F\u0D4D\u0D2E\u0D40\u0D7B \u0D2E\u0D28\u0D4D\u0D24\u0D3F \u00b7 \u0D05\u0D7D\u0D2B\u0D39\u0D02</div>' +
    /* v656: fish marketed equally (Majid, 22 Dec) - same size, from the planned
       "Fresh from the boat" wall poster (round 11, 03_C2-A). */
    '<div class="wbody wfish"><div class="wtxt">' +
      '<span class="wkick">Fresh from the boat</span>' +
      '<h2 class="wh1">Fresh Fish</h2>' +
      '<p class="wml" lang="ml">\u0D07\u0D28\u0D4D\u0D28\u0D24\u0D4D\u0D24\u0D46 \u0D2E\u0D40\u0D7B</p>' +
      '<p class="wdish">Mangalapuram fish fry \u00b7 King fish \u00b7 Prawns</p>' +
      '<button class="wgo" ' + fgo + '>See the fish menu \u203A</button></div>' +
      '<img class="wart" src="assets/art/boat.webp" alt="" width="1200" height="304" loading="lazy"></div>' +
    '<div class="wband">Fish fry \u00b7 Prawns \u00b7 Squid \u00b7 King fish mandi</div>' +
  '</div>';
}

/* v653: checkout on WhatsApp. The cart writes the order as a message to the
   shop number and opens WhatsApp; the customer only presses Send. No form,
   no sign-in. Delivery or pick-up and an optional location / note ride in the
   message. The old in-app checkout stays one small link below.
   WAO is kept on this phone (hayat_wao). Each tap is counted (no personal
   data) in golinks/{YYYY-MM} d.{day}.cart_waorder, like go.html. */
var WAO = (function(){ try{ return JSON.parse(localStorage.getItem("hayat_wao")) || {}; }catch(e){ return {}; } })();
function waoSave(){ try{ localStorage.setItem("hayat_wao", JSON.stringify({ mode: WAO.mode, note: WAO.note, sent: WAO.sent })); }catch(e){} }
function waoText(){
  var lines = CART.map(function(l){
    return l.q + " \u00d7 " + orderName(l) + " \u2013 \u20b9" + (l.q * l.price);
  });
  var t = "Hi Hayat, I'd like to order:\n\n" + lines.join("\n") + "\n\nTotal: \u20b9" + cartTotal();
  if(WAO.mode === "pickup") t += "\n\uD83D\uDECD I'll pick it up";
  else {
    t += "\n\uD83D\uDEF5 Delivery";
    t += WAO.loc ? "\n\uD83D\uDCCD My location: https://maps.google.com/?q=" + WAO.loc : "\n\uD83D\uDCCD I'll send my location here";
  }
  if(WAO.note && WAO.note.trim()) t += "\nNote: " + WAO.note.trim().slice(0, 300);
  return t;
}
function waoUrl(){ return wa(C().whatsapp || "918296786116", waoText()); }
/* v693 menu-site funnel (roadmap #11): visit -> a section opened -> something added -> cart opened -> "Order on WhatsApp" (cart_waorder).
   Counts only, once per browser tab per step, in golinks/{YYYY-MM} d.{day}.fun_<step> like the WhatsApp tap. Staff screens never count. */
function funCount(step){
  try{
    if(/^#\/(admin|drive)/.test(location.hash || "") || window.HAYAT_RIDER_APP) return;
    var k = "hayat_fun_" + step; if(sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1");
    var cf = C().firebase || {}; if(!cf.projectId || !cf.apiKey) return;
    var t = new Date(Date.now() + 0.5 * 3600e3), day = t.toISOString().slice(0, 10), mo = day.slice(0, 7);
    var P = "projects/" + cf.projectId + "/databases/(default)/documents";
    /* v697: a visit also says new or back (first visit on this phone / browser) and where it came from */
    var keys = ["fun_" + step];
    if(step === "visit"){ var seen = false; try{ seen = !!localStorage.getItem("hayat_seen"); localStorage.setItem("hayat_seen", day); }catch(e){} keys.push(seen ? "fun_back" : "fun_new"); keys.push("fun_src_" + funSrc()); }
    var body = { writes: [{ transform: { document: P + "/golinks/" + mo,
      fieldTransforms: keys.map(function(k){ return { fieldPath: "d.`" + day + "`." + k, increment: { integerValue: "1" } }; }) } }] };
    fetch("https://firestore.googleapis.com/v1/" + P + ":commit?key=" + cf.apiKey,
      { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(function(){});
  }catch(e){}
}
/* v697: where a visit came from: ?from= / utm_source first (QR cards, our own links), else the page that sent it */
function funSrc(){
  try{
    var q = new URLSearchParams(location.search), f = String(q.get("from") || q.get("utm_source") || "").toLowerCase(), r = String(document.referrer || "").toLowerCase();
    if(/table|qr/.test(f)) return "qr";
    if(/insta|^ig/.test(f) || /instagram\./.test(r)) return "insta";
    if(/^fb|facebook/.test(f) || /facebook\.|fb\.com|fb\.me/.test(r)) return "fb";
    if(/^wa|whatsapp/.test(f) || /whatsapp|wa\.me|l\.wl\.co/.test(r)) return "wa";
    if(/google/.test(f) || /google\./.test(r)) return "google";
    if(/bing\.|duckduckgo|yahoo/.test(r)) return "search";
    if(f) return "link";
    if(r && r.indexOf(location.host) < 0) return "other";
    return "direct";
  }catch(e){ return "direct"; }
}
/* v697: what a visitor taps besides ordering: WhatsApp chat, call, directions, Instagram, review (once per visit each) */
document.addEventListener("click", function(e){
  var a = e.target && e.target.closest && e.target.closest("a[href]"); if(!a || a.id === "waoGo") return;
  var h = a.getAttribute("href") || "", k = "";
  if(/^tel:/.test(h)) k = "call";
  else if(/wa\.me|whatsapp/.test(h)) k = "wa";
  else if(/maps\.google|google\.[a-z.]+\/maps|maps\/search|goo\.gl\/maps|maps\.app/.test(h)) k = "map";
  else if(/instagram\.com/.test(h)) k = "insta";
  else if(/writereview|review\.html|tripadvisor|to=review|to=ta/.test(h)) k = "review";
  if(k) funCount("tap_" + k);
}, true);
/* the laptop menu opens sections by address (#/c/<id>) and has its own home: count those too */
window.addEventListener("hashchange", function(){ if(/^#\/c\//.test(location.hash || "")) funCount("section"); });
window.addEventListener("load", function(){ var h = location.hash || ""; if(!h || h === "#/" || /^#\/c\//.test(h)) funCount("visit"); });
function waoCount(){
  try{
    var cf = C().firebase || {}; if(!cf.projectId || !cf.apiKey) return;
    var t = new Date(Date.now() + 0.5 * 3600e3), day = t.toISOString().slice(0, 10), mo = day.slice(0, 7);
    var P = "projects/" + cf.projectId + "/databases/(default)/documents";
    var body = { writes: [{ transform: { document: P + "/golinks/" + mo,
      fieldTransforms: [{ fieldPath: "d.`" + day + "`.cart_waorder", increment: { integerValue: "1" } }] } }] };
    fetch("https://firestore.googleapis.com/v1/" + P + ":commit?key=" + cf.apiKey,
      { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(function(){});
  }catch(e){}
}
function waoHtml(){
  var pick = WAO.mode === "pickup";
  return '<div class="waobox">' +
    '<div class="waoh">How do you want it?</div>' +
    '<div class="waomode"><button class="' + (pick ? "" : "on") + '" data-wao="delivery">\uD83D\uDEF5 Delivery</button>' +
      '<button class="' + (pick ? "on" : "") + '" data-wao="pickup">\uD83D\uDECD Pick up</button></div>' +
    (pick ? '<p class="waonote">Ready in about 20\u201325 min at Hayat, NH 966, Makkaraparamba.</p>'
      : '<button class="waoloc' + (WAO.loc ? " ok" : "") + '" id="waoLoc">' +
          (WAO.loc ? "\u2713 Location added \u00b7 change" : "\uD83D\uDCCD Add my location (optional)") + '</button>') +
    '<input class="waotxt" id="waoNote" maxlength="300" placeholder="Note for the kitchen (optional) \u2013 e.g. less spicy" value="' + esc(WAO.note || "") + '">' +
    (WAO.sent && Date.now() - WAO.sent < 6 * 3600e3
      ? '<div class="waosent">\u2713 WhatsApp opened \u2013 press <b>Send</b> there. We reply to confirm. ' +
          '<button class="linky" id="waoClear">Clear the cart</button></div>' : '') +
  '</div>';
}
function waoWire(main){
  main.querySelectorAll("[data-wao]").forEach(function(b){ b.onclick = function(){ WAO.mode = b.dataset.wao; waoSave(); viewCart(main); }; });
  var n = el("waoNote"), go = el("waoGo");
  if(n) n.oninput = function(){ WAO.note = n.value; waoSave(); if(go) go.href = waoUrl(); };
  var lb = el("waoLoc");
  if(lb) lb.onclick = function(){
    lb.textContent = "Finding you\u2026";
    askGps().then(function(p){
      if(p && p.coords){ WAO.loc = p.coords.latitude.toFixed(5) + "," + p.coords.longitude.toFixed(5); }
      else shopToast("Could not get your location \u2013 you can send it in WhatsApp.");
      viewCart(main);
    });
  };
  if(go) go.onclick = function(){ go.href = waoUrl(); WAO.sent = Date.now(); waoSave(); waoCount(); setTimeout(function(){ if(location.hash === "#/cart") viewCart(main); }, 800); };
  var cl = el("waoClear");
  if(cl) cl.onclick = function(){ CART = []; saveCart(); paintFab(); WAO.sent = 0; WAO.loc = ""; waoSave(); location.hash = "#/"; };
}

/* v282: the first visit explains itself - three steps, how long, how to pay. Once. */
function welcomeCard(mine){
  var seen = false; try{ seen = localStorage.getItem("hayat_welcome") === "1"; }catch(e){}
  if(seen || (mine && mine.length)) return "";
  var e = etaRange(), km = homeRadiusKm();
  return '<div class="welcome" id="welcome">' +
    '<div class="wlh"><b>Welcome to Hayat</b><button class="wlx" id="wlX" aria-label="Got it">\u2715</button></div>' +
    '<ol class="wlsteps">' +
      '<li><i>1</i><span><b>Pick your dishes</b><small>Tap <em>Choose</em>, then <em>Add</em></small></span></li>' +
      '<li><i>2</i><span><b>Send it on WhatsApp</b><small>One tap \u2013 the order is written for you</small></span></li>' +
      '<li><i>3</i><span><b>We confirm and cook</b><small>Delivery to your door, or pick it up</small></span></li>' +
    '</ol>' +
    '<div class="wlfacts"><span>\uD83D\uDD52 ' + e[0] + '\u2013' + e[1] + ' min</span><span>\uD83D\uDCB5 Cash or UPI on delivery</span><span>\uD83D\uDEF5 Around ' + km + ' km</span></div>' +
    '<button class="shopbtn small" id="wlGo">Show me the menu</button>' +
  '</div>';
}

/* v683: Instagram videos on the phone landing. Only small covers load; Instagram itself loads when one is tapped. */
function igVids(){ return (C().trending || []).map(function(x){ var u = typeof x === "string" ? x : (x && x.url) || "", m = u.match(/instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
  return m ? { url:u, src:"https://www.instagram.com/" + m[1] + "/" + m[2] + "/embed/", t:(x && x.title) || "Video", img:(x && x.img) || "" } : null; }).filter(Boolean); }
function igStrip(){ var L = igVids(); if(!L.length) return "";
  return '<section class="igs"><h3>Watch us on Instagram</h3><div class="igsr">' + L.map(function(v, i){
    return '<button class="igst" data-igv="' + i + '" aria-label="Play video: ' + esc(v.t) + '">' + (v.img ? '<img loading="lazy" src="' + esc(v.img) + '" alt="" width="135" height="180">' : '') +
      '<i aria-hidden="true">\u25B6</i><b>' + esc(v.t) + '</b></button>'; }).join("") + '</div></section>'; }
function igOpen(i){ var v = igVids()[i]; if(!v || el("igPlay")) return;
  var d = document.createElement("div"); d.id = "igPlay"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", v.t);
  d.innerHTML = '<div class="igpb"><div class="igph"><b>' + esc(v.t) + '</b><button class="igpx" aria-label="Close">\u2715</button></div>' +
    '<iframe src="' + esc(v.src) + '" title="' + esc(v.t) + '" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>' +
    '<a class="igpo" href="' + esc(v.url) + '" target="_blank" rel="noopener">Open in Instagram</a></div>';
  document.body.appendChild(d);
  var shut = function(){ window.removeEventListener("popstate", back); document.removeEventListener("keydown", esck); d.remove(); };
  var back = function(){ shut(); }, esck = function(e){ if(e.key === "Escape") history.back(); };
  history.pushState({ ig:1 }, ""); window.addEventListener("popstate", back); document.addEventListener("keydown", esck);
  d.onclick = function(e){ if(e.target === d || e.target.closest(".igpx")) history.back(); };
  d.querySelector(".igpx").focus(); }
document.addEventListener("click", function(e){ var b = e.target.closest && e.target.closest("[data-igv]"); if(b) igOpen(+b.getAttribute("data-igv")); });

function viewLanding(main){
  funCount("visit");
  var st   = openNow();
  var mine = STORE.myOrders();
  var live = mine.filter(function(o){ return o.status !== "delivered" && o.status !== "cancelled"; })[0];
  var last = mine.filter(function(o){ return o.status === "delivered" && (o.lines || []).length; })[0];
  var hits = searchDishes(MQ);
  var cats = liveMenu();

  main.innerHTML =
    '<div class="menu1">' +

      /* v653: the front door in the wall-art style - Kuzhimandi first (Majid, 22 Dec) */
      kmHead(cats, false, { top: '<button class="mlang" id="ldLang" title="English / Malayalam">' +
            ((typeof L === "string" && L === "ml") ? "English" : "\u0d2e\u0d32\u0d2f\u0d3e\u0d33\u0d02") + '</button>',
        chips: '<div class="phchips"><span class="mstate' + (st.open ? " on" : "") + '">' + esc(st.txt || (st.open ? "Open" : "Closed")) + '</span>' +
            '<span>\uD83D\uDD52 ' + etaRange()[0] + '\u2013' + etaRange()[1] + ' min</span><span>\uD83D\uDCB5 Cash or UPI</span></div>' }) +

      /* v405: the three things a Google visitor wants straight away - WhatsApp, call, the way here.
         Same number as the Google Business Profile, so the listing and the site agree. */
      (C().whatsapp
        ? '<div class="pcontact">' +
            '<a class="pcwa" href="' + esc(wa(C().whatsapp, C().whatsappText || "Hi Hayat")) + '" target="_blank" rel="noopener">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-3.3-.8-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.7-.1 1.4z"/></svg>' +
              '<span><b>WhatsApp</b><small>Order or ask</small></span></a>' +
            (canDial()
              ? '<a class="pccall" href="tel:+' + esc(phoneWa(C().whatsapp)) + '">'
              : '<button class="pccall shownum" data-num="+' + esc(phoneWa(C().whatsapp)) + '">') +
              '<span class="pci">\u260E</span><span><b>Call</b><small>' + esc(prettyPhone(C().whatsapp)) + '</small></span>' +
            (canDial() ? '</a>' : '</button>') +
            '<a class="pcmap" href="https://www.google.com/maps/search/?api=1&amp;query=Hayat+Fish+and+Mandi+Makkaraparamba&amp;query_place_id=ChIJ6e-dHwDLpzsRJqS5O3bgSV8" target="_blank" rel="noopener">' +
              '<span class="pci">\uD83D\uDCCD</span><span><b>Directions</b><small>On NH 966</small></span></a>' +
          '</div>'
        : '') +

      /* v407: Instagram on the landing page - Google matches a profile to its Instagram
         partly by the business's own website linking to it. */
      (C().instagram
        ? '<a class="pcig" href="https://www.instagram.com/' + esc(C().instagram) + '/" target="_blank" rel="noopener">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor"/></svg>' +
            '<span>Follow us on Instagram <b>@' + esc(C().instagram) + '</b></span><span class="pcgo">\u203A</span></a>'
        : '') +

      /* v682: ask guests for a review (review.html = the table card's soft copy + both links) */
      '<a class="pcig pcrev" href="review.html"><i aria-hidden="true">\u2B50</i>' +
        '<span>Ate with us? <b>Write a review</b></span><span class="pcgo">\u203A</span></a>' +

      (live
        ? '<a class="landlive" href="#/o/' + esc(live.id) + '">' +
            '<div><b>' + esc(STEP[live.status] ? STEP[live.status].t : "On its way") + '</b>' +
            '<small>Order ' + esc(live.id) + ' · tap to follow it</small></div>' +
            '<span class="lgo">›</span></a>'
        : '') +

      '<div class="msearch"><span class="msi">⌕</span>' +
        '<input id="mq" type="search" autocomplete="off" placeholder="Search dishes" value="' + esc(MQ) + '">' +
        (MQ ? '<button class="mclear" id="mqx" aria-label="Clear">×</button>' : '') +
      '</div>' +

      (hits === null
        ? /* the normal page */
          /* v650: the sections sit on the chef's checkered arm, as on the
             main-gate wall; cartoon art where the walls have one, the dish
             photo on a plate where they do not */
          '<div class="pchef"><div class="pchefrow"><img class="pchefimg" src="assets/art/chef.webp" alt="" aria-hidden="true">' +
          '<div class="pcats" role="navigation" aria-label="Menu sections"><div class="chline">' + cats.map(function(c){ var im = catImg(c), art = catArt(c.name);
            return '<button class="pcat' + (art ? " art" : "") + (MOPEN[c.id] ? " on" : "") + '" data-catgo="' + esc(c.id) + '"><b class="pcic">' +
              (art ? '<img loading="lazy" src="assets/art/' + art + '.webp" alt="">'
                : im ? '<img class="ph" loading="lazy" src="' + esc(thumbOf(im)) + '" alt="" onerror="this.onerror=null;this.src=\'' + esc(im) + '\'">' : '<i>' + catIcon(c.name) + '</i>') +
              '</b><span>' + esc(mlOn() && (c.ml || CAT_ML[c.id]) ? (c.ml || CAT_ML[c.id]) : c.name) + '</span></button>'; }).join("") +
            '<img class="phand" src="assets/art/hand.webp" alt="" aria-hidden="true"></div></div></div>' +
          '<p class="chtag">Made fresh, served hot <span lang="ml">\u0D1A\u0D42\u0D1F\u0D4B\u0D1F\u0D46 \u0D35\u0D3F\u0D33\u0D2E\u0D4D\u0D2A\u0D41\u0D28\u0D4D\u0D28\u0D41</span></p></div>' +
          welcomeCard(mine) +
          '<button class="mcall" id="ldCall">' +
            '<span class="mcalli">☎</span>' +
            '<span><b>Order food</b><small>Give us your number, we call you back</small></span>' +
          '</button>' +
          (last
            ? '<button class="landagain" id="ldAgain">↺ Same as last time · ' +
                esc((last.lines || []).map(function(l){ return l.q + "× " + l.name; }).join(", ")) +
              '</button>'
            : '') +
          igStrip() +
          '<div class="mcats">' + cats.map(catBlock).join("") + '</div>'
        : /* search results, flat */
          (hits.length
            ? '<div class="mitems flat">' + hits.map(function(h){ return dishRow(h.it, h.c); }).join("") + '</div>'
            : '<p class="mnone">Nothing called \u201c' + esc(MQ) + '\u201d. Try \u201cmandi\u201d or \u201cfish\u201d.' +
                '<a class="mnonewa" href="' + esc(wa(C().whatsapp || "918296786116", "Hi Hayat, do you have " + MQ + "?")) + '" target="_blank" rel="noopener">Ask us on WhatsApp \u203A</a></p>')) +

      '<div class="landfoot">' +
        callBtn(((C().delivery || [])[0] || {}).number || C().whatsapp || "", "Call the restaurant", "landlink") +
        (mine.length ? '<a class="landlink" href="#/orders">Your orders</a>' : '') +
        installLink() +
      '</div>' +
    '</div>';

  /* ---- wiring ---- */
  var q = el("mq");
  q.oninput = function(){
    MQ = q.value; var at = q.selectionStart;
    viewLanding(main);
    var n = el("mq"); if(n){ n.focus(); try{ n.setSelectionRange(at, at); }catch(e){} }
  };
  var qx = el("mqx"); if(qx) qx.onclick = function(){ MQ = ""; viewLanding(main); el("mq").focus(); };
  var lg = el("ldLang"); if(lg) lg.onclick = function(){ var b = document.getElementById("langbtn"); if(b) b.click(); };
  /* v657: the search box sits below the header on a phone; the magnifier up top jumps to it */
  var wf = main.querySelector("[data-wfind]");
  if(wf) wf.onclick = function(){ var s = el("mq"); if(!s) return; try{ s.focus({ preventScroll:true }); }catch(e){ s.focus(); } s.scrollIntoView({ behavior:"smooth", block:"start" }); };

  var call = el("ldCall"); if(call) call.onclick = function(){ location.hash = "#/quick"; };

  (function(){ var w = el("welcome"); if(!w) return;
    var done = function(){ try{ localStorage.setItem("hayat_welcome", "1"); }catch(e){} w.remove(); };
    el("wlX").onclick = done;
    el("wlGo").onclick = function(){ done(); var c = main.querySelector("[data-cat]"); if(c){ c.click(); c.scrollIntoView({ behavior:"smooth", block:"start" }); } };
  })();
  main.querySelectorAll("[data-cat]").forEach(function(b){
    b.onclick = function(){
      var id = b.dataset.cat;
      MOPEN[id] = !MOPEN[id]; if(MOPEN[id]) funCount("section");
      viewLanding(main);
      /* an opened category should start at its own top */
      if(MOPEN[id]){ var sec = main.querySelector('[data-cat="' + id + '"]');
        if(sec) try{ sec.scrollIntoView({ block:"start", behavior:"smooth" }); }catch(e){} }
    };
  });
  main.querySelectorAll("[data-sizes]").forEach(function(b){
    b.onclick = function(){
      MDISH = (MDISH === b.dataset.sizes) ? null : b.dataset.sizes;
      viewLanding(main);
    };
  });
  /* a section chip OPENS that section (never closes it) and goes to it */
  main.querySelectorAll("[data-catgo]").forEach(function(b){
    b.onclick = function(){
      var id = b.dataset.catgo; MOPEN[id] = true; funCount("section"); viewLanding(main);
      var sec = main.querySelector('[data-cat="' + id + '"]');
      if(sec) try{ sec.scrollIntoView({ block:"start", behavior:"smooth" }); }catch(e){}
    };
  });

  var ag = el("ldAgain");
  if(ag) ag.onclick = function(){
    var rp = repriceLines(last.lines);   /* today's prices; gone/hidden dishes dropped */
    if(!rp.lines.length){ shopToast("Those dishes are not on the menu today."); return; }
    CART = rp.lines.map(function(l){
      return { k: l.id + "|" + (l.label || ""), id: l.id, name: l.name,
               label: l.label || "", price: l.price, q: l.q };
    });
    if(rp.gone) shopToast(rp.gone + (rp.gone === 1 ? " dish is" : " dishes are") + " not on the menu today \u2014 left out.");
    saveCart(); paintFab();
    location.hash = "#/cart";
  };
  wireInstallLink(function(){ viewLanding(main); });
}

function viewQuick(main){
  var form = knownMe();
  var here = (form.lat != null && form.lng != null)
    ? { lat: form.lat, lng: form.lng } : null;

  /* Sharing a location redraws this form, and a redraw that reads
     from anywhere but the boxes themselves throws away whatever
     was typed before it. Read first, then draw. */
  var grab = function(){
    ["qName","qPhone","qAddr","qNote"].forEach(function(id){
      var n = el(id);
      if(n) form[id.slice(1).toLowerCase()] = n.value;
    });
  };

  var draw = function(){
    var saved = form;
    main.innerHTML = shell("Order food",
      '<p class="revsub">Your number is all we need. We will call you ' +
      'straight back and take it from there.</p>' +

      '<input class="fld big" id="qPhone" name="tel" type="tel" autocomplete="tel" ' +
        'inputmode="tel" placeholder="Phone number" value="' + esc(saved.phone || "") + '">' +

      '<p class="opt">The rest is optional \u2014 it just saves time on the call.</p>' +

      '<input class="fld" id="qName" name="name" autocomplete="name" ' +
        'placeholder="Your name (optional)" value="' + esc(saved.name || "") + '">' +
      '<textarea class="fld" id="qAddr" name="street-address" autocomplete="street-address" ' +
        'placeholder="Address (optional)">' + esc(saved.addr || "") + '</textarea>' +

      /* If they will not type an address, their phone knows where
         they are, and that is better than a description anyway. */
      '<button class="spotcard' + (here ? " set" : "") + '" id="qHere">' +
        '<span class="spi">\uD83D\uDCCD</span>' +
        '<span class="spt"><b>' +
          (here ? "Pin set" : "Drop a pin instead") + '</b>' +
          '<small>' + (here
            ? "The rider will follow the pin"
            : "Quicker than typing an address") +
          '</small></span>' +
        '<span class="spgo">' + (here ? "Change" : "Map") + '</span>' +
      '</button>' +

      '<input class="fld" id="qNote" placeholder="Anything to tell the kitchen? (optional)" ' +
        'value="' + esc(saved.note || "") + '">' +

      '<button class="shopbtn" id="qGo">Ask us to call</button>' +
      '<p class="opt tiny">We only ever use it for this order.</p>' +
      '<button class="shopbtn ghost" data-go="#/">Browse the menu instead</button>');

    /* The map, not a blind GPS grab. The picker opens on where the
       phone thinks it is and lets them nudge the pin to the actual
       door - GPS in a lane in Makkaraparamba can be forty metres out. */
    el("qHere").onclick = function(){
      grab();
      openPinPicker(here, function(spot){
        here = { lat: spot.lat, lng: spot.lng };
        draw();
        shopToast("Got it \u2014 the rider will follow the pin.");
      });
    };

    el("qGo").onclick = function(){
      var name  = el("qName").value.trim(),
          phone = el("qPhone").value.trim(),
          addr  = el("qAddr").value.trim(),
          note  = el("qNote").value.trim();

      /* A number is the whole requirement. Everything else can be
         settled on the call, which is the point of a ticket -
         asking for more before we have even spoken is how you
         lose somebody who is hungry and in a hurry. */
      if(!digitsOnly(phone)){
        shopToast("Just your number, and we will call you.");
        el("qPhone").focus();
        return;
      }

      var o = {
        kind:  "ticket",
        name:  name,
        phone: phone,
        addr:  addr || (here ? "Shared their location" : "\u2014 ask on the call"),
        note:  note,
        lines: [],
        total: 0,
        source: "ticket"
      };
      if(here){ o.lat = +here.lat.toFixed(6); o.lng = +here.lng.toFixed(6); }

      var id = STORE.place(o);
      if(!id){ shopToast("Something went wrong. Please call us."); return; }

      /* into the same book the checkout uses, so the next order
         starts on the last screen, not the first */
      var rec = meRecord();
      rec.name = name || rec.name; rec.phone = phone;
      if(addr || here) bookAddrs(rec, { label: nextLabel(rec), text: addr,
                                        lat: here && here.lat, lng: here && here.lng });
      rec.addr = addr; rec.lat = here && here.lat; rec.lng = here && here.lng;
      saveMe(rec);

      location.hash = "#/o/" + id;
    };
  };

  draw();
}

/* ------------------------------------------------------------
   CHECKOUT

   Two different people arrive here. Somebody ordering for the
   first time has to be asked where they live. Somebody ordering
   for the fourth time has already told us, twice, and asking
   again is just a form standing between them and dinner.

   So the second kind sees what we already know, one line, with a
   way to change it, and one button. No sign-in offer - a phone
   number is enough to order and always was, and the Google popup
   was rendering as a black rectangle anyway; it lives on the
   "find my old orders on a new phone" screen, which is the only
   place it earns its keep.
   ------------------------------------------------------------ */
function viewCheckout(main){
  if(!CART.length){ location.hash = "#/"; return; }
  var me = meRecord();
  var known = !!(phoneKey(me.phone) && me.addrs.length);

  /* Where are we? A first order walks 1 -> 2 -> 3. A repeat order
     starts at 3 and only visits 2 if they press Change. */
  /* Ask only for what is missing. A number we already hold - from
     the call-back form, from a past order - is never asked again. */
  if(CO_STEP == null) CO_STEP = known ? 3 : (phoneKey(me.phone) ? 2 : 1);
  /* step 3 needs a number and a place - from the book, or the
     ones just typed on the way through */
  if(CO_STEP === 3 && !(phoneKey(me.phone) && (me.addrs.length || CO_ADDR))) CO_STEP = 1;
  if(CO_STEP === 1) return stepPhone();
  if(CO_STEP === 2) return stepWhere();
  return stepConfirm();

  /* ---- 1. the number --------------------------------------- */
  function stepPhone(){
    main.innerHTML = shell("Who is this for?",
      stepDots(1, 3) +
      '<input class="fld big" id="coPhone" name="tel" type="tel" autocomplete="tel" ' +
        'inputmode="tel" placeholder="Phone number" value="' + esc(me.phone || "") + '">' +
      '<input class="fld" id="coName" name="name" autocomplete="name" ' +
        'placeholder="Your name" value="' + esc(me.name || "") + '">' +
      '<button class="shopbtn big" id="coNext">Continue</button>' +
      (STORE.myOrders().length ? '' :
        '<button class="linky center" id="coOld">Ordered before on another phone?</button>'));
    var old = el("coOld");
    if(old) old.onclick = function(){
      try{ sessionStorage.setItem("hayat_seek", el("coPhone").value.trim()); }catch(e){}
      location.hash = "#/seen";
    };
    var go = function(){
      var ph = el("coPhone").value.trim();
      if(!phoneKey(ph) || phoneKey(ph).length < 10){ shopToast("A ten-digit mobile number, please."); el("coPhone").focus(); return; }
      /* The name is what the rider calls out at the gate and what
         the board shows the kitchen. Asked once; never again. */
      var nm = el("coName").value.trim();
      if(!nm){ shopToast("And your name, so the rider knows who to ask for."); el("coName").focus(); return; }
      me.phone = ph; me.name = nm; saveMe(me);
      CO_STEP = me.addrs.length ? 3 : 2;
      viewCheckout(main);
    };
    el("coNext").onclick = go;
    onEnter(el("coPhone"), go); onEnter(el("coName"), go);
    el("coPhone").focus();
  }

  /* ---- 2. where ------------------------------------------- */
  function stepWhere(){
    var picking = me.addrs.length > 0 && !CO_NEWADDR;
    main.innerHTML = shell(picking ? "Deliver to\u2026" : "Where should it come?",
      stepDots(2, 3) +
      (picking
        ?
          '<div class="addrbook">' + me.addrs.map(function(a, i){
            return '<button class="addrcard" data-pick="' + i + '">' +
              '<b>' + esc(a.label || "Saved") + '</b>' +
              '<span>' + esc(a.text || (a.lat != null ? "Pinned on the map" : "")) + '</span>' +
            '</button>';
          }).join("") +
          '<button class="addrcard new" id="coNewAddr"><b>+ Somewhere else</b></button>' +
          '</div>'
        :
          '<textarea class="fld" id="coAddr" name="street-address" autocomplete="street-address" rows="2" ' +
            'placeholder="House, landmark, area (optional)">' + esc(CO_DRAFT.text || "") + '</textarea>' +
          '<div class="pinrow"><button class="linky findpin" id="coGps">\uD83D\uDCCD Use where I am now</button>' +
          '<button class="linky findpin" id="coFind">Find this address on the map</button></div>' +
          '<button class="spotcard' + (PIN ? " set" : "") + '" id="coSpot">' +
            '<span class="spi">📍</span>' +
            '<span class="spt"><b id="coSpotT">' + (PIN ? "Pin set" : "Drop a pin") + '</b>' +
            '<small id="coSpotS">' + (PIN ? PIN.lat.toFixed(4) + ", " + PIN.lng.toFixed(4)
                                          : "The rider follows the pin") + '</small></span>' +
            '<span class="spgo">' + (PIN ? "Change" : "Map") + '</span>' +
          '</button>' +
          '<div class="labelrow">' + ["Home","Work","Other"].map(function(l){
            return '<button class="chip' + ((CO_DRAFT.label || "Home") === l ? " on" : "") +
              '" data-lbl="' + l + '">' + l + '</button>';
          }).join("") + '</div>' +
          '<button class="shopbtn big" id="coNext">Continue</button>' +
          (me.addrs.length ? '<button class="linky center" id="coBackPick">Use a saved address</button>' : '')));

    if(picking){
      main.querySelectorAll("[data-pick]").forEach(function(b){
        b.onclick = function(){
          var a = me.addrs[+b.dataset.pick];
          CO_ADDR = a; PIN = (a.lat != null) ? { lat:a.lat, lng:a.lng } : null;
          CO_STEP = 3; viewCheckout(main);
        };
      });
      el("coNewAddr").onclick = function(){ CO_NEWADDR = true; PIN = null; CO_DRAFT = {}; viewCheckout(main); };
      return;
    }
    mountMap(PIN);           /* keep whatever pin this draft has; a new place starts blank */
    main.querySelectorAll("[data-lbl]").forEach(function(b){
      b.onclick = function(){
        CO_DRAFT.text = el("coAddr").value; CO_DRAFT.label = b.dataset.lbl; viewCheckout(main);
      };
    });
    var bp = el("coBackPick");
    if(bp) bp.onclick = function(){ CO_NEWADDR = false; viewCheckout(main); };
    var gp = el("coGps");
    if(gp) gp.onclick = function(){
      gp.textContent = "Finding you\u2026";
      askGps().then(function(pos){
        if(!pos || !pos.coords){ gp.textContent = "Location is off \u2014 drop a pin instead"; return; }
        PIN = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        var T = el("coSpotT"), S = el("coSpotS"), sp = el("coSpot");
        if(T) T.textContent = "Pin set"; if(S) S.textContent = "Where you are now"; if(sp) sp.classList.add("set");
        gp.textContent = "\u2713 Pinned where you are"; try{ mountMap(PIN); }catch(e){}
      });
    };
    var fb = el("coFind");
    if(fb) fb.onclick = function(){
      var t = el("coAddr").value.trim();
      if(!t){ shopToast("Type a landmark or area first."); el("coAddr").focus(); return; }
      fb.textContent = "Looking\u2026";
      geocode(t).then(function(hit){
        if(!hit){ fb.textContent = "Not found \u2014 drop a pin instead"; return; }
        PIN = { lat:hit.lat, lng:hit.lng }; CO_DRAFT.text = t;
        var T = el("coSpotT"), S = el("coSpotS"), sp = el("coSpot");
        if(T) T.textContent = "Pin set"; if(S) S.textContent = hit.name; if(sp) sp.classList.add("set");
        fb.textContent = "Found: " + hit.name;
      });
    };
    var finish = function(text){
      CO_ADDR = { label: CO_DRAFT.label || nextLabel(me), text: text,
                  lat: PIN && PIN.lat, lng: PIN && PIN.lng };
      CO_NEWADDR = false; CO_DRAFT = {};
      CO_STEP = 3; viewCheckout(main);
    };
    el("coNext").onclick = function(){
      var text = el("coAddr").value.trim();
      if(text || PIN) return finish(text);
      /* Neither typed nor pinned. Their phone knows where they are;
         take that rather than send them back to a form. Only if
         the phone will not say do we ask for something. */
      var b = el("coNext"); b.disabled = true; b.textContent = "Finding you\u2026";
      askGps().then(function(pos){
        if(pos && pos.coords){
          PIN = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          finish("");
        } else {
          b.disabled = false; b.textContent = "Continue";
          shopToast("Type a landmark, or drop a pin on the map.");
        }
      });
    };
  }

  /* ---- 3. check and send ---------------------------------- */
  function stepConfirm(){
    var a = CO_ADDR || me.addrs[0];
    if(a && a.lat != null && !PIN) PIN = { lat:a.lat, lng:a.lng };
    main.innerHTML = shell(AMEND ? "Update the order" : "Send it",
      stepDots(3, 3) +
      '<div class="coto">' +
        '<div class="cotol">Deliver to</div>' +
        '<div class="cotow"><b>' + esc(a.label || "") + '</b> ' +
          esc(a.text || (a.lat != null ? "the pin on the map" : "")) + '</div>' +
        '<div class="coton">' + esc(me.name ? me.name + " · " : "") + esc(prettyPhone(me.phone)) + '</div>' +
        '<div class="cotoacts">' +
          '<button class="linky" id="coChange">Change address</button>' +
          '<button class="linky" id="coWho">Not you?</button>' +
        '</div>' +
      '</div>' +
      '<div class="lines slim">' + CART.map(function(l){
        return '<div class="line"><div class="ln"><b>' + esc(l.name) + '</b>' +
          (l.label ? '<small>' + esc(l.label) + '</small>' : '') + '</div>' +
          '<div class="lq">×' + l.q + '</div>' +
          '<div class="lp">' + rupee(l.q * l.price) + '</div></div>';
      }).join("") + '</div>' +
      '<div class="total"><span>Total · pay on delivery</span><b>' + rupee(cartTotal()) + '</b></div>' +
      '<p class="coeta">\uD83D\uDD52 ' + esc(etaLine(a.lat, a.lng)) + ' \u00b7 cash or UPI to the rider</p>' +
      (a.lat == null
        ? '<div class="nopin"><b>No map pin yet</b><small>The rider will have to call you for the way.</small>' +
          '<button class="shopbtn small" id="coPinNow">\uD83D\uDCCD Add where I am now</button></div>'
        : '') +
      '<input class="fld" id="coNote" placeholder="A note for the rider (optional)">' +
      '<button class="shopbtn big" id="coGo">' + (AMEND ? "Update the order" : "Place the order") + '</button>' +
      '<button class="linky center" data-go="#/cart">Back to the cart</button>');

    el("coChange").onclick = function(){ CO_STEP = 2; CO_NEWADDR = false; viewCheckout(main); };
    el("coWho").onclick = function(){ CO_STEP = 1; viewCheckout(main); };
    el("coGo").onclick = function(){ send(me.name || "", me.phone, a); };
    var pn = el("coPinNow");
    if(pn) pn.onclick = function(){
      pn.disabled = true; pn.textContent = "Finding you\u2026";
      askGps().then(function(pos){
        if(!pos || !pos.coords){ pn.disabled = false; pn.textContent = "Location is off \u2014 change address to drop a pin"; return; }
        a.lat = pos.coords.latitude; a.lng = pos.coords.longitude; PIN = { lat:a.lat, lng:a.lng }; CO_ADDR = a;
        viewCheckout(main);
      });
    };
  }

  /* ---- one way out ---------------------------------------- */
  function send(name, phone, a){
    if(!CART.length){ shopToast("Your cart is empty."); location.hash = "#/cart"; return; }
    var addr = a.text || "";
    /* the book remembers this one as most recent */
    bookAddrs(me, a); me.name = name; me.phone = phone; me.addr = addr;
    me.lat = a.lat; me.lng = a.lng; saveMe(me);

    var note = el("coNote");
    if(AMEND){
      var was = STORE.order(AMEND);
      if(was && was.status === "placed"){
        STORE.edit(was.id, { lines: CART.slice(), total: cartTotal(), addr: addr,
          lat: a.lat != null ? +(+a.lat).toFixed(6) : was.lat, lng: a.lng != null ? +(+a.lng).toFixed(6) : was.lng,
          note: (note && note.value.trim()) || was.note || "", changedAt: Date.now(), changedBy: "customer" });
        var id2 = was.id; setAmend(null); CART = []; saveCart(); paintFab(); CO_STEP = null; CO_ADDR = null;
        shopToast("Order updated."); location.hash = "#/o/" + id2; return;
      }
      setAmend(null);
      if(was){ CART = []; saveCart(); paintFab(); CO_STEP = null;
        shopToast("That order has already been accepted — please call us to change it.");
        location.hash = "#/o/" + was.id; return; }
    }
    var o = { name:name, phone:phone, addr:addr, note: note ? note.value.trim() : "",
              lines: CART.slice(), total: cartTotal() };
    if(a.lat != null){ o.lat = +(+a.lat).toFixed(6); o.lng = +(+a.lng).toFixed(6); }
    var id = STORE.place(o);
    if(!id){ shopToast("Something went wrong. Nothing was ordered."); return; }
    CART = []; saveCart(); paintFab(); CO_STEP = null; CO_ADDR = null;
    location.hash = "#/o/" + id;
  }
}

/* where the checkout is: null means "work it out" */
var CO_STEP = null, CO_ADDR = null, CO_NEWADDR = false, CO_DRAFT = {};
window.addEventListener("hashchange", function(){
  if(!/^#\/checkout/.test(location.hash)){ CO_STEP = null; CO_ADDR = null; CO_NEWADDR = false; CO_DRAFT = {}; }
});

/* ---------- the pin -----------------------------------------
   Leaflet on OpenStreetMap tiles: free, no key, no billing.
   An address in Makkaraparamba is a landmark, not a house number,
   so the pin is what the rider actually follows.
   ------------------------------------------------------------ */
/* index.html declares  let L  for the language code. A top-level let
   shadows window.L for every later script, so Leaflet is ALWAYS reached
   as window.L here — a bare L is the string "en". */
var PIN = null, MAP = null;
/* Where Hayat Fish and Mandi actually is. Every map opens here,
   every distance is measured from here, and the recentre button
   comes back here.

   To set it exactly: open Google Maps, right-click the shop's
   front door, click the numbers at the top of the menu - that
   copies "11.0065785, 76.1270507" - and paste it into
   config.js as  shop: { lat: ..., lng: ... }. */
var HOME = (function(){
  var c = ((window.CONFIG || {}).shop) || null;
  if(c && typeof c.lat === "number" && typeof c.lng === "number") return c;
  return { lat: 11.0065785, lng: 76.1270507 };
})();
var HOMEZOOM = (((window.CONFIG || {}).shop) || {}).zoom || 14;

function loadLeaflet(){
  if(window.L) return Promise.resolve();
  if(loadLeaflet._p) return loadLeaflet._p;

  /* three mirrors: a blocked or flaky CDN should not cost us the map */
  var HOSTS = [
    "https://unpkg.com/leaflet@1.9.4/dist/",
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/",
    "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/"
  ];

  function one(base){
    return new Promise(function(done, fail){
      var css = document.createElement("link");
      css.rel = "stylesheet"; css.href = base + "leaflet.css";
      document.head.appendChild(css);
      var js = document.createElement("script");
      js.src = base + "leaflet.js";
      js.onload  = function(){ window.L ? done() : fail(new Error("loaded but no L")); };
      js.onerror = function(){ fail(new Error("blocked: " + base)); };
      document.head.appendChild(js);
      setTimeout(function(){ if(!window.L) fail(new Error("timed out: " + base)); }, 9000);
    });
  }

  loadLeaflet._p = HOSTS.reduce(function(chain, base){
    return chain.catch(function(){ return one(base); });
  }, Promise.reject())
  .catch(function(e){
    loadLeaflet._p = null;        /* never cache a failure — let the next
                                     visit to checkout try again */
    throw e;
  });
  return loadLeaflet._p;
}

/* A map built while its box is still zero-wide draws nothing and stays
   blank — a phone rotating, a panel mid-open, a tab restored in the
   background. Re-measure whenever the box changes size. */
function watchSize(box, map){
  var kick = function(){ try{ map.invalidateSize(); }catch(e){} };
  setTimeout(kick, 60);
  setTimeout(kick, 400);
  setTimeout(kick, 1200);
  try{
    if(window.ResizeObserver){
      var ro = new ResizeObserver(kick);
      ro.observe(box);
      map.on("unload", function(){ try{ ro.disconnect(); }catch(e){} });
    }
  }catch(e){}
  window.addEventListener("orientationchange", kick);
  map.on("unload", function(){ window.removeEventListener("orientationchange", kick); });   /* one listener per LIVE map */
}


/* ------------------------------------------------------------
   PICKING A SPOT ON A MAP

   The inline picker fought itself. Every map on a scrolling page
   is taught to ignore one finger, so the page can still scroll -
   but on a picker, dragging IS the whole point, and the thing
   would not move.

   A map that fills the screen has no such conflict: there is
   nothing behind it to scroll. So the picker opens as a sheet,
   takes every gesture, and hands back one point.
   ------------------------------------------------------------ */
var PICK = null;

function openPinPicker(start, onPick){
  closePinPicker();

  var wrap = document.createElement("div");
  wrap.className = "picker";
  wrap.innerHTML =
    '<div class="pkmap" id="pkMap"></div>' +
    '<div class="pkcross" aria-hidden="true"><span></span></div>' +
    '<div class="pkbar">' +
      '<button class="pkx" id="pkX" aria-label="Close">\u00d7</button>' +
      '<div class="pkt" id="pkTxt">Move the map so the pin sits on your door</div>' +
      '<button class="pkme" id="pkMe" title="Use my location">\u25CE</button>' +
    '</div>' +
    '<div class="pkfoot">' +
      '<button class="shopbtn" id="pkGo">Confirm this spot</button>' +
    '</div>';
  document.body.appendChild(wrap);
  document.body.classList.add("pkopen");
  PICK = wrap;

  var at = (start && start.lat) ? start : HOME;
  var here = { lat: at.lat, lng: at.lng };

  el("pkX").onclick = closePinPicker;
  el("pkGo").onclick = function(){
    closePinPicker();
    onPick(here);
  };

  loadLeaflet().then(function(){
    var LF = window.L;
    var box = el("pkMap");
    var map = LF.map(box, { zoomControl:false, attributionControl:true })
                .setView([at.lat, at.lng], start && start.lat ? 18 : 16);
    wrap._map = map;               /* closePinPicker removes it */
    LF.control.zoom({ position:"bottomleft" }).addTo(map);
    tileLayer(LF).addTo(map);

    /* Full screen: every gesture is the map's. No taming here -
       that is what broke it. */
    map.on("move", function(){ here = map.getCenter(); });
    map.on("moveend", function(){
      here = map.getCenter();
      var t = el("pkTxt");
      if(t) t.textContent = here.lat.toFixed(5) + ", " + here.lng.toFixed(5);
    });

    var me = el("pkMe");
    if(me) me.onclick = function(){
      if(!navigator.geolocation) return;
      me.classList.add("busy");
      navigator.geolocation.getCurrentPosition(function(pos){
        me.classList.remove("busy");
        map.setView([pos.coords.latitude, pos.coords.longitude], 18);
      }, function(){
        me.classList.remove("busy");
        shopToast("Could not get your location.");
      }, { enableHighAccuracy:true, timeout:12000 });
    };

    setTimeout(function(){ try{ map.invalidateSize(); }catch(e){} }, 60);

    /* No pin yet: start where the phone is, not at the shop. The
       customer then only nudges; most will just press Confirm. */
    if(!(start && start.lat) && navigator.geolocation){
      var t0 = el("pkTxt"); if(t0) t0.textContent = "Finding you\u2026";
      navigator.geolocation.getCurrentPosition(function(pos){
        map.setView([pos.coords.latitude, pos.coords.longitude], 18);
        var t = el("pkTxt"); if(t) t.textContent = "Is the pin on your door? Drag to adjust.";
      }, function(){
        var t = el("pkTxt"); if(t) t.textContent = "Move the map so the pin sits on your door";
      }, { enableHighAccuracy:true, timeout:10000, maximumAge:60000 });
    }
  }).catch(function(){
    var t = el("pkTxt");
    if(t) t.textContent = "The map is not loading. Close this and use the address.";
  });
}

function closePinPicker(){
  if(!PICK) return;
  try{ if(PICK._map) PICK._map.remove(); }catch(e){}
  try{ PICK.remove(); }catch(e){}
  PICK = null;
  document.body.classList.remove("pkopen");
}

/* The checkout no longer carries a map of its own - it carries a
   card that opens the full-screen picker, where a single finger
   moves the map because nothing else on screen wants that gesture. */
function mountMap(saved){
  PIN = (saved && saved.lat && saved.lng) ? { lat:saved.lat, lng:saved.lng } : null;

  var card = el("coSpot");
  if(!card) return;

  card.onclick = function(){
    openPinPicker(PIN, function(spot){
      PIN = { lat: spot.lat, lng: spot.lng };
      card.classList.add("set");
      var t = el("coSpotT"), sm = el("coSpotS");
      if(t) t.textContent = "Your spot is set";
      if(sm) sm.textContent = PIN.lat.toFixed(5) + ", " + PIN.lng.toFixed(5);
      var go = card.querySelector(".spgo");
      if(go) go.textContent = "Change";
      shopToast("Thank you \u2014 the rider will find you.");
    });
  };
}

/* v296: what a waiting customer looks at - where it is, and how long */
/* the ETA line counts down by itself between repaints */
setInterval(function(){
  document.querySelectorAll(".oeta[data-eta]").forEach(function(e){
    var l = Math.round((+e.dataset.eta - Date.now()) / 60000);
    e.textContent = l > 1 ? "Arriving in ~" + l + " min" : "Any minute now";
  });
}, 30000);
var OICON = { placed:"\uD83E\uDDFE", accepted:"\uD83D\uDC68\u200D\uD83C\uDF73", assigned:"\uD83D\uDEF5", on_way:"\uD83D\uDEF5", delivered:"\u2705" };
function orderHero(o, at){
  var s = STEP[o.status] || { t:o.status, s:"" }, eta = "", left = null;
  if(kitchenState(o) === "ready") s = { t:"Packed and ready", s: walkIn(o) ? "Ready for you to collect." : "Waiting for the rider." };
  else if(o.status === "on_way" && stopsBefore(o)) s = { t:"On the way", s:"The rider has " + stopsBefore(o) + " drop" + (stopsBefore(o) > 1 ? "s" : "") + " before yours." };
  if(o.status === "delivered"){ var dl = (o.log || []).filter(function(l){ return l.s === "delivered"; })[0]; eta = dl ? "Delivered at " + when(dl.at) : "Delivered"; }
  else if(!isLater(o)){ left = Math.round((o.at + etaRange(o.lat, o.lng)[1] * 60000 - Date.now()) / 60000); eta = left > 1 ? "Arriving in ~" + left + " min" : "Any minute now"; }
  else eta = "Coming " + whenWanted(o);
  return '<div class="ohero s-' + esc(o.status) + '">' +
    '<span class="ohi">' + (OICON[o.status] || "\uD83D\uDCE6") + '</span>' +
    '<div class="oht"><b>' + esc(s.t) + '</b><small>' + esc(s.s || "") + '</small></div>' +
    (eta ? '<div class="oeta"' + (left != null ? ' data-eta="' + (o.at + etaRange(o.lat, o.lng)[1] * 60000) + '"' : '') + '>' + esc(eta) + '</div>' : '') +
    '<div class="obar">' + FLOW.map(function(f, i){ return '<i class="' + (i < at ? "on" : i === at ? "now" : "") + '"></i>'; }).join("") + '</div>' +
  '</div>';
}

function viewOrder(main, id){
  var o = STORE.order(id);
  if(!o){
    main.innerHTML = shell("Order not found",
      '<p class="shopsub">This link does not match an order on this device.</p>' +
      '<button class="shopbtn ghost" data-go="#/">Back to the menu</button>');
    return;
  }
  var at = FLOW.indexOf(o.status);
  var rider = o.riderId ? STORE.rider(o.riderId) : null;
  var m = money(o);
  var shop = ((C().delivery || [])[0] || {}).number || C().whatsapp || "";

  /* Cancelling is theirs to do only while nothing has been cooked or
     sent. After that it is a phone call, not a button. */
  var canCancel = (o.status === "placed" || o.status === "accepted");

  if(o.status === "cancelled"){
    main.innerHTML = shell("Order " + esc(o.id),
      '<div class="revwrap" style="text-align:center;padding:34px 10px">' +
        '<div style="font-size:40px">\u2298</div>' +
        '<h3 class="revh">This order was cancelled</h3>' +
        '<p class="revsub">' + (o.cancelBy === "customer" ? "You cancelled it."
            : "We cancelled it.") + (o.cancelWhy ? ' ' + esc(o.cancelWhy) : '') + '</p>' +
      '</div>' +
      '<div class="rowbtns">' +
        callBtn(shop, "Call the restaurant") +
        '<a class="shopbtn small ghost" target="_blank" rel="noopener" href="' +
          esc(wa(C().whatsapp, "Hayat \u2014 about order " + o.id + "\n\n")) + '">WhatsApp</a>' +
      '</div>' +
      '<button class="shopbtn ghost" data-go="#/">Back to the menu</button>');
    return;
  }

  main.innerHTML = shell("Order " + esc(o.id),
    orderHero(o, at) +
    '<div class="track">' + FLOW.map(function(s,i){
      var done = i <= at;
      var hit  = (o.log||[]).filter(function(l){ return l.s===s; })[0];
      return '<div class="tstep' + (done ? " on" : "") + (i===at ? " now" : "") + '">' +
        '<span class="dot"></span>' +
        '<div><b>' + esc(STEP[s].t) + '</b>' +
          '<small>' + (done ? esc(STEP[s].s) : "") + '</small></div>' +
        '<span class="tt">' + (hit ? when(hit.at) : "") + '</span></div>';
    }).join("") + '</div>' +

    (at < FLOW.indexOf("delivered") && o.status !== "cancelled" && !isLater(o)
      ? '<p class="coeta">\uD83D\uDD52 Expected around <b>' + esc(when(o.at + etaRange(o.lat, o.lng)[1] * 60000)) + '</b> \u00b7 ' + esc(etaLine(o.lat, o.lng)) + '</p>'
      : '') +
    (o.status === "delivered" && !riderApp()
      ? '<a class="shopbtn rateup" href="' + esc(base() + "?guest#/review") + '">Enjoy! How was it? \u2605</a>'
      : '') +
    (rider && at >= 2
      ? '<div class="ridercard"><span class="rav">' + esc(String(rider.name || "R").charAt(0).toUpperCase()) + '</span><div><b>' + esc(rider.name) + '</b><small>Your rider</small></div>' +
        callBtn(rider.phone, "Call", "callbtn") + appCallBtn(o.id, "rider", o.name, rider.name, "callbtn ghost") + '</div>'
      : '') +

    /* once the rider is moving, show them moving */
    (o.rLat && at >= 2 && o.status !== "delivered"
      ? '<div id="trackmap" class="comap trackmap"></div>' +
        '<p class="pinnote" id="trackNote">' + trackLine(o) + '</p>'
      : '') +

    '<div class="lines">' + (o.lines||[]).map(function(l){
      return '<div class="line"><div class="ln"><b>' + esc(l.name) + '</b>' +
        (l.label ? '<small>' + esc(l.label) + '</small>' : '') + '</div>' +
        '<div class="lq">×' + l.q + '</div>' +
        '<div class="lp">' + rupee(l.q * l.price) + '</div></div>';
    }).join("") + '</div>' +
    (m.off ? '<div class="total sub"><span>Subtotal</span><b>' + rupee(m.sub) + '</b></div>' +
             '<div class="total sub off"><span>' + esc(discountLabel(o)) + '</span><b>\u2212 ' +
             rupee(m.off) + '</b></div>' : '') +
    '<div class="total"><span>Total</span><b>' + rupee(m.total) + '</b></div>' +
    '<p class="shopnote">' + esc(o.addr) + '</p>' +
    '<div class="rowbtns">' +
      callBtn(shop, "Call us") +
      '<a class="shopbtn small ghost" target="_blank" rel="noopener" href="' +
        esc(wa(C().whatsapp, "Hayat \u2014 about order " + o.id + "\n\n")) + '">WhatsApp</a>' +
      (o.lat ? '<a class="shopbtn small ghost" target="_blank" rel="noopener" href="' +
        esc(mapsPin(o)) + '">Pin in Maps</a>' : '') +
    '</div>' +
    (o.kind === "ticket" && !(o.lines || []).length
      ? '<div class="ticket"><b>\u260E We are calling you back</b>' +
        '<small>Tell us what you would like and it will appear here, ' +
        'so you can check it without having to remember the call.</small></div>'
      : '') +
    (isLater(o)
      ? '<div class="sched"><b>\u23F1 Coming ' + esc(whenWanted(o)) + '</b>' +
        '<small>We will start it in good time.</small></div>'
      : '') +
    payBlock(o, "customer") +
    noteThread(o, "Anything we should know? Gate code, landmark\u2026") +
    (o.status === "placed" && (o.lines || []).length
      ? '<button class="shopbtn ghost" id="obChange">Change this order</button>'
      : '') +
    (canCancel
      ? '<button class="shopbtn ghost danger" id="obCancel">Cancel this order</button>'
      : o.status === "delivered" ? '' : '<p class="shopnote">To change anything now, please call us.</p>') +
    '<button class="shopbtn ghost" data-go="#/">Back to the menu</button>');

  var ch = el("obChange");
  if(ch) ch.onclick = function(){
    CART = (o.lines || []).map(function(l){
      return { k: l.id + "|" + (l.label || ""), id: l.id, name: l.name,
               label: l.label || "", price: l.price, q: l.q };
    });
    saveCart(); setAmend(o.id); paintFab();
    location.hash = "#/cart";
  };

  wireNotes(main, id, function(){ viewOrder(main, id); });
  /* they have just placed something worth coming back to */
  if(o.status !== "cancelled") setTimeout(installSheet, 1800);

  var cb = el("obCancel");
  if(cb) cb.onclick = function(){
    if(!window.confirm("Cancel order " + o.id + "?")) return;
    STORE.cancel(o.id, "customer", "");
    viewOrder(main, id);
  };

  if(o.rLat && at >= 2 && o.status !== "delivered") drawTrackMap(o);
  wireTrackPin(id);
}

/* the customer's own little map: their pin, and the rider closing in */
var TMAP = null, TDOTS = null;
/* OpenStreetMap's own tiles, everywhere: free, no key, no account.
   (CARTO's pale basemap looked right on paper and then started
   answering "API key needed".) The paper theme tints these in CSS. */
function tileLayer(LF){
  return LF.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom:19, attribution:"&copy; OpenStreetMap" });
}

function wireTrackPin(id){
  var tp = el("trackPin");
  if(!tp) return;
  tp.onclick = function(){
    if(!navigator.geolocation){ shopToast("This phone cannot share its location."); return; }
    tp.textContent = "Finding you\u2026";
    navigator.geolocation.getCurrentPosition(function(pos){
      STORE.edit(id, { lat:+pos.coords.latitude.toFixed(6), lng:+pos.coords.longitude.toFixed(6) });
      shopToast("Got it. The rider can see your door now.");
    }, function(){ tp.textContent = "Location is off on this phone"; },
    { enableHighAccuracy:true, timeout:15000, maximumAge:60000 });
  };
}

/* one line under the customer's map: how far, how fresh */
function trackLine(o){
  if(!o.lat) return "Rider left the kitchen \u00b7 " + staleness(o.rAt).txt +
    '<br><button class="linky" id="trackPin">Share my location so you can see how far</button>';
  var km = kmBetween(o.lat, o.lng, o.rLat, o.rLng);
  var f = staleness(o.rAt);
  var e = etaFor(o);
  var where = (km < 0.2 ? "Almost at your door"
             : e && e.min ? e.km.toFixed(1) + " km by road \u00b7 about " + e.min + " min"
             : km < 1   ? Math.round(km*1000) + " m away"
                        : km.toFixed(1) + " km away");
  if(f.state !== "live") return "Last seen " + f.txt;
  var sb = stopsBefore(o);
  return (sb ? sb + " drop" + (sb > 1 ? "s" : "") + " before yours · " : "") + where + " · " + f.txt;
}

/* v405: the map is built ONCE per order and then kept. Every repaint of
   the order page (a status change, a rider ping, the autopilot) used to
   throw the map away and fit it again, so a customer who had zoomed in
   was yanked back about once a second. Now the live map is moved into
   the new page, its two pins move in place, and it only re-frames by
   itself until the person touches it (or taps the frame button). */
var TMAP_BOX = null, TMAP_ID = "", TMAP_HAND = false, TDEST = null;
function trackFollow(){
  if(!TMAP || TMAP_HAND || !TDOTS || !TDEST) return;
  try{
    var a = TDEST.getLatLng(), b = TDOTS.getLatLng();
    if(TMAP.getBounds().pad(-0.12).contains(a) && TMAP.getBounds().pad(-0.12).contains(b)) return;
    TMAP.fitBounds([a, b], { padding:[40,40], maxZoom:16 });
  }catch(e){}
}
function drawTrackMap(o){
  if(!el("trackmap") || !o.rLat) return;
  loadLeaflet().then(function(){
    var box = el("trackmap"); if(!box) return;
    var LF = window.L;
    o = STORE.order(o.id) || o;
    if(!o.rLat) return;

    /* The second pin is the customer's door when we have it. When
       we do not, it is the kitchen, and it says so - a "You" pin
       standing on the restaurant is a lie the customer catches. */
    var known = !!(o.lat && o.lng);
    var dest = known ? [o.lat, o.lng] : [HOME.lat, HOME.lng];
    var dHtml = '<span class="dot" style="background:' + (known ? "#E4705A" : "#1B2410") + '"></span>' +
                '<span class="tag">' + (known ? "You" : "Hayat") + '</span>';
    var r = o.riderId ? STORE.rider(o.riderId) : null;
    var rHtml = '<span class="bikedot">🏍</span>' +
                '<span class="tag">' + esc(r ? shortName(r.name) : "Rider") + '</span>';
    var pop = "<b>" + esc(r ? r.name : "Your rider") + "</b><br>" + "last seen " + when(o.rAt);

    if(TMAP && TMAP_BOX && TMAP_ID === o.id && TDEST && TDOTS){
      if(TMAP_BOX !== box){ box.parentNode.replaceChild(TMAP_BOX, box); box = TMAP_BOX; try{ TMAP.invalidateSize(); }catch(e){} }
      TDEST.setLatLng(dest);
      if(TDEST._hh !== dHtml){ TDEST.setIcon(LF.divIcon({ className:"omark", html:dHtml, iconSize:null, iconAnchor:[7,7] })); TDEST._hh = dHtml; }
      TDOTS.setLatLng([o.rLat, o.rLng]);
      if(TDOTS._hh !== rHtml){ TDOTS.setIcon(LF.divIcon({ className:"omark bike", html:rHtml, iconSize:null, iconAnchor:[14,14] })); TDOTS._hh = rHtml; }
      try{ TDOTS.setPopupContent(pop); }catch(e){}
      trackFollow();
      drawRoute(o.id);
      return;
    }

    try{ if(box._leaflet_id){ box._leaflet_id = null; box.innerHTML = ""; } }catch(e){}
    if(TMAP){ try{ TMAP._animatingZoom = false; TMAP.remove(); }catch(e){} TMAP = null; }   /* another order's map, or its listeners pile up */
    TMAP = LF.map(box, { zoomControl:false, attributionControl:true, dragging:true });
    TMAP_BOX = box; TMAP_ID = o.id; TMAP_HAND = false;
    tameMap(TMAP, box);
    tileLayer(LF).addTo(TMAP);
    /* a finger or a wheel on the map = the person is looking somewhere; stop re-framing */
    ["pointerdown", "touchstart", "wheel"].forEach(function(k){
      box.addEventListener(k, function(){ TMAP_HAND = true; }, { passive:true });
    });

    TDEST = LF.marker(dest, { icon: LF.divIcon({ className:"omark", html:dHtml, iconSize:null, iconAnchor:[7,7] }) }).addTo(TMAP);
    TDEST._hh = dHtml;
    TDOTS = LF.marker([o.rLat, o.rLng], { zIndexOffset:500, icon: LF.divIcon({
      className:"omark bike", html:rHtml, iconSize:null, iconAnchor:[14,14] }) }).addTo(TMAP).bindPopup(pop);
    TDOTS._hh = rHtml;

    /* one button to see both pins again (and follow the rider again) */
    var fit = LF.control({ position:"topright" });
    fit.onAdd = function(){
      var d = LF.DomUtil.create("div", "leaflet-bar maphome");
      d.innerHTML = '<a href="#" title="Show the rider and you">⤢</a>';
      LF.DomEvent.on(d, "click", function(e){ LF.DomEvent.stop(e); TMAP_HAND = false;
        try{ TMAP.fitBounds([TDEST.getLatLng(), TDOTS.getLatLng()], { padding:[40,40], maxZoom:16 }); }catch(x){} });
      return d;
    };
    fit.addTo(TMAP);

    TMAP.fitBounds([dest, [o.rLat, o.rLng]], { padding:[40,40], maxZoom:16 });
    TLINE = null; drawRoute(o.id);
    watchSize(box, TMAP);
  }).catch(function(){});
}

/* How long ago a position was sent, and whether it can still be
   believed.

   A web page loses its GPS when the phone sleeps, so the dot on
   the office map stops moving while the rider keeps riding. A
   frozen dot that looks live is worse than no dot: the shop
   tells a customer "two minutes away" from a fix taken twenty
   minutes ago. So anything older than a minute says so. */
var FRESH_MS = 60000;

function staleness(at){
  if(!at) return { state:"none", txt:"no position yet" };
  var age = Date.now() - at;
  if(age < FRESH_MS)   return { state:"live",  txt:"just now" };
  if(age < 5 * 60000)  return { state:"stale", txt:Math.round(age/60000) + " min ago" };
  if(age < 60 * 60000) return { state:"cold",  txt:Math.round(age/60000) + " min ago" };
  return { state:"cold", txt:when(at) };
}

/* ============================================================
   MAKING A MAP BEHAVE INSIDE A SCROLLING PAGE
   ------------------------------------------------------------
   A Leaflet map swallows every gesture that lands on it. On a
   phone that means the page stops scrolling the moment your
   thumb crosses the map, which feels broken - because it is.

   So we do what Google's own embeds do:

     one finger   scrolls the page, and a hint says why
     two fingers  move the map
     wheel        scrolls the page
     ctrl + wheel zooms the map

   Nothing is taken away. Everything is still reachable, it
   just stops fighting the page.
   ============================================================ */
function tameMap(map, box){
  if(!map || !box) return;
  var LB = (window.L && window.L.Browser) || {};
  var touch = !!(LB.mobile || ("ontouchstart" in window) || navigator.maxTouchPoints > 0);

  /* ---- the hint that appears only when it is needed ---- */
  var hint = document.createElement("div");
  hint.className = "maphint";
  hint.textContent = touch ? "Use two fingers to move the map"
                           : "Hold ctrl and scroll to zoom";
  box.appendChild(hint);
  var hideJob = null;
  function flash(){
    hint.classList.add("on");
    clearTimeout(hideJob);
    hideJob = setTimeout(function(){ hint.classList.remove("on"); }, 1400);
  }
  function calm(){ clearTimeout(hideJob); hint.classList.remove("on"); }

  /* ---- the wheel ---- */
  map.scrollWheelZoom.disable();
  box.addEventListener("wheel", function(e){
    if(e.ctrlKey || e.metaKey){
      if(!map.scrollWheelZoom.enabled()) map.scrollWheelZoom.enable();
      calm();
    } else {
      if(map.scrollWheelZoom.enabled()) map.scrollWheelZoom.disable();
      flash();          /* the page scrolls; say why the map did not */
    }
  }, { passive:true });

  /* ---- fingers ---- */
  if(touch){
    map.dragging.disable();
    box.addEventListener("touchstart", function(e){
      if(e.touches.length > 1){ map.dragging.enable(); calm(); }
      else { map.dragging.disable(); }
    }, { passive:true });
    box.addEventListener("touchmove", function(e){
      if(e.touches.length === 1) flash();
    }, { passive:true });
    box.addEventListener("touchend", function(){
      if(!map._hayatHold) map.dragging.disable();
    }, { passive:true });
  }

  /* ---- back to the shop, always in reach ---- */
  var home = document.createElement("button");
  home.type = "button";
  home.className = "maphome";
  home.title = "Back to the restaurant";
  home.setAttribute("aria-label", "Back to the restaurant");
  home.innerHTML = "\u2302";
  home.onclick = function(){
    /* back to the standard picture: the shop and its three km */
    try{ frameMap(map, []); }catch(e){
      try{ map.setView([HOME.lat, HOME.lng], HOMEZOOM); }catch(err){}
    }
  };
  box.appendChild(home);

  /* ---- a way to give the map the whole gesture, deliberately ---- */
  var hold = document.createElement("button");
  hold.type = "button";
  hold.className = "maphold";
  hold.textContent = "Move the map";
  hold.setAttribute("aria-pressed", "false");
  hold.onclick = function(){
    map._hayatHold = !map._hayatHold;
    hold.classList.toggle("on", map._hayatHold);
    hold.setAttribute("aria-pressed", map._hayatHold ? "true" : "false");
    hold.textContent = map._hayatHold ? "Done" : "Move the map";
    box.classList.toggle("held", map._hayatHold);
    if(map._hayatHold){ map.dragging.enable(); map.scrollWheelZoom.enable(); calm(); }
    else { if(touch) map.dragging.disable(); map.scrollWheelZoom.disable(); }
  };
  box.appendChild(hold);

  return map;
}

/* ============================================================
   THE THREAD ON AN ORDER
   ------------------------------------------------------------
   The same component in all three consoles. Who is speaking is
   decided by who is signed in, never by which page you are on,
   so a rider cannot post as the restaurant.
   ============================================================ */
var VOICE = {
  office:   { t:"Restaurant", c:"vo" },
  rider:    { t:"Rider",      c:"vr" },
  customer: { t:"Customer",   c:"vc" }
};

/* how many messages an order carries, for the board */
/* the money, at a glance, on a card */
/* A rider's real state, from what they said and what their
   phone has actually been doing. "Available" a week ago with no
   position since is not available. */
/* Riders close the app between jobs; that is normal, not a fault.
   Silence only matters while they are carrying something (15 min),
   and only a whole shift of silence (3 h) switches them off. */
var QUIET_MIN = 15, OFF_MIN = 180;
function riderSeen(r){ return Math.max(r.seen || 0, r.at || 0); }
function riderState(r){
  if(!r) return { k:"gone", t:"unknown" };
  if(!r.uid && !r.claimedAt) return { k:"gone", t:"not signed in" };
  if(r.avail === false)      return { k:"off",  t: r.offAuto ? "off \u2014 app closed since " + (riderSeen(r) ? when(riderSeen(r)) : "sign-in") + " \u00b7 back on when it opens" : "off duty" };
  var seen = riderSeen(r), quiet = seen && Date.now() - seen > QUIET_MIN * 60000;
  var onJob = STORE.orders().some(function(o){ return o.riderId === r.id && (o.status === "assigned" || o.status === "on_way"); });
  if(quiet && onJob)
    return { k:"gone", t:"not reachable \u00b7 last seen " + staleness(seen).txt, lost:true };

  var carrying = STORE.orders().filter(function(o){
    return o.riderId === r.id &&
           (o.status === "assigned" || o.status === "on_way");
  });
  if(carrying.length){
    var newest = carrying.reduce(function(a,o){
      return (o.rAt || 0) > (a.rAt || 0) ? o : a;
    }, carrying[0]);
    var f = staleness(newest.rAt);
    return { k: f.state === "live" ? "busy" : "quiet",
             t: carrying.length + (carrying.length > 1 ? " deliveries" : " delivery") +
                " · " + f.txt,
             lat: newest.rLat, lng: newest.rLng, at: newest.rAt,
             jobs: carrying };
  }
  return { k:"free", t: (r.avail ? "free" : "free \u00b7 not marked available") +
             (quiet ? " \u00b7 app closed " + staleness(seen).txt : ""),
           jobs: [] };
}

function payTag(o){
  if(o.status !== "delivered" && !o.paid) return "";
  return o.paid
    ? '<span class="ptag on" title="' + esc(payWord(o) + (o.paidAmt != null ? " · " + rupee(o.paidAmt) : "")) + '">\u2713 ' + esc(o.payMode === "credit" ? "credit" : "paid") + '</span>'
    : '<button class="ptag off" data-paysheet="' + esc(o.id) + '" title="Take the money">unpaid \u203A</button>';
}

/* Taking the money, from the card: the amount is already typed,
   two buttons say how it came. Change the amount only if it did. */
function paySheet(id){
  var o = STORE.order(id); if(!o) return;
  var old = el("paySheet"); if(old) old.remove();
  var u = upiCfg();
  var box = document.createElement("div");
  box.className = "sheetwrap"; box.id = "paySheet";
  box.innerHTML =
    '<div class="sheet pay">' +
      '<div class="sheeth"><b>' + esc(o.name || prettyPhone(o.phone)) + ' \u00b7 ' + esc(o.id) + '</b>' +
        '<button class="linky" id="payX">Cancel</button></div>' +
      '<label class="payamt"><span>\u20B9</span><input id="payAmt" type="number" inputmode="numeric" value="' + (o.total || 0) + '"></label>' +
      '<div class="payrow">' +
        '<button class="shopbtn big" id="payCash">Cash</button>' +
        (u ? '<button class="shopbtn big ghost" id="payUpi">UPI</button>' : '') +
      '</div>' +
      '<p class="shopnote">Tap what came in. Fix the number first only if it was different.</p>' +
    '</div>';
  document.body.appendChild(box);
  var close = function(){ box.remove(); };
  var take = function(mode){
    var amt = Number(el("payAmt").value);
    if(!(amt >= 0)){ shopToast("That is not an amount."); return; }
    STORE.setPaid(id, true, mode, amt);
    close();
    shopToast(rupee(amt) + " " + (mode === "upi" ? "by UPI" : "cash") + " \u2014 done.");
  };
  el("payX").onclick = close;
  box.onclick = function(e){ if(e.target === box) close(); };
  el("payCash").onclick = function(){ take("cash"); };
  var pu = el("payUpi"); if(pu) pu.onclick = function(){ take("upi"); };
  onEnter(el("payAmt"), function(){ take("cash"); });
  setTimeout(function(){ try{ el("payAmt").select(); }catch(e){} }, 50);
}

function noteTag(o){
  var n = (o.notes || []).length;
  return n ? '<span class="nbadge" title="' + n + ' message' + (n>1?'s':'') +
             '">\uD83D\uDCAC ' + n + '</span>' : '';
}

/* What someone has typed but not yet sent, kept per order.
   Belt and braces beside isTyping(): if a repaint does slip
   through, the words are still there afterwards. */
var DRAFT = {};

function noteThread(o, placeholder){
  var notes = (o.notes || []).slice().sort(function(a,b){ return a.at - b.at; });
  return '<div class="notes">' +
    '<div class="noteshead">Messages</div>' +
    (notes.length
      ? notes.map(function(n){
          var v = VOICE[n.by] || VOICE.customer;
          return '<div class="note ' + v.c + '">' +
            '<div class="nwho"><b>' + esc(v.t) + '</b>' +
            (n.name ? ' <span class="nrole">' + esc(n.name) + '</span>' : '') +
            '<span class="nat">' + when(n.at) + '</span></div>' +
            '<p>' + esc(n.text) + '</p></div>';
        }).join("")
      : '<p class="shopnote nonotes">Nothing here yet.</p>') +
    '<div class="notebox">' +
      '<textarea class="fld" id="noteTxt" rows="2" placeholder="' +
        esc(placeholder || "Write a message\u2026") + '">' +
        esc(DRAFT[o.id] || "") + '</textarea>' +
      '<button class="shopbtn small" id="noteAdd">Send</button>' +
    '</div>' +
  '</div>';
}

function wireNotes(main, id, after){
  var box = el("noteTxt"), btn = el("noteAdd");
  if(!box || !btn) return;

  /* if they were mid-sentence when something redrew the page,
     put the caret back where they left it */
  if(DRAFT[id]){
    try{ box.setSelectionRange(box.value.length, box.value.length); }catch(e){}
  }
  box.addEventListener("input", function(){
    if(box.value) DRAFT[id] = box.value; else delete DRAFT[id];
  });

  var send = function(){
    var t = box.value.trim();
    if(!t){ box.focus(); return; }
    STORE.say(id, t);
    box.value = "";
    delete DRAFT[id];
    if(after) after();
  };
  btn.onclick = send;
  box.addEventListener("keydown", function(e){
    /* Enter sends, Shift+Enter makes a new line - what everyone
       already expects from every chat they use */
    if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); send(); }
  });
}

/* ============================================================
   BUSINESS
   ============================================================ */
function unlocked(){ try{ return sessionStorage.getItem("hayat_admin")==="1"; }catch(e){ return false; } }

/* ------------------------------------------------------------
   The staff door.

   One door, several rooms. A page says which roles it is for;
   the dropdown shows only the people who hold one of them, and
   the code is still checked by the rules rather than here, so
   reading this file tells an attacker nothing.

   Who you are lives in staff/<uid>, written when you sign in
   and read back on every boot. That is what makes a waiter
   still a waiter after the tablet sleeps - the old build only
   remembered the office, and only until the tab closed.

   With Firebase down the passcode still opens the office, so
   the demo runs on one machine with no network. It opens
   nothing else: a counter with no database has nothing to
   write to, and a cleaner with no database has no list.
   ------------------------------------------------------------ */
function roleName(r){
  return { office:"Office", captain:"Captain", waiter:"Waiter",
           kitchen:"Kitchen", cleaner:"Cleaner" }[r] || r;
}

/* "office, captains and waiters" - a door reads better naming
   the people it is for than listing role keys joined by "or". */
function rolePhrase(roles){
  var many = { office:"the office", captain:"captains", waiter:"waiters",
               kitchen:"the kitchen", cleaner:"cleaners" };
  var w = roles.map(function(r){ return many[r] || roleName(r); });
  if(w.length === 1) return w[0];
  return w.slice(0, -1).join(", ") + " and " + w[w.length - 1];
}

function hasRoleNow(roles){
  if(unlocked() || STORE.isOffice()) return true;          /* the office opens every door */
  return roles.indexOf(ME.role) >= 0;
}

function gate(main, then){ return gateRoles(main, ["office"], then); }

/* set once the 4-second "Connecting…" wait has passed (was never declared: under "use strict" the gate threw) */
var GATE_WAITED = false;
function gateRoles(main, roles, then){
  if(hasRoleNow(roles)) return then();

  var wantsOffice = roles.indexOf("office") >= 0;
  var title = rolePhrase(roles);

  /* Signed in as somebody, just not somebody who belongs here.
     Say so, rather than showing a sign-in box to a person who
     is already signed in - that reads as a bug, and they will
     type their code again and watch it fail. */
  if(ME.ready && isCrewRole(ME.role)){
    main.innerHTML = shell("Staff only",
      '<p class="shopsub">You are signed in as <b>' + esc(ME.name || roleName(ME.role)) +
        '</b> (' + esc(roleName(ME.role)) + '). This screen is for ' + esc(title) + '.</p>' +
      '<button class="shopbtn ghost" id="gateOut">Sign in as somebody else</button>');
    el("gateOut").onclick = function(){ STORE.signOutCrew(); };
    return;
  }

  var cfg = C().firebase && C().firebase.projectId;
  if(cfg && !STORE.live() && !STORE.fault() && !GATE_WAITED){
    main.innerHTML = shell("Staff only", '<p class="shopsub">Connecting…</p>');
    var waitFrom = location.hash;
    setTimeout(function(){
      GATE_WAITED = true;
      if(location.hash !== waitFrom) return;   /* they went elsewhere meanwhile: do not paint this door over it */
      if(!hasRoleNow(roles) && el("main")) gateRoles(main, roles, then);
      else if(el("main")) then();
    }, 4000);
    return;
  }

  /* ---- no database ---------------------------------------- */
  if(!STORE.live()){
    if(!wantsOffice){
      main.innerHTML = shell("Staff only",
        '<p class="shopsub">This screen needs the restaurant’s database, and it ' +
        'cannot be reached right now. Try again when the connection is back.</p>' +
        '<button class="shopbtn ghost" data-go="#/">Back to the menu</button>');
      return;
    }
    main.innerHTML = shell("Staff only",
      '<input class="fld" id="pw" type="password" placeholder="Passcode" inputmode="numeric">' +
      '<button class="shopbtn" id="pwGo">Unlock</button>' +
      '<p class="shopnote">Offline. This unlocks the copy held on this ' +
      'device only — nothing here reaches the restaurant.</p>');
    var unlock = function(){
      if(el("pw").value.trim() === PASSCODE()){
        try{ sessionStorage.setItem("hayat_admin","1"); }catch(e){}
        then();
      } else shopToast("Wrong passcode.");
    };
    el("pwGo").onclick = unlock;
    onEnter(el("pw"), unlock);
    el("pw").focus();
    return;
  }

  /* ---- the real door -------------------------------------- */
  main.innerHTML = shell("Staff sign-in",
    '<p class="shopsub">This screen is for ' + esc(title) + '.</p>' +
    '<div id="crewWrap"><p class="shopnote">Loading…</p></div>');

  /* The crew list is a cloud read, and a tablet on a slow
     connection gives somebody time to walk off to another page
     before it lands. Without this the sign-in box would paint
     itself over wherever they went. */
  var cameFrom = location.hash;
  STORE.crew().then(function(people){
    if(location.hash !== cameFrom || !document.body.contains(main)) return;
    /* Somebody with no role on the list is from before roles
       existed, so no door can tell; offer them everywhere and
       let the rules decide, which is the only thing that can. */
    var list = people.filter(function(p){ return !p.role || roles.indexOf(p.role) >= 0; });

    /* No crew set up yet? Fall back to the code rather than
       locking the office out of its own board. A staff door that
       can refuse everybody is worse than a weak one. */
    if(!people.length && wantsOffice){
      el("crewWrap").innerHTML =
        '<input class="fld" id="pw" type="password" inputmode="numeric" ' +
          'autocomplete="off" placeholder="Admin code">' +
        '<button class="shopbtn" id="pwGo">Unlock</button>' +
        '<p class="shopnote">No staff list yet, so this is the shared code. ' +
        'Open the Cleaning page as office → <b>Staff &amp; codes</b> to give ' +
        'each person their own.</p>';
      var un = function(){
        if(el("pw").value.trim() === PASSCODE()){
          try{ sessionStorage.setItem("hayat_admin","1"); }catch(e){}
          then();
        } else shopToast("Wrong code.");
      };
      el("pwGo").onclick = un;
      onEnter(el("pw"), un);
      el("pw").focus();
      return;
    }

    if(!list.length){
      el("crewWrap").innerHTML =
        '<p class="shopsub">Nobody is set up as ' + esc(title) + ' yet.</p>' +
        '<p class="shopnote">Open the Cleaning page as office → <b>Staff &amp; codes</b>, ' +
        'add the person and give them that role. They get a six-digit code to sign in with.</p>' +
        '<button class="shopbtn ghost" data-go="#/">Back to the menu</button>';
      return;
    }

    el("crewWrap").innerHTML =
      '<select class="fld" id="crewWho">' +
        list.map(function(p){
          return '<option value="' + esc(p.id) + '" data-role="' + esc(p.role || "") + '">' +
                 esc(p.name) + (p.role ? ' · ' + esc(roleName(p.role)) : '') + '</option>';
        }).join("") +
      '</select>' +
      '<input class="fld" id="crewCode" type="password" inputmode="numeric" ' +
        'autocomplete="off" placeholder="Your code">' +
      '<button class="shopbtn" id="crewGo">Sign in</button>' +
      '<p class="shopnote" id="crewNote">Once per device. Ask Majid if you do not have a code.</p>';

    var busy = false;
    var go = function(){
      if(busy) return;
      var sel = el("crewWho");
      var opt = sel.options[sel.selectedIndex];
      var who = sel.value, code = el("crewCode").value.trim();
      var name = opt ? opt.text.split(" · ")[0] : who;
      /* the list usually names the role; if it is an old entry
         that does not, try each role this door accepts and let
         the rules say which one is true */
      var known = opt && opt.dataset.role;
      var tryRoles = known ? [known] : roles.slice();
      if(!code){ el("crewCode").focus(); return; }
      busy = true;
      el("crewGo").textContent = "Checking…";
      STORE.signInCrew(who, code, tryRoles, name).then(function(){
        if(hasRoleNow(roles)) return then();
        busy = false;
        el("crewGo").textContent = "Sign in";
        el("crewNote").textContent = "That code works, but not for this screen.";
      }).catch(function(){
        busy = false;
        el("crewGo").textContent = "Sign in";
        el("crewCode").value = "";
        el("crewCode").focus();
        el("crewNote").textContent = "That code did not match. Try again.";
      });
    };
    el("crewGo").onclick = go;
    onEnter(el("crewCode"), go);
    onEnter(el("crewWho"), go);
    el("crewCode").focus();
  });
}

function viewAdmin(main){
  gate(main, function(){ paintAdmin(main); });
}

/* Somebody on a new phone asking for their own orders back.
   The office decides: recognise them and approve, or WhatsApp a
   code for them to read back. One tap either way - a wa.me link
   fills the message in, it can never send it by itself. */
function seenBar(){
  var q = STORE.waiting();
  if(!q.length) return "";
  return '<div class="seenbar">' + q.map(function(v){
    var c = STORE.customer(v.id);
    return '<div class="seenrow">' +
      '<div class="st"><b>' + esc(c && c.name ? c.name : prettyPhone(v.phone)) + '</b>' +
        '<small>wants their past orders on a new phone' +
        (c ? " \u00b7 " + custOrders(v.id).length + " on file" : " \u00b7 not in the book") +
        (v.code ? " \u00b7 code " + esc(v.code) + " sent" : "") + '</small></div>' +
      (v.code
        ? '<a class="linky" target="_blank" rel="noopener" href="' +
          esc(wa(v.phone, "Hayat \u2014 your code is " + v.code +
               "\n\nType it into the app to see your past orders.")) +
          '">Send again</a>'
        : '<button class="linky" data-sendcode="' + esc(v.id) + '">WhatsApp a code</button>') +
      '<button class="linky go" data-approve="' + esc(v.id) + '">Approve</button>' +
      '<button class="linky warn" data-refuse="' + esc(v.id) + '">No</button>' +
    '</div>';
  }).join("") + '</div>';
}

function wireSeen(main){
  main.querySelectorAll("[data-sendcode]").forEach(function(b){
    b.onclick = function(){
      var id = b.dataset.sendcode;
      var code = STORE.issueCode(id);
      var v = STORE.verifyRow(id);
      if(!code || !v) return;
      window.open(wa(v.phone, "Hayat \u2014 your code is " + code +
        "\n\nType it into the app to see your past orders."), "_blank");
      shopToast("Code " + code + " \u2014 tap send in WhatsApp.");
    };
  });
  main.querySelectorAll("[data-approve]").forEach(function(b){
    b.onclick = function(){
      var n = STORE.approveSight(b.dataset.approve);
      shopToast(n ? ("Approved \u2014 " + n + " order" + (n>1?"s":"") + " linked.")
                  : "Approved.");
    };
  });
  main.querySelectorAll("[data-refuse]").forEach(function(b){
    b.onclick = function(){ STORE.dropSight(b.dataset.refuse); shopToast("Dismissed."); };
  });
}

/* ------------------------------------------------------------
   THE BUSINESS DAY

   The shop opens at eleven and closes at one in the morning, so
   "today" on the board is not midnight to midnight - an order
   delivered at half past midnight belongs to the evening that
   is still going. The day starts at 05:00; before that,
   we are still in yesterday's.
   ------------------------------------------------------------ */
/* (shiftStart() was folded into dayStartOf(Date.now()) below) */

/* Delivered and settled, and from a day that is over: off the
   board. It is still in the book and the list; the board is for
   what is happening, not what happened. Unpaid stays until it is
   paid, because unpaid is still happening. */
/* Delivered and paid is finished; it leaves the board the moment
   the money is marked and lives in the Day ledger. Unpaid stays,
   because unpaid is still happening. */
function onBoard(o){
  if(o.status === "cancelled") return false;
  if(o.status !== "delivered") return true;
  return !o.paid;
}

/* ---- the Day ledger: everything that happened, one day at a time.
   A business day starts at 05:00, so a delivery at half past
   midnight belongs to the evening still going. */
var DAYSEL = null;                                  /* start-of-day ms; null = today */
/* a fixed 05:00 local cut, the same as captain.js (BH0), the owner app and the cleaning log - not opening time */
function openHourMin(){ return [5, 0]; }
function ymdLocal(ts){ var d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function dayStartOf(ts){
  var hm = openHourMin(), d = new Date(ts);
  d.setHours(hm[0], hm[1], 0, 0);
  if(d.getTime() > ts) d.setDate(d.getDate() - 1);
  return d.getTime();
}
function dayLabel(start){
  var t = dayStartOf(Date.now());
  if(start === t) return "Today";
  if(start === t - 86400000) return "Yesterday";
  return new Date(start).toLocaleDateString(undefined, { weekday:"short", day:"numeric", month:"short" });
}
function orderDayAt(o){
  var d = (o.log || []).filter(function(l){ return l.s === "delivered"; }).pop();
  return o.paidAt || (d && d.at) || o.at;
}
/* ---- BACKUP --------------------------------------------------
   Firestore keeps everything; this is the copy for the drawer. One
   JSON with every collection, or one month of orders. Saved by the
   browser to Downloads; nothing is removed from Firestore. */
function monthKey(ts){ var d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
function saveJson(name, data){
  var blob = new Blob([JSON.stringify(data, null, 1)], { type:"application/json" });
  var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
function backupAll(){
  var stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  saveJson("hayat-backup-" + stamp + ".json", {
    made: Date.now(), site: base(),
    orders: DB.orders, customers: DB.customers, riders: DB.riders, menus: DB.menus, crowd: DB.crowd, verify: DB.verify
  });
  return Object.keys(DB.orders).length;
}
function backupMonth(m){
  var list = STORE.orders().filter(function(o){ return monthKey(o.at) === m; });
  saveJson("hayat-orders-" + m + ".json", { month:m, made:Date.now(), count:list.length, orders:list });
  return list.length;
}

function dayLedger(orders){
  var start = DAYSEL == null ? dayStartOf(Date.now()) : DAYSEL, end = start + 86400000;
  var looking = false;
  var rows = orders.filter(function(o){ var t = orderDayAt(o); return t >= start && t < end; })
    .sort(function(a,b){ return orderDayAt(b) - orderDayAt(a); });
  var done = rows.filter(function(o){ return o.status === "delivered"; });
  var sum = function(list){ return list.reduce(function(n,o){ return n + (o.paid && o.paidAmt != null ? o.paidAmt : (o.total || 0)); }, 0); };
  var cash = done.filter(function(o){ return o.paid && o.payMode !== "upi"; });
  var upi  = done.filter(function(o){ return o.paid && o.payMode === "upi"; });
  var open = done.filter(function(o){ return !o.paid; });
  var canc = rows.filter(function(o){ return o.status === "cancelled"; });
  var DS = daySales(start);
  var tile = function(n, t, cls){ return '<div class="dtile' + (cls ? " " + cls : "") + '"><b>' + n + '</b><small>' + t + '</small></div>'; };
  return '<div class="conscroll ledger">' +
    '<div class="dayhead">' +
      '<button class="mini ghostmini" data-day="-1" title="Earlier">\u2039</button>' +
      '<b class="daylbl">' + esc(dayLabel(start)) + '</b>' +
      '<button class="mini ghostmini" data-day="1" title="Later"' + (start >= dayStartOf(Date.now()) ? ' disabled' : '') + '>\u203A</button>' +
      (DAYSEL != null ? '<button class="linky" data-day="0">Today</button>' : '') +
      '<input type="date" class="fld daypick" id="dayPick" value="' + ymdLocal(start) + '">' +
    '</div>' +
    '<div class="dtiles">' +
      tile(done.length, "delivered") + tile(rupee(sum(done)), "takings") +
      tile(rupee(DS.cash), "cash") + tile(rupee(DS.upi), "UPI") + (DS.card ? tile(rupee(DS.card), "card") : "") + (DS.credit ? tile(rupee(DS.credit), "credit", "warn") : "") +
      tile(rupee(sum(open)), "unpaid \u00b7 " + open.length, open.length ? "warn" : "") +
      (canc.length ? tile(canc.length, "cancelled", "dim") : "") +
    '</div>' +
    '<p class="shopnote left"><a class="linky" href="#/admin/cash">Counter \u2192 float, cash in / out, close the day</a></p>' +
    backupBar() +
    (rows.length
      ? '<div class="lines">' + rows.map(function(o){
          var r = o.riderId ? STORE.rider(o.riderId) : null;
          return '<div class="line drow s-' + esc(o.status) + '">' +
            '<span class="dt">' + when(orderDayAt(o)) + '</span>' +
            '<div class="ln"><b>' + esc(o.name || prettyPhone(o.phone)) + '</b>' +
              '<small>' + esc(orderLine(o)) + (r ? ' \u00b7 \uD83C\uDFCD ' + esc(shortName(r.name)) : '') + '</small></div>' +
            '<span class="dtot">' + rupee(o.paid && o.paidAmt != null ? o.paidAmt : o.total) + '</span>' +
            (o.status === "cancelled" ? '<span class="ptag dim">cancelled</span>'
              : o.status === "delivered" ? payTag(o)
              : '<span class="ptag live">' + esc(STEP[o.status].t) + '</span>') +
            '<a class="qbtn ed" href="#/admin/o/' + esc(o.id) + '">' + esc(o.id) + '</a>' +
          '</div>';
        }).join("") + '</div>'
      : '<p class="shopsub">Nothing on this day.</p>') +
  '</div>';
}

/* a copy for the drawer: everything, or one month */
function backupBar(){
  var months = {}; STORE.orders().forEach(function(o){ months[monthKey(o.at)] = (months[monthKey(o.at)] || 0) + 1; });
  var keys = Object.keys(months).sort().reverse();
  return '<div class="archbar"><b>Backup \u00b7 a JSON copy on this computer</b>' +
    '<span class="archm"><button class="linky go" data-backup="all">Everything (' + Object.keys(DB.orders).length + ' orders + customers, riders, menus)</button></span>' +
    keys.slice(0, 6).map(function(m){
      return '<span class="archm">' + m + ' \u00b7 ' + months[m] + ' <button class="linky" data-backup="' + m + '">Download</button></span>';
    }).join("") +
    '<small>Saved to Downloads. Firestore keeps everything; this is the copy for the drawer.</small></div>';
}

/* what the day has done so far */
function takings(orders){
  var since = dayStartOf(Date.now());
  var t = { n:0, sum:0, paid:0, open:0, openSum:0 };
  orders.forEach(function(o){
    if(o.status === "cancelled") return;
    if(o.status !== "delivered" && o.status !== "cancelled"){ t.open++; t.openSum += (o.total || 0); }
    if(o.at < since && o.status !== "delivered") return;
    var when = (o.log || []).filter(function(l){ return l.s === "delivered"; }).pop();
    var at = when ? when.at : o.at;
    if(at < since) return;
    t.n++; t.sum += (o.total || 0);
    if(o.paid) t.paid += (o.total || 0);
  });
  return t;
}

/* A rider whose phone has said nothing for an hour is switched off
   by the office, automatically, so the assign sheet stops offering
   them. The phone switches them back on when it speaks again. */
function tendRiders(riders){
  riders.forEach(function(r){
    if(r.avail === false || r.off) return;
    var seen = riderSeen(r);
    if(seen && Date.now() - seen > OFF_MIN * 60000) STORE.setAvailable(r.id, false, "auto");
  });
}
/* the cash a rider is carrying today, and what they still have to collect */
function pouchOf(r){
  var since = dayStartOf(Date.now()), cash = 0, due = 0, n = 0;
  STORE.orders().forEach(function(o){
    if(o.riderId !== r.id) return;
    if(o.status === "delivered" && o.at >= since && o.paid && o.payMode === "cash"){ cash += o.total || 0; n++; }
    if((o.status === "assigned" || o.status === "on_way") || (o.status === "delivered" && !o.paid && o.at >= since)) due += o.total || 0;
  });
  return { cash:cash, due:due, n:n };
}
/* Who is already going that way. For each rider with a live trip,
   the nearest of their drop pins to this order's pin. Under two
   kilometres is a bundle worth suggesting. */
function bundleFor(o){
  if(!o || !o.lat) return [];
  var out = [];
  STORE.riders().forEach(function(r){
    var jobs = STORE.orders().filter(function(x){ return x.riderId === r.id && x.id !== o.id && (x.status === "assigned" || x.status === "on_way") && x.lat; });
    if(!jobs.length) return;
    var best = null;
    jobs.forEach(function(x){ var km = kmBetween(o.lat, o.lng, x.lat, x.lng); if(!best || km < best.km) best = { km:km, job:x }; });
    if(best && best.km <= 2) out.push({ r:r, km:best.km, job:best.job, jobs:jobs.length });
  });
  return out.sort(function(a,b){ return a.km - b.km; });
}
/* ============================================================
   DELIVERY AUTOPILOT (v400)
   Three steps the office used to do by hand, each with its own
   switch in Riders -> Delivery autopilot (settings/dispatch):

     kitchen  an accepted online order shows on the kitchen screen
              (STORE.setStatus writes its KOT). The kitchen's Ready
              tap writes readyAt on the order (kds.html).
     assign   a ready delivery is given to a free rider by this
              office screen. OFF until Majid switches it on.
     group    ready orders within "km" of each other ride together,
              up to "max" drops. A ready order waits up to "wait"
              minutes for a neighbour that is still cooking.

   Only an office screen runs it. Two office screens reach the
   same answer from the same orders (riders are picked in a fixed
   order), so they do not fight.
   ============================================================ */
function kitchenState(o){
  if(!o || o.status !== "accepted" || !o.kitchenAt) return "";
  return o.readyAt ? "ready" : "cooking";
}
function riderLive(riderId){
  return STORE.orders().filter(function(o){ return o.riderId === riderId && (o.status === "assigned" || o.status === "on_way"); });
}
/* the shortest way round: every order of the drops tried when there are few, nearest-next when there are many; no pin = last */
function bestDropOrder(start, jobs){
  var pinned = jobs.filter(function(o){ return o.lat && o.lng; }), blind = jobs.filter(function(o){ return !(o.lat && o.lng); });
  var len = function(list){ var d = 0, la = start.lat, ln = start.lng; list.forEach(function(o){ d += kmBetween(la, ln, o.lat, o.lng); la = o.lat; ln = o.lng; }); return d; };
  var best = pinned.slice();
  if(pinned.length > 1 && pinned.length <= 6){
    var bestD = Infinity;
    (function walk(done, left){
      if(!left.length){ var d = len(done); if(d < bestD - 1e-9){ bestD = d; best = done; } return; }
      left.forEach(function(o, i){ walk(done.concat([o]), left.slice(0, i).concat(left.slice(i + 1))); });
    })([], pinned.slice().sort(function(a,b){ return String(a.id).localeCompare(String(b.id)); }));
  } else if(pinned.length > 6){
    var left = pinned.slice(), at = start; best = [];
    while(left.length){ left.sort(function(a,b){ return kmBetween(at.lat, at.lng, a.lat, a.lng) - kmBetween(at.lat, at.lng, b.lat, b.lng); }); at = left.shift(); best.push(at); }
  }
  return best.concat(blind);
}
/* number a rider's live jobs as one trip: stop 1 of 3, 2 of 3... One job is not a trip. */
function tripResequence(riderId){
  var jobs = riderLive(riderId);
  if(!jobs.length) return [];
  if(jobs.length < 2){ if(jobs[0].trip) STORE.tag(jobs[0].id, { trip:null, tripSeq:null, tripN:null }); return jobs; }
  var r = STORE.rider(riderId), out = jobs.some(function(o){ return o.status === "on_way"; });
  var start = (out && r && r.lat && staleness(r.at).state === "live") ? { lat:r.lat, lng:r.lng } : HOME;
  var seq = bestDropOrder(start, jobs);
  /* the same name whichever office screen works it out: the trip already running, else T + the first order id */
  var byId = jobs.slice().sort(function(a,b){ return String(a.id).localeCompare(String(b.id)); });
  var trip = (byId.filter(function(o){ return o.trip; })[0] || {}).trip || ("T" + byId[0].id);
  seq.forEach(function(o, i){
    if(o.trip !== trip || o.tripSeq !== i + 1 || o.tripN !== seq.length) STORE.tag(o.id, { trip:trip, tripSeq:i + 1, tripN:seq.length });
  });
  return seq;
}
function stopsBefore(o){
  if(!o || !o.trip || !o.tripSeq) return 0;
  return STORE.orders().filter(function(x){ return x.trip === o.trip && x.id !== o.id && (x.status === "assigned" || x.status === "on_way") && (x.tripSeq || 0) < o.tripSeq; }).length;
}
var DISPATCH_BUSY = false, DISPATCH_HOLD = {}, DISPATCH_DUE = null;
function dispatchTick(){
  var S = STORE.dispatchSettings();
  if(!S.assign || DISPATCH_BUSY) return 0;
  if(FB ? (ME.role !== "office" || !LIVE) : myVoice() !== "office") return 0;
  DISPATCH_BUSY = true;
  var made = 0;
  try{
    var now = Date.now(), km = +S.km || 1.5, max = Math.max(1, Math.min(6, Math.round(+S.max || 3))),
        wait = Math.max(0, +S.wait || 0) * 60000, group = S.group !== false;
    var pool = STORE.orders().filter(function(o){
      return o.status === "accepted" && !o.riderId && o.kitchenAt && !walkIn(o) && (o.lines || []).length; });
    var ready = pool.filter(function(o){ return o.readyAt; }).sort(function(a,b){ return a.readyAt - b.readyAt || String(a.id).localeCompare(String(b.id)); });
    var cooking = pool.filter(function(o){ return !o.readyAt; });
    var near = function(a, b){ return !!(a.lat && b.lat) && kmBetween(a.lat, a.lng, b.lat, b.lng) <= km; };
    var d0 = dayStartOf(now), doneBy = {};
    STORE.orders().forEach(function(o){ if(o.status === "delivered" && o.riderId && o.at >= d0) doneBy[o.riderId] = (doneBy[o.riderId] || 0) + 1; });
    var riders = STORE.riders().filter(function(r){ return !r.off && r.avail !== false; })
      .sort(function(a,b){ return (doneBy[a.id] || 0) - (doneBy[b.id] || 0) || String(a.id).localeCompare(String(b.id)); });
    var free = riders.filter(function(r){ return riderState(r).k === "free"; });
    var used = {}, hold = {};
    ready.forEach(function(seed){
      if(used[seed.id]) return;
      var cl = [seed];
      if(group) ready.filter(function(x){ return x !== seed && !used[x.id] && near(seed, x); })
        .sort(function(a,b){ return kmBetween(seed.lat, seed.lng, a.lat, a.lng) - kmBetween(seed.lat, seed.lng, b.lat, b.lng); })
        .forEach(function(x){ if(cl.length < max) cl.push(x); });
      cl.forEach(function(x){ used[x.id] = 1; });
      /* a neighbour is still on the stove: wait for it, but not for ever */
      var first = Math.min.apply(null, cl.map(function(x){ return x.readyAt; }));
      var mate = group && cl.length < max && wait > 0 && now - first < wait ? cooking.filter(function(c){ return near(seed, c); })[0] : null;
      if(mate){ cl.forEach(function(x){ hold[x.id] = { until:first + wait, name:mate.name || mate.id }; }); return; }
      /* a rider still loading at the shop for the same area takes it along; else the next free rider */
      var r = null;
      if(group) r = riders.filter(function(x){ var j = riderLive(x.id);
        return j.length && j.length + cl.length <= max && j.every(function(y){ return y.status === "assigned"; }) && j.some(function(y){ return near(seed, y); }); })[0] || null;
      if(!r) r = free.shift() || null;
      if(!r){ cl.forEach(function(x){ hold[x.id] = { until:0, name:"" }; }); return; }      /* nobody free: it stays ready, the next change tries again */
      cl.forEach(function(o){ if(STORE.setStatus(o.id, "assigned", { riderId:r.id, autoAt:now })) made++; });
      tripResequence(r.id);
      try{ shopToast(r.name + " takes " + (cl.length > 1 ? cl.length + " drops in one trip" : (cl[0].name || cl[0].id)) + "."); }catch(e){}
    });
    DISPATCH_HOLD = hold;
  }catch(e){ try{ console.warn("dispatch", e); }catch(x){} }
  DISPATCH_BUSY = false;
  return made;
}
function dispatchSoon(){
  if(DISPATCH_DUE) return;
  DISPATCH_DUE = setTimeout(function(){ DISPATCH_DUE = null; dispatchTick(); }, 600);
}
/* the line on an office card that says where the food is */
function kitchenChip(o){
  var k = kitchenState(o);
  if(!k) return "";
  if(k === "cooking") return '<div class="kchip cooking">🍳 In the kitchen · ' + Math.max(0, Math.round((Date.now() - o.kitchenAt) / 60000)) + ' min</div>';
  var h = DISPATCH_HOLD[o.id], auto = STORE.dispatchSettings().assign && !walkIn(o);
  var why = !auto ? "" : !h ? " · finding a rider" : h.until
    ? " · waiting up to " + Math.max(1, Math.ceil((h.until - Date.now()) / 60000)) + " min for " + shortName(h.name) + "’s order nearby"
    : " · no rider free yet";
  return '<div class="kchip ready">✅ Ready' + (walkIn(o) ? "" : " · packed") + esc(why) + '</div>';
}
function tripTag(o){
  return (o.trip && o.tripN > 1 && (o.status === "assigned" || o.status === "on_way"))
    ? '<span class="triptag">Trip · stop ' + o.tripSeq + ' of ' + o.tripN + '</span>' : "";
}
/* Riders -> Delivery autopilot: the switches */
function dispatchCard(){
  var S = STORE.dispatchSettings();
  var tg = function(k, t, sub){ var on = !!S[k]; return '<button class="opt rtog' + (on ? " on" : "") + '" data-dset="' + k + '" aria-pressed="' + on + '"><b>' + (on ? "✅ " : "⬜ ") + esc(t) + '</b><small>' + esc(sub) + '</small></button>'; };
  var num = function(k, t){ return '<label class="rearn">' + esc(t) + '<input class="fld" data-dnum="' + k + '" inputmode="decimal" value="' + esc(String(S[k])) + '"></label>'; };
  return '<div class="rappcard" id="dispatchCard"><h3 class="mini">Delivery autopilot</h3>' +
    tg("kitchen", "Accepted orders go to the kitchen screen", "online and phone orders show there by themselves; the kitchen taps Ready") +
    tg("assign", "Give ready orders to a free rider", "when the kitchen taps Ready, this office screen picks the rider") +
    tg("group", "Group nearby orders into one trip", "orders close to each other go on one bike, nearest drop first") +
    num("km", "Group orders within (km)") + num("wait", "Wait for a nearby order still cooking (minutes)") + num("max", "Most drops on one trip") +
  '</div>';
}
function wireDispatchCard(main, again){
  main.querySelectorAll("[data-dset]").forEach(function(b){ b.onclick = function(){ var k = b.dataset.dset, p = {}; p[k] = !STORE.dispatchSettings()[k]; STORE.saveDispatchSettings(p); again(); dispatchSoon(); }; });
  main.querySelectorAll("[data-dnum]").forEach(function(i){ i.onchange = function(){
    var k = i.dataset.dnum, v = +i.value, lim = { km:[0.2, 10], wait:[0, 20], max:[1, 6] }[k];
    if(!isFinite(v)) v = lim[0]; v = Math.max(lim[0], Math.min(lim[1], k === "max" ? Math.round(v) : v));
    var p = {}; p[k] = v; STORE.saveDispatchSettings(p); shopToast("Saved."); again(); }; });
}
/* ============================================================
   KOT AND BILL
   Two kitchens: MAIN (mandi, alfaham, breads, meals, biryani, beef)
   and FRONT (the grill counter, fish, gravies, salads, drinks).
   config.js -> kot.main lists the category ids that go to Main;
   everything else is Front. A ticket per kitchen, a bill per order,
   printed from print.html on an 80 mm roll.
   ============================================================ */
function autoBill(){ var ps = STORE.printSettings(); return !!ps.autoBill; }
function autoKot(){
  var ps = STORE.printSettings();
  return ps.autoKot != null ? !!ps.autoKot : !!(C().kot || {}).autoPrint;
}
function kotMainCats(){
  var k = C().kot || {};
  return (k.main && k.main.length) ? k.main : ["mandi","alfaham","breads","meals","biryani","beef","mandi-rice"];
}
function catOfDish(id){
  var hit = "";
  (window.MENU || []).forEach(function(c){ (c.items || []).forEach(function(it){ if(it.id === id) hit = c.id; }); });
  if(!hit) builtinMenu().forEach(function(c){ (c.items || []).forEach(function(it){ if(it.id === id) hit = c.id; }); });
  return hit;
}
function kotStation(line){
  /* kitchens set up in Printing: an item listed there, then its category, then the default kitchen */
  var ks = STORE.printSettings().kitchens;
  if(ks && ks.length){
    var kc = catOfDish(line.id);
    var hit = ks.filter(function(k){ return (k.items || []).indexOf(line.id) >= 0; })[0]
           || ks.filter(function(k){ return (k.cats || []).indexOf(kc) >= 0; })[0]
           || ks.filter(function(k){ return k.dflt; })[0] || ks[0];
    return hit.key;
  }
  var cid = catOfDish(line.id), main = kotMainCats();
  var set = (STORE.printSettings().stations || {})[cid];
  if(set === "main" || set === "front") return set;
  if(main.indexOf(cid) >= 0) return "main";
  /* an imported menu's ids are slugs of names: match on words too */
  var n = (cid + " " + (line.name || "")).toLowerCase();
  if(/mandi|alfaham|bread|parotta|kuboos|chapati|meal|biryani|beef|rice$/.test(n) && !/fried rice|juice/.test(n)) return "main";
  return "front";
}
function kotTickets(o){
  var by = {};
  (o.lines || []).forEach(function(l){ if(l.q > 0){ var st = kotStation(l); (by[st] = by[st] || []).push(l); } });
  var ks = STORE.printSettings().kitchens;
  var order = (ks && ks.length) ? ks.map(function(k){ return k.key; }) : ((C().kot || {}).order || ["main","front"]);
  Object.keys(by).forEach(function(k){ if(order.indexOf(k) < 0) order.push(k); });
  return order.filter(function(k){ return by[k] && by[k].length; }).map(function(k){ return { station:k, name:kitchenName(k), lines:by[k] }; });
}
function printJob(o, kind, auto, only){
  var r = o.riderId ? STORE.rider(o.riderId) : null;
  var job = { kind:kind, at:Date.now(), auto:!!auto, site: base().replace(/^https?:\/\//, "").replace(/\/$/, ""),
    order: Object.assign({}, o, { rider: r ? r.name : "" }),
    tickets: kind === "kot"
      ? kotTickets(o).filter(function(t){ return !only || only.indexOf(t.station) >= 0; })
          /* a cancel ticket goes only to kitchens that want one */
          .filter(function(t){ if(!o.kotCancel) return true; var k = posKitchens().filter(function(z){ return z.key === t.station; })[0]; return !k || k.cancel !== false; })
          .map(function(t){ return Object.assign(t, { round: o.kotRound || null, cancel: !!o.kotCancel, reason: o.kotReason || "", reprint: !!o.kotReprint,
              where: o.token ? "Token " + o.token : "", table: o.table || "", mode: o.mode || "" }); })
      : [],
    money: money(o), offLabel: discountLabel(o), reviewUrl: reviewUrl() };
  var ps = STORE.printSettings();
  if(ps.mode === "agent" && STORE.live()){
    /* the shop PC prints it; nothing opens here */
    var stations = kind === "kot" ? job.tickets.map(function(t){ return t.station; }) : ["bill"];
    if(kind === "kot" && !stations.length) return;
    STORE.sendPrint(JSON.parse(JSON.stringify(job))).then(function(){
      shopToast((kind === "kot" ? (o.kotCancel ? "Cancel ticket" : "KOT") : "Bill") + " sent to " + stations.map(function(k){ return kind === "kot" ? kitchenName(k) : k; }).join(" + ") + " printer" + (stations.length > 1 ? "s" : "") + ".");
    }).catch(function(e){ shopToast("Could not send to the printer: " + (e && e.message || e)); });
    return;
  }
  try{ localStorage.setItem("hayat_print", JSON.stringify(job)); }catch(e){}
  var w = (ps.paper || (C().kot || {}).paper) === "58" ? "?w=58" : "";
  window.open("print.html" + w, "hayatprint");
}
function paintAdmin(main){
  learnDoorsteps();
  checkCodes();
  var orders = STORE.orders(), riders = STORE.riders();
  /* real road distance and minutes, once per order, from OSRM */
  orders.forEach(function(o){ if(o.status !== "delivered" && o.status !== "cancelled") measureRoad(o); });
  tendRiders(riders);
  var gone   = orders.filter(function(o){ return o.status === "cancelled"; });
  var live   = orders.filter(function(o){ return o.status !== "delivered" && o.status !== "cancelled"; });
  var done   = orders.filter(function(o){ return o.status === "delivered"; });
  var pinned = orders.filter(function(o){ return o.lat && o.lng && o.status !== "cancelled"; });
  var tk     = takings(orders);
  var shown  = mapMatches(orders);
  var blind  = mapBlind(orders);

  /* The office is a console, not a page. It fills the window and
     never scrolls as a whole: the board scrolls inside its columns,
     the list inside itself, and the map simply takes what is left.
     Nothing important slides off the top while you work. */
  main.innerHTML =
    '<div class="console">' +
      /* The controls float over the work rather than sitting in a
         band above it. A kitchen screen has one job on it, and
         every row of chrome is a row of orders nobody can see. */
      '<div class="conbar">' +
        '<div class="tabs">' + tabCap("Orders") +
          ['board','list','map'].map(function(v){
            return '<button class="tab' + (ADVIEW===v ? " on" : "") + '" data-view="' + v + '">' +
              (v==="board" ? "Board" : v==="list" ? "Day" : "Map") + '</button>';
          }).join("") +
        '</div>' +
        '<div class="adminbar">' +
          '<span class="pill money" title="Delivered since opening today">' +
            'Today <b>' + rupee(tk.sum) + '</b><small>' + tk.n + (tk.n === 1 ? ' order' : ' orders') +
            (tk.sum > tk.paid ? ' \u00b7 ' + rupee(tk.sum - tk.paid) + ' to collect' : '') + '</small></span>' +
          '<span class="pill">' + live.length + ' live' +
            (live.length ? '<small>' + rupee(tk.openSum) + '</small>' : '') + '</span>' +
          (gone.length ? '<span class="pill gone" title="Cancelled">' + gone.length + '</span>' : '') +
          printerPill() +
        '</div>' +
      '</div>' +

      '<div class="conbody' + (ADVIEW === "map" ? " nomargin" : "") + '">' +
        (ADVIEW === "map"
          ? '<div id="admap" class="admap"></div>' +
            mapFilterBar(shown, blind) +
            (orders.length
              ? ''
              : '<p class="shopsub floatnote">No orders yet.</p>')

          : ADVIEW === "board"
          ? (orders.length ? boardHtml(orders.filter(onBoard))
                           : '<p class="shopsub">No orders yet.</p>')

          : dayLedger(orders)) +
      '</div>' +

      /* the two things you reach for, always in the same corner */
      /* No way out to the customer's menu. This is a till, and a
         till does not have a browse button on it. */
      officeDock("orders") +

      /* Out of the flow entirely. It used to sit in the column
         above the board and landed on the first column head. It
         is a status line: it belongs in a corner, not in the way. */
      connBanner() +
      seenBar() +
    '</div>';

  main.querySelectorAll("[data-view]").forEach(function(b){
    b.onclick = function(){
      /* Opening the map is a fresh look, so it starts on the
         restaurant. Panning about while it is already open is
         remembered, so a repaint does not yank it back. */
      ADVIEW = b.dataset.view;
      try{ localStorage.setItem("hayat_adview", ADVIEW); }catch(e){}
      paintAdmin(main);
    };
  });

  if(ADVIEW === "map") drawAdminMap(shown, blind);
  pinned.forEach(measureRoad);
  /* a rider's dot only has to be chased while a ride is under way,
     and only while the office is actually looking at one */
  liveWatch(ADVIEW === "map" && shown.concat(blind).some(function(o){
    return o.status === "assigned" || o.status === "on_way";
  }), main);

  wireSeen(main);
  wireColNav(main);

  /* the filters */
  main.querySelectorAll("[data-mf]").forEach(function(b){
    b.onclick = function(){
      var k = b.dataset.mf;
      MFILT.on[k] = !MFILT.on[k];
      saveFilter();
      paintAdmin(main);
    };
  });
  var hb = el("mfHeat");
  if(hb) hb.onclick = function(){
    HEAT = !HEAT;
    try{ localStorage.setItem("hayat_mapheat", HEAT ? "1" : "0"); }catch(e){}
    paintAdmin(main);
  };

  main.querySelectorAll("[data-mr]").forEach(function(b){
    b.onclick = function(){
      MFILT.range = b.dataset.mr;
      saveFilter();
      paintAdmin(main);
    };
  });
  wireCards(main);
}

/* Firestore already pushes a change the moment it happens, so this is
   only a safety net for a connection that fell asleep. It runs while a
   ride is live and the map is open, and stops the moment it is not. */
var LIVETIMER = null;
/* While a ride is live the office map is kept fresh by moving the
   dots and re-wording "last seen" - never by rebuilding the map.
   (It used to repaint the whole page every 15 s, which tore the map
   down and put it back with a reload of tiles: the "rezoom".) */
function liveWatch(on, main){
  if(on && !LIVETIMER){
    LIVETIMER = setInterval(function(){ try{ nudgePins(); }catch(e){} }, 15000);
  } else if(!on && LIVETIMER){
    clearInterval(LIVETIMER); LIVETIMER = null;
  }
}

/* the chips above the board on a phone: tap to jump, swipe to follow */
function wireColNav(main){
  var board = main.querySelector(".board"), nav = main.querySelector(".colnav");
  if(!board || !nav) return;
  var chips = nav.querySelectorAll("[data-colgo]"), cols = board.querySelectorAll(".col");
  chips.forEach(function(b){
    b.onclick = function(){
      var c = cols[+b.dataset.colgo];
      if(c) board.scrollTo({ left: c.offsetLeft - board.offsetLeft, behavior: "smooth" });
    };
  });
  var mark = function(){
    var w = board.clientWidth || 1, i = Math.round(board.scrollLeft / w);
    chips.forEach(function(b, j){ b.classList.toggle("on", j === i); });
    var on = chips[i]; if(on && on.scrollIntoView) try{ on.scrollIntoView({ block:"nearest", inline:"nearest" }); }catch(e){}
  };
  var t = null;
  board.addEventListener("scroll", function(){ clearTimeout(t); t = setTimeout(mark, 80); }, { passive:true });
}

/* ---- the board: one column per step, newest at the top ---- */
function boardHtml(orders){
  /* On a phone one column fills the screen, so the other four are
     invisible until swiped to. The chips say what is where and
     jump to it; the swipe moves the highlight back. */
  var nav = '<div class="colnav">' + FLOW.map(function(st, i){
    var n = orders.filter(function(o){ return o.status === st; }).length;
    return '<button data-colgo="' + i + '"' + (i === 0 ? ' class="on"' : '') + '>' +
      esc(STEP[st].t) + (n ? '<i>' + n + '</i>' : '') + '</button>';
  }).join("") + '</div>';
  return nav + '<div class="board">' + FLOW.map(function(st){
    var col = orders.filter(function(o){ return o.status === st; })
                    .sort(function(a,b){ return wantedAt(a) - wantedAt(b); });
    /* the head stays put, the cards under it scroll on their own,
       so a busy column never pushes the others off the screen */
    var money = col.reduce(function(n,o){ return n + (o.total || 0); }, 0);
    return '<div class="col">' +
      '<div class="colhead"><b>' + esc(STEP[st].t) + '</b>' +
        (col.length ? '<span class="colsum">' + rupee(money) + '</span>' : '') +
        '<span class="cnt">' + col.length + '</span></div>' +
      '<div class="colbody">' +
        (col.length ? col.map(boardCard).join("")
                    : '<div class="colempty">\u2014</div>') +
      '</div>' +
    '</div>';
  }).join("") + '</div>';
}

function boardCard(o){
  var at = FLOW.indexOf(o.status), next = FLOW[at+1];
  var rider = o.riderId ? STORE.rider(o.riderId) : null;
  var riders = STORE.riders();

  var empty  = !(o.lines || []).length;
  var ticket = (o.kind === "ticket") && empty;

  var act = "";
  if(ticket){
    /* This is not a broken order. It is somebody asking to be
       rung back, and the only useful next move is to ring them. */
    act = '<div class="tkact">' +
      callBtn(o.phone, "Call them", "mini go") +
      '<a class="mini" href="#/admin/o/' + esc(o.id) + '">Write it down</a>' +
    '</div>';
  } else if(empty){
    act = '<p class="shopnote emptyord">No items. Sort it out with the customer.</p>';
  } else if(o.status === "accepted" && walkIn(o)){
    /* nobody rides: the customer walks in and takes it */
    act = '<button class="mini" data-adv="' + o.id + '|delivered">Collected</button>';
  } else if(o.status === "accepted"){
    /* A sheet, not a <select>: the same on a phone and a desk, and
       it never dead-ends - riders who are off duty are still
       listed, greyed, and adding one is on the same sheet. */
    act = '<button class="mini" data-assignpick="' + o.id + '">Assign a rider</button>';
  } else if(next){
    act = '<button class="mini" data-adv="' + o.id + '|' + next + '">' +
          esc(doWord(next)) + '</button>';
  }
  /* a rider who has gone quiet is a job nobody is carrying */
  var rst = rider ? riderState(rider) : null;
  if(rider && (o.status === "assigned" || o.status === "on_way") && rst && (rst.lost || rst.k === "off")){
    act = '<div class="bflag"><b>' + esc(shortName(rider.name)) + ' ' + esc(rst.lost ? "not reachable" : "is off duty") + '</b>' +
      '<small>' + esc(rst.t) + '</small>' +
      '<button class="mini" data-assignpick="' + o.id + '">Give it to someone else</button></div>' + act;
  }

  /* Before it is accepted the office may still want to talk to the
     customer - a missing item, an address that reads oddly, a price
     to agree. That is the same WhatsApp button, carrying a
     different sentence; it is not a second row of the same three
     buttons, which is what the card used to show. */
  var waText = (o.status === "placed") ? msgAsk(o)
             : (o.status === "accepted") ? msgAccepted(o)
             : (o.status === "delivered") ? msgThanks(o)
             : msgOnWay(o);

  /* Five lines, in the order a kitchen reads them: who, what,
     where, how much, and the one thing to do next. The order code
     is small and grey - people say names, not codes. Every other
     action is a quiet word underneath. */
  var lines = (o.lines || []);
  var shown = lines.slice(0, 3).map(function(l){
    return l.q + "× " + l.name + (l.label ? " (" + l.label + ")" : "") + (l.note ? " \u2013 " + l.note : "");
  });
  var more = lines.length > 3 ? ' <span class="bmore">+' + (lines.length - 3) + ' more</span>' : '';
  var where = o.type === "pickup" ? "\uD83D\uDECD Pickup \u2014 they collect" : walkIn(o) ? "\uD83C\uDFEA " + (o.table ? "Table " + o.table : "Counter")
            : [shortAddr(o.addr), distLabel(o) ? distLabel(o) + " away" : ""].filter(Boolean).join(" · ");

  return '<div class="bcard' + (ticket ? " ticket" : empty ? " empty" : "") +
      (isLater(o) ? " later" : "") + '">' +
    (ticket ? '<div class="tkflag">☎ Wants a call · nothing written down yet</div>' : '') +

    '<div class="bhead">' +
      '<b class="bwho">' + esc(o.name || prettyPhone(o.phone)) + '</b>' +
      (isLater(o)
        ? '<span class="latertag">⏱ ' + esc(whenWanted(o)) + '</span>'
        : '<span class="btime">' + when(o.at) + '</span>') +
    '</div>' +

    (empty ? '' :
      '<div class="bwhat" title="' + esc(orderLine(o)) + '">' +
        shown.map(function(t){ return '<div>' + esc(t) + '</div>'; }).join("") + more +
      '</div>') +

    (where ? '<div class="bwhere" title="' + esc(o.addr || "") + '">' + esc(where) +
      (o.doorAddr ? ' <small class="door" title="Where the rider stood">\u00b7 door: ' + esc(o.doorAddr) + '</small>' : '') + '</div>' : '') +

    '<div class="bmoney">' +
      '<span class="btot">' + rupee(o.total) + '</span>' +
      payTag(o) +
      (discountLabel(o) ? '<span class="offtag">' + esc(discountLabel(o)) + '</span>' : '') +
      (rider ? '<span class="rname">🏍 ' + esc(rider.name) + '</span>' : '') + tripTag(o) +
      '<span class="bid">' + esc(o.id) + '</span>' +
    '</div>' +

    kitchenChip(o) +

    act +

    '<div class="quick">' +
      callBtn(o.phone, "Call", "qbtn") +
      '<a class="qbtn wa" target="_blank" rel="noopener" href="' + esc(waCustomer(o, waText)) +
        '" title="Message the customer">WhatsApp</a>' +
      (o.lat ? '<a class="qbtn gm" target="_blank" rel="noopener" href="' + esc(mapsFromShop(o)) +
        '" title="Route from the shop">Map</a>' : '') +
      '<a class="qbtn ed" href="#/admin/o/' + esc(o.id) + '" title="Edit or cancel">Edit' + noteTag(o) + '</a>' +
      ((o.lines || []).length && o.status !== "placed"
        ? '<button class="qbtn pr" data-print="' + esc(o.id) + '|kot" title="Print kitchen tickets">KOT</button>' +
          '<button class="qbtn pr" data-print="' + esc(o.id) + '|bill" title="Print the bill">Bill</button>'
        : '') +
      (o.status === "placed" && !ticket
        ? '<button class="qbtn declink" data-decline="' + esc(o.id) + '">Decline</button>' : '') +
    '</div>' +
  '</div>';
}

/* ------------------------------------------------------------
   SAYING NO PROPERLY

   Zomato's merchant app found that asking for a reason cut
   rejections and support calls: the customer hears something
   true instead of nothing. Each reason here writes the message
   the customer gets, and one of them - out of stock - is worth
   the office knowing about tomorrow too.
   ------------------------------------------------------------ */
var DECLINE_WHY = [
  { k:"stock",  t:"Something is out of stock",
    msg:"Sorry \u2014 one of the items you ordered has run out tonight. Call us and we will sort out something else." },
  { k:"far",    t:"Too far to deliver",
    msg:"Sorry \u2014 that address is outside where we can deliver tonight." },
  { k:"busy",   t:"Kitchen is full right now",
    msg:"Sorry \u2014 the kitchen is full right now and we cannot take this in time. Please try again in a while." },
  { k:"closed", t:"We are closed",
    msg:"Sorry \u2014 we are closed at the moment. We open at 11 am." },
  { k:"reach",  t:"Cannot reach the customer",
    msg:"We tried to call about your order and could not reach you. Call us when you are free and we will make it." }
];

function declineSheet(id){
  var o = STORE.order(id);
  if(!o) return;
  var old = el("declSheet"); if(old) old.remove();
  var box = document.createElement("div");
  box.className = "sheetwrap"; box.id = "declSheet";
  box.innerHTML =
    '<div class="sheet">' +
      '<div class="sheeth"><b>' + (o.status === "placed" ? "Decline " : "Cancel ") + esc(o.id) + '</b>' +
        '<button class="linky" id="declX">Keep it</button></div>' +
      '<p class="sheetsub">Why? The customer is told this.</p>' +
      DECLINE_WHY.map(function(w){
        return '<button class="sheetopt" data-why="' + w.k + '">' + esc(w.t) + '</button>';
      }).join("") +
    '</div>';
  document.body.appendChild(box);
  el("declX").onclick = function(){ box.remove(); };
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  box.querySelectorAll("[data-why]").forEach(function(b){
    b.onclick = function(){
      var w = DECLINE_WHY.filter(function(x){ return x.k === b.dataset.why; })[0];
      STORE.setStatus(id, "cancelled", { declined: w.k, declinedAt: Date.now(), cancelBy: "office", cancelWhy: w.t });
      box.remove();
      /* the customer hears why, in their WhatsApp, in one tap */
      try{ window.open(waCustomer(o, "Hayat \u2014 order " + o.id + "\n\n" + w.msg), "_blank", "noopener"); }catch(e){}
      shopToast("Declined \u2014 " + w.t.toLowerCase() + ".");
    };
  });
}

/* both views use the same buttons, so they are wired in one place */
function wireCards(main){
  main.querySelectorAll("[data-adv]").forEach(function(b){
    b.onclick = function(){
      var p = b.dataset.adv.split("|");
      var done = STORE.setStatus(p[0], p[1]);
      /* the kitchen tickets go the moment the kitchen is told */
      if(p[1] === "accepted" && autoKot() && done && (done.lines || []).length) printJob(done, "kot", true);
    };
  });
  main.querySelectorAll("[data-print]").forEach(function(b){
    b.onclick = function(e){ e.preventDefault(); var p = b.dataset.print.split("|"); var o = STORE.order(p[0]); if(o) printJob(o, p[1], true); };
  });
  main.querySelectorAll("[data-decline]").forEach(function(b){
    b.onclick = function(){ declineSheet(b.dataset.decline); };
  });
  main.querySelectorAll("[data-paysheet]").forEach(function(b){
    b.onclick = function(e){ e.preventDefault(); paySheet(b.dataset.paysheet); };
  });
  main.querySelectorAll("[data-day]").forEach(function(b){
    b.onclick = function(){
      var d = +b.dataset.day, cur = DAYSEL == null ? dayStartOf(Date.now()) : DAYSEL;
      DAYSEL = d === 0 ? null : Math.min(cur + d * 86400000, dayStartOf(Date.now()));
      if(DAYSEL === dayStartOf(Date.now())) DAYSEL = null;
      paintAdmin(main);
    };
  });
  main.querySelectorAll("[data-backup]").forEach(function(b){
    b.onclick = function(){
      var n = b.dataset.backup === "all" ? backupAll() : backupMonth(b.dataset.backup);
      shopToast("Saved " + n + " orders to Downloads.");
    };
  });
  var dp = main.querySelector("#dayPick");
  if(dp) dp.onchange = function(){
    var v = dp.value; if(!v) return;
    var hm = openHourMin(), d = new Date(v + "T00:00:00"); d.setHours(hm[0], hm[1], 0, 0);
    DAYSEL = Math.min(d.getTime(), dayStartOf(Date.now()));
    if(DAYSEL === dayStartOf(Date.now())) DAYSEL = null;
    paintAdmin(main);
  };
  main.querySelectorAll("[data-assignpick]").forEach(function(b){
    b.onclick = function(){ assignSheet(b.dataset.assignpick); };
  });
}

/* Who takes it. Everyone the shop has, available first, off duty
   greyed but still there - the office knows who is standing in
   the doorway better than a flag does. */
function assignSheet(id){
  var o = STORE.order(id); if(!o) return;
  var bundles = bundleFor(o), bundleOf = {};
  bundles.forEach(function(b){ bundleOf[b.r.id] = b; });
  var rank = function(r){
    var st = riderState(r);
    if(bundleOf[r.id]) return 0;                 /* already going that way */
    if(st.k === "free") return 1;
    if(st.k === "busy") return 2;
    if(st.k === "quiet") return 3;
    if(st.k === "off") return 4;
    return 5;                                    /* gone: unreachable or never signed in */
  };
  var near = function(r){ return (r.lat && o.lat) ? kmBetween(r.lat, r.lng, o.lat, o.lng) : 99; };
  var all = Object.keys(DB.riders).map(function(k){ return DB.riders[k]; })
    .sort(function(a,b){
      return rank(a) - rank(b) || (bundleOf[a.id] ? bundleOf[a.id].km - bundleOf[b.id].km : near(a) - near(b)) ||
             String(a.name).localeCompare(String(b.name));
    });
  var old = el("asgSheet"); if(old) old.remove();
  var box = document.createElement("div");
  box.className = "sheetwrap"; box.id = "asgSheet";
  box.innerHTML =
    '<div class="sheet">' +
      '<div class="sheeth"><b>Who takes ' + esc(o.id) + '?</b>' +
        '<button class="linky" id="asgX">Cancel</button></div>' +
      (all.length
        ? all.map(function(r){
            var st = riderState(r), bd = bundleOf[r.id];
            var dim = r.off || st.k === "off" || st.lost;
            var line = bd
              ? "already heading to " + shortName(bd.job.name) + " \u00b7 " + (bd.km < 1 ? Math.round(bd.km * 1000) + " m" : bd.km.toFixed(1) + " km") + " from this one"
              : st.k === "free" && r.lat && o.lat ? "free \u00b7 " + near(r).toFixed(1) + " km away"
              : st.t;
            return '<button class="sheetopt rider' + (dim ? " dim" : "") + (bd ? " suggest" : "") + '" data-asg="' + esc(r.id) + '">' +
              '<span class="rdot ' + (r.off || st.k === "off" ? "off" : st.lost ? "lost" : st.k === "busy" ? "busy" : "on") + '"></span>' +
              '<b>' + esc(r.name) + (bd ? ' <em>Bundle</em>' : '') + '</b>' +
              '<small>' + esc(line) + '</small>' +
            '</button>';
          }).join("")
        : '<p class="sheetsub">No riders yet.</p>') +
      '<button class="sheetopt add" data-go="#/admin/riders">+ Add a rider</button>' +
    '</div>';
  document.body.appendChild(box);
  el("asgX").onclick = function(){ box.remove(); };
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  box.querySelectorAll("[data-asg]").forEach(function(b){
    b.onclick = function(){
      var r = STORE.rider(b.dataset.asg);
      var was0 = (STORE.order(id) || {}).riderId;
      var done = STORE.setStatus(id, "assigned", { riderId: b.dataset.asg });
      if(done){ tripResequence(b.dataset.asg); if(was0 && was0 !== b.dataset.asg) tripResequence(was0); }
      box.remove();
      if(done && r){ try{ window.open(wa(r.phone, riderMsg(done, r)), "_blank"); }catch(e){} }
      shopToast(r ? r.name + " has it." : "Assigned.");
    };
  });
  box.querySelectorAll("[data-go]").forEach(function(b){
    b.onclick = function(){ box.remove(); location.hash = b.dataset.go; };
  });
}

/* ---- handing off to the apps people already have ------------
   Google Maps for anything to do with getting there, WhatsApp for
   anything to do with talking. Both open the real app on a phone.
   ------------------------------------------------------------ */
function mapsPin(o){
  var q = (o.lat && o.lng) ? (o.lat + "," + o.lng) : o.addr;
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
}
function mapsFromShop(o){
  var d = (o.lat && o.lng) ? (o.lat + "," + o.lng) : o.addr;
  return "https://www.google.com/maps/dir/?api=1" +
         "&origin=" + encodeURIComponent(HOME.lat + "," + HOME.lng) +
         "&destination=" + encodeURIComponent(d) + "&travelmode=driving";
}
function waCustomer(o, text){ return wa(o.phone, text); }
/* v707: the review ask a rider sends on WhatsApp the moment an order is delivered. Google rules: ask everyone, never reward a review. */
function reviewAskText(o){ var link = siteRoot() + "go.html?to=review&from=rider"; return "🙏 " + (o.name ? o.name + ", " : "") + "ഹയാത്ത് ഫിഷ് & മന്തിയിൽ നിന്ന് ഓർഡർ ചെയ്തതിന് നന്ദി! ഭക്ഷണം ഇഷ്ടമായെങ്കിൽ ഒരു മിനിറ്റിൽ Google-ൽ ഒരു റിവ്യൂ തരാമോ? വലിയ ഉപകാരമാകും " + link + " — Thank you for ordering from Hayat Fish and Mandi! A quick Google review means a lot."; }

/* The first landmark, not the whole essay. Makkaraparamba
   addresses are directions, and directions belong to the rider's
   screen, not a card that has to sit beside six others. */
function shortAddr(a){
  a = String(a || "").trim();
  if(!a) return "";
  var first = a.split(/[,\n]/)[0].trim();
  if(first.length > 44) first = first.slice(0, 42) + "\u2026";
  return first;
}

function orderLine(o){
  return (o.lines || []).map(function(l){
    return l.q + " \u00d7 " + l.name + (l.label ? " (" + l.label + ")" : "") + (l.note ? " \u2013 " + l.note : "");
  }).join(", ");
}
function msgOnWay(o){
  return "Hayat \u2014 order " + o.id + "\n\n" + orderLine(o) +
         "\nTotal " + rupee(o.total) + " (cash on delivery)" +
         "\n\nYour food is on the way." +
         "\nFollow it here: " + base() + "#/o/" + o.id;
}
function msgAccepted(o){
  return "Hayat \u2014 order " + o.id + "\n\nWe have your order and the kitchen has started." +
         "\n" + orderLine(o) + "\nTotal " + rupee(o.total) +
         "\n\nTrack it here: " + base() + "#/o/" + o.id;
}
/* Before accepting: a question, not a confirmation. Nothing here
   promises the customer anything the kitchen has not agreed to. */
function msgAsk(o){
  return "Hayat \u2014 order " + o.id + "\n\n" +
         "Hello" + (o.name ? " " + o.name : "") + ", we have your order and " +
         "wanted to check one thing before we start.\n\n" +
         orderLine(o) + "\nTotal " + rupee(o.total) +
         "\n\nYou can also reply on the order page: " + base() + "#/o/" + o.id;
}

/* What the office read back to them on the phone, in writing.
   A call is easy to mishear; this is the same thing they can
   check afterwards. */


/* The links Google gives a listing, from config. writeLink lands on
   the five stars; the listing is the public page. */
function reviewUrl(){ var r = C().review || {}; return r.writeLink || C().reviewLink || ""; }
function listingUrl(){ return C().reviewLink || C().mapsLink || ""; }

/* After delivery: thanks, and the one ask a restaurant is allowed
   to make - not "five stars please", just the door. Sent from the
   board's WhatsApp on a delivered card, never automatically. */
function msgThanks(o){
  return "Hayat \u2014 order " + o.id + "\n\n" +
    "Thank you" + (o.name ? " " + o.name : "") + ". Hope you enjoyed it." +
    (reviewUrl() ? "\n\nIf you have a moment, a word on Google helps a small kitchen more than you would think:\n" + reviewUrl() : "") +
    "\n\nSee you again \u2014 " + base();
}

function msgRiderHere(o){
  return "Hayat \u2014 order " + o.id + "\n\nI am outside with your order." +
         "\nPlease collect " + rupee(o.total) + ".";
}

/* the pin if we have one, otherwise the words */
function dirTo(o){
  var d = (o.lat && o.lng) ? (o.lat + "," + o.lng) : o.addr;
  return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(d);
}

function riderMsg(o, r){
  return "Hayat — delivery " + o.id + "\n\n" +
    o.lines.map(function(l){ return l.q + " × " + l.name + (l.label ? " (" + l.label + ")" : ""); }).join("\n") +
    "\n\nTotal " + rupee(o.total) + " (collect on delivery)" +
    "\n\n" + o.name + " — " + o.phone +
    "\n" + o.addr +
    (o.lat ? "\nPin: " + dirTo(o) : "") +
    (o.note ? "\nNote: " + o.note : "") +
    "\n\nYour page: " + base() + "#/drive/" + o.id;
}


/* ---------- every live order on one map ---------------------
   The office cares about one thing here: where the food has to go,
   and which of those are still waiting. Colour carries the status;
   the view survives a repaint so a status change does not yank the
   map back to the start.
   ------------------------------------------------------------ */
var AMAP = null, RMARKS = {};
/* where the office left the map: kept on this device, so a repaint,
   a tab, a reload or tomorrow morning all open exactly there */
var AVIEW = (function(){ try{ return JSON.parse(localStorage.getItem("hayat_mapview")) || null; }catch(e){ return null; } })();
function saveView(){ try{ AVIEW ? localStorage.setItem("hayat_mapview", JSON.stringify(AVIEW)) : localStorage.removeItem("hayat_mapview"); }catch(e){} }
var ADVIEW = "board";
try{ ADVIEW = localStorage.getItem("hayat_adview") || "board"; }catch(e){}

/* Straight line from the kitchen. Roads are longer, so this reads low —
   but it sorts and compares correctly, which is what the office needs. */
/* ------------------------------------------------------------
   FRAMING A MAP

   The office wants the same picture every time it looks: the
   restaurant, and roughly three kilometres around it - which is
   most of what this kitchen delivers to. Anything further out
   pulls the frame with it rather than being left off the edge.

   Degrees of longitude shrink as you leave the equator, so the
   east-west half-width is divided by the cosine of the latitude
   or the box comes out visibly taller than it is wide.
   ------------------------------------------------------------ */
function homeRadiusKm(){
  var r = ((window.CONFIG || {}).shop || {}).radiusKm;
  return (typeof r === "number" && r > 0) ? r : 3;
}

function homeBox(km){
  var r = km || homeRadiusKm();
  var dLat = r / 111;
  var dLng = r / (111 * Math.max(0.2, Math.cos(HOME.lat * Math.PI / 180)));
  return { s: HOME.lat - dLat, n: HOME.lat + dLat,
           w: HOME.lng - dLng, e: HOME.lng + dLng };
}

/* pts is [[lat,lng], ...] - anything outside the default box
   stretches it, so a rider halfway to the next town is still on
   screen instead of just off it */
function frameMap(map, pts){
  var b = homeBox();
  (pts || []).forEach(function(p){
    if(!p || typeof p[0] !== "number" || typeof p[1] !== "number") return;
    if(p[0] < b.s) b.s = p[0];
    if(p[0] > b.n) b.n = p[0];
    if(p[1] < b.w) b.w = p[1];
    if(p[1] > b.e) b.e = p[1];
  });
  try{
    map.fitBounds([[b.s, b.w], [b.n, b.e]], { padding:[46,46], maxZoom:17 });
  }catch(e){
    try{ map.setView([HOME.lat, HOME.lng], 14); }catch(err){}
  }
}

function kmFrom(lat, lng){
  var R = 6371, rad = Math.PI / 180;
  var dLat = (lat - HOME.lat) * rad, dLng = (lng - HOME.lng) * rad;
  var a = Math.sin(dLat/2)*Math.sin(dLat/2) +
          Math.cos(HOME.lat*rad)*Math.cos(lat*rad)*Math.sin(dLng/2)*Math.sin(dLng/2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
function distLabel(o){
  /* a measured road distance beats the straight line whenever we have one */
  if(o.roadKm) return o.roadKm.toFixed(1) + " km" + (o.roadMin ? " \u00b7 " + o.roadMin + " min" : "");
  if(!o.lat || !o.lng) return "";
  var km = kmFrom(o.lat, o.lng);
  /* the ~ goes in front: "~1.3 km away" reads; "1.3 km ~ away" does not */
  return "\u2248 " + (km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1) + " km");
}

/* ---- real road distance, once, when the order arrives --------
   Straight line is free and instant but always reads short. If a
   routing service is named in config.js we ask it once per order
   and keep the answer on the order for good.

   Google's own Distance Matrix needs a billing account on the
   project, so it is not the default. Any service that answers with
   a distance in metres works; the reader below handles OSRM's
   shape, which several free hosts speak.
   ------------------------------------------------------------ */
/* ---- words <-> pins, free (Nominatim, OpenStreetMap's own) ----
   One request a second at most, and never on every keystroke: only
   when somebody taps "Find it on the map" or a rider marks a door. */
var GEO_LAST = 0;
function geoWait(){ var now = Date.now(), gap = 1100 - (now - GEO_LAST); GEO_LAST = Math.max(now, GEO_LAST + 1100); return new Promise(function(d){ setTimeout(d, Math.max(0, gap)); }); }
function geocode(text){
  var box = [HOME.lng - 0.35, HOME.lat - 0.3, HOME.lng + 0.35, HOME.lat + 0.3].join(",");
  var q = String(text || "").trim(); if(!q) return Promise.resolve(null);
  if(!/malappuram|kerala/i.test(q)) q += ", Malappuram, Kerala";
  return geoWait().then(function(){
    return fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&viewbox=" + box +
                 "&bounded=1&q=" + encodeURIComponent(q), { headers:{ "Accept-Language":"en" } });
  }).then(function(r){ return r.json(); }).then(function(j){
    var h = j && j[0]; if(!h) return null;
    return { lat:+h.lat, lng:+h.lon, name:(h.display_name || "").split(",").slice(0, 3).join(",") };
  }).catch(function(){ return null; });
}
function revGeocode(lat, lng){
  return geoWait().then(function(){
    return fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=" + lat + "&lon=" + lng,
                 { headers:{ "Accept-Language":"en" } });
  }).then(function(r){ return r.json(); }).then(function(j){
    if(!j || !j.address) return "";
    var a = j.address;
    return [a.amenity || a.shop || a.building, a.road, a.neighbourhood || a.suburb || a.village || a.town]
      .filter(Boolean).filter(function(v,i,arr){ return arr.indexOf(v) === i; }).join(", ");
  }).catch(function(){ return ""; });
}

/* ---- the rider's road to the door: minutes and the line ----
   asked of OSRM at most once a minute per order while the ride is
   live; the answer rides along with the position updates */
var ETA = {};
function etaFor(o){
  var r = (C().routing) || {};
  if(!r.enabled || !o.rLat || !o.lat) return null;
  var e = ETA[o.id];
  if(e && Date.now() - e.at < 60000 && e.from === o.rAt) return e;
  if(e && e.busy) return e.min ? e : null;
  var base = r.osrm || "https://router.project-osrm.org";
  ETA[o.id] = Object.assign(e || {}, { busy:true });
  fetch(base + "/route/v1/driving/" + o.rLng + "," + o.rLat + ";" + o.lng + "," + o.lat + "?overview=simplified&geometries=geojson")
    .then(function(x){ return x.json(); }).then(function(j){
      var leg = j && j.routes && j.routes[0]; if(!leg) throw 0;
      ETA[o.id] = { at:Date.now(), from:o.rAt, min:Math.max(1, Math.round(leg.duration / 60)), km:leg.distance / 1000,
                    line: leg.geometry && leg.geometry.coordinates.map(function(c){ return [c[1], c[0]]; }) };
      var n = el("trackNote"); if(n) n.innerHTML = trackLine(STORE.order(o.id) || o);
      drawRoute(o.id);
    }).catch(function(){ ETA[o.id] = { at:Date.now(), from:o.rAt, fail:true }; });
  return e && e.min ? e : null;
}
var TLINE = null;
function drawRoute(id){
  var e = ETA[id]; if(!TMAP || !e || !e.line || !window.L) return;
  try{ if(TLINE) TMAP.removeLayer(TLINE); }catch(x){}
  TLINE = window.L.polyline(e.line, { color:"#1B1A17", weight:3, opacity:.55, dashArray:"6 6" }).addTo(TMAP);
}

/* ---- the highway, live (TomTom flow, free developer key) ----
   NH966 from Malappuram to Perinthalmanna in five points. Read every
   five minutes while the office map is open; a point slower than
   three quarters of its free-flow speed is "slow", under half "jam". */
var NH966 = [
  { n:"Malappuram",      lat:11.0512, lng:76.0781 },
  { n:"Kootilangadi",    lat:11.0331, lng:76.1060 },
  { n:"Makkaraparamba",  lat:11.0066, lng:76.1271 },
  { n:"Vattalloor",      lat:10.9950, lng:76.1500 },
  { n:"Perinthalmanna",  lat:10.9755, lng:76.2278 }
];
var TRAF = { at:0, pts:[], busy:false };
function trafficKey(){ var t = C().traffic || {}; return t.tomtomKey || ""; }
function readTraffic(){
  var key = trafficKey(); if(!key || TRAF.busy || Date.now() - TRAF.at < 5 * 60000) return;
  TRAF.busy = true;
  Promise.all(NH966.map(function(p){
    return fetch("https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/10/json?point=" +
                 p.lat + "," + p.lng + "&unit=KMPH&key=" + encodeURIComponent(key))
      .then(function(r){ return r.ok ? r.json() : null; }).then(function(j){
        var d = j && j.flowSegmentData; if(!d) return Object.assign({}, p, { fail:true });
        var ratio = d.freeFlowSpeed ? d.currentSpeed / d.freeFlowSpeed : 1;
        return Object.assign({}, p, { now:d.currentSpeed, free:d.freeFlowSpeed, ratio:ratio,
          state: d.roadClosure ? "closed" : ratio < 0.5 ? "jam" : ratio < 0.75 ? "slow" : "clear" });
      }).catch(function(){ return Object.assign({}, p, { fail:true }); });
  })).then(function(pts){
    TRAF = { at:Date.now(), pts:pts, busy:false };
    var box = el("admap"); if(box) trafficStrip(box);
  });
}
/* One small pill, not a banner: "NH966 · all clear" or "NH966 · slow
   at Kootilangadi". Tap to open the five points; the choice sticks. */
function trafficStrip(box){
  var old = box.querySelector(".trafstrip"); if(old) old.remove();
  if(!trafficKey()) return;
  var open = false; try{ open = localStorage.getItem("hayat_trafopen2") === "1"; }catch(e){}
  var pts = TRAF.pts || [];
  var bad = pts.filter(function(p){ return p.state === "jam" || p.state === "closed"; });
  var slow = pts.filter(function(p){ return p.state === "slow"; });
  var word = !pts.length ? "reading\u2026"
           : bad.length ? (bad[0].state === "closed" ? "closed" : "jam") + " at " + bad[0].n
           : slow.length ? "slow at " + slow[0].n
           : pts.every(function(p){ return p.fail; }) ? "no data"
           : "all clear";
  var cls = bad.length ? "s-jam" : slow.length ? "s-slow" : (pts.length && !pts.every(function(p){ return p.fail; })) ? "s-clear" : "s-none";
  var d = document.createElement("div"); d.className = "trafstrip " + cls + (open ? " open" : "");
  d.innerHTML =
    '<button class="mtpill trpill" aria-expanded="' + open + '" title="NH966 Malappuram \u2192 Perinthalmanna \u00b7 click to ' + (open ? "close" : "open") + '">' +
      '<span class="mtic">\uD83D\uDEA6</span><b class="trh">NH966</b> <span class="trword">' + esc(word) + '</span>' +
      '<span class="mtchev">' + (open ? "\u25B4" : "\u25BE") + '</span></button>' +
    (open && pts.length
      ? '<div class="trpts">' + pts.map(function(p){
          return '<span class="trp s-' + (p.state || "none") + '" title="' + esc(p.n) + (p.now != null ? " \u00b7 " + p.now + " of " + p.free + " km/h" : "") + '">' +
            esc(p.n) + ' <b>' + (p.now != null ? p.now + '<small> km/h</small>' : '\u2014') + '</b></span>';
        }).join('') + '</div>'
      : '');
  d.querySelector(".trpill").onclick = function(){
    try{ localStorage.setItem("hayat_trafopen2", open ? "0" : "1"); if(!open) localStorage.setItem("hayat_ridopen", "0"); }catch(e){}
    trafficStrip(box); if(!open && box._spots && box.querySelector(".riderstrip.open")) riderStrip(box, box._spots);
  };
  mapTop(box).appendChild(d);
}
function trafficLayer(LF, map){
  var key = trafficKey(); if(!key) return;
  /* its own pane above the base tiles, so the paper theme's sepia
     does not wash the reds and greens out; thick lines so a road
     reads at town zoom */
  try{ if(!map.getPane("traffic")){ map.createPane("traffic"); map.getPane("traffic").style.zIndex = 350; } }catch(e){}
  LF.tileLayer("https://{s}.api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?thickness=12&key=" + encodeURIComponent(key),
    { pane:"traffic", subdomains:"abcd", maxZoom:19, opacity:.9, attribution:"traffic &copy; TomTom" }).addTo(map);
}

function measureRoad(o){
  var r = (C().routing) || {};
  if(!r.enabled || !o.lat || !o.lng || o.roadKm || o.roadTried) return;
  o.roadTried = true;

  var base = r.osrm || "https://router.project-osrm.org";
  var url = base + "/route/v1/driving/" +
            HOME.lng + "," + HOME.lat + ";" + o.lng + "," + o.lat +
            "?overview=false";

  fetch(url).then(function(x){ return x.json(); }).then(function(j){
    var leg = j && j.routes && j.routes[0];
    if(!leg) return;
    STORE.setRoad(o.id, leg.distance / 1000, Math.round(leg.duration / 60));
  }).catch(function(){ /* the straight line still stands */ });
}
/* first name, or the first word, for a map label */
function shortName(n){
  var w = String(n || "").trim().split(/\s+/)[0] || "?";
  return w.length > 10 ? w.slice(0, 9) + "\u2026" : w;
}

/* Waiting for a rider is the one state the office has to act on,
   so it gets a colour of its own and a ring that pulses. Every
   other pin is information; this one is a job. */
function statusColour(s){
  return s === "placed"    ? "#E4705A"
       : s === "accepted"  ? "#F2A33C"
       : s === "delivered" ? "#9A8A6C"
       : s === "on_way"    ? "#8FBE43"
                           : "#C9A24B";
}

function needsRider(o){
  return (o.status === "placed" || o.status === "accepted") && !o.riderId;
}

/* ------------------------------------------------------------
   READING THE MAP

   Live orders answer "where is dinner". Delivered ones answer a
   different and more useful question: where does our business
   actually come from. Same pins, different window on them.

   Both the statuses and the stretch of time are the office's to
   choose, and the choice is remembered, because whoever opens
   this in the morning wants the same view they left.
   ------------------------------------------------------------ */
var RANGES = [
  { k:"today",     t:"Today" },
  { k:"yesterday", t:"Yesterday" },
  { k:"week",      t:"7 days" },
  { k:"month",     t:"30 days" },
  { k:"all",       t:"All" }
];

var MFILT = (function(){
  var d = { on: { placed:true, accepted:true, assigned:true, on_way:true, delivered:false },
            range: "today" };
  try{
    var raw = JSON.parse(localStorage.getItem("hayat_mapfilter"));
    if(raw && raw.on) return raw;
  }catch(e){}
  return d;
})();

function saveFilter(){
  try{ localStorage.setItem("hayat_mapfilter", JSON.stringify(MFILT)); }catch(e){}
}

function dayStart(d){
  var x = new Date(d);
  x.setHours(0,0,0,0);
  return x.getTime();
}

function inRange(at, range){
  if(!at) return false;
  if(range === "all") return true;
  var today = dayStart(Date.now());
  if(range === "today")     return at >= today;
  if(range === "yesterday") return at >= today - 86400000 && at < today;
  if(range === "week")      return at >= today - 6 * 86400000;
  if(range === "month")     return at >= today - 29 * 86400000;
  return true;
}

/* ------------------------------------------------------------
   WANTED FOR LATER

   A lunch order taken at nine in the morning is not late; it is
   early. The board sorts by when it is wanted, not when it was
   typed, and an order the kitchen should not start yet says so
   instead of sitting at the top looking neglected.
   ------------------------------------------------------------ */
function wantedAt(o){ return o.wantAt || o.at; }

/* datetime-local speaks local time with no zone on the end */
function localStamp(ms){
  var d = new Date(ms);
  var p = function(n){ return String(n).padStart(2, "0"); };
  return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate()) +
         "T" + p(d.getHours()) + ":" + p(d.getMinutes());
}

function isLater(o){
  return !!(o.wantAt && o.wantAt > Date.now() + 60000);
}

function whenWanted(o){
  if(!o.wantAt) return "";
  var mins = Math.round((o.wantAt - Date.now()) / 60000);
  if(mins <= 0) return "due now";
  if(mins < 60) return "in " + mins + " min";
  var d = new Date(o.wantAt), today = new Date();
  var sameDay = d.toDateString() === today.toDateString();
  var t = when(o.wantAt);
  return sameDay ? "at " + t : d.getDate() + "/" + (d.getMonth()+1) + " " + t;
}

function mapPasses(o){
  if(o.status === "cancelled") return false;
  if(!MFILT.on[o.status]) return false;
  /* An order still moving is on the map whatever day it was
     typed. "Today" is a window on finished business; a delivery
     that started before midnight is not finished at 00:10. */
  if(o.status !== "delivered") return true;
  return inRange(o.at, MFILT.range);
}

function mapMatches(orders){
  return orders.filter(function(o){ return mapPasses(o) && o.lat && o.lng; });
}

/* orders the filters accept but that carry no pin - they exist,
   they simply cannot be drawn, and saying so is the whole point */
function mapBlind(orders){
  return orders.filter(function(o){ return mapPasses(o) && !(o.lat && o.lng); });
}

/* what the office is actually looking at, in one line */
function mapTally(list, blind){
  var money = list.reduce(function(n,o){ return n + (o.total || 0); }, 0);
  var label = (RANGES.filter(function(r){ return r.k === MFILT.range; })[0] || {}).t || "";
  var tail = blind
    ? " \u00b7 " + blind + " with no pin"
    : "";
  /* "Nothing matches" was a lie when the orders existed and simply
     had no pin on them. The office needs to know the difference:
     one means change the filter, the other means chase the pin. */
  if(!list.length)
    return blind
      ? blind + (blind === 1 ? " order" : " orders") +
        " \u00b7 none has a pin, so none can be drawn"
      : "Nothing matches \u00b7 " + label.toLowerCase();

  return list.length + (list.length === 1 ? " order" : " orders") +
    " \u00b7 " + rupee(money) + " \u00b7 " + label.toLowerCase() + tail;
}

function mapFilterBar(list, blind){
  var steps = [["placed","New"],["accepted","Kitchen"],["assigned","Rider"],
               ["on_way","On the way"],["delivered","Delivered"]];
  return '<div class="mapfilt">' +
    '<div class="mfrow chips">' +
      steps.map(function(p){
        return '<button class="mfchip s-' + p[0] + (MFILT.on[p[0]] ? " on" : "") +
          '" data-mf="' + p[0] + '" aria-pressed="' + (MFILT.on[p[0]] ? "true" : "false") + '">' +
          '<span class="mfdot" style="background:' + statusColour(p[0]) + '"></span>' +
          esc(p[1]) + '</button>';
      }).join("") +
    '</div>' +
    '<div class="mfrow times">' +
      RANGES.map(function(r){
        return '<button class="mftime' + (MFILT.range === r.k ? " on" : "") +
          '" data-mr="' + r.k + '">' + esc(r.t) + '</button>';
      }).join("") +
      '<span class="mfsep"></span>' +
      '<button class="mftime heat' + (HEAT ? " on" : "") + '" id="mfHeat" ' +
        'title="Group orders into neighbourhoods">' +
        (HEAT ? "Pins" : "Concentration") + '</button>' +
    '</div>' +
    '<div class="mftally' + ((blind && blind.length) ? " warn" : "") + '">' +
      esc(mapTally(list, (blind || []).length)) + '</div>' +
    (HEAT ? heatTop(list) : '') +
  '</div>';
}

/* ------------------------------------------------------------
   WHERE THE MONEY COMES FROM

   Two hundred pins tell you nothing. The same two hundred orders
   grouped into the streets they came from tell you where to put
   a leaflet, which road is worth a second rider, and which
   direction is quietly carrying the business.

   Squares of roughly 400 metres, because that is about a
   neighbourhood here. Each one sized by how many orders and
   shaded by what they were worth.
   ------------------------------------------------------------ */
var HEAT = false;
try{ HEAT = localStorage.getItem("hayat_mapheat") === "1"; }catch(e){}

function clusters(list){
  var CELL = 0.0036;          /* ~400m of latitude */
  var bins = {};
  list.forEach(function(o){
    if(!o.lat) return;
    var gy = Math.floor(o.lat / CELL), gx = Math.floor(o.lng / CELL);
    var k = gy + ":" + gx;
    var b = bins[k] || (bins[k] = { n:0, sum:0, lat:0, lng:0 });
    b.n++; b.sum += (o.total || 0);
    b.lat += o.lat; b.lng += o.lng;
  });
  var out = Object.keys(bins).map(function(k){
    var b = bins[k];
    return { n:b.n, sum:b.sum, lat:b.lat / b.n, lng:b.lng / b.n,
             avg: Math.round(b.sum / b.n) };
  });
  out.sort(function(a,b){ return b.sum - a.sum; });
  return out;
}

function heatColour(share){
  /* one hue, four steps: readable, and colour-blind safe */
  return share > 0.66 ? "#C0491F"
       : share > 0.40 ? "#E4705A"
       : share > 0.18 ? "#E8A33C"
                      : "#C9A24B";
}

function drawClusters(map, list){
  var LF = window.L;
  var cells = clusters(list);
  if(!cells.length) return;
  var top = cells[0].sum || 1;

  cells.forEach(function(c){
    var share = c.sum / top;
    var r = 16 + Math.sqrt(c.n) * 11;
    LF.circleMarker([c.lat, c.lng], {
      radius: Math.min(r, 62),
      color: "#fff", weight: 1.5, opacity: .85,
      fillColor: heatColour(share), fillOpacity: .45
    }).addTo(map).bindPopup(
      "<b>" + c.n + (c.n === 1 ? " order" : " orders") + "</b><br>" +
      rupee(c.sum) + " in total<br>" +
      rupee(c.avg) + " on average"
    );

    LF.marker([c.lat, c.lng], { icon: LF.divIcon({
      className: "heatlab",
      html: '<span>' + c.n + '</span><small>' + rupee(c.sum) + '</small>',
      iconSize:null, iconAnchor:[0,0] }) }).addTo(map);
  });
}

/* the three places worth knowing about, in words */
function heatTop(list){
  var cells = clusters(list).slice(0, 3);
  if(!cells.length) return "";
  var all = list.reduce(function(n,o){ return n + (o.total || 0); }, 0) || 1;
  return '<div class="heattop">' +
    cells.map(function(c, i){
      return '<span class="ht"><b>#' + (i+1) + '</b> ' + c.n +
        (c.n === 1 ? " order" : " orders") + ' \u00b7 ' + rupee(c.sum) +
        ' \u00b7 ' + Math.round(c.sum / all * 100) + '%</span>';
    }).join("") +
  '</div>';
}

/* Who is out carrying something, and where each of them is.
   One entry per rider. Position comes from the freshest live
   order ping, failing that the rider's own last position, failing
   that nothing - and the entry says so in words. */
function ridersOnMap(orders){
  var by = {};
  orders.forEach(function(o){
    if(o.status !== "assigned" && o.status !== "on_way") return;
    if(!o.riderId) return;
    var s = by[o.riderId];
    if(!s){
      var r = STORE.rider(o.riderId);
      s = by[o.riderId] = { id:o.riderId, name:(r && r.name) || "Rider",
                            r:r, jobs:[], lat:null, lng:null, at:0, own:false };
    }
    s.jobs.push(o);
    if(o.rLat && (o.rAt || 0) > s.at){ s.lat = o.rLat; s.lng = o.rLng; s.at = o.rAt; }
  });
  return Object.keys(by).map(function(k){
    var s = by[k];
    if(!s.lat && s.r && s.r.lat){ s.lat = s.r.lat; s.lng = s.r.lng; s.at = s.r.at || 0; s.own = true; }
    s.fresh = staleness(s.at);
    var opened = s.jobs.some(function(o){ return o.status === "on_way" || o.rAt; });
    s.line = !s.at
      ? (opened ? "phone is not sharing its location" : "has not opened the job yet")
      : s.own
        ? "last seen " + s.fresh.txt + " · before this job"
        : s.fresh.state === "live" ? "moving now"
        : "last seen " + s.fresh.txt + " — the phone may have slept";
    return s;
  }).sort(function(a,b){ return (b.at || 0) - (a.at || 0); });
}

/* The strip on the map: every rider with a job, in one line each,
   whether or not they could be drawn. Tapping a row goes to them. */
/* v281: riders and traffic used to cover the map. Now they are two small
   pills in one row under the tabs; each opens its short list on a click
   and remembers it on this device. Closed, they say only what matters:
   how many riders, and whether any of them needs a look. */
function mapTop(box){
  var t = box.querySelector(".maptop");
  if(!t){
    t = document.createElement("div"); t.className = "maptop";
    ["mousedown","touchstart","dblclick","wheel","click"].forEach(function(k){
      t.addEventListener(k, function(e){ e.stopPropagation(); }, { passive:true });
    });
    box.appendChild(t);
  }
  /* under the floating tab bar, however tall it wraps to today */
  try{
    var bar = box.closest(".console").querySelector(".conbar");
    if(bar) t.style.top = Math.round(bar.getBoundingClientRect().bottom - box.getBoundingClientRect().top + 8) + "px";
  }catch(e){}
  return t;
}
function riderShort(s){
  if(!s.at) return s.jobs.some(function(o){ return o.status === "on_way" || o.rAt; }) ? "not sharing" : "not opened yet";
  if(s.own) return "seen " + s.fresh.txt + " · before job";
  if(s.fresh.state === "live") return "moving";
  return "seen " + s.fresh.txt;
}
function riderStrip(box, spots){
  box._spots = spots;   /* so the traffic pill can close this list */
  var top = mapTop(box), old = top.querySelector(".riderstrip");
  if(old) old.remove();
  if(!spots.length) return;
  var open = false; try{ open = localStorage.getItem("hayat_ridopen") === "1"; }catch(e){}
  var shorts = spots.map(riderShort), none = spots.filter(function(s){ return !s.at; }).length,
      quiet = spots.filter(function(s){ return s.at && (s.own || s.fresh.state !== "live"); }).length,
      cnt = function(t){ return shorts.filter(function(x){ return x === t; }).length; };
  var sum = cnt("not sharing") ? cnt("not sharing") + " not sharing" : cnt("not opened yet") ? cnt("not opened yet") + " not opened" : quiet ? quiet + " quiet" : "all moving";
  var d = document.createElement("div");
  d.className = "riderstrip" + (open ? " open" : "") + (none ? " s-bad" : quiet ? " s-warn" : " s-ok");
  d.innerHTML =
    '<button class="mtpill rspill" data-rsx aria-expanded="' + open + '" title="Riders with a job · click to ' + (open ? "close" : "open") + '">' +
      '<span class="mtic">🏍</span><b>' + spots.length + (spots.length === 1 ? " rider" : " riders") + '</b>' +
      '<span class="mtsum">' + esc(sum) + '</span><span class="mtchev">' + (open ? "▴" : "▾") + '</span></button>' +
    (open ? '<div class="mtlist">' + spots.map(function(s){
      var k = !s.at ? "none" : s.own ? "cold" : s.fresh.state;
      return '<button class="rsrow f-' + k + '" data-rs="' + esc(s.id) + '" title="' + esc(s.name + " · " + s.line + " · " + s.jobs.map(function(o){ return o.id; }).join(", ")) + '">' +
        '<span class="rdot"></span><span class="rsname">' + esc(shortName(s.name)) + '</span>' +
        '<span class="rsline">' + esc(riderShort(s)) + '</span>' +
        '<span class="rsjobs">' + s.jobs.length + (s.jobs.length === 1 ? " job" : " jobs") + '</span></button>';
    }).join("") + '</div>' : '');
  d.addEventListener("click", function(e){
    if(e.target.closest("[data-rsx]")){
      try{ localStorage.setItem("hayat_ridopen", open ? "0" : "1"); if(!open) localStorage.setItem("hayat_trafopen2", "0"); }catch(x){}
      riderStrip(box, spots); if(!open && box.querySelector(".trafstrip.open")) trafficStrip(box); return;
    }
    var b = e.target.closest("[data-rs]"); if(!b) return;
    var s = spots.filter(function(x){ return x.id === b.getAttribute("data-rs"); })[0];
    if(!s) return;
    if(s.lat && AMAP){ AMAP.setView([s.lat, s.lng], Math.max(AMAP.getZoom(), 15)); return; }
    location.hash = "#/admin/o/" + s.jobs[0].id;
  });
  top.insertBefore(d, top.firstChild);
}

/* One dock on every office screen, in the same order, the
   current one lit. Four screens used to carry four different
   docks of bare icons, and the customer book looked so much
   like the orders console that Majid read its List / Map as
   the orders map and wondered where the Board had gone. */
/* What somebody may open is what they are shown. A waiter with
   the orders board greyed out is a waiter who taps it anyway. */
function dockAllows(key){
  if(unlocked() || STORE.isOffice()) return true;
  var r = ME.role;
  if(r === "captain") return ["pos","kds","wait","orders","captain"].indexOf(key) >= 0;
  if(r === "waiter")  return ["pos","clean","captain"].indexOf(key) >= 0;
  if(r === "kitchen") return ["kds","clean","stock"].indexOf(key) >= 0;
  if(r === "cleaner") return key === "clean";
  return true;
}

function officeDock(here){
  var n = STORE.riders().length;
  var B = [
    ["pos",    "#/admin/pos",    "\u2317",       "Counter"],
    ["call",   "#/admin/call",   "\u260E",       "Phone order"],
    ["orders", "#/admin",        "\u25A6",       "Orders"],
    ["who",    "#/admin/who",    "\uD83D\uDC64", "Customers"],
    ["riders", "#/admin/riders", "\uD83C\uDFCD", "Riders"]
  ];
  /* the rest live in a drawer, so the dock fits any screen */
  var M = [
    ["hub",    "hub.html",       "\u2302",       "All apps",    "Every page and its link, in one place"],
    ["cash",   "#/admin/cash",   "\uD83D\uDCB5", "Drawer",      "Float, cash in and out, close the day"],
    ["menu",   "#/admin/menu",   "\uD83C\uDF7D", "Menu",        "Import, arrange, hide dishes"],
    ["google", "#/admin/google", "G",             "Google",      "Reviews and the business profile"],
    ["print",  "#/admin/print",  "\uD83D\uDDA8", "Printing",    "Kitchen and bill printers, KOT split"],
    ["owner",  "owner.html",     "\uD83D\uDCCA", "Owner board", "Live sales, tables, kitchens, purchases"],
    ["sim",    "sim.html",       "\u23F1",       "Service sim", "Replay our bills on the floor plan"],
    ["kds",    "kds.html",       "\uD83C\uDF73", "Kitchen screen", "Orders for each kitchen, tap Done"],
    ["wait",   "waitlist.html",  "\u23F3",       "Waitlist",    "Guests waiting, quoted time, WhatsApp"],
    ["clean",  "clean.html",     "\uD83E\uDDF9", "Cleaning",    "Today's cleaning, overdue, staff codes"],
    ["setup",  "setup.html",     "\uD83D\uDC65", "Staff & tables", "Staff codes, halls, tables, captain menu, UPI, trial"],
    ["stock",  "stock.html",     "\uD83D\uDCE6", "Stock buys",  "Photo of a supplier bill \u2192 stock purchase (not VMENU)"],
    ["planner","planner.html",   "\uD83D\uDCD0", "Space planner", "Rooms, restaurant, kitchen \u00b7 2D + 3D"],
    ["captain","captain.html",   "\uD83E\uDDD1\u200D\uD83C\uDF73", "Captain app",  "Waiters: tables, KOT, bills, UPI"]
  ];
  B = B.filter(function(b){ return dockAllows(b[0]); });
  M = M.filter(function(m){ return dockAllows(m[0]); });
  var inMore = M.some(function(m){ return m[0] === here; });
  var more = '<div class="dockmore">' +
    '<div class="dockdrawer" role="menu" hidden>' + M.map(function(m){
      var on = m[0] === here, inner = '<span class="ddic">' + m[2] + '</span><span class="ddtx"><b>' + m[3] + '</b><small>' + m[4] + '</small></span>';
      return m[1].charAt(0) === "#"
        ? '<button class="dditem' + (on ? " on" : "") + '" role="menuitem" data-go="' + m[1] + '"' + (on ? ' aria-current="page"' : '') + '>' + inner + '</button>'
        : '<a class="dditem" role="menuitem" href="' + m[1] + '">' + inner + '</a>';
    }).join("") + '</div>' +
    '<button class="dockbtn wide dmore' + (inMore ? " on" : "") + '" aria-haspopup="menu" aria-expanded="false" title="More">' +
      '\u22EF<span class="dlab">' + (inMore ? M.filter(function(m){ return m[0] === here; })[0][3] : "More") + '</span></button>' +
  '</div>';
  return '<div class="condock">' + B.map(function(b){
    var on = b[0] === here;
    return '<button class="dockbtn wide' + (on ? " on" : "") + '" data-go="' + b[1] +
      '" title="' + b[3] + '"' + (on ? ' aria-current="page"' : '') + '>' +
      b[2] + '<span class="dlab">' + b[3] + '</span>' +
      (b[0] === "riders" && n ? '<span class="dockn">' + n + '</span>' : '') +
      '</button>';
  }).join("") + more + '</div>';
}
/* the More drawer: one handler for every repaint of the dock */
document.addEventListener("click", function(e){
  var t = e.target, btn = t.closest && t.closest(".dmore");
  var open = document.querySelectorAll(".dockdrawer:not([hidden])");
  if(btn){
    var d = btn.parentNode.querySelector(".dockdrawer"), was = !d.hidden;
    open.forEach(function(x){ x.hidden = true; });
    d.hidden = was; btn.setAttribute("aria-expanded", was ? "false" : "true");
    return;
  }
  if(t.closest && t.closest(".dockdrawer") && !t.closest(".dditem")) return;
  open.forEach(function(x){ x.hidden = true; var b = x.parentNode.querySelector(".dmore"); if(b) b.setAttribute("aria-expanded","false"); });
});
document.addEventListener("keydown", function(e){
  if(e.key === "Escape") document.querySelectorAll(".dockdrawer:not([hidden])").forEach(function(x){ x.hidden = true; });
});

/* the word in front of a console's tabs: which book this is */
function tabCap(t){ return '<span class="tabcap">' + esc(t) + '</span>'; }

/* v405: built once, then kept. Every repaint of the office console (a new
   order, a status change, the autopilot's 5-second countdown, a rider's
   ping) used to remove the map and build a new one: tiles flashed, an open
   pin closed, and a zoom or drag in progress snapped back - "the map resets
   every second". Now the live map is moved into the new page and its pins
   are moved / changed in place. The view is set only when the map is first
   built (the saved view, else the shop's patch) or when the person taps the
   home button. */
var AMAP_BOX = null, AMAP_PTS = [], ALAYER = null, ACLUS = null, OMARKS = {}, RSIG = {};
function amapPin(store, id, ll, opts, html, pop){
  var LF = window.L, m = store[id];
  if(m){
    m.setLatLng(ll);
    if(m._hh !== html){ m.setIcon(LF.divIcon({ className:opts.cls, html:html, iconSize:null, iconAnchor:opts.anchor })); m._hh = html; }
    if(m._pp !== pop){ m.setPopupContent(pop); m._pp = pop; }
    if(m.options.zIndexOffset !== opts.z) m.setZIndexOffset(opts.z);
    return m;
  }
  m = LF.marker(ll, { zIndexOffset:opts.z, icon: LF.divIcon({ className:opts.cls, html:html, iconSize:null, iconAnchor:opts.anchor }) })
        .addTo(ALAYER).bindPopup(pop);
  m._hh = html; m._pp = pop;
  return (store[id] = m);
}
function drawAdminMap(list, blind){
  if(!el("admap")) return;
  list = list || [];
  /* A rider carrying an order with no customer pin still has a
     position of their own, and the office still wants to see it.
     The order cannot be drawn; the rider can. */
  var riding = list.concat(blind || []);

  loadLeaflet().then(function(){
    var box = el("admap");
    if(!box) return;               /* the page moved on while Leaflet loaded */
    var LF = window.L, fresh = false;
    if(AMAP && AMAP_BOX && ALAYER){
      /* the repaint drew an empty box: put the live map in its place */
      if(AMAP_BOX !== box){ box.parentNode.replaceChild(AMAP_BOX, box); box = AMAP_BOX; try{ AMAP.invalidateSize(); }catch(e){} }
    } else {
      fresh = true;
      try{ if(box._leaflet_id){ box._leaflet_id = null; box.innerHTML = ""; } }catch(e){}
      /* Leaflet puts zoom top-left by default, which is exactly
         where the Board / List / Map tabs float. Moved out of
         their way rather than asking the office to aim. */
      if(AMAP){ try{ AMAP._animatingZoom = false; AMAP.remove(); }catch(e){} AMAP = null; }   /* _animatingZoom: Leaflet's zoom-end timer outlives remove() and throws on the dead map */
      AMAP = LF.map(box, { zoomControl:false })
               .setView([HOME.lat, HOME.lng], HOMEZOOM);   /* replaced by the saved view / frameMap below */
      AMAP_BOX = box; OMARKS = {}; RMARKS = {}; RSIG = {}; ACLUS = null;
      LF.control.zoom({ position:"topright" }).addTo(AMAP);
      tameMap(AMAP, box);
      tileLayer(LF).addTo(AMAP);
      trafficLayer(LF, AMAP);
      /* the restaurant, so the office can see how far each one is */
      LF.circleMarker([HOME.lat, HOME.lng], {
        radius:7, color:"#FFFFFF", weight:2, fillColor:"#1B2410", fillOpacity:1
      }).addTo(AMAP).bindPopup("Hayat — the kitchen");
      ALAYER = LF.layerGroup().addTo(AMAP);
    }

    if(ACLUS){ try{ AMAP.removeLayer(ACLUS); }catch(e){} ACLUS = null; }
    if(HEAT){ ACLUS = LF.layerGroup().addTo(AMAP); drawClusters(ACLUS, list); }
    trafficStrip(box); readTraffic();

    var pts = [[HOME.lat, HOME.lng]];

    /* Every rider with a job, once - not once per order. A rider
       who has not opened the job yet has no position on the order,
       but usually has a last one of their own; that is drawn,
       marked as old, so the office at least knows where they were.
       A rider with no position at all is still listed in the strip
       below, because "not on the map" must never read as "fine". */
    var spots = ridersOnMap(riding), seenR = {};
    spots.forEach(function(s){
      if(!s.lat) return;
      pts.push([s.lat, s.lng]); seenR[s.id] = 1;
      amapPin(RMARKS, s.id, [s.lat, s.lng], { cls:"omark bike f-" + (s.own ? "old" : s.fresh.state), anchor:[14, 14], z:500 },
        '<span class="bikedot">🏍</span>' +
        '<span class="tag">' + esc(shortName(s.name)) +
        ' · ' + s.jobs.length + (s.jobs.length > 1 ? " jobs" : " job") + '</span>',
        "<b>" + esc(s.name) + "</b><br>" +
        esc(s.line) + "<br>" +
        s.jobs.map(function(o){
          return '<a href="#/admin/o/' + esc(o.id) + '">' + esc(o.id) + '</a> · ' +
                 esc(shortName(o.name)) + ' · ' + esc(STEP[o.status].t);
        }).join("<br>"));
    });
    Object.keys(RMARKS).forEach(function(id){ if(!seenR[id]){ try{ ALAYER.removeLayer(RMARKS[id]); }catch(e){} delete RMARKS[id]; } });
    riderStrip(box, spots);

    var seenO = {};
    list.forEach(function(o){
      pts.push([o.lat, o.lng]);
      if(HEAT) return;          /* the clusters are the picture now */
      seenO[o.id] = 1;
      var wants = needsRider(o);

      /* Assigning from the pin, because the map is where you can
         see which rider is nearest to it. Walking back to the
         board to do the same thing is the long way round. */
      var free = STORE.riders().filter(function(r){
        return r.avail !== false && (r.uid || r.claimedAt);
      });
      var picker = "";
      if(wants){
        picker = free.length
          ? '<div class="mpick"><select class="fld sel mini" data-massign="' + esc(o.id) + '">' +
              '<option value="">Send a rider…</option>' +
              free.map(function(r){
                var st = riderState(r);
                return '<option value="' + esc(r.id) + '">' + esc(r.name) +
                       ' · ' + esc(st.t) + '</option>';
              }).join("") +
            '</select></div>'
          : '<div class="mpick"><a href="#/admin/riders">No rider is available</a></div>';
      }

      amapPin(OMARKS, o.id, [o.lat, o.lng], { cls:"omark" + (wants ? " wants" : ""), anchor:[7, 7], z: wants ? 400 : 0 },
        '<span class="dot" style="background:' + statusColour(o.status) + '"></span>' +
        '<span class="tag">' + (wants ? '● ' : '') +
        esc(shortName(o.name)) + ' · ' + rupee(o.total) +
        (o.riderId && o.status !== "delivered"
          ? ' · 🏍 ' + esc(shortName((STORE.rider(o.riderId) || {}).name || "rider"))
          : '') + '</span>',
        "<b>" + esc(o.id) + "</b> · " + esc(STEP[o.status].t) +
        (wants ? ' · <b class="wantsr">no rider yet</b>' : "") + "<br>" +
        esc(o.name) + "<br>" + rupee(o.total) +
        (o.riderId ? " · 🏍 " + esc((STORE.rider(o.riderId) || {}).name || "rider") : "") +
        (distLabel(o) ? " · " + distLabel(o) + " away" : "") + "<br>" +
        picker +
        '<a href="#/admin/o/' + esc(o.id) + '"><b>Open the order</b></a><br>' +
        '<a href="' + esc(mapsFromShop(o)) + '" target="_blank" rel="noopener">Google Maps</a>' +
        ' &middot; ' +
        '<a href="' + esc(waCustomer(o, msgOnWay(o))) + '" target="_blank" rel="noopener">WhatsApp</a>');
    });
    Object.keys(OMARKS).forEach(function(id){ if(!seenO[id]){ try{ ALAYER.removeLayer(OMARKS[id]); }catch(e){} delete OMARKS[id]; } });
    AMAP_PTS = pts;

    if(!fresh) return;           /* a kept map keeps the view the person is looking at */
    /* Three kilometres round the shop, stretched to hold anyone
       further out. The office's view of its own patch, every time. */
    if(AVIEW && AVIEW.c) AMAP.setView(AVIEW.c, AVIEW.z);
    else frameMap(AMAP, pts);
    AMAP.on("moveend", function(){ AVIEW = { c: AMAP.getCenter(), z: AMAP.getZoom() }; saveView(); });
    /* one button to go back to the whole picture */
    var home = LF.control({ position:"topright" });
    home.onAdd = function(){
      var d = LF.DomUtil.create("div", "leaflet-bar maphome");
      d.innerHTML = '<a href="#" title="Show everything">⌂</a>';
      LF.DomEvent.on(d, "click", function(e){ LF.DomEvent.stop(e); AVIEW = null; saveView(); frameMap(AMAP, AMAP_PTS); });
      return d;
    };
    home.addTo(AMAP);
    watchSize(box, AMAP);
  }).catch(function(err){
    var box = el("admap"); if(!box) return;
    box.innerHTML = '<div class="mapfail">The map is not loading here.<br><small>' +
      esc(String(err && err.message || err)) + '</small></div>';
  });
}

/* Never let a broken database hide behind a normal-looking screen. */
function connBanner(){
  if(!C().firebase || !C().firebase.projectId)
    return '<div class="conn warn">Demo mode \u2014 orders stay on this device only.</div>';
  if(STORE.live()) return '<div class="conn ok">Live \u00b7 shared with every device</div>';
  var f = STORE.fault();
  if(f === "no-database")
    return '<div class="conn bad"><b>The Firestore database has not been created.</b>' +
           'Anything saved now disappears on refresh. Firebase console \u2192 ' +
           'Firestore Database \u2192 Create database \u2192 test mode.</div>';
  if(f === "rules-deny")
    return '<div class="conn bad"><b>Firestore is refusing this app.</b>' +
           'The security rules are blocking reads and writes.</div>';
  return '<div class="conn warn">Connecting\u2026 nothing is saved to the cloud yet.</div>';
}

/* Delivered orders carry a doorstep the rider's phone recorded.
   Only the office may write the customer book, so the office is
   what moves them across - quietly, whenever it looks at the
   board. Each order is promoted once and then marked. */
/* With Firestore live the rules do this comparison. Without it -
   one machine, demo mode - somebody has to, and the office is the
   only party allowed to see both halves. */
/* Somebody sitting at the office board IS the office, whether
   they signed in with a Firebase staff account or opened the
   door with the passcode. Only checking the signed-in role
   meant a passcode admin silently learned nothing: the customer
   book never filled and codes were never approved. */
function atTheDesk(){ return STORE.isOffice() || unlocked(); }

var CHECKING = false;

function checkCodes(){
  if(!atTheDesk() && STORE.live()) return;
  /* same trap as learnDoorsteps: approving redraws the board, and
     the redraw calls this again */
  if(CHECKING) return;
  CHECKING = true;
  try{
  STORE.waiting().forEach(function(v){
    if(v.code && v.codeTry && String(v.codeTry) === String(v.code)){
      STORE.approveSight(v.id);
    }
  });
  } finally { CHECKING = false; }
}

/* Writing to the book redraws the board, and redrawing the board
   runs this function. Marking the order only AFTER the write meant
   the redraw arrived while the order still looked unlearned, and it
   learned it again, for ever - Firestore gave up with "too much
   recursion". The flag goes down first, and this will not re-enter
   itself while it is still running. */
var LEARNING = false;

function learnDoorsteps(){
  if(!atTheDesk() && STORE.live()) return;
  if(LEARNING) return;
  LEARNING = true;
  try{
    STORE.orders().forEach(function(o){
      if(o.doorLearned) return;

      /* Everything the office has ever been told about this number,
         gathered under one record. An order placed from the website
         teaches us a name and an address; a delivered one teaches us
         the doorstep, which is worth more. */
      if(o.status === "delivered" && o.doorLat){
        STORE.edit(o.id, { doorLearned: true });
        STORE.rememberCustomer(o, {
          lat: o.doorLat, lng: o.doorLng,
          locFrom: "delivered", locAt: o.doorAt || Date.now()
        });
        return;
      }

      /* not delivered yet: still worth recording who they are */
      if(!o.custLearned && phoneKey(o.phone)){
        STORE.edit(o.id, { custLearned: true });
        STORE.rememberCustomer(o);
      }
    });

    /* Where their phone last was, moved into the book. It goes
       into its own three fields and never near lat/lng, which is
       where a rider is supposed to ride to. */
    var pings = STORE.pings();
    Object.keys(pings).forEach(function(id){
      var p = pings[id], c = STORE.customer(id);
      if(!c || !p.at) return;
      if((c.seenAt || 0) >= p.at) return;
      /* at: c.lastAt on purpose. rememberCustomer moves lastAt
         to now when it is not told otherwise, and opening the app
         is not ordering - without this every ping would make a
         customer look recently active and "gone quiet" would
         never find anybody. */
      STORE.rememberCustomer({ phone: c.phone, at: c.lastAt || 0 },
        { seenLat: p.lat, seenLng: p.lng, seenAt: p.at });
    });
  } finally { LEARNING = false; }
}

/* ------------------------------------------------------------
   THE CUSTOMER BOOK

   Everyone who has ever ordered, wherever they came from, with
   what we know about where they live. Two ways to read it: a
   list to search when the phone rings, and a map to look at
   when you are deciding where to put a leaflet.
   ------------------------------------------------------------ */
var CQ = "";        /* what the office is searching for */
var CVIEW = "list";
/* recent | quiet | orders | spend - how the book is stacked */
var CSORT = "recent";
/* when true the list is a job to work through, not a directory */
var CONLY = false;

try{ CSORT = localStorage.getItem("hayat_csort") || "recent"; }catch(e){}

/* Somebody who has not ordered in this long has gone quiet. Six
   weeks is roughly "missed a month of Fridays" for a restaurant
   people use a couple of times a month. */
var QUIET_DAYS = 42;

function daysSince(t){
  if(!t) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

function lastSeenWords(c){
  var d = daysSince(c.lastAt);
  if(d === null) return "never ordered";
  if(d === 0) return "today";
  if(d === 1) return "yesterday";
  if(d < 30)  return d + " days ago";
  if(d < 60)  return "a month ago";
  return Math.floor(d / 30) + " months ago";
}

function isQuiet(c){
  var d = daysSince(c.lastAt);
  return d !== null && d >= QUIET_DAYS;
}

function custStats(c){
  var mine = STORE.orders().filter(function(o){
    return phoneKey(o.phone) === c.id && o.status !== "cancelled";
  });
  var spend = mine.reduce(function(n,o){ return n + (o.total || 0); }, 0);
  return { n: mine.length, spend: spend, last: mine[0] };
}

/* ------------------------------------------------------------
   ARRANGING THE MENU

   What sells goes to the top; what has run out goes dark. Drag
   with a mouse, or use the arrows with a thumb - a phone in a
   kitchen has no mouse. Every change saves at once and the
   customer's menu follows it on the next repaint.
   ------------------------------------------------------------ */
var MA_OPEN = null;      /* the category whose dishes are showing */

/* ============================================================
   PRINTING, SET UP FROM THE DESK

   Which printer is the mandi kitchen, which is the front, which
   prints the bill; which categories go to which kitchen; paper
   width. All of it lives in settings/print, and the shop PC's
   print agent follows it live - nothing to edit on the PC.
   ============================================================ */
var PRINT_WATCHED = false;
function printWatch(){
  if(PRINT_WATCHED || !FB || !window.__printWatch) return;
  PRINT_WATCHED = true;
  window.__printWatch();
}

function agentState(){
  var a = STORE.printAgent();
  if(!a || !a.seen) return { ok:false, t:"Print agent has never connected" };
  var age = Date.now() - a.seen;
  if(age > 3 * 60000) return { ok:false, t:"Print agent last seen " + Math.round(age / 60000) + " min ago" + (a.host ? " on " + a.host : "") };
  var bad = Object.keys(a.printers || {}).filter(function(k){ return a.printers[k] !== "ok"; });
  if(bad.length) return { ok:false, t:bad.join(", ") + " printer not reachable" };
  return { ok:true, t:"Print agent online" + (a.host ? " on " + a.host : "") };
}

/* the board's pill: only when the shop PC is meant to be printing */
function printerPill(){
  if(STORE.printSettings().mode !== "agent") return "";
  printWatch();
  var st = agentState();
  return '<a class="pill' + (st.ok ? " quiet" : " warn") + '" href="#/admin/print" title="' + esc(st.t) + '">🖨 ' +
    (st.ok ? "printing" : "printer!") + '</a>';
}

function viewPrintAdmin(main){
  gate(main, function(){ paintPrintAdmin(main); });
}

function paintPrintAdmin(main){
  printWatch(); posStyle();
  var ps = STORE.printSettings(), st = agentState(), a = STORE.printAgent() || {};
  var mode = ps.mode === "agent" ? "agent" : "browser";
  var cats = (window.MENU || []);
  var jobs = STORE.printJobs().slice(0, 6);
  var prow = function(key, label, hint){
    var v = ps[key] || "", ok = (a.printers || {})[key];
    return '<div class="prow2">' +
      '<span class="pdot2 ' + (!v ? "" : ok === "ok" ? "ok" : ok ? "bad" : "") + '"></span>' +
      '<div class="ln"><b>' + esc(label) + '</b><small>' + esc(hint) + '</small></div>' +
      '<input class="fld" data-pkey="' + key + '" placeholder="192.168.1.50  or  win:POS-80" value="' + esc(v) + '">' +
    '</div>';
  };

  main.innerHTML = shell("Printing",
    '<div class="editwrap wide printwrap">' +
      '<h3 class="mini">Where tickets go</h3>' +
      '<div class="modes">' +
        '<button class="modeopt' + (mode === "browser" ? " on" : "") + '" data-pmode="browser">' +
          '<b>This browser</b><small>A print window opens; you choose the printer each time.</small></button>' +
        '<button class="modeopt' + (mode === "agent" ? " on" : "") + '" data-pmode="agent">' +
          '<b>Shop PC printers</b><small>Silent. Tickets go straight to the kitchens and the counter.</small></button>' +
      '</div>' +
      (mode === "agent"
        ? '<p class="agentline ' + (st.ok ? "ok" : "bad") + '"><span class="pdot2 ' + (st.ok ? "ok" : "bad") + '"></span>' + esc(st.t) +
          '</p>'
        : '') +

      '<h3 class="mini">Printers</h3>' +
      prow("bill",  "Counter · bills", "the customer's bill; blank = same as the first kitchen") +
      ((a.found || []).length
        ? '<div class="found"><span class="ulbl">Found on the shop network</span>' + a.found.map(function(ip){
            var used = ["main","front","bill"].filter(function(k){ return (ps[k] || "").split(":")[0] === ip; });
            return '<span class="fchip">' + esc(ip) + (used.length ? ' <small>= ' + used.join(", ") + '</small>' :
              ' <button class="linky" data-use="' + esc(ip) + '|main">main</button>' +
              '<button class="linky" data-use="' + esc(ip) + '|front">front</button>' +
              '<button class="linky" data-use="' + esc(ip) + '|bill">bill</button>') + '</span>';
          }).join("") + '</div>'
        : (mode === "agent" && st.ok ? '<p class="shopnote left">No printer answered on the network yet. Print the printer\'s self-test (hold its feed button 3\u20135 s) \u2014 the slip shows its IP \u2014 and type it above.</p>' : '')) +
      '<p class="shopnote left">A LAN printer is its address (port 9100 assumed). A USB printer installed in Windows is <code>win:</code> and its name.</p>' +

      '<h3 class="mini">Paper &amp; tickets</h3>' +
      '<div class="pgrid">' +
        '<label class="pcell"><span>Roll width</span><div class="segs">' +
          '<button class="seg' + ((ps.paper || "80") === "80" ? " on" : "") + '" data-pset="paper|80">80 mm</button>' +
          '<button class="seg' + (ps.paper === "58" ? " on" : "") + '" data-pset="paper|58">58 mm</button></div></label>' +
        '<label class="pcell"><span>KOT when accepted</span><div class="segs">' +
          '<button class="seg' + (autoKot() ? " on" : "") + '" data-pset="autoKot|1">Auto</button>' +
          '<button class="seg' + (!autoKot() ? " on" : "") + '" data-pset="autoKot|0">By hand</button></div></label>' +
        '<label class="pcell"><span>Bill copies</span><div class="segs">' +
          [1,2].map(function(n){ return '<button class="seg' + ((+ps.copies_bill || 1) === n ? " on" : "") + '" data-pset="copies_bill|' + n + '">' + n + '</button>'; }).join("") +
        '</div></label>' +
      '</div>' +
      '<input class="fld" data-pkey="address" placeholder="Address on the bill" value="' + esc(ps.address || C().address || "") + '">' +
      '<input class="fld" data-pkey="phone" placeholder="Phone on the bill" value="' + esc(ps.phone || String(C().whatsapp || "").replace(/^91/, "")) + '">' +

      '<h3 class="mini">Kitchens &amp; KOT printers</h3>' +
      (function(){
        var K = posKitchens(), custom = !!(ps.kitchens && ps.kitchens.length);
        var rows = K.map(function(k, i){
          var ok = (a.printers || {})[k.key];
          return '<div class="kitrow">' +
            '<span class="pdot2 ' + (!k.printer ? "" : ok === "ok" ? "ok" : ok ? "bad" : "") + '"></span>' +
            '<input class="fld" data-kn="' + i + '" value="' + esc(k.name) + '" placeholder="Kitchen name"' + (custom ? '' : ' disabled') + '>' +
            '<input class="fld" data-kp="' + i + '" value="' + esc(k.printer || "") + '" placeholder="192.168.1.50  or  win:POS-80">' +
            '<div class="segs">' + [1,2,3].map(function(n){ return '<button class="seg' + ((+k.copies || 1) === n ? " on" : "") + '" data-kc="' + i + '|' + n + '">' + n + '×</button>'; }).join("") + '</div>' +
            '<label class="kchk"><input type="checkbox" data-kx="' + i + '"' + (k.cancel !== false ? ' checked' : '') + '> cancel tickets</label>' +
            (custom ? '<label class="kchk"><input type="radio" name="kdef" data-kd="' + i + '"' + (k.dflt ? ' checked' : '') + '> default</label>' +
                      (K.length > 1 ? '<button class="linky" data-kr="' + i + '">Remove</button>' : '') : '') +
          '</div>';
        }).join("");
        var catRows = cats.map(function(c){
          var cur = kotStation({ id: (c.items && c.items[0] || {}).id, name: c.name });
          var set = custom ? (K.filter(function(k){ return (k.cats || []).indexOf(c.id) >= 0; })[0] || {}).key || cur : ((ps.stations || {})[c.id] || cur);
          return '<div class="line"><div class="ln"><b>' + esc(label(c.name)) + '</b><small>' + (c.items || []).length + ' dishes</small></div>' +
            '<div class="segs">' + K.map(function(k){ return '<button class="seg' + (set === k.key ? " on" : "") + '" data-kcat="' + esc(c.id) + '|' + esc(k.key) + '">' + esc(k.name) + '</button>'; }).join("") + '</div></div>';
        }).join("");
        return '<div class="kitlist">' + rows + '</div>' +
          '<div class="rowbtns"><button class="shopbtn ghost" id="kAdd">+ Add a kitchen</button></div>' +
          '<p class="shopnote left">Each kitchen gets its own KOT, printed at its printer and shown on its kitchen screen. Taking off an item that was already sent prints a CANCEL ticket at that kitchen, unless you untick it.</p>' +
          '<h3 class="mini">Which kitchen cooks what</h3><div class="lines">' + catRows + '</div>';
      })() +

      '<div class="rowbtns">' +
        '<button class="shopbtn ghost" id="ptest">Print a test ticket</button>' +
      '</div>' +
      (jobs.length
        ? '<h3 class="mini">Recent</h3><div class="lines slim">' + jobs.map(function(j){
            var res = j.result ? Object.keys(j.result).map(function(k){ return k + ": " + j.result[k]; }).join(" · ") : (j.done ? "printed" : "waiting…");
            return '<div class="line"><div class="ln"><b>' + esc((j.kind || "").toUpperCase()) + ' · ' + esc((j.order || {}).id || "") + '</b>' +
              '<small>' + esc(when(j.sentAt)) + ' · ' + esc(res) + '</small></div>' +
              '<span class="pdot2 ' + (j.done ? "ok" : j.tries >= 3 ? "bad" : "") + '"></span></div>';
          }).join("") + '</div>'
        : '') +
      '<div class="dockroom"></div>' +
      officeDock("print") +
    '</div>', true);

  main.querySelectorAll("[data-pmode]").forEach(function(b){
    b.onclick = function(){ STORE.savePrintSettings({ mode: b.dataset.pmode }); paintPrintAdmin(main); };
  });
  main.querySelectorAll("[data-pkey]").forEach(function(n){
    n.onchange = function(){ var p = {}; p[n.dataset.pkey] = n.value.trim(); STORE.savePrintSettings(p); shopToast("Saved."); };
  });
  main.querySelectorAll("[data-pset]").forEach(function(b){
    b.onclick = function(){
      var p = b.dataset.pset.split("|"), v = p[1], patch = {};
      patch[p[0]] = p[0] === "autoKot" ? v === "1" : (p[0] === "copies_bill" ? +v : v);
      STORE.savePrintSettings(patch); paintPrintAdmin(main);
    };
  });
  /* kitchens: the first change turns the two built-in ones into an editable list,
     with today's category split written into it so nothing moves */
  function kitList(){
    var cur = STORE.printSettings();
    if(cur.kitchens && cur.kitchens.length) return JSON.parse(JSON.stringify(cur.kitchens));
    var K = posKitchens().map(function(k){ return Object.assign({}, k, { cats: [] }); });
    cats.forEach(function(c){ var st = kotStation({ id: (c.items && c.items[0] || {}).id, name: c.name }); var hit = K.filter(function(k){ return k.key === st; })[0] || K[0]; hit.cats.push(c.id); });
    K[0].dflt = true; return K;
  }
  function kitSave(K){
    var patch = { kitchens: K };
    /* the printers also under their old keys, so an older print agent keeps working */
    K.forEach(function(k){ if(k.key === "main" || k.key === "front"){ patch[k.key] = k.printer || ""; patch["copies_" + k.key] = +k.copies || 1; } });
    STORE.savePrintSettings(patch); paintPrintAdmin(main);
  }
  main.querySelectorAll("[data-kn]").forEach(function(n){ n.onchange = function(){ var K = kitList(); K[+n.dataset.kn].name = n.value.trim() || K[+n.dataset.kn].name; kitSave(K); }; });
  main.querySelectorAll("[data-kp]").forEach(function(n){ n.onchange = function(){ var K = kitList(); K[+n.dataset.kp].printer = n.value.trim(); kitSave(K); shopToast("Saved."); }; });
  main.querySelectorAll("[data-kc]").forEach(function(b){ b.onclick = function(){ var p = b.dataset.kc.split("|"), K = kitList(); K[+p[0]].copies = +p[1]; kitSave(K); }; });
  main.querySelectorAll("[data-kx]").forEach(function(c){ c.onchange = function(){ var K = kitList(); K[+c.dataset.kx].cancel = c.checked; kitSave(K); }; });
  main.querySelectorAll("[data-kd]").forEach(function(c){ c.onchange = function(){ var K = kitList(); K.forEach(function(k, i){ k.dflt = i === +c.dataset.kd; }); kitSave(K); }; });
  main.querySelectorAll("[data-kr]").forEach(function(b){ b.onclick = function(){ var K = kitList(), i = +b.dataset.kr, gone = K[i]; K.splice(i, 1); (gone.cats || []).forEach(function(c){ (K[0].cats = K[0].cats || []).push(c); }); if(!K.some(function(k){ return k.dflt; })) K[0].dflt = true; kitSave(K); }; });
  main.querySelectorAll("[data-kcat]").forEach(function(b){ b.onclick = function(){ var p = b.dataset.kcat.split("|"), K = kitList(); K.forEach(function(k){ k.cats = (k.cats || []).filter(function(c){ return c !== p[0]; }); }); var t = K.filter(function(k){ return k.key === p[1]; })[0]; if(t) t.cats.push(p[0]); kitSave(K); }; });
  var kadd = el("kAdd"); if(kadd) kadd.onclick = function(){ var K = kitList(), n = 1; while(K.some(function(k){ return k.key === "k" + n; })) n++; K.push({ key: "k" + n, name: "Kitchen " + (K.length + 1), printer: "", copies: 1, cancel: true, cats: [] }); kitSave(K); };
  main.querySelectorAll("[data-use]").forEach(function(b){
    b.onclick = function(){ var p = b.dataset.use.split("|"), patch = {}; patch[p[1]] = p[0]; STORE.savePrintSettings(patch); paintPrintAdmin(main); };
  });
  el("ptest").onclick = function(){
    var o = { id:"TEST", name:"Test order", phone:"9846000000", addr:"Near Juma Masjid, Makkaraparamba", kind:"order", at:Date.now(),
      note:"Less spicy, extra sauce", paid:false, source:"phone",
      lines:[{ id:"chicken-mandi", name:"Chicken Mandi", label:"Half", q:2, price:320 },
             { id:"fish-fry", name:"Fish Fry", label:"", q:1, price:180 },
             { id:"mint-lime", name:"Mint Lime", label:"", q:2, price:60 }] };
    o.total = 940;
    printJob(o, "kot", true);
    setTimeout(function(){ printJob(o, "bill", true); }, 400);
  };
}

/* ---- Google, from the desk --------------------------------
   Everything Google lets an owner do without their API: open the
   profile, read the reviews, hand a guest the five-star link, print
   the QR. The API half (reply from here, post offers, change hours)
   waits on Google approving access; GOOGLE-BUSINESS.txt says how. */
function viewGoogleAdmin(main){
  gate(main, function(){ paintGoogleAdmin(main); });
}
/* "Around us right now": what the Hayat Crowd extension read from
   Google's busy bars. Two hours old is still a reading; older is
   history and says so. */
function crowdBlock(){
  var rows = Object.keys(DB.crowd || {}).map(function(k){ return DB.crowd[k]; })
    .filter(function(r){ return r && r.at; })
    .sort(function(a,b){ return (b.us ? 1 : 0) - (a.us ? 1 : 0) || (b.margin || -99) - (a.margin || -99); });
  if(!rows.length)
    return '<div class="crowd"><div class="noteshead">Around us right now</div>' +
      '<p class="cqhint">Nothing read yet. The Hayat Crowd extension (crowd-ext folder, README inside) ' +
      'reads Google\u2019s busy bars for us and the restaurants around us.</p></div>';
  var newest = rows.reduce(function(m,r){ return Math.max(m, r.at); }, 0);
  var stale = Date.now() - newest > 2 * 3600000;
  var live = rows.filter(function(r){ return r.margin != null && Date.now() - r.at < 2 * 3600000; });
  var busier = live.filter(function(r){ return r.verdict === "busier"; }).length;
  var quieter = live.filter(function(r){ return r.verdict === "quieter"; }).length;
  var avg = live.length ? Math.round(live.reduce(function(n,r){ return n + r.margin; }, 0) / live.length) : null;
  var sign = function(n){ return n == null ? "\u2014" : (n > 0 ? "+" : "") + n; };
  return '<div class="crowd">' +
    '<div class="noteshead">Around us right now <small>' + esc(stale ? "last read " + when(newest) : "read " + staleness(newest).txt) + '</small></div>' +
    (live.length
      ? '<p class="crowdsum">' + busier + ' busier \u00b7 ' + quieter + ' quieter \u00b7 ' + (live.length - busier - quieter) +
        ' as usual \u00b7 average <b>' + sign(avg) + '</b> points vs a normal hour</p>'
      : '') +
    '<div class="lines">' + rows.map(function(r){
      return '<div class="line crow' + (r.us ? " us" : "") + ' v-' + esc(r.verdict || "unknown") + '">' +
        '<div class="ln"><b>' + esc(r.name || r.key) + '</b><small>' + esc(r.live || r.verdict || "") +
          (Date.now() - r.at > 2 * 3600000 ? ' \u00b7 ' + esc(when(r.at)) : '') + '</small></div>' +
        '<span class="cnum">' + (r.now == null ? "\u2014" : r.now + "%") + '<small>now</small></span>' +
        '<span class="cnum">' + (r.usual == null ? "\u2014" : r.usual + "%") + '<small>usual</small></span>' +
        '<span class="cnum cm">' + sign(r.margin) + '</span>' +
      '</div>';
    }).join("") + '</div>' +
  '</div>';
}

/* ============================================================
   GOOGLE BUSINESS PROFILE, FROM THE DESK
   Sign in with the owner's Google account (Google Identity
   Services, in the browser, no secret), then reviews, posts and
   performance through Google's own APIs. Every call fails politely
   until Google has approved API access for the project; the page
   says so and links the form.
   ============================================================ */
var GBP = { tok:null, exp:0, acct:null, loc:null, locs:[], tab:"reviews", reviews:null, perf:null, busy:false, err:"" };
function gbpClientId(){ return ((C().google) || {}).clientId || ""; }
function gbpToken(){
  if(GBP.tok && Date.now() < GBP.exp) return GBP.tok;
  try{ var j = JSON.parse(sessionStorage.getItem("hayat_gbp") || "null"); if(j && Date.now() < j.exp){ GBP.tok = j.tok; GBP.exp = j.exp; return j.tok; } }catch(e){}
  return null;
}
function gbpLoadGis(){
  if(window.google && window.google.accounts) return Promise.resolve();
  return new Promise(function(ok, no){
    var sc = document.createElement("script"); sc.src = "https://accounts.google.com/gsi/client"; sc.async = true;
    sc.onload = ok; sc.onerror = function(){ no(new Error("Google sign-in did not load")); }; document.head.appendChild(sc);
  });
}
function gbpSignIn(after){
  gbpLoadGis().then(function(){
    var tc = window.google.accounts.oauth2.initTokenClient({
      client_id: gbpClientId(),
      scope: "https://www.googleapis.com/auth/business.manage",
      callback: function(r){
        if(!r || !r.access_token){ GBP.err = "Sign-in was cancelled."; after(); return; }
        GBP.tok = r.access_token; GBP.exp = Date.now() + ((r.expires_in || 3600) - 60) * 1000; GBP.err = "";
        try{ sessionStorage.setItem("hayat_gbp", JSON.stringify({ tok:GBP.tok, exp:GBP.exp })); }catch(e){}
        gbpLocations().then(after, after);
      }
    });
    tc.requestAccessToken({ prompt: GBP.tok ? "" : "consent" });
  }).catch(function(e){ GBP.err = String(e.message || e); after(); });
}
function gbpSignOut(){ GBP.tok = null; GBP.exp = 0; GBP.loc = null; GBP.locs = []; GBP.reviews = null; GBP.perf = null; try{ sessionStorage.removeItem("hayat_gbp"); }catch(e){} }
function gbpFetch(url, opt){
  var tok = gbpToken(); if(!tok) return Promise.reject(new Error("Not signed in."));
  opt = opt || {}; opt.headers = Object.assign({ Authorization: "Bearer " + tok }, opt.headers || {});
  if(opt.body && typeof opt.body !== "string"){ opt.body = JSON.stringify(opt.body); opt.headers["Content-Type"] = "application/json"; }
  return fetch(url, opt).then(function(r){
    if(r.status === 401){ gbpSignOut(); throw new Error("Signed out - sign in again."); }
    if(r.status === 403 || r.status === 429) throw new Error("Google has not approved API access for this project yet (" + r.status + "). The request form is in GOOGLE-BUSINESS.txt.");
    if(!r.ok) return r.text().then(function(t){ throw new Error("Google said " + r.status + ": " + t.slice(0, 160)); });
    return r.status === 204 ? {} : r.json();
  });
}
function gbpLocations(){
  return gbpFetch("https://mybusinessaccountmanagement.googleapis.com/v1/accounts").then(function(j){
    var a = (j.accounts || [])[0]; if(!a) throw new Error("No Business Profile on this Google account.");
    GBP.acct = a.name;
    return gbpFetch("https://mybusinessbusinessinformation.googleapis.com/v1/" + a.name + "/locations?readMask=name,title,storefrontAddress,regularHours,phoneNumbers,websiteUri&pageSize=20");
  }).then(function(j){
    GBP.locs = j.locations || [];
    GBP.loc = GBP.locs[0] || null;
    if(!GBP.loc) throw new Error("No location under this account.");
    return GBP.loc;
  }).catch(function(e){ GBP.err = String(e.message || e); throw e; });
}
function gbpReviews(){
  if(!GBP.loc) return Promise.reject(new Error("No location."));
  return gbpFetch("https://mybusiness.googleapis.com/v4/" + GBP.acct + "/" + GBP.loc.name + "/reviews?pageSize=20&orderBy=updateTime%20desc")
    .then(function(j){ GBP.reviews = j.reviews || []; GBP.avg = j.averageRating; GBP.total = j.totalReviewCount; return GBP.reviews; });
}
function gbpReply(reviewName, text){
  return gbpFetch("https://mybusiness.googleapis.com/v4/" + reviewName + "/reply", { method:"PUT", body:{ comment: text } });
}
function gbpPerf(){
  if(!GBP.loc) return Promise.reject(new Error("No location."));
  var end = new Date(), start = new Date(Date.now() - 27 * 86400000);
  var q = "dailyMetrics=CALL_CLICKS&dailyMetrics=BUSINESS_DIRECTION_REQUESTS&dailyMetrics=WEBSITE_CLICKS&dailyMetrics=BUSINESS_IMPRESSIONS_MOBILE_MAPS&dailyMetrics=BUSINESS_IMPRESSIONS_MOBILE_SEARCH" +
    "&dailyRange.start_date.year=" + start.getFullYear() + "&dailyRange.start_date.month=" + (start.getMonth()+1) + "&dailyRange.start_date.day=" + start.getDate() +
    "&dailyRange.end_date.year=" + end.getFullYear() + "&dailyRange.end_date.month=" + (end.getMonth()+1) + "&dailyRange.end_date.day=" + end.getDate();
  return gbpFetch("https://businessprofileperformance.googleapis.com/v1/" + GBP.loc.name + ":fetchMultiDailyMetricsTimeSeries?" + q)
    .then(function(j){
      var out = {};
      (j.multiDailyMetricTimeSeries || []).forEach(function(g){ (g.dailyMetricTimeSeries || []).forEach(function(m){
        var vals = ((m.timeSeries || {}).datedValues || []);
        var last7 = vals.slice(-7).reduce(function(n,v){ return n + (+v.value || 0); }, 0);
        var prev7 = vals.slice(-14, -7).reduce(function(n,v){ return n + (+v.value || 0); }, 0);
        out[m.dailyMetric] = { last7:last7, prev7:prev7 };
      }); });
      GBP.perf = out; return out;
    });
}
function gbpPost(summary, kind){
  var body = { languageCode:"en", summary: summary, topicType: kind === "offer" ? "OFFER" : "STANDARD",
               callToAction: { actionType:"ORDER", url: base() } };
  if(kind === "offer"){ var e = new Date(Date.now() + 7 * 86400000);
    body.event = { title: summary.slice(0, 58), schedule: { startDate: { year:new Date().getFullYear(), month:new Date().getMonth()+1, day:new Date().getDate() },
                   endDate: { year:e.getFullYear(), month:e.getMonth()+1, day:e.getDate() } } }; }
  return gbpFetch("https://mybusiness.googleapis.com/v4/" + GBP.acct + "/" + GBP.loc.name + "/localPosts", { method:"POST", body: body });
}
function gbpStars(n){ n = Math.round({ ONE:1, TWO:2, THREE:3, FOUR:4, FIVE:5 }[n] || +n || 0); return "\u2605".repeat(n) + "\u2606".repeat(5 - n); }
function gbpBlock(main){
  var cid = gbpClientId();
  if(!cid)
    return '<div class="gbp"><div class="noteshead">Manage on Google</div>' +
      '<p class="cqhint">Reviews, posts and performance from here need two things, both free: Google\u2019s API approval for the project, ' +
      'and a client id in config.js (google.clientId). GOOGLE-BUSINESS.txt walks through both. The sign-in button appears here once the id is in.</p></div>';
  var tok = gbpToken();
  if(!tok)
    return '<div class="gbp"><div class="noteshead">Manage on Google</div>' +
      '<button class="shopbtn" id="gbpIn"><span class="gicon">G</span> Sign in with Google to manage</button>' +
      (GBP.err ? '<p class="shopnote bad">' + esc(GBP.err) + '</p>' : '<p class="shopnote">The Google account that owns the listing. Nothing is stored beyond this browser session.</p>') +
    '</div>';
  var tabs = [["reviews","Reviews"],["posts","Post"],["perf","Performance"],["info","Listing"]];
  var body = "";
  if(GBP.tab === "reviews"){
    body = GBP.reviews === null
      ? '<p class="shopsub">Loading reviews\u2026</p>'
      : (GBP.total != null ? '<p class="cqhint"><b>' + (GBP.avg || 0).toFixed(1) + ' \u2605</b> \u00b7 ' + GBP.total + ' reviews</p>' : '') +
        (GBP.reviews.length ? '<div class="lines">' + GBP.reviews.map(function(r){
          var rid = r.name;
          return '<div class="line grev"><div class="ln"><b>' + esc(gbpStars(r.starRating)) + ' ' + esc((r.reviewer || {}).displayName || "Someone") + '</b>' +
            '<small>' + esc(r.comment || "(no words, just stars)") + '</small>' +
            (r.reviewReply ? '<small class="greply">\u21B3 ' + esc(r.reviewReply.comment) + '</small>'
              : '<div class="grow"><input class="fld" placeholder="Reply\u2026" data-gr="' + esc(rid) + '"><button class="mini" data-grsend="' + esc(rid) + '">Send</button></div>') +
          '</div></div>';
        }).join("") + '</div>' : '<p class="shopsub">No reviews yet.</p>');
  } else if(GBP.tab === "posts"){
    body = '<p class="cqhint">One post: what is on today. It goes on Google with an \u201cOrder online\u201d button to the app.</p>' +
      '<textarea class="fld" id="gbpTxt" rows="3" placeholder="e.g. Friday special: Beef Mandi full \u20B9899 till Sunday."></textarea>' +
      '<div class="rowbtns"><button class="shopbtn" id="gbpOffer">Post as an offer (7 days)</button><button class="shopbtn ghost" id="gbpUpdate">Post as an update</button></div>';
  } else if(GBP.tab === "perf"){
    var P = GBP.perf, names = { CALL_CLICKS:"Calls", BUSINESS_DIRECTION_REQUESTS:"Directions", WEBSITE_CLICKS:"Website taps", BUSINESS_IMPRESSIONS_MOBILE_MAPS:"Seen on Maps", BUSINESS_IMPRESSIONS_MOBILE_SEARCH:"Seen in Search" };
    body = P === null || P === undefined
      ? '<p class="shopsub">Loading the last 4 weeks\u2026</p>'
      : '<div class="dtiles">' + Object.keys(names).map(function(k){
          var v = P[k] || { last7:0, prev7:0 }, d = v.last7 - v.prev7;
          return '<div class="dtile"><b>' + v.last7 + '</b><small>' + names[k] + ' \u00b7 7 days ' + (d ? '<span class="' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "\u25B2" : "\u25BC") + Math.abs(d) + '</span>' : '') + '</small></div>';
        }).join("") + '</div>';
  } else {
    var L = GBP.loc || {};
    var hrs = ((L.regularHours || {}).periods || []).map(function(p){ return p.openDay.slice(0,3) + " " + p.openTime.hours + ":" + String(p.openTime.minutes || 0).padStart(2,"0") + "\u2013" + p.closeTime.hours + ":" + String(p.closeTime.minutes || 0).padStart(2,"0"); }).join(" \u00b7 ");
    body = '<div class="lines"><div class="line"><div class="ln"><b>' + esc(L.title || "") + '</b><small>' + esc(((L.storefrontAddress || {}).addressLines || []).join(", ")) + '</small>' +
      '<small>' + esc(((L.phoneNumbers || {}).primaryPhone) || "") + ' \u00b7 ' + esc(L.websiteUri || "") + '</small>' +
      '<small>' + esc(hrs || "hours not set") + '</small></div></div></div>' +
      '<p class="shopnote">Changing hours and details from here comes next; for now open <a href="https://business.google.com/" target="_blank" rel="noopener">Business Profile</a>.</p>';
  }
  return '<div class="gbp"><div class="noteshead">Manage on Google <small>' + esc((GBP.loc || {}).title || "") + '</small>' +
      '<button class="linky" id="gbpOut">Sign out</button></div>' +
    '<div class="tabs gtabs2">' + tabs.map(function(t){ return '<button class="tab' + (GBP.tab === t[0] ? " on" : "") + '" data-gtab="' + t[0] + '">' + t[1] + '</button>'; }).join("") + '</div>' +
    (GBP.err ? '<p class="shopnote bad">' + esc(GBP.err) + '</p>' : '') +
    body + '</div>';
}
function wireGbp(main){
  var again = function(){ paintGoogleAdmin(main); };
  var b = el("gbpIn"); if(b) b.onclick = function(){ b.textContent = "Opening Google\u2026"; gbpSignIn(again); };
  var o = el("gbpOut"); if(o) o.onclick = function(){ gbpSignOut(); again(); };
  main.querySelectorAll("[data-gtab]").forEach(function(t){ t.onclick = function(){ GBP.tab = t.dataset.gtab; GBP.err = ""; again(); }; });
  if(gbpToken() && !GBP.loc && !GBP.busy){ GBP.busy = true; gbpLocations().then(function(){ GBP.busy = false; again(); }, function(){ GBP.busy = false; again(); }); return; }
  if(gbpToken() && GBP.loc){
    if(GBP.tab === "reviews" && GBP.reviews === null && !GBP.busy){ GBP.busy = true; gbpReviews().then(function(){ GBP.busy = false; again(); }, function(e){ GBP.busy = false; GBP.err = String(e.message || e); GBP.reviews = []; again(); }); }
    if(GBP.tab === "perf" && GBP.perf == null && !GBP.busy){ GBP.busy = true; gbpPerf().then(function(){ GBP.busy = false; again(); }, function(e){ GBP.busy = false; GBP.err = String(e.message || e); GBP.perf = {}; again(); }); }
  }
  main.querySelectorAll("[data-grsend]").forEach(function(bt){
    bt.onclick = function(){
      var inp = main.querySelector('[data-gr="' + bt.dataset.grsend + '"]'); var t = (inp && inp.value || "").trim(); if(!t) return;
      bt.textContent = "\u2026";
      gbpReply(bt.dataset.grsend, t).then(function(){ GBP.reviews = null; shopToast("Reply is on Google."); again(); })
        .catch(function(e){ GBP.err = String(e.message || e); again(); });
    };
  });
  var post = function(kind){
    var t = (el("gbpTxt").value || "").trim(); if(!t){ shopToast("Write the post first."); return; }
    gbpPost(t, kind).then(function(){ shopToast("Posted on Google."); el("gbpTxt").value = ""; })
      .catch(function(e){ GBP.err = String(e.message || e); again(); });
  };
  var po = el("gbpOffer"); if(po) po.onclick = function(){ post("offer"); };
  var pu = el("gbpUpdate"); if(pu) pu.onclick = function(){ post("update"); };
}

function paintGoogleAdmin(main){
  var w = reviewUrl(), l = listingUrl();
  var since = Date.now() - 7 * 86400000;
  var done = STORE.orders().filter(function(o){ return o.status === "delivered" && o.at >= since; }).length;
  var qr = (typeof window.qrFor === "function" && w) ? window.qrFor(w, 220) : "";
  var row = function(href, t, sub, ext){
    return '<a class="line glink" href="' + esc(href) + '"' + (ext === false ? '' : ' target="_blank" rel="noopener"') + '>' +
      '<div class="ln"><b>' + esc(t) + '</b><small>' + esc(sub) + '</small></div><span class="lgo">\u203A</span></a>';
  };
  main.innerHTML =
    '<div class="shopwrap wide mapage">' +
      '<div class="mahead"><h2 class="shoph">Google</h2>' +
        '<span class="pill quiet">' + done + ' delivered this week</span></div>' +
      '<p class="cqhint">The WhatsApp on a delivered card already carries the review link. ' +
        'Everything below opens Google itself.</p>' +
      '<div class="lines">' +
        row("https://business.google.com/", "Business Profile", "Hours, photos, posts, replies \u2014 signed in as the owner") +
        (l ? row(l, "Our listing", "What a customer sees on Google Maps") : "") +
        (w ? row(w, "The five-star link", "Opens straight on the stars. Long-press to copy.") : "") +
        row("https://business.google.com/reviews", "Reviews", "Read and reply") +
        row("https://business.google.com/posts", "Posts", "Put today\u2019s offer on Google too") +
        row("crowd-ext/phone.html", "Crowd reader on a phone", "One tap on a Maps page tells us how busy a place is") +
      '</div>' +
      gbpBlock(main) +
      crowdBlock() +
      (qr ? '<div class="gqr"><img src="' + qr + '" alt="QR to review" width="220" height="220">' +
              '<small>Print for the counter \u00b7 scans to the five stars</small></div>' : '') +
      '<p class="shopnote">Replying from here, posting offers and changing hours need Google\u2019s API access. ' +
        'GOOGLE-BUSINESS.txt in the folder walks through the request \u2014 it is free.</p>' +
      '<div class="dockroom"></div>' +
      officeDock("google") +
    '</div>';
  wireGbp(main);
}

function viewMenuAdmin(main){
  gate(main, function(){ paintMenuAdmin(main); });
}

function layoutOf(){
  /* a working copy with every id present, so moving is simple */
  var L = STORE.layout();
  var cats = (window.MENU || []).map(function(c){ return c.id; });
  var order = (L.cats || []).filter(function(id){ return cats.indexOf(id) >= 0; });
  cats.forEach(function(id){ if(order.indexOf(id) < 0) order.push(id); });
  var items = {};
  (window.MENU || []).forEach(function(c){
    var have = (c.items || []).map(function(it){ return it.id; });
    var want = ((L.items || {})[c.id] || []).filter(function(id){ return have.indexOf(id) >= 0; });
    have.forEach(function(id){ if(want.indexOf(id) < 0) want.push(id); });
    items[c.id] = want;
  });
  return { cats: order, hide: Object.assign({}, L.hide || {}), items: items, off: Object.assign({}, L.off || {}) };
}

function moveIn(arr, id, dir){
  var i = arr.indexOf(id); if(i < 0) return arr;
  var j = i + dir; if(j < 0 || j >= arr.length) return arr;
  arr.splice(i, 1); arr.splice(j, 0, id);
  return arr;
}

/* ---- v649 prices: change a price in place, upload a menu file
   into the live menu, download the live menu as a file ----------
   PE.draft[itemId][label] = what was typed, kept across repaints
   (a cloud change repaints this page). Saving writes the active
   menu doc with the new prices and adds one line to its hist
   (who, when, every change), so any save can be undone. */
var PE = { q: "", open: {}, draft: {}, csv: null, histOpen: false };
function peLab(l){ return l === "Quarter" ? "Qtr" : l; }
function peActive(){
  var id = STORE.activeMenuId(), m = id && DB.menus && DB.menus[id];
  return m ? { id: id, doc: m, cats: menuCats(m) || [] } : null;
}
function peCount(){
  var n = 0; Object.keys(PE.draft).forEach(function(k){ n += Object.keys(PE.draft[k]).length; }); return n;
}
function peNum(v){ var n = Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")); return isNaN(n) ? NaN : Math.round(n); }
function peHtml(){
  var A = peActive();
  if(!A){
    return '<div class="mahead"><h2 class="shoph">\uD83D\uDCB0 Prices</h2></div>' +
      '<p class="cqhint">The shop is serving the built-in menu, which cannot be changed here. ' +
      'Make a copy you can change; customers will not see any difference until you change a price.</p>' +
      '<div class="rowbtns"><button class="shopbtn" data-pecopy>Make an editable copy of the menu</button></div>';
  }
  var last = (A.doc.hist || []).slice(-1)[0];
  var q = PE.q.trim().toLowerCase();
  var secs = A.cats.map(function(c){
    var rows = (c.items || []).map(function(it){
      var d = PE.draft[it.id] || {};
      var box = function(lab, val){
        var has = d[lab] != null, cur = has ? d[lab] : val;
        return '<label class="pebox' + (has ? " ch" : "") + '"><span>' + esc(lab === "-" ? "Price" : peLab(lab)) + '</span>' +
          '<input inputmode="numeric" autocomplete="off" data-pe="' + esc(it.id) + '|' + esc(lab) + '" data-was="' + esc(val == null ? "" : val) + '" value="' + esc(cur == null ? "" : cur) + '"></label>';
      };
      var boxes = it.opts ? it.opts.map(function(o){ return box(o[0], o[1]); }).join("")
        : (it.price != null ? box("-", it.price) : (it.ask ? '<span class="peask">' + esc(it.note || "ask") + '</span>' + box("-", null) : box("-", null)));
      var hit = !q || (it.name + " " + c.name).toLowerCase().indexOf(q) >= 0;
      return '<div class="perow"' + (hit ? "" : " hidden") + ' data-pen="' + esc((it.name + " " + c.name).toLowerCase()) + '">' +
        '<b class="pename">' + esc(it.name) + '</b><div class="peboxes">' + boxes + '</div></div>';
    }).join("");
    var nch = (c.items || []).filter(function(it){ return PE.draft[it.id]; }).length;
    return '<details class="pesec" data-pesec="' + esc(c.id) + '"' + (PE.open[c.id] || q ? " open" : "") + '>' +
      '<summary>' + esc(c.name) + ' <small>' + (c.items || []).length + (nch ? ' \u00b7 ' + nch + ' changed' : '') + '</small></summary>' +
      rows + '</details>';
  }).join("");
  var hist = (A.doc.hist || []).slice().reverse();
  var histHtml = hist.length ? '<details class="pehist"' + (PE.histOpen ? " open" : "") + '><summary>Recent price changes (' + hist.length + ')</summary>' +
    hist.slice(0, 15).map(function(h, i){
      var ch = h.ch || [];
      return '<div class="pehrow"><div><b>' + esc(new Date(h.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })) + '</b> \u00b7 ' + esc(h.by || "") +
        (h.csv ? ' \u00b7 from ' + esc(h.csv) : '') + (h.undo ? ' \u00b7 undo' : '') + '<br><small>' +
        (ch.length ? ch.slice(0, 8).map(function(x){ return esc(x.n) + (x.l ? " " + esc(peLab(x.l)) : "") + " " + (x.a == null ? "new" : rupee(x.a)) + " \u2192 " + rupee(x.b); }).join(" \u00b7 ") + (ch.length > 8 ? " \u00b7 +" + (ch.length - 8) + " more" : "")
          : (h.add ? h.add + " dishes added" : "no price changes")) + '</small></div>' +
        (ch.length && i < 10 ? '<button class="linky" data-peundo="' + esc(h.at) + '">Undo</button>' : '') + '</div>';
    }).join("") + '</details>' : '';
  var n = peCount();
  return '<div class="mahead"><h2 class="shoph">\uD83D\uDCB0 Prices</h2><span class="pill quiet">' + esc(A.doc.name || A.id) + '</span></div>' +
    '<p class="cqhint">Type the new price and press Save. The website, online orders and the WhatsApp menu change at once. ' +
    (last ? 'Last change ' + esc(new Date(last.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })) + ' by ' + esc(last.by || "") + '.' : '') + '</p>' +
    '<div class="peq"><input type="search" id="peQ" placeholder="Search a dish, e.g. alfaham" value="' + esc(PE.q) + '" autocomplete="off"></div>' +
    '<div class="pelist">' + secs + '</div>' + histHtml +
    '<div class="pebar" id="peBar"' + (n ? "" : " hidden") + '><span id="peN">' + n + ' price' + (n === 1 ? "" : "s") + ' changed</span>' +
      '<button class="linky" data-pedrop>Undo typing</button><button class="shopbtn" data-pesave>Save</button></div>';
}
/* the file the office downloads, changes in Excel and uploads again */
function peCsv(cats){
  var q = function(s){ s = String(s == null ? "" : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  var out = ["section,section_ml,item,sub,sizes,price,note"];
  (cats || []).forEach(function(c){ (c.items || []).forEach(function(it){
    out.push([c.name, c.ml || "", it.name, it.sub || "",
      it.opts ? it.opts.map(function(o){ return peLab(o[0]) + "=" + o[1]; }).join("|") : "",
      it.opts ? "" : (it.price == null ? "" : it.price), it.note || ""].map(q).join(","));
  }); });
  return "\ufeff" + out.join("\r\n") + "\r\n";
}
/* an uploaded file applied to the live menu: same dish (by name,
   any section) takes the file's sizes and prices and keeps its
   photo, story and place; new dishes join their section; dishes
   the file does not have stay as they are and are listed */
function peMerge(live, file){
  var cats = JSON.parse(JSON.stringify(live || [])), at = {}, ch = [], added = [], seen = {};
  var cnt = {};
  cats.forEach(function(c){ (c.items || []).forEach(function(it){ var k = slugId(it.name); cnt[k] = (cnt[k] || 0) + 1;
    at[slugId(c.name) + "|" + k] = { c: c, it: it }; if(cnt[k] === 1) at[k] = { c: c, it: it }; else delete at[k]; }); });
  (file || []).forEach(function(fc){ (fc.items || []).forEach(function(fi){
    var k = slugId(fi.name), hit = at[slugId(fc.name) + "|" + k] || at[k]; if(hit) seen[slugId(hit.c.name) + "|" + slugId(hit.it.name)] = 1;
    if(hit){
      var it = hit.it, was = {}, now = {};
      (it.opts || []).forEach(function(o){ was[peLab(o[0])] = o[1]; }); if(!it.opts && it.price != null) was[""] = it.price;
      (fi.opts || []).forEach(function(o){ now[peLab(o[0])] = o[1]; }); if(!fi.opts && fi.price != null) now[""] = fi.price;
      Object.keys(now).forEach(function(l){ if(was[l] !== now[l]) ch.push({ n: it.name, l: l, a: was[l] == null ? null : was[l], b: now[l] }); });
      if(fi.opts){ it.opts = fi.opts; delete it.price; } else if(fi.price != null){ it.price = fi.price; delete it.opts; }
      if(fi.opts || fi.price != null) delete it.ask; else if(fi.ask){ it.ask = true; delete it.opts; delete it.price; }
      if(fi.note) it.note = fi.note; else delete it.note;
      if(fi.sub) it.sub = fi.sub;
    } else {
      var c = cats.filter(function(x){ return slugId(x.name) === slugId(fc.name); })[0];
      if(!c){ c = { id: fc.id, name: fc.name, ml: fc.ml, ic: fc.ic, items: [] }; cats.push(c); }
      var id = fi.id, n = 1; while(cats.some(function(x){ return (x.items || []).some(function(y){ return y.id === id; }); })) id = fi.id + "-" + (++n);
      c.items.push(Object.assign({}, fi, { id: id })); added.push(fi.name);
    }
  }); });
  var missing = []; cats.forEach(function(c){ (c.items || []).forEach(function(it){ if(!seen[slugId(c.name) + "|" + slugId(it.name)] && added.indexOf(it.name) < 0) missing.push(it.name); }); });
  return { cats: cats, ch: ch, added: added, missing: missing };
}
function peCsvCard(){
  if(!PE.csv) return "";
  var A = peActive(), f = PE.csv;
  var head = '<div class="pecsv"><b>' + esc(f.file) + '</b> \u00b7 ' + f.parsed.count + ' dishes in ' + f.parsed.cats.length + ' sections<br>';
  if(!A) return head + '<div class="rowbtns"><button class="shopbtn" data-pecsvnew>Add it as a menu</button><button class="linky" data-pecsvx>Cancel</button></div></div>';
  var M = peMerge(A.cats, f.parsed.cats);
  return head + '<small>Into the live menu (' + esc(A.doc.name || A.id) + '): <b>' + M.ch.length + '</b> price' + (M.ch.length === 1 ? "" : "s") + ' change, <b>' + M.added.length + '</b> new dish' + (M.added.length === 1 ? "" : "es") +
    (M.missing.length ? ', ' + M.missing.length + ' dish' + (M.missing.length === 1 ? ' is' : 'es are') + ' not in the file and stay' + (M.missing.length === 1 ? 's' : '') + ' as before (hide below if gone: ' + M.missing.slice(0, 6).map(esc).join(', ') + (M.missing.length > 6 ? ' \u2026' : '') + ')' : '') + '. Photos and order are kept.</small>' +
    (M.ch.length ? '<div class="pecsvl">' + M.ch.slice(0, 12).map(function(x){ return esc(x.n) + (x.l ? " " + esc(x.l) : "") + " " + (x.a == null ? "new" : rupee(x.a)) + " \u2192 <b>" + rupee(x.b) + "</b>"; }).join("<br>") + (M.ch.length > 12 ? "<br>+" + (M.ch.length - 12) + " more" : "") + '</div>' : '') +
    (M.added.length ? '<div class="pecsvl">New: ' + M.added.slice(0, 12).map(esc).join(", ") + (M.added.length > 12 ? " +" + (M.added.length - 12) : "") + '</div>' : '') +
    '<div class="rowbtns"><button class="shopbtn" data-pecsvapply' + (M.ch.length || M.added.length ? '' : ' disabled') + '>Update the live menu</button>' +
    '<button class="linky" data-pecsvnew>Add as a separate menu</button><button class="linky" data-pecsvx>Cancel</button></div></div>';
}
function peWire(main, again){
  var bar = function(){
    var n = peCount(), b = el("peBar"), t = el("peN");
    if(b) b.hidden = !n; if(t) t.textContent = n + " price" + (n === 1 ? "" : "s") + " changed";
  };
  var q = el("peQ");
  if(q) q.oninput = function(){
    PE.q = q.value; var s = PE.q.trim().toLowerCase();
    main.querySelectorAll(".perow").forEach(function(r){ r.hidden = !!s && r.dataset.pen.indexOf(s) < 0; });
    main.querySelectorAll(".pesec").forEach(function(d){
      var any = !!d.querySelector(".perow:not([hidden])");
      d.hidden = !any; if(s) d.open = true; else d.open = !!PE.open[d.dataset.pesec];
    });
  };
  main.querySelectorAll(".pesec").forEach(function(d){
    d.addEventListener("toggle", function(){ if(!PE.q.trim()) PE.open[d.dataset.pesec] = d.open; });
  });
  var ph = main.querySelector(".pehist"); if(ph) ph.addEventListener("toggle", function(){ PE.histOpen = ph.open; });
  main.querySelectorAll("[data-pe]").forEach(function(inp){
    inp.oninput = function(){
      var p = inp.dataset.pe.split("|"), id = p[0], lab = p.slice(1).join("|");
      var was = inp.dataset.was, v = inp.value.trim();
      PE.draft[id] = PE.draft[id] || {};
      if(v === "" ? was === "" : String(peNum(v)) === was) delete PE.draft[id][lab]; else PE.draft[id][lab] = v;
      if(!Object.keys(PE.draft[id]).length) delete PE.draft[id];
      inp.parentNode.classList.toggle("ch", !!(PE.draft[id] && PE.draft[id][lab] != null));
      bar();
    };
    inp.onkeydown = function(e){ if(e.key === "Enter"){ e.preventDefault(); var all = [].slice.call(main.querySelectorAll("[data-pe]")).filter(function(x){ return x.offsetParent; }); var i = all.indexOf(inp); if(all[i + 1]) all[i + 1].focus(); } };
  });
  var pick = function(sel, fn){ main.querySelectorAll(sel).forEach(function(b){ b.onclick = function(e){ e.preventDefault(); fn(b); }; }); };
  pick("[data-pedrop]", function(){ PE.draft = {}; again(); });
  pick("[data-pecopy]", function(){
    var id = "menu-" + Date.now().toString(36);
    STORE.saveMenu({ id: id, name: "Hayat menu", cats: JSON.parse(JSON.stringify(builtinMenu())), file: "copy of the built-in menu" });
    STORE.setActiveMenu(id); applyMenu(); LASTSIG = "";
    shopToast("Copy made. Change any price below."); again();
  });
  pick("[data-pesave]", function(){
    var A = peActive(); if(!A) return;
    var cats = JSON.parse(JSON.stringify(A.cats)), ch = [], bad = [], big = [];
    cats.forEach(function(c){ (c.items || []).forEach(function(it){
      var d = PE.draft[it.id]; if(!d) return;
      var take = function(lab, old){
        if(d[lab] == null) return old;
        var v = peNum(d[lab]);
        if(!(v >= 1 && v <= 20000)){ bad.push(it.name + (lab === "-" ? "" : " " + peLab(lab))); return old; }
        if(old != null && Math.abs(v - old) > old * 0.5) big.push(it.name + (lab === "-" ? "" : " " + peLab(lab)) + " " + rupee(old) + " \u2192 " + rupee(v));
        if(v !== old) ch.push({ n: it.name, l: lab === "-" ? "" : lab, a: old == null ? null : old, b: v });
        return v;
      };
      if(it.opts) it.opts.forEach(function(o){ o[1] = take(o[0], o[1]); });
      else { var nv = take("-", it.price == null ? null : it.price); if(nv != null){ it.price = nv; delete it.ask; } }
    }); });
    if(bad.length){ shopToast("Check these prices (1 to 20,000): " + bad.slice(0, 4).join(", ")); return; }
    if(!ch.length){ PE.draft = {}; again(); return; }
    if(big.length && !confirm("These change by more than half. Save anyway?\n\n" + big.slice(0, 10).join("\n"))) return;
    var hist = (A.doc.hist || []).concat([{ at: Date.now(), by: myVoice(), ch: ch }]).slice(-30);
    STORE.saveMenu(Object.assign({}, A.doc, { cats: cats, hist: hist }));
    PE.draft = {}; applyMenu(); LASTSIG = "";
    shopToast(ch.length + " price" + (ch.length === 1 ? "" : "s") + " saved. Customers see them now."); again();
  });
  pick("[data-peundo]", function(b){
    var A = peActive(); if(!A) return;
    var h = (A.doc.hist || []).filter(function(x){ return String(x.at) === b.dataset.peundo; })[0]; if(!h) return;
    if(!confirm("Put back the " + (h.ch || []).length + " price(s) from this change?")) return;
    var cats = JSON.parse(JSON.stringify(A.cats)), back = [];
    (h.ch || []).forEach(function(x){
      cats.forEach(function(c){ (c.items || []).forEach(function(it){
        if(it.name !== x.n || x.a == null) return;
        if(it.opts) it.opts.forEach(function(o){ if(peLab(o[0]) === peLab(x.l) && o[1] === x.b){ o[1] = x.a; back.push({ n: x.n, l: x.l, a: x.b, b: x.a }); } });
        else if(!x.l && it.price === x.b){ it.price = x.a; back.push({ n: x.n, l: "", a: x.b, b: x.a }); }
      }); });
    });
    if(!back.length){ shopToast("Those prices were changed again since; nothing to put back."); return; }
    var hist = (A.doc.hist || []).concat([{ at: Date.now(), by: myVoice(), ch: back, undo: 1 }]).slice(-30);
    STORE.saveMenu(Object.assign({}, A.doc, { cats: cats, hist: hist }));
    applyMenu(); LASTSIG = ""; shopToast(back.length + " price(s) put back."); again();
  });
  pick("[data-pecsvdl]", function(){
    var A = peActive(), cats = A ? A.cats : builtinMenu();
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([peCsv(cats)], { type: "text/csv;charset=utf-8" }));
    a.download = "hayat-menu-" + dayKey(Date.now()) + ".csv";
    document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  });
  pick("[data-pecsvx]", function(){ PE.csv = null; again(); });
  pick("[data-pecsvapply]", function(){
    var A = peActive(); if(!A || !PE.csv) return;
    var M = peMerge(A.cats, PE.csv.parsed.cats);
    var hist = (A.doc.hist || []).concat([{ at: Date.now(), by: myVoice(), ch: M.ch.slice(0, 200), add: M.added.length, csv: PE.csv.file }]).slice(-30);
    STORE.saveMenu(Object.assign({}, A.doc, { cats: M.cats, hist: hist }));
    PE.csv = null; PE.draft = {}; applyMenu(); LASTSIG = "";
    shopToast("Live menu updated: " + M.ch.length + " prices, " + M.added.length + " new dishes."); again();
  });
  pick("[data-pecsvnew]", function(){
    if(!PE.csv) return;
    var name = prompt("Name this menu:", PE.csv.file.replace(/\.csv$/i, "")); if(name === null) return;
    var id = slugId(name) + "-" + Date.now().toString(36).slice(-4);
    STORE.saveMenu({ id: id, name: (name || PE.csv.file).trim(), cats: PE.csv.parsed.cats, file: PE.csv.file });
    shopToast("Added. Press Make active when you want to serve it."); PE.csv = null; again();
  });
}

function paintMenuAdmin(main){
  var L = layoutOf();
  var byId = {}; (window.MENU || []).forEach(function(c){ byId[c.id] = c; });

  var menus = STORE.menus(), active = STORE.activeMenuId();
  var count = function(cats){ return (cats || []).reduce(function(n,c){ return n + (c.items || []).length; }, 0); };
  var menuRow = function(id, name, sub, on, canDrop){
    return '<div class="line mrowm' + (on ? " on" : "") + '">' +
      '<span class="rdot"></span>' +
      '<div class="ln"><b>' + esc(name) + '</b><small>' + esc(sub) + '</small></div>' +
      (on ? '<span class="pill quiet">Serving now</span>'
          : '<button class="linky go" data-mact="' + esc(id) + '">Make active</button>') +
      (canDrop && !on ? '<button class="linky warn" data-mdrop="' + esc(id) + '">Remove</button>' : '') +
    '</div>';
  };

  main.innerHTML =
    '<div class="shopwrap wide mapage">' + peHtml() +
      '<div class="mahead"><h2 class="shoph">Menus</h2>' +
        '<span class="pill quiet">' + (menus.length + 1) + ' available</span>' +
        '<a class="pill" href="#/admin/print" title="Kitchen and bill printers">\uD83D\uDDA8 Printing</a></div>' +
      '<p class="cqhint">One menu is served at a time - on the phone, the tablet and the phone-order screen. ' +
        'To change many prices at once: download the live menu, change it in Excel, upload it back and choose Update the live menu ' +
        '(<a href="menu-imports/TEMPLATE.csv" download>template</a>).</p>' +
      '<div class="lines">' +
        menuRow("", "Built-in menu", count(builtinMenu()) + " dishes \u00b7 menu-data.js, with photos", !active, false) +
        menus.map(function(m){
          return menuRow(m.id, m.name, count(m.cats) + " dishes \u00b7 imported " + when(m.at), active === m.id, true);
        }).join("") +
      '</div>' +
      '<div class="rowbtns">' +
        '<button class="shopbtn ghost" data-pecsvdl>\u2B07 Download the live menu (CSV)</button>' +
        '<label class="shopbtn ghost" for="mcsv">\u2B06 Upload a menu file (CSV)<input type="file" id="mcsv" accept=".csv,text/csv" hidden></label>' +
      '</div>' +
      '<p class="shopnote" id="mcsvNote"></p>' + peCsvCard() +

      '<div class="mahead"><h2 class="shoph">Arrange the menu</h2>' +
        '<span class="pill quiet">' + L.cats.filter(function(id){ return !L.hide[id]; }).length +
          ' of ' + L.cats.length + ' showing</span></div>' +
      '<p class="cqhint">Drag to reorder, or use the arrows. The eye hides a category or a dish from customers. Saves as you go.</p>' +
        '<div class="malist" id="maCats">' + L.cats.map(function(id, i){
          var c = byId[id]; if(!c) return "";
          var hidden = !!L.hide[id], open = MA_OPEN === id;
          var items = L.items[id] || [];
          var offN = items.filter(function(x){ return offToday(L.off, x); }).length;
          return '<div class="marow' + (hidden ? " off" : "") + (open ? " open" : "") + '" draggable="true" data-ma="' + esc(id) + '">' +
            '<span class="magrip" title="Drag">☰</span>' +
            '<button class="maname" data-maopen="' + esc(id) + '">' + esc(c.name) +
              '<small>' + items.length + (offN ? ' · ' + offN + ' hidden' : '') + '</small></button>' +
            '<button class="maarrow" data-mamove="' + esc(id) + '|-1" ' + (i === 0 ? 'disabled' : '') + '>▲</button>' +
            '<button class="maarrow" data-mamove="' + esc(id) + '|1" ' + (i === L.cats.length - 1 ? 'disabled' : '') + '>▼</button>' +
            '<button class="maeye" data-mahide="' + esc(id) + '" title="' + (hidden ? "Show" : "Hide") + '">' +
              (hidden ? "🙈" : "👁") + '</button>' +
            (open ? '<div class="masub" data-masub="' + esc(id) + '">' + items.map(function(iid, j){
                var it = (c.items || []).filter(function(x){ return x.id === iid; })[0]; if(!it) return "";
                var isOff = offToday(L.off, iid);
                return '<div class="marow sub' + (isOff ? " off" : "") + '" draggable="true" data-mai="' + esc(id) + '|' + esc(iid) + '">' +
                  '<span class="magrip">☰</span>' +
                  '<span class="maname plain">' + esc(it.name) + '<small>' + esc(fromPrice(it)) + '</small></span>' +
                  '<button class="maarrow" data-maimove="' + esc(id) + '|' + esc(iid) + '|-1" ' + (j === 0 ? 'disabled' : '') + '>▲</button>' +
                  '<button class="maarrow" data-maimove="' + esc(id) + '|' + esc(iid) + '|1" ' + (j === items.length - 1 ? 'disabled' : '') + '>▼</button>' +
                  '<button class="maeye" data-maoff="' + esc(iid) + '" title="' + (isOff ? "Show" : "Hide today") + '">' +
                    (isOff ? "🙈" : "👁") + '</button>' +
                '</div>';
              }).join("") + '</div>' : '') +
          '</div>';
        }).join("") + '</div>' +
      officeDock("menu") +
    '</div>';

  var save = function(){ STORE.saveLayout(L); paintMenuAdmin(main); };

  /* ---- menus: activate, remove, import ---- */
  main.querySelectorAll("[data-mact]").forEach(function(b){
    b.onclick = function(){
      STORE.setActiveMenu(b.dataset.mact);
      applyMenu(); LASTSIG = "";
      shopToast(b.dataset.mact ? "Serving the imported menu now." : "Back to the built-in menu.");
      paintMenuAdmin(main);
    };
  });
  main.querySelectorAll("[data-mdrop]").forEach(function(b){
    b.onclick = function(){
      var m = DB.menus[b.dataset.mdrop];
      if(!confirm("Remove \u201c" + (m ? m.name : b.dataset.mdrop) + "\u201d? Orders already placed keep their lines.")) return;
      STORE.dropMenu(b.dataset.mdrop); applyMenu(); LASTSIG = ""; paintMenuAdmin(main);
    };
  });
  var fileIn = el("mcsv");
  if(fileIn) fileIn.onchange = function(){
    var f = fileIn.files && fileIn.files[0]; if(!f) return;
    /* the page may have repainted under the file dialog (a Firestore
       change does that), so find the note each time, and never trust
       it to be there */
    var say = function(m){ var n = el("mcsvNote"); if(n) n.textContent = m; shopToast(m); };
    var rd = new FileReader();
    rd.onload = function(){
      try{
        var parsed = parseMenuCsv(rd.result);
        PE.csv = { parsed: parsed, file: f.name };
        paintMenuAdmin(main);
        var c = main.querySelector(".pecsv"); if(c) c.scrollIntoView({ block: "center" });
      }catch(e){ say("Could not read that file: " + (e && e.message || e)); }
    };
    rd.onerror = function(){ say("Could not open that file."); };
    rd.readAsText(f, "utf-8");
  };

  main.querySelectorAll("[data-maopen]").forEach(function(b){
    b.onclick = function(){ MA_OPEN = (MA_OPEN === b.dataset.maopen) ? null : b.dataset.maopen; paintMenuAdmin(main); };
  });
  main.querySelectorAll("[data-mamove]").forEach(function(b){
    b.onclick = function(){ var p = b.dataset.mamove.split("|"); moveIn(L.cats, p[0], +p[1]); save(); };
  });
  main.querySelectorAll("[data-maimove]").forEach(function(b){
    b.onclick = function(){ var p = b.dataset.maimove.split("|"); moveIn(L.items[p[0]], p[1], +p[2]); save(); };
  });
  main.querySelectorAll("[data-mahide]").forEach(function(b){
    b.onclick = function(){ var id = b.dataset.mahide; if(L.hide[id]) delete L.hide[id]; else L.hide[id] = true; save(); };
  });
  main.querySelectorAll("[data-maoff]").forEach(function(b){
    b.onclick = function(){ var id = b.dataset.maoff;
      Object.keys(L.off).forEach(function(k){ if(!offToday(L.off, k)) delete L.off[k]; });   /* drop earlier days' flags */
      if(offToday(L.off, id)) delete L.off[id]; else L.off[id] = dayKey(Date.now()); save(); };
  });

  /* ---- mouse drag: categories among categories, dishes within
     their category. HTML5 drag, which phones do not have; the
     arrows cover them. */
  var dragging = null;
  main.querySelectorAll(".marow[draggable]").forEach(function(row){
    row.addEventListener("dragstart", function(e){
      dragging = row; row.classList.add("dragging");
      try{ e.dataTransfer.setData("text/plain", "x"); e.dataTransfer.effectAllowed = "move"; }catch(err){}
      e.stopPropagation();
    });
    row.addEventListener("dragend", function(){ row.classList.remove("dragging"); dragging = null;
      main.querySelectorAll(".marow.over").forEach(function(r){ r.classList.remove("over"); }); });
    row.addEventListener("dragover", function(e){
      if(!dragging || dragging === row) return;
      var same = (!!dragging.dataset.mai) === (!!row.dataset.mai);
      if(!same) return;
      if(dragging.dataset.mai && dragging.dataset.mai.split("|")[0] !== (row.dataset.mai||"").split("|")[0]) return;
      e.preventDefault(); e.stopPropagation(); row.classList.add("over");
    });
    row.addEventListener("dragleave", function(){ row.classList.remove("over"); });
    row.addEventListener("drop", function(e){
      if(!dragging || dragging === row) return;
      e.preventDefault(); e.stopPropagation();
      if(dragging.dataset.mai){
        var a = dragging.dataset.mai.split("|"), b = (row.dataset.mai||"").split("|");
        if(a[0] !== b[0]) return;
        var arr = L.items[a[0]]; arr.splice(arr.indexOf(a[1]), 1); arr.splice(arr.indexOf(b[1]) + (e.offsetY > row.offsetHeight/2 ? 1 : 0), 0, a[1]);
      } else if(dragging.dataset.ma && row.dataset.ma){
        var id = dragging.dataset.ma, to = row.dataset.ma;
        L.cats.splice(L.cats.indexOf(id), 1); L.cats.splice(L.cats.indexOf(to) + (e.offsetY > 28 ? 1 : 0), 0, id);
      }
      save();
    });
  });
  peWire(main, function(){ paintMenuAdmin(main); });
}

function viewCustomers(main){
  gate(main, function(){ paintCustomers(main); });
}

function paintCustomers(main){
  learnDoorsteps();
  var all = STORE.customers();
  var q = CQ.trim().toLowerCase();
  /* "".indexOf("") is 0, so an all-letters search matched every
     phone number in the book. Only compare numbers when the
     office actually typed some. */
  var qd = digitsOnly(q);
  var list = q
    ? all.filter(function(c){
        if((c.name || "").toLowerCase().indexOf(q) >= 0) return true;
        if((c.addr || "").toLowerCase().indexOf(q) >= 0) return true;
        return qd ? phoneKey(c.phone).indexOf(qd) >= 0 : false;
      })
    : all;

  /* The queue. Turning this on stops the page being a directory
     and makes it a job: everyone we have not confirmed is a real
     person, oldest first, so the office can work down it. */
  var unver = all.filter(function(c){ return !STORE.isVerified(c); });
  if(CONLY) list = list.filter(function(c){ return !STORE.isVerified(c); });

  list = list.slice().sort(function(a,b){
    if(CSORT === "quiet")  return (a.lastAt || 0) - (b.lastAt || 0);
    if(CSORT === "orders") return custStats(b).n - custStats(a).n;
    if(CSORT === "spend")  return custStats(b).spend - custStats(a).spend;
    return (b.lastAt || 0) - (a.lastAt || 0);      /* recent */
  });

  /* the map draws what is on screen; the tally counts the book,
     or turning the queue on would look like customers had lost
     their locations */
  var placed  = list.filter(function(c){ return c.lat && c.lng; });
  var located = all.filter(function(c){ return c.lat && c.lng; }).length;

  main.innerHTML =
    '<div class="console">' +
      '<div class="conbar">' +
        '<div class="tabs">' + tabCap("Customers") +
          '<button class="tab' + (CVIEW==="list"?" on":"") + '" data-cv="list">List</button>' +
          '<button class="tab' + (CVIEW==="map" ?" on":"") + '" data-cv="map">Map</button>' +
        '</div>' +
        '<div class="adminbar">' +
          '<span class="pill">' + all.length + ' customers</span>' +
          '<button class="pill' + (CONLY ? " on" : " warn") + '" id="cOnly" ' +
            'title="Show only the ones nobody has confirmed yet">' +
            unver.length + ' unverified</button>' +
          '<span class="pill quiet">' + located + ' located</span>' +
          '<button class="pill" id="cRefresh" title="Pull the whole book from the cloud once">' +
            (CUST_PULLED ? 'Refreshed' : 'Refresh') + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="conbody' + (CVIEW === "map" ? " nomargin" : "") + '">' +
        (CVIEW === "map"
          ? '<div id="custmap" class="admap"></div>' +
            '<div class="mapfilt"><div class="mftally">' +
              esc(placed.length + (placed.length === 1 ? " customer" : " customers") +
                  " we can find again") + '</div></div>'
          : '<div class="conscroll">' +
              '<input class="fld cfind" id="cFind" autocomplete="off" ' +
                'placeholder="Search a number, a name, a place\u2026" value="' + esc(CQ) + '">' +
              '<div class="csort">' +
                [["recent","Recently active"],["quiet","Gone quiet"],
                 ["orders","Most orders"],["spend","Most spent"]]
                  .map(function(p){
                    return '<button class="chip' + (CSORT===p[0]?" on":"") +
                      '" data-cs="' + p[0] + '">' + p[1] + '</button>';
                  }).join("") +
              '</div>' +
              (CONLY
                ? '<p class="cqhint">' + unver.length + ' to confirm. Ring them, ' +
                  'or WhatsApp the code \u2014 then mark them verified.</p>'
                : '') +
              offerBar(list) +
              (list.length
                ? '<div class="lines">' + list.map(custRow).join("") + '</div>'
                : '<p class="shopsub">' + (q ? "Nobody matches that." : "Nobody yet.") + '</p>') +
            '</div>') +
      '</div>' +

      officeDock("who") +
    '</div>';

  main.querySelectorAll("[data-cv]").forEach(function(b){
    b.onclick = function(){ CVIEW = b.dataset.cv; paintCustomers(main); };
  });
  var pull = function(){
    CUST_PULLED = true;
    var b = el("cRefresh"); if(b){ b.textContent = "Pulling…"; b.disabled = true; }
    STORE.customersRefresh().then(function(n){
      shopToast(n + " customers in the book.");
    }).catch(function(){ shopToast("Could not reach the cloud."); CUST_PULLED = false; });
  };
  el("cRefresh").onclick = pull;
  /* an empty file on a PC that is online: fill it once, unasked */
  if(!all.length && STORE.live() && !CUST_PULLED) pull();

  main.querySelectorAll("[data-cs]").forEach(function(b){
    b.onclick = function(){
      CSORT = b.dataset.cs;
      try{ localStorage.setItem("hayat_csort", CSORT); }catch(e){}
      paintCustomers(main);
    };
  });

  var on = el("cOnly");
  if(on) on.onclick = function(){ CONLY = !CONLY; paintCustomers(main); };

  var os = el("oStart");
  if(os) os.onclick = function(){
    BLAST = offerDefault(); BSENT = {}; offerSave();
    paintCustomers(main);
    var t = el("oText"); if(t){ t.focus(); t.select(); }
  };
  var ox = el("oStop");
  if(ox) ox.onclick = function(){ BLAST = null; BSENT = {}; offerSave(); paintCustomers(main); };
  var ot = el("oText");
  if(ot) ot.oninput = function(){ BLAST = ot.value; offerSave(); };

  main.querySelectorAll("[data-off]").forEach(function(b){
    b.onclick = function(){
      /* marked before the window opens - if it is blocked or they
         close it, the office still knows where they had got to */
      BSENT[b.dataset.off] = true; offerSave();
      b.classList.add("done"); b.textContent = "Sent";
      var n = el("oText"); if(n) BLAST = n.value;
      window.open(wa(b.dataset.offp, BLAST || ""), "_blank", "noopener");
    };
  });

  main.querySelectorAll("[data-ver]").forEach(function(b){
    b.onclick = function(){
      STORE.setVerified(b.dataset.ver, true, "office");
      shopToast("Marked verified.");
      paintCustomers(main);
    };
  });

  var f = el("cFind");
  if(f){
    f.oninput = function(){
      CQ = f.value;
      var at = f.selectionStart;
      paintCustomers(main);
      var n = el("cFind");
      if(n){ n.focus(); try{ n.setSelectionRange(at, at); }catch(e){} }
    };
  }

  main.querySelectorAll("[data-again]").forEach(function(b){
    b.onclick = function(){
      var c = STORE.customer(b.dataset.again);
      if(!c) return;
      CALL = { lines: [], phone: c.phone, name: c.name || "", addr: c.addr || "",
               lat: c.lat, lng: c.lng };
      location.hash = "#/admin/call";
    };
  });

  if(CVIEW === "map") drawCustomerMap(placed);
}

/* ------------------------------------------------------------
   AN BLAST, SENT BY HAND, FOR NOTHING

   The WhatsApp Business API charges per marketing message and
   has no free tier. A wa.me link costs nothing, because it is
   not a broadcast at all - it opens WhatsApp with the message
   already typed and the office presses send. That is one tap per
   customer, which is slow, and it is the honest price of free.

   So the list itself is the tool: sort the book by Gone quiet,
   write the offer once, and work down the list. Who has already
   been sent to is remembered, because the office will be
   interrupted halfway and there is nothing worse than losing
   your place and sending the same thing twice.
   ------------------------------------------------------------ */
var BLAST = null;      /* the text being sent, or null when closed */
var BSENT = {};        /* phone -> true, for the run in progress */

try{ BLAST = sessionStorage.getItem("hayat_offer") || null; }catch(e){}
try{ BSENT = JSON.parse(sessionStorage.getItem("hayat_osent") || "{}"); }catch(e){}

function offerSave(){
  try{
    if(BLAST === null) sessionStorage.removeItem("hayat_offer");
    else sessionStorage.setItem("hayat_offer", BLAST);
    sessionStorage.setItem("hayat_osent", JSON.stringify(BSENT));
  }catch(e){}
}

function offerDefault(){
  var sh = (C().name || "Hayat");
  return sh + "\n\nSpecial this week: [write the offer here]\n\n" +
         "Order: " + base();
}

function offerBar(list){
  if(BLAST === null){
    return '<div class="offbar">' +
      '<button class="chip offgo" id="oStart">\u2709 Send an offer to these ' +
        list.length + '</button>' +
    '</div>';
  }
  var left = list.filter(function(c){ return !BSENT[c.id]; }).length;
  return '<div class="offbox">' +
    '<div class="offhead"><b>Offer to ' + list.length + ' customers</b>' +
      '<button class="linky" id="oStop">Done</button></div>' +
    '<textarea class="fld" id="oText" rows="4">' + esc(BLAST) + '</textarea>' +
    '<p class="offnote">' + left + ' still to send. WhatsApp opens with this ' +
      'already typed \u2014 you press send. Free, one at a time.</p>' +
  '</div>';
}

function custRow(c){
  var st  = custStats(c);
  var ok  = STORE.isVerified(c);
  var where = c.locFrom === "delivered" ? "doorstep known"
            : c.lat ? "pin saved"
                    : "no location yet";
  /* A hint, kept visibly separate from the address a rider rides
     to - it is where the phone was, not where the food goes. */
  var seen = c.seenAt
    ? '<a class="linky seen" target="_blank" rel="noopener" href="' +
      'https://www.google.com/maps/search/?api=1&query=' + c.seenLat + ',' + c.seenLng +
      '" title="Where their phone was when they last opened the app">' +
      'Last seen ' + esc(lastSeenWords({ lastAt: c.seenAt })) + '</a>'
    : '';
  return '<div class="line cline' + (c.lat ? "" : " noloc") +
      (ok ? "" : " unver") + (isQuiet(c) ? " quiethere" : "") + '">' +
    '<a class="ln" href="#/admin/c/' + esc(c.id) + '"><b>' +
      esc(c.name || prettyPhone(c.phone)) +
      (ok ? '<span class="vtick" title="Confirmed">\u2713</span>' : '') + '</b>' +
      '<small>' + esc(prettyPhone(c.phone)) +
        ' \u00b7 ' + esc(lastSeenWords(c)) +
        ' \u00b7 ' + esc(where) + '</small>' +
      (c.addr ? '<small class="caddr">' + esc(c.addr) + '</small>' : '') +
    '</a>' +
    '<div class="cstat"><b>' + st.n + '</b><small>' +
      (st.n === 1 ? "order" : "orders") + '</small></div>' +
    '<div class="cstat"><b>' + rupee(st.spend) + '</b><small>spent</small></div>' +
    (c.lat
      ? '<a class="linky" target="_blank" rel="noopener" ' +
        'href="https://www.google.com/maps/search/?api=1&query=' + c.lat + ',' + c.lng +
        '">Map</a>'
      : '') +
    seen +
    (BLAST !== null
      ? '<button class="linky off' + (BSENT[c.id] ? " done" : "") + '" ' +
        'data-off="' + esc(c.id) + '" data-offp="' + esc(c.phone) + '">' +
        (BSENT[c.id] ? "Sent" : "Send") + '</button>'
      : '') +
    callBtn(c.phone, "Call", "linky") +
    (ok ? '' : '<button class="linky ver" data-ver="' + esc(c.id) +
                '" title="You have spoken to them - this is a real number">' +
                'Verify</button>') +
    '<button class="linky go" data-again="' + esc(c.id) + '">Order</button>' +
  '</div>';
}

/* ------------------------------------------------------------
   ONE CUSTOMER, EVERYTHING WE KNOW

   Opened from the book or straight from a phone number. Every
   order they ever placed, what they spend, what they order
   most, and how long since they last did - which is the number
   that tells you who is drifting away.
   ------------------------------------------------------------ */
function viewCustomer(main, phone){
  gate(main, function(){ paintCustomer(main, phone); });
}

function custOrders(id){
  return STORE.orders().filter(function(o){ return phoneKey(o.phone) === id; })
    .sort(function(a,b){ return b.at - a.at; });
}

function favourites(list){
  var tally = {};
  list.forEach(function(o){
    (o.lines || []).forEach(function(l){
      var k = l.name + (l.label ? " \u00b7 " + l.label : "");
      tally[k] = (tally[k] || 0) + l.q;
    });
  });
  return Object.keys(tally).map(function(k){ return { k:k, n:tally[k] }; })
    .sort(function(a,b){ return b.n - a.n; }).slice(0, 5);
}

function paintCustomer(main, phone){
  var id = phoneKey(phone);
  var c = STORE.customer(id);
  var mine = custOrders(id);
  var live = mine.filter(function(o){ return o.status !== "cancelled"; });
  var spend = live.reduce(function(n,o){ return n + (o.total || 0); }, 0);
  var gone = mine.filter(function(o){ return o.status === "cancelled"; }).length;
  var since = mine.length ? Math.floor((Date.now() - mine[0].at) / 86400000) : null;
  var fav = favourites(live);

  if(!c && !mine.length){
    main.innerHTML = shell("Not in the book",
      '<p class="shopsub">Nothing recorded for that number yet.</p>' +
      '<button class="shopbtn ghost" data-go="#/admin/who">The customer book</button>', true);
    return;
  }

  main.innerHTML = shell(c && c.name ? c.name : prettyPhone(phone),
    '<div class="profile">' +

      '<div class="pstats">' +
        '<div class="ps"><b>' + live.length + '</b><small>orders</small></div>' +
        '<div class="ps"><b>' + rupee(spend) + '</b><small>lifetime</small></div>' +
        '<div class="ps"><b>' + rupee(live.length ? Math.round(spend / live.length) : 0) +
          '</b><small>average</small></div>' +
        '<div class="ps' + (since !== null && since > 30 ? " cold" : "") + '"><b>' +
          (since === null ? "\u2014" : since === 0 ? "today" : since + "d") +
          '</b><small>since last</small></div>' +
        (gone ? '<div class="ps"><b>' + gone + '</b><small>cancelled</small></div>' : '') +
      '</div>' +

      '<div class="prow">' +
        callBtn(phone, "Call", "shopbtn small") +
        '<a class="shopbtn small ghost" target="_blank" rel="noopener" href="' +
          esc(wa(phone, "Hayat \u2014 hello" + (c && c.name ? " " + c.name : "") + "\n\n")) +
          '">WhatsApp</a>' +
        (c && c.lat
          ? '<a class="shopbtn small ghost" target="_blank" rel="noopener" href="' +
            'https://www.google.com/maps/search/?api=1&query=' + c.lat + ',' + c.lng +
            '">Where they are</a>'
          : '') +
        '<button class="shopbtn small" data-again="' + esc(id) + '">Order for them</button>' +
      '</div>' +

      (c && c.addr ? '<p class="shopnote paddr">' + esc(c.addr) +
        (c.locFrom === "delivered" ? ' \u00b7 doorstep known from a delivery'
         : c.lat ? ' \u00b7 pin saved' : ' \u00b7 no location yet') + '</p>' : '') +

      (fav.length
        ? '<h3 class="mini">What they order</h3>' +
          '<div class="favs">' + fav.map(function(f){
            return '<span class="fav"><b>' + f.n + '\u00d7</b> ' + esc(f.k) + '</span>';
          }).join("") + '</div>'
        : '') +

      '<h3 class="mini">Every order</h3>' +
      (mine.length
        ? '<div class="lines">' + mine.map(function(o){
            return '<a class="line oline" href="#/admin/o/' + esc(o.id) + '">' +
              '<div class="ln"><b>' + esc(o.id) + '</b>' +
                '<small>' + esc(stamp(o.at)) + ' \u00b7 ' +
                  esc(STEP[o.status] ? STEP[o.status].t : o.status) +
                  (o.source === "phone" ? " \u00b7 by phone" : "") + '</small>' +
                '<small class="oitems">' + esc((o.lines||[]).map(function(l){
                  return l.q + "\u00d7 " + l.name; }).join(", ")) + '</small>' +
              '</div>' +
              '<div class="lp">' + rupee(o.total || 0) + '</div>' +
              payTag(o) +
            '</a>';
          }).join("") + '</div>'
        : '<p class="shopsub">No orders recorded.</p>') +

      '<button class="shopbtn ghost" data-go="#/admin/who">Back to the book</button>' +
    '</div>', true);

  main.querySelectorAll("[data-again]").forEach(function(b){
    b.onclick = function(){
      CALL = { lines: [], phone: (c && c.phone) || phone, name: (c && c.name) || "",
               addr: (c && c.addr) || "", lat: c && c.lat, lng: c && c.lng };
      location.hash = "#/admin/call";
    };
  });
}

/* a date a person can read */
function stamp(ms){
  var d = new Date(ms);
  var M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return d.getDate() + " " + M[d.getMonth()] + " \u00b7 " + when(ms);
}

var CMAP = null;
function drawCustomerMap(list){
  var box = el("custmap");
  if(!box) return;
  loadLeaflet().then(function(){
    try{ if(box._leaflet_id){ box._leaflet_id = null; box.innerHTML = ""; } }catch(e){}
    var LF = window.L;
    if(CMAP){ try{ CMAP.remove(); }catch(e){} CMAP = null; }   /* the last paint's map, or its listeners pile up */
    CMAP = LF.map(box, { zoomControl:false });
    LF.control.zoom({ position:"topright" }).addTo(CMAP);
    tameMap(CMAP, box);
    tileLayer(LF).addTo(CMAP);

    LF.circleMarker([HOME.lat, HOME.lng], {
      radius:7, color:"#FFFFFF", weight:2, fillColor:"#1B2410", fillOpacity:1
    }).addTo(CMAP).bindPopup("Hayat \u2014 the kitchen");

    list.forEach(function(c){
      var st = custStats(c);
      /* a doorstep the rider actually stood on is worth more than
         a pin somebody dropped, so it is drawn as the solid one */
      var solid = c.locFrom === "delivered";
      LF.marker([c.lat, c.lng], { icon: LF.divIcon({
        className: "omark cust" + (solid ? " sure" : ""),
        html: '<span class="dot" style="background:' +
                (solid ? "#5B8C2A" : "#C9A24B") + '"></span>' +
              '<span class="tag">' + esc(shortName(c.name || c.phone)) +
              (st.n > 1 ? ' \u00b7 ' + st.n : '') + '</span>',
        iconSize:null, iconAnchor:[7,7] }) })
        .addTo(CMAP).bindPopup(
          "<b>" + esc(c.name || prettyPhone(c.phone)) + "</b><br>" +
          esc(prettyPhone(c.phone)) + "<br>" +
          st.n + (st.n === 1 ? " order" : " orders") + " \u00b7 " + rupee(st.spend) + "<br>" +
          (c.addr ? esc(c.addr) + "<br>" : "") +
          (solid ? "<i>doorstep from a delivery</i>" : "<i>pin they dropped</i>"));
    });
    frameMap(CMAP, list.map(function(c){ return [c.lat, c.lng]; }));
    watchSize(box, CMAP);
  }).catch(function(){});
}

/* ------------------------------------------------------------
   AN ORDER TAKEN OVER THE PHONE

   Most of this restaurant's business arrives as a ringing
   phone, not as a tap on a website. Those orders were invisible
   to everything here - no board card, no rider, no record that
   the customer exists. So the office can write one down.

   And because the book remembers, a number that has ordered
   before fills in its own name, address and doorstep the moment
   it is typed. The person on the phone is not asked again for
   something they already told us.
   ------------------------------------------------------------ */
var CALL = { lines: [] };
var EDST = { id: null, open: null };   /* which line of which order is open in the editor */

function viewCall(main){
  gate(main, function(){ paintCall(main); });
}

/* ============================================================
   TENDER - taking the money

   One widget, used in three places: inline on the till ("pay
   now"), in the settle sheet over the board, and in the order
   editor. It knows cash (tendered, change, quick notes), UPI,
   card, credit (a party who pays later) and a split between two.
   ============================================================ */
var MODES = [["cash","💵 Cash"],["upi","📱 UPI"],["card","💳 Card"],["credit","📒 Credit"],["split","½ Split"]];
function tenderState(total, prev){
  prev = prev || {};
  return { total: total, mode: prev.mode || "cash", tendered: prev.tendered != null ? prev.tendered : "",
           a: prev.a != null ? prev.a : "", b: prev.b != null ? prev.b : "", bmode: prev.bmode || "upi", party: prev.party || "", ref: prev.ref || "" };
}
function tenderHtml(st){
  var t = st.total, tn = +st.tendered || 0, change = st.mode === "cash" && tn > t ? tn - t : 0;
  var notes = [t, 100, 200, 500, 2000].filter(function(v, i, a){ return a.indexOf(v) === i; });
  var body = "";
  if(st.mode === "cash"){
    body = '<div class="tcash">' +
      '<div class="tquick">' + notes.map(function(v){ return '<button class="tnote' + (tn === v ? " on" : "") + '" data-tnote="' + v + '">' + (v === t ? "Exact " : "") + rupee(v) + '</button>'; }).join("") + '</div>' +
      '<div class="trow"><label>Tendered</label><input class="fld" inputmode="numeric" id="tnTend" placeholder="' + esc(rupee(t)) + '" value="' + esc(st.tendered) + '"></div>' +
      '<div class="trow big"><label>Change</label><b class="' + (tn && tn < t ? "dn" : "") + '">' + (tn ? (tn < t ? "short " + rupee(t - tn) : rupee(change)) : "—") + '</b></div>' +
    '</div>';
  } else if(st.mode === "split"){
    var a = +st.a || 0, b = st.a === "" ? t : Math.max(0, t - a);
    body = '<div class="tsplit">' +
      '<div class="trow"><label>Cash</label><input class="fld" inputmode="numeric" id="tnA" placeholder="0" value="' + esc(st.a) + '"></div>' +
      '<div class="trow"><label><select class="fld sm" id="tnBmode">' + ["upi","card","credit"].map(function(m){ return '<option value="' + m + '"' + (st.bmode === m ? " selected" : "") + '>' + m.toUpperCase() + '</option>'; }).join("") + '</select></label><b>' + rupee(b) + '</b></div>' +
      (st.bmode === "credit" ? '<div class="trow"><label>Party</label><input class="fld" id="tnParty" placeholder="Who pays later" value="' + esc(st.party) + '"></div>' : '') +
    '</div>';
  } else if(st.mode === "credit"){
    body = '<div class="trow"><label>Party</label><input class="fld" id="tnParty" placeholder="Who pays later — name or company" value="' + esc(st.party) + '"></div>' +
           '<p class="shopnote left">Goes on the books as owed. Mark it paid when the money comes.</p>';
  } else {
    body = '<div class="trow"><label>Ref</label><input class="fld" id="tnRef" placeholder="UTR / last digits (optional)" value="' + esc(st.ref) + '"></div>';
  }
  return '<div class="tender">' +
    '<div class="tmodes">' + MODES.map(function(m){ return '<button class="tmode' + (st.mode === m[0] ? " on" : "") + '" data-tmode="' + m[0] + '">' + m[1] + '</button>'; }).join("") + '</div>' +
    body + '</div>';
}
function wireTender(root, st, redraw){
  root.querySelectorAll("[data-tmode]").forEach(function(b){ b.onclick = function(){ st.mode = b.dataset.tmode; redraw(); }; });
  root.querySelectorAll("[data-tnote]").forEach(function(b){ b.onclick = function(){ st.tendered = +b.dataset.tnote; redraw(); var i = el("tnTend"); if(i) i.blur(); }; });
  var bind = function(id, key, re){ var n = el(id); if(!n) return; n.oninput = function(){ st[key] = n.value; if(re) redrawSoft(); }; n.onchange = function(){ redraw(); }; };
  function redrawSoft(){ /* only the change line, so the caret stays */
    var t = st.total, tn = +st.tendered || 0, b = root.querySelector(".trow.big b");
    if(b){ b.textContent = tn ? (tn < t ? "short " + rupee(t - tn) : rupee(tn - t)) : "—"; b.className = tn && tn < t ? "dn" : ""; }
    var sb = root.querySelector(".tsplit .trow:nth-child(2) b"); if(sb){ var a = +st.a || 0; sb.textContent = rupee(Math.max(0, t - a)); }
  }
  bind("tnTend", "tendered", true); bind("tnA", "a", true); bind("tnParty", "party"); bind("tnRef", "ref");
  var bm = el("tnBmode"); if(bm) bm.onchange = function(){ st.bmode = bm.value; redraw(); };
}
/* what the widget says was paid: { mode, amt, pays:[{mode,amt}], tendered, change, party, ref } or null */
function tenderResult(st){
  var t = st.total;
  if(st.mode === "cash"){ var tn = +st.tendered || t; if(tn < t) return null; return { mode:"cash", amt:t, pays:[{mode:"cash",amt:t}], tendered:tn, change:tn - t }; }
  if(st.mode === "split"){ var a = Math.min(t, Math.max(0, +st.a || 0)), b = t - a; if(st.bmode === "credit" && !st.party.trim()) return null;
    return { mode:"split", amt:t, pays:[{mode:"cash",amt:a},{mode:st.bmode,amt:b,party:st.party.trim()||null}], party: st.bmode === "credit" ? st.party.trim() : null }; }
  if(st.mode === "credit"){ if(!st.party.trim()) return null; return { mode:"credit", amt:t, pays:[{mode:"credit",amt:t,party:st.party.trim()}], party:st.party.trim() }; }
  return { mode: st.mode, amt:t, pays:[{mode:st.mode,amt:t,ref:st.ref.trim()||null}], ref: st.ref.trim() || null };
}
function payWord(o){
  if(!o.paid) return "";
  if(o.payMode === "split") return (o.pays || []).map(function(p){ return p.mode + " " + rupee(p.amt); }).join(" + ");
  if(o.payMode === "credit") return "credit" + (o.payParty ? " · " + o.payParty : "");
  return o.payMode === "upi" ? "UPI" : o.payMode === "card" ? "card" : "cash";
}

/* nobody rides it out: pickup / counter types, and till or captain bills by mode (older counter bills carry mode but no type) */
function walkIn(o){ return !!o && (o.type === "pickup" || o.type === "counter" || ((o.source === "counter" || o.source === "captain") && o.mode !== "delivery")); }

/* the settle sheet: any order, from anywhere */
function settleSheet(id, after){
  var o = STORE.order(id); if(!o) return;
  var old = el("settleSheet"); if(old) old.remove();
  var m = money(o), st = tenderState(m.total);
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "settleSheet";
  document.body.appendChild(box);
  var collect = o.status !== "delivered" && walkIn(o);
  function draw(){
    box.innerHTML = '<div class="panel small settle">' +
      '<div class="shead"><div><b>' + esc(o.name || prettyPhone(o.phone) || "Walk-in") + '</b><small>' + esc(o.id) + ' · ' + esc(orderLine(o)).slice(0, 70) + '</small></div><span class="stot">' + rupee(m.total) + '</span></div>' +
      (o.paid ? '<div class="paid on"><span class="pdot">✓</span><div class="pt"><b>Paid · ' + esc(payWord(o)) + '</b><small>' + when(o.paidAt) + (o.change ? ' · change ' + rupee(o.change) : '') + '</small></div><button class="linky" id="stUnpay">Not paid</button></div>'
               : tenderHtml(st) +
                 (collect ? '<label class="chk"><input type="checkbox" id="stCollect" checked> Also mark collected</label>' : '') +
                 '<button class="shopbtn" id="stGo">Take ' + rupee(m.total) + '</button>') +
      '<button class="linky" id="stX">Close</button></div>';
    wireTender(box, st, draw);
    el("stX").onclick = function(){ box.remove(); };
    var go = el("stGo"); if(go) go.onclick = function(){
      var r = tenderResult(st); if(!r){ shopToast(st.mode === "cash" ? "Tendered is less than the bill." : "Who is the party?"); return; }
      STORE.setPaid(id, true, r.mode, r.amt, r);
      var c = el("stCollect"); if(c && c.checked) STORE.setStatus(id, "delivered");
      box.remove(); shopToast(r.change ? "Paid. Change " + rupee(r.change) : "Paid."); if(after) after();
    };
    var un = el("stUnpay"); if(un) un.onclick = function(){ STORE.setPaid(id, false); box.remove(); shopToast("Marked unpaid."); if(after) after(); };
  }
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  draw();
}

/* ============================================================
   THE COUNTER - the drawer and the day

   pos_days/{day}: { float, ins:[{at,amt,why,by}], outs:[...],
                     closed:{at,by,counted,expected,diff,note} }
   Sales come from the orders themselves; this doc is only what
   the orders cannot know: the float, cash in and out, the count.
   ============================================================ */
function posDay(day){ return (DB.pos || {})[day] || { id: day, float: null, ins: [], outs: [] }; }
/* with Firestore configured, never save before the day's doc has arrived: a blank local copy would wipe the float/entries */
function posReady(){ var cf = C().firebase; return (!FB && !(cf && cf.projectId)) || POS_LOADED; }
function posSave(day, patch){
  if(!posReady()){ printWatch(); shopToast("The drawer is still loading \u2014 try again in a moment."); return false; }
  var meta = { id: day, updatedAt: Date.now(), by: myName() };
  var d = Object.assign(posDay(day), patch, meta);
  DB.pos = DB.pos || {}; DB.pos[day] = d;
  /* merge: only the changed keys go up; arrays in patch are full lists built from the loaded doc */
  if(FB){ FB.api.setDoc(FB.api.doc(FB.db, "pos_days", day), Object.assign({}, patch, meta), { merge: true }).catch(function(e){ console.warn("pos", e); }); fire(); }
  else lsWrite();
  return true;
}
function myName(){ return (ME && ME.name) || myVoice() || ""; }
function dayKey(ts){ var d = new Date(dayStartOf(ts)); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

/* the day's money, from the orders */
function daySales(start){
  var end = start + 86400000, S = { cash:0, upi:0, card:0, credit:0, sales:0, n:0, unpaid:0, unpaidN:0, canc:0, disc:0, charge:0, counter:0, delivery:0, pickup:0, change:0 };
  STORE.orders().forEach(function(o){
    var t = orderDayAt(o); if(t < start || t >= end) return;
    if(o.status === "cancelled"){ S.canc++; return; }
    if(o.status !== "delivered" && !o.paid) { if(o.status !== "placed") { S.unpaid += o.total || 0; S.unpaidN++; } return; }
    var m = money(o); S.disc += m.off; S.charge += o.charge || 0;
    S[o.type === "pickup" ? "pickup" : walkIn(o) ? "counter" : "delivery"] += m.total;
    if(!o.paid){ S.unpaid += m.total; S.unpaidN++; return; }
    S.sales += m.total; S.n++;
    (o.pays && o.pays.length ? o.pays : [{ mode: o.payMode === "upi" ? "upi" : o.payMode || "cash", amt: o.paidAmt != null ? o.paidAmt : m.total }]).forEach(function(p){
      var k = p.mode === "upi" ? "upi" : p.mode === "card" ? "card" : p.mode === "credit" ? "credit" : "cash"; S[k] += p.amt || 0; });
  });
  return S;
}
function viewCounter(main){ gate(main, function(){ paintCounter(main); }); }
var CDAY = null, CFORM = null;
function paintCounter(main){
  printWatch();                 /* pos_days is only watched once asked for; the drawer needs it */
  var start = CDAY == null ? dayStartOf(Date.now()) : CDAY, day = dayKey(start), P = posDay(day), S = daySales(start);
  var ins = (P.ins || []).reduce(function(n, x){ return n + x.amt; }, 0), outs = (P.outs || []).reduce(function(n, x){ return n + x.amt; }, 0);
  var expected = (P.float || 0) + S.cash + ins - outs;
  var tile = function(n, t, cls){ return '<div class="dtile' + (cls ? " " + cls : "") + '"><b>' + n + '</b><small>' + t + '</small></div>'; };
  var row = function(x, kind, i){ return '<div class="line"><span class="dt">' + when(x.at) + '</span><div class="ln"><b>' + esc(x.why || (kind === "in" ? "Cash in" : "Paid out")) + '</b><small>' + esc(x.by || "") + '</small></div><span class="dtot">' + (kind === "in" ? "+" : "−") + rupee(x.amt) + '</span><button class="linky warn" data-pdel="' + kind + '|' + i + '">✕</button></div>'; };
  main.innerHTML = shell("Counter",
    '<div class="counter">' +
      '<div class="dayhead">' +
        '<button class="mini ghostmini" data-cday="-1">‹</button><b class="daylbl">' + esc(dayLabel(start)) + '</b>' +
        '<button class="mini ghostmini" data-cday="1"' + (start >= dayStartOf(Date.now()) ? ' disabled' : '') + '>›</button>' +
        (CDAY != null ? '<button class="linky" data-cday="0">Today</button>' : '') +
      '</div>' +
      '<div class="dtiles">' +
        tile(rupee(S.sales), "sales · " + S.n + " paid") + tile(rupee(S.cash), "cash") + tile(rupee(S.upi), "UPI") + tile(rupee(S.card), "card") +
        (S.credit ? tile(rupee(S.credit), "credit", "warn") : "") +
        tile(rupee(S.unpaid), "unpaid · " + S.unpaidN, S.unpaidN ? "warn" : "") +
        (S.disc ? tile(rupee(S.disc), "discounts", "dim") : "") + (S.canc ? tile(S.canc, "cancelled", "dim") : "") +
      '</div>' +
      '<div class="dtiles">' + tile(rupee(S.counter), "counter") + tile(rupee(S.delivery), "delivery") + tile(rupee(S.pickup), "pickup") + '</div>' +
      '<h3 class="mini">The drawer</h3>' + (posReady() ? '' : '<p class="shopnote left">Loading the drawer\u2026</p>') +
      '<div class="drawer">' +
        '<div class="trow"><label>Opening float</label><input class="fld" inputmode="numeric" id="pFloat" placeholder="0" value="' + (P.float != null ? P.float : "") + '"' + (P.closed ? ' disabled' : '') + '></div>' +
        '<div class="trow"><label>+ cash sales</label><b>' + rupee(S.cash) + '</b></div>' +
        '<div class="trow"><label>+ cash in</label><b>' + rupee(ins) + '</b></div>' +
        '<div class="trow"><label>− paid out</label><b>' + rupee(outs) + '</b></div>' +
        '<div class="trow big"><label>Should be in the drawer</label><b>' + rupee(expected) + '</b></div>' +
        (P.closed
          ? '<div class="paid on"><span class="pdot">✓</span><div class="pt"><b>Closed · counted ' + rupee(P.closed.counted) + ' · ' +
              (Math.abs(P.closed.diff) < 1 ? 'exact' : (P.closed.diff > 0 ? 'over ' : 'short ') + rupee(Math.abs(P.closed.diff))) + '</b><small>' + when(P.closed.at) + ' · ' + esc(P.closed.by || "") + (P.closed.note ? ' · ' + esc(P.closed.note) : '') + '</small></div>' +
              '<button class="linky" id="pReopen">Reopen</button></div>'
          : (CFORM
              ? '<div class="cform"><b>' + (CFORM === "in" ? "Cash in" : CFORM === "out" ? "Paid out of the drawer" : "Close the day — count the drawer") + '</b>' +
                '<div class="trow"><label>' + (CFORM === "close" ? "Counted" : "Amount") + '</label><input class="fld" inputmode="numeric" id="cfAmt" placeholder="₹"' + (CFORM === "close" ? ' value="' + expected + '"' : '') + '></div>' +
                '<div class="trow"><label>' + (CFORM === "close" ? "Note" : "What for") + '</label><input class="fld" id="cfWhy" placeholder="' + (CFORM === "in" ? "e.g. owner put in change" : CFORM === "out" ? "e.g. vegetables, gas, auto" : "optional — e.g. ₹2,000 taken home") + '"></div>' +
                '<div class="prow"><button class="shopbtn small" id="cfGo">' + (CFORM === "close" ? "Close" : "Add") + '</button><button class="linky" id="cfX">Cancel</button></div></div>'
              : '<div class="prow"><button class="shopbtn small" id="pIn">Cash in</button><button class="shopbtn small ghost" id="pOut">Pay out</button><button class="shopbtn small" id="pClose">Close the day</button></div>')) +
      '</div>' +
      ((P.ins || []).length || (P.outs || []).length
        ? '<div class="lines">' + (P.ins || []).map(function(x, i){ return row(x, "in", i); }).join("") + (P.outs || []).map(function(x, i){ return row(x, "out", i); }).join("") + '</div>' : '') +
      '<div class="prow"><button class="linky" id="pShare">Share the day on WhatsApp</button><a class="linky" href="#/admin">Back to orders</a></div>' +
    '</div>', true);
  main.querySelectorAll("[data-cday]").forEach(function(b){ b.onclick = function(){
    var d = +b.dataset.cday; if(d === 0) CDAY = null; else { var s = (CDAY == null ? dayStartOf(Date.now()) : CDAY) + d * 86400000; CDAY = s >= dayStartOf(Date.now()) ? null : s; }
    paintCounter(main); }; });
  var fl = el("pFloat"); if(fl) fl.onchange = function(){ posSave(day, { float: +fl.value || 0 }); paintCounter(main); };
  var pi = el("pIn"); if(pi) pi.onclick = function(){ CFORM = "in"; paintCounter(main); };
  var po = el("pOut"); if(po) po.onclick = function(){ CFORM = "out"; paintCounter(main); };
  var cf = el("cfGo"); if(cf) cf.onclick = function(){
    if(CFORM === "close"){
      var counted = +el("cfAmt").value; if(el("cfAmt").value === ""){ shopToast("Count the drawer first."); return; }
      if(!posSave(day, { closed: { at: Date.now(), by: myName(), counted: counted, expected: expected, diff: counted - expected, note: el("cfWhy").value.trim(), sales: S } })) return;
      CFORM = null; paintCounter(main); shopToast("Day closed."); return;
    }
    var amt = +el("cfAmt").value, why = el("cfWhy").value.trim(); if(!amt){ shopToast("Amount?"); return; }
    var list = (posDay(day)[CFORM === "in" ? "ins" : "outs"] || []).slice(); list.push({ at: Date.now(), amt: amt, why: why, by: myName() });  /* the current list, not the painted one */
    if(!posSave(day, CFORM === "in" ? { ins: list } : { outs: list })) return; CFORM = null; paintCounter(main);
  };
  var cx = el("cfX"); if(cx) cx.onclick = function(){ CFORM = null; paintCounter(main); };
  var ca = el("cfAmt"); if(ca){ ca.focus(); ca.onkeydown = function(e){ if(e.key === "Enter") el("cfGo").click(); }; }
  main.querySelectorAll("[data-pdel]").forEach(function(b){ b.onclick = function(){
    var p = b.dataset.pdel.split("|"), key = p[0] === "in" ? "ins" : "outs", gone = (P[key] || [])[+p[1]];
    /* drop that entry from the CURRENT list (matched by time + amount), so a newer entry from another till is kept */
    var list = (posDay(day)[key] || []).filter(function(x){ return !(gone && x.at === gone.at && x.amt === gone.amt); });
    var patch = {}; patch[key] = list; posSave(day, patch); paintCounter(main); }; });
  var pc = el("pClose"); if(pc) pc.onclick = function(){ CFORM = "close"; paintCounter(main); };
  var pr = el("pReopen"); if(pr) pr.onclick = function(){ if(!confirm("Reopen " + dayLabel(start) + "?")) return; posSave(day, { closed: null }); paintCounter(main); };
  var ps = el("pShare"); if(ps) ps.onclick = function(){
    var txt = "Hayat — " + dayLabel(start) + "\nSales " + rupee(S.sales) + " (" + S.n + " bills)\nCash " + rupee(S.cash) + " · UPI " + rupee(S.upi) + " · Card " + rupee(S.card) + (S.credit ? " · Credit " + rupee(S.credit) : "") +
      "\nCounter " + rupee(S.counter) + " · Delivery " + rupee(S.delivery) + " · Pickup " + rupee(S.pickup) +
      (S.unpaidN ? "\nUnpaid " + rupee(S.unpaid) + " (" + S.unpaidN + ")" : "") + (S.disc ? "\nDiscounts " + rupee(S.disc) : "") +
      "\nFloat " + rupee(P.float || 0) + " + cash in " + rupee(ins) + " − paid out " + rupee(outs) + "\nDrawer should be " + rupee(expected) +
      (P.closed ? "\nCounted " + rupee(P.closed.counted) + " · " + (P.closed.diff >= 0 ? "over " : "short ") + rupee(Math.abs(P.closed.diff)) : "");
    window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank", "noopener");
  };
}

/* ------------------------------------------------------------
   THE TILL

   The phone order used to be a form with a search popup at the
   bottom. A till is the other way round: the menu is the screen
   - tiles under category chips, popular dishes first, a search
   box that is always there - and the ticket sits beside it,
   adding up as you tap. A line can carry a comment ("less
   spicy"), the whole order can carry one, and a ticket can be
   held while the next call comes in and recalled after.
   ------------------------------------------------------------ */
var TILL = { cat: "popular", q: "" };
var ORDER_CHIPS = ["Less spicy","Extra spicy","No onion","Extra gravy","Pack separately","Cutlery","Call on arrival","Leave at the gate","Urgent"];
var LINE_CHIPS  = ["Less spicy","Extra spicy","No onion","No garlic","Extra gravy","Well done","Boneless","Pack separately"];
function hasChip(text, c){ return (text || "").toLowerCase().split(/\s*[,\n]\s*/).indexOf(c.toLowerCase()) >= 0; }
function toggleChip(text, c){
  var parts = (text || "").split(/\s*[,\n]\s*/).filter(Boolean);
  var i = parts.map(function(x){ return x.toLowerCase(); }).indexOf(c.toLowerCase());
  if(i >= 0) parts.splice(i, 1); else parts.push(c);
  return parts.join(", ");
}
var HOLD_KEY = "hayat_hold";
function holdList(){ try{ return JSON.parse(localStorage.getItem(HOLD_KEY)) || []; }catch(e){ return []; } }
function holdSave(list){ try{ localStorage.setItem(HOLD_KEY, JSON.stringify(list)); }catch(e){} }

/* what sells: dish ids by quantity over the last six weeks */
function popularDishes(n){
  var since = Date.now() - 42 * 864e5, tally = {};
  STORE.orders().forEach(function(o){
    if(o.status === "cancelled" || (o.at || 0) < since) return;
    (o.lines || []).forEach(function(l){ tally[l.id] = (tally[l.id] || 0) + (l.q || 1); });
  });
  var ids = Object.keys(tally).sort(function(a,b){ return tally[b] - tally[a]; });
  var out = [];
  ids.forEach(function(id){ var it = dishById(id); if(it && out.length < (n || 16)) out.push(it); });
  if(out.length < 8){                       /* a new shop: the first dishes of the menu */
    (window.MENU || []).forEach(function(c){ (c.items || []).forEach(function(it){ if(out.length < 12 && out.indexOf(it) < 0) out.push(it); }); });
  }
  return out;
}

function tileHtml(it, catName){
  var ch = choices(it); if(!ch.length) return "";
  var one = ch.length === 1;
  var low = Math.min.apply(null, ch.map(function(c){ return c.price; }));
  return '<button class="tile" data-tile="' + esc(it.id) + '">' +
    '<b>' + esc(label(it.name)) + '</b>' +
    (it.sub ? '<small>' + esc(label(it.sub)) + '</small>' : (catName ? '<small>' + esc(catName) + '</small>' : '')) +
    '<span class="tp">' + (one ? rupee(low) : "from " + rupee(low)) + (one ? '' : ' <i>' + ch.length + ' sizes</i>') + '</span>' +
  '</button>';
}

/* the menu half of the till: chips, tiles, search. onPick(id, label, price) */
function tillMenu(root, onPick){
  var cats = el("tlCats"), tiles = el("tlTiles"), q = el("tlQ");
  var menu = (window.MENU || []);
  function drawCats(){
    cats.innerHTML = '<button class="tcat' + (TILL.cat === "popular" ? " on" : "") + '" data-tcat="popular">★ Popular</button>' +
      menu.map(function(c){
        if(!(c.items || []).some(function(it){ return choices(it).length; })) return "";
        return '<button class="tcat' + (TILL.cat === c.id ? " on" : "") + '" data-tcat="' + esc(c.id) + '">' + esc(label(c.name)) + '</button>';
      }).join("");
    cats.querySelectorAll("[data-tcat]").forEach(function(b){
      b.onclick = function(){ TILL.cat = b.dataset.tcat; TILL.q = ""; q.value = ""; drawCats(); drawTiles(); };
    });
  }
  function drawTiles(){
    var html = "";
    if(TILL.q){
      var hits = findDishes(TILL.q, 60);
      html = hits.length ? hits.map(function(r){
          return '<button class="tile hit" data-pick="' + esc(r.id + "|" + r.label + "|" + r.price) + '">' +
            '<b>' + esc(r.name) + '</b>' + (r.label ? '<small>' + esc(r.label) + '</small>' : '<small>' + esc(r.cat) + '</small>') +
            '<span class="tp">' + rupee(r.price) + '</span></button>';
        }).join("") : '<p class="shopnote fnone">Nothing matches “' + esc(TILL.q) + '”.</p>';
    } else if(TILL.cat === "popular"){
      html = popularDishes(16).map(function(it){ return tileHtml(it, catOf(it)); }).join("");
    } else {
      var c = menu.filter(function(x){ return x.id === TILL.cat; })[0];
      html = c ? (c.items || []).map(function(it){ return tileHtml(it, ""); }).join("") : "";
    }
    tiles.innerHTML = html || '<p class="shopnote fnone">Nothing here.</p>';
    tiles.querySelectorAll("[data-tile]").forEach(function(b){
      b.onclick = function(){
        var it = dishById(b.dataset.tile), ch = choices(it);
        if(ch.length === 1){ onPick(it.id, ch[0].label, ch[0].price); flash(b); }
        else sizeSheet(it, ch, function(c){ onPick(it.id, c.label, c.price); flash(b); });
      };
    });
    tiles.querySelectorAll("[data-pick]").forEach(function(b){
      b.onclick = function(){ var p = b.dataset.pick.split("|"); onPick(p[0], p.slice(1, -1).join("|"), +p[p.length - 1]); flash(b); };
    });
  }
  function catOf(it){ for(var i = 0; i < menu.length; i++) if((menu[i].items || []).indexOf(it) >= 0) return label(menu[i].name); return ""; }
  function flash(b){ b.classList.add("added"); setTimeout(function(){ b.classList.remove("added"); }, 500); }
  var job = null;
  q.oninput = function(){ clearTimeout(job); job = setTimeout(function(){ TILL.q = q.value.trim(); drawTiles(); }, 90); };
  q.onkeydown = function(e){
    if(e.key === "Enter"){ var f = tiles.querySelector("[data-pick],[data-tile]"); if(f) f.click(); e.preventDefault(); }
    if(e.key === "Escape"){ q.value = ""; TILL.q = ""; drawTiles(); }
  };
  drawCats(); drawTiles();
}

/* a dish that comes in sizes: pick one */
function sizeSheet(it, ch, done){
  var old = el("sizeSheet"); if(old) old.remove();
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "sizeSheet";
  box.innerHTML = '<div class="panel small"><h3 class="mini">' + esc(label(it.name)) + '</h3><div class="sizes">' +
    ch.map(function(c, i){ return '<button class="sizebtn" data-sz="' + i + '"><span>' + esc(c.label || "Standard") + '</span><b>' + rupee(c.price) + '</b></button>'; }).join("") +
    '</div><button class="linky" id="szX">Cancel</button></div>';
  document.body.appendChild(box);
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  el("szX").onclick = function(){ box.remove(); };
  box.querySelectorAll("[data-sz]").forEach(function(b){ b.onclick = function(){ box.remove(); done(ch[+b.dataset.sz]); }; });
}

/* the ticket lines, shared by the till and the editor.
   Tap a line to open it: a comment and a remove button. */
function ticketLines(lines, opts){
  opts = opts || {};
  if(!lines.length) return '<p class="shopsub tkempty">' + esc(opts.empty || "Tap dishes to add them.") + '</p>';
  return '<div class="lines ticket">' + lines.map(function(l, i){
    var open = opts.open === i;
    return '<div class="line' + (open ? " redit" : "") + '" data-li="' + i + '">' +
      '<div class="ln" data-lopen="' + i + '"><b>' + esc(l.name) + '</b>' +
        (l.label ? '<small>' + esc(l.label) + '</small>' : '') +
        (l.note && !open ? '<em class="lnote">✎ ' + esc(l.note) + '</em>' : '') + '</div>' +
      '<div class="qty"><button data-lq="' + i + '|-1">−</button><span>' + l.q + '</span><button data-lq="' + i + '|1">+</button></div>' +
      '<div class="lp">' + rupee(l.q * l.price) + '</div>' +
      (open ? '<div class="lnedit"><input class="fld" data-lnote="' + i + '" placeholder="Comment for this item — less spicy, no onion, extra gravy" value="' + esc(l.note || "") + '">' +
              '<div class="chips">' + (opts.chips || LINE_CHIPS).map(function(c){ return '<button class="chip' + (hasChip(l.note, c) ? " on" : "") + '" data-lchip="' + i + '|' + esc(c) + '">' + esc(c) + '</button>'; }).join("") + '</div>' +
              '<button class="linky warn" data-lrm="' + i + '">Remove</button><button class="linky" data-ldone="' + i + '">Done</button></div>' : '') +
    '</div>';
  }).join("") + '</div>';
}
/* wire the lines; mutate(fn) gets the array and must repaint */
function wireTicket(box, lines, mutate0, state){
  var mutate = function(fn){ if(state) state.dirty = false; mutate0(fn); };
  box.querySelectorAll("[data-lq]").forEach(function(b){ b.onclick = function(){
    var p = b.dataset.lq.split("|"), i = +p[0], d = +p[1];
    mutate(function(L){ L[i].q += d; if(L[i].q <= 0) L.splice(i, 1); if(state) state.open = null; }); }; });
  box.querySelectorAll("[data-lopen]").forEach(function(n){ n.onclick = function(){
    var i = +n.dataset.lopen; mutate(function(){ if(state) state.open = (state.open === i ? null : i); }); }; });
  box.querySelectorAll("[data-lnote]").forEach(function(inp){
    inp.oninput = function(){ lines[+inp.dataset.lnote].note = inp.value; if(state) state.dirty = true; };
    inp.onkeydown = function(e){ if(e.key === "Enter"){ e.preventDefault(); mutate(function(){ if(state) state.open = null; }); } };
    /* typed a comment and tapped away: keep it anyway */
    inp.onblur = function(){ setTimeout(function(){ if(state && state.dirty) mutate(function(){}); }, 200); };
    setTimeout(function(){ inp.focus(); }, 20);
  });
  box.querySelectorAll("[data-lchip]").forEach(function(b){ b.onmousedown = function(e){ e.preventDefault(); }; b.onclick = function(){
    var p = b.dataset.lchip.split("|"), i = +p[0]; lines[i].note = toggleChip(lines[i].note, p[1]); if(state) state.dirty = true;
    var inp = box.querySelector('[data-lnote="' + i + '"]'); if(inp) inp.value = lines[i].note; b.classList.toggle("on", hasChip(lines[i].note, p[1])); }; });
  box.querySelectorAll("[data-lrm]").forEach(function(b){ b.onmousedown = function(e){ e.preventDefault(); }; b.onclick = function(){ var i = +b.dataset.lrm; mutate(function(L){ L.splice(i, 1); if(state) state.open = null; }); }; });
  box.querySelectorAll("[data-ldone]").forEach(function(b){ b.onclick = function(){ mutate(function(){ if(state) state.open = null; }); }; });
}

function paintCall(main){
  /* The form is built once. Every later call only refreshes the
     parts that change, so a number half-typed is never thrown away
     and the cursor never leaves the box. */
  if(el("callForm")){ if(window.__callRefresh) window.__callRefresh(); return; }
  CALL.lines = CALL.lines || []; CALL.type = CALL.type || "delivery";

  main.innerHTML = shell("Till",
    '<div class="till" id="callForm">' +
      '<section class="tillmenu">' +
        '<div class="tillbar">' +
          '<input class="fld" id="tlQ" autocomplete="off" placeholder="Search the menu… chicken, mandi, juice" value="' + esc(TILL.q) + '">' +
          '<button class="tab" id="tlPark" title="Tickets on hold"></button>' +
        '</div>' +
        '<div class="tillcats" id="tlCats"></div>' +
        '<div class="tiles" id="tlTiles"></div>' +
      '</section>' +
      '<section class="tillticket" id="tlTicket">' +
        '<div class="tktype">' +
          [["delivery","\uD83C\uDFCD Delivery"],["pickup","\uD83D\uDECD Pickup"],["counter","\uD83C\uDFEA Counter"]].map(function(t){
            return '<button class="tab' + (CALL.type === t[0] ? " on" : "") + '" data-ttype="' + t[0] + '">' + t[1] + '</button>'; }).join("") +
        '</div>' +
        '<div class="tkwho">' +
          '<input class="fld big" id="clPhone" inputmode="tel" autocomplete="off" placeholder="' + (CALL.type === "delivery" ? "Their phone number" : "Phone \u2014 optional") + '" value="' + esc(CALL.phone || "") + '">' +
          '<div id="clCust"></div>' +
          '<div class="namerow" id="clNameRow"' + (CALL.name ? '' : ' hidden') + '><input class="fld" id="clName" autocomplete="off" placeholder="Name" value="' + esc(CALL.name || "") + '"></div>' +
          (CALL.name ? '' : '<button class="linky tiny" id="clAddName">+ name</button>') +
          '<textarea class="fld" id="clAddr" placeholder="Address \u2014 house, landmark, area"' + (CALL.type !== "delivery" ? ' hidden' : '') + '>' + esc(CALL.addr || "") + '</textarea>' +
        '</div>' +
        '<div id="clUsual"></div>' +
        '<div id="clLines"></div>' +
        '<div class="tkcomment">' +
          '<textarea class="fld" id="clNote" rows="3" placeholder="Comment \u2014 for the kitchen, the packing, the rider">' + esc(CALL.note || "") + '</textarea>' +
          '<div class="chips" id="clChips">' + ORDER_CHIPS.map(function(c){ return '<button class="chip' + (hasChip(CALL.note, c) ? " on" : "") + '" data-chip="' + esc(c) + '">' + esc(c) + '</button>'; }).join("") + '</div>' +
        '</div>' +
        '<details class="charges" id="clCharges"' + ((CALL.discount && CALL.discount.value) || CALL.charge ? ' open' : '') + '><summary>Discount &amp; charges</summary>' +
          '<div class="trow"><label>Discount</label><span class="disc"><button class="dtab' + ((CALL.discount||{}).type !== "rs" ? " on" : "") + '" data-cdt="pct">%</button><button class="dtab' + ((CALL.discount||{}).type === "rs" ? " on" : "") + '" data-cdt="rs">\u20B9</button><input class="fld" id="clDisc" inputmode="numeric" placeholder="0" value="' + ((CALL.discount||{}).value || "") + '"></span></div>' +
          '<div class="trow"><label>Delivery / packing</label><input class="fld" id="clCharge" inputmode="numeric" placeholder="0" value="' + (CALL.charge || "") + '"></div>' +
        '</details>' +
        '<div class="tkpay">' +
          '<div class="tabs"><button class="tab' + (!CALL.payNow ? " on" : "") + '" data-paynow="0">Pay later</button><button class="tab' + (CALL.payNow ? " on" : "") + '" data-paynow="1">Pay now</button></div>' +
          '<div id="clTender"></div>' +
        '</div>' +
        '<div class="oedbar tkbar">' +
          '<button class="shopbtn" id="clGo">Put it on the board</button>' +
          '<button class="linky" id="clHold" title="Keep this ticket for later">Hold</button>' +
          '<button class="linky" id="clClear">Clear</button>' +
          '<button class="linky" data-go="#/admin">Back</button>' +
        '</div>' +
      '</section>' +
      '<div class="tillsum" id="tlSum"></div>' +
    '</div>', true);

  var ph = el("clPhone"), fetchT = null, ST = { open: null }, TN = tenderState(0, CALL.tn);

  tillMenu(main, function(did, lbl, price){ addLine(did, lbl, price, 1); callLines(); });

  /* the fields remember themselves; nothing repaints them */
  ["clName","clAddr","clNote"].forEach(function(id){
    var n = el(id);
    n.oninput = function(){ CALL[id.slice(2).toLowerCase()] = n.value; };
  });
  main.querySelectorAll("[data-ttype]").forEach(function(b){
    b.onclick = function(){
      CALL.type = b.dataset.ttype;
      if(CALL.type === "counter" && CALL.payNow == null) CALL.payNow = true;
      rebuild(); el("tlQ").focus();
    };
  });
  var an = el("clAddName"); if(an) an.onclick = function(){ el("clNameRow").hidden = false; an.hidden = true; el("clName").focus(); };
  main.querySelectorAll("[data-chip]").forEach(function(b){
    b.onclick = function(){ CALL.note = toggleChip(el("clNote").value, b.dataset.chip); el("clNote").value = CALL.note; b.classList.toggle("on", hasChip(CALL.note, b.dataset.chip)); };
  });
  el("clNote").oninput = function(){ CALL.note = el("clNote").value; main.querySelectorAll("[data-chip]").forEach(function(b){ b.classList.toggle("on", hasChip(CALL.note, b.dataset.chip)); }); };
  var charges = function(){
    CALL.discount = { type: (CALL.discount || {}).type || "pct", value: +(el("clDisc").value || 0) };
    CALL.charge = +(el("clCharge").value || 0); callLines();
  };
  main.querySelectorAll("[data-cdt]").forEach(function(b){ b.onclick = function(){ CALL.discount = { type: b.dataset.cdt, value: +(el("clDisc").value || 0) }; main.querySelectorAll("[data-cdt]").forEach(function(x){ x.classList.toggle("on", x === b); }); callLines(); }; });
  el("clDisc").onchange = charges; el("clCharge").onchange = charges;
  main.querySelectorAll("[data-paynow]").forEach(function(b){ b.onclick = function(){ CALL.payNow = b.dataset.paynow === "1"; main.querySelectorAll("[data-paynow]").forEach(function(x){ x.classList.toggle("on", x === b); }); callLines(); }; });

  ph.oninput = function(){
    CALL.phone = ph.value;
    CALL.lat = CALL.lng = null;
    var d = phoneKey(ph.value);
    callCust();
    if(d.length >= 10){
      var hit = STORE.customer(ph.value);
      if(hit) useKnown(hit, true);
      /* the one cloud read: this number, once, after the typing stops */
      clearTimeout(fetchT);
      fetchT = setTimeout(function(){
        STORE.customerFetch(ph.value).then(function(row){
          if(!row || phoneKey(ph.value) !== row.id) return;
          useKnown(row, true); callCust(); callUsual();
        });
      }, 400);
    }
  };

  el("clGo").onclick = function(){
    var m = callMoney(), delivery = CALL.type === "delivery";
    if(!CALL.lines.length){ shopToast("Add what they ordered first."); el("tlQ").focus(); return; }
    if(delivery && !digitsOnly(CALL.phone)){ shopToast("A phone number, please."); ph.focus(); return; }
    if(delivery && !CALL.addr){ shopToast("Where is it going?"); el("clAddr").focus(); return; }
    var pay = null;
    if(CALL.payNow){ pay = tenderResult(TN); if(!pay){ shopToast(TN.mode === "cash" ? "Tendered is less than the bill." : "Who is the party?"); return; } }

    var o = {
      name: CALL.name || "", phone: CALL.phone || "", addr: delivery ? CALL.addr : "", note: (CALL.note || "").trim(),
      type: CALL.type || "delivery", discount: CALL.discount && CALL.discount.value ? CALL.discount : null, charge: CALL.charge || 0,
      lines: CALL.lines.slice(), total: m.total, source: CALL.type === "counter" ? "counter" : "phone", custUid: null, by: myName()
    };
    if(CALL.lat && delivery){ o.lat = CALL.lat; o.lng = CALL.lng; }

    var id = STORE.place(o);
    if(!id){ shopToast("Something went wrong."); return; }
    STORE.setStatus(id, "accepted");      /* the office took it, so it is accepted */
    if(pay) STORE.setPaid(id, true, pay.mode, pay.amt, pay);
    if(pay && o.type === "counter") STORE.setStatus(id, "delivered");   /* paid and handed over: straight to the day book */
    var placed = STORE.order(id);
    if(phoneKey(placed.phone)) STORE.rememberCustomer(placed);
    if(autoKot() && placed.lines.length) printJob(placed, "kot", true);
    if(pay && autoBill()) printJob(placed, "bill", true);
    CALL = { lines: [] };
    /* The customer was on the phone and has nothing in writing.
       WhatsApp opens with what they ordered, the total and the link
       that shows it moving. The office presses send. */
    if(delivery && phoneKey(placed.phone)){
      try{ window.open(waCustomer(placed, msgAccepted(placed)), "_blank", "noopener"); }catch(e){}
    }
    shopToast(pay ? (pay.change ? "Paid \u2014 change " + rupee(pay.change) : "Paid.") + " Order " + id + "." : "Order " + id + " is on the board" + (delivery ? " \u2014 WhatsApp is open to send them the link." : "."));
    if(o.type === "counter" && pay) rebuild(); else location.hash = "#/admin";
  };

  /* hold: the ticket goes to the shelf, the till is clear for the next call */
  el("clHold").onclick = function(){
    if(!CALL.lines.length && !digitsOnly(CALL.phone)){ shopToast("Nothing to hold."); return; }
    var list = holdList();
    list.push(Object.assign({}, CALL, { heldAt: Date.now() }));
    holdSave(list);
    CALL = { lines: [] };
    rebuild();
    shopToast("Held. Tap “Parked” to bring it back.");
  };
  el("clClear").onclick = function(){
    if(CALL.lines.length && !confirm("Clear this ticket?")) return;
    CALL = { lines: [] }; rebuild();
  };
  el("tlPark").onclick = parkedSheet;

  callRefresh();
  if(!CALL.phone) ph.focus();

  function rebuild(){ var f = el("callForm"); if(f) f.remove(); paintCall(main); }

  /* ---- the pieces ---- */
  function callMoney(){ return money({ lines: CALL.lines, discount: CALL.discount, charge: CALL.charge }); }

  function useKnown(k, quiet){
    var filled = false;
    if(!CALL.name && k.name){ CALL.name = k.name; el("clName").value = k.name; el("clNameRow").hidden = false; var an = el("clAddName"); if(an) an.hidden = true; filled = true; }
    if(!CALL.addr && k.addr){ CALL.addr = k.addr; el("clAddr").value = k.addr; filled = true; }
    if(k.lat){ CALL.lat = k.lat; CALL.lng = k.lng; }
    if(filled && !quiet) shopToast("Filled in from their last order.");
  }

  function addLine(did, lbl, price, q){
    var it = dishById(did), k = did + "|" + (lbl || "");
    var hit = CALL.lines.filter(function(l){ return l.k === k; })[0];
    if(hit) hit.q += q;
    else CALL.lines.push({ k:k, id:did, name: it ? label(it.name) : did, label: lbl || "", price: price, q: q });
  }

  /* the customer box under the number: matches while typing, the
     person once the number is whole */
  function callCust(){
    var box = el("clCust"); if(!box) return;
    var d = phoneKey(CALL.phone || "");
    var known = d.length >= 10 ? STORE.customer(CALL.phone) : null;
    if(known){
      var cs = custStats(known), last = cs.last;
      box.innerHTML = '<div class="knownbox">' +
        '<div class="kt"><b>' + esc(known.name || "This number has ordered before") +
          (STORE.isVerified(known) ? ' <span class="vtag">✓</span>' : '') + '</b>' +
          '<small>' + esc(known.addr || "no address saved") +
            (known.locFrom === "delivered" ? ' · doorstep known' : known.lat ? ' · pin saved' : '') + '</small>' +
          '<small>' + (cs.n ? cs.n + (cs.n === 1 ? ' order' : ' orders') + ' · ' + rupee(cs.spend) +
            (last ? ' · last ' + dayLabel(dayStartOf(last.at)).toLowerCase() : '') : 'no orders on this device') + '</small>' +
        '</div>' +
        (last && (last.lines || []).length
          ? '<button class="linky go" id="clRepeat" title="' + esc(orderLine(last)) + '">Repeat last</button>' : '') +
        '<a class="linky" href="#/admin/c/' + esc(known.id) + '">History</a>' +
      '</div>';
      var rp = el("clRepeat");
      if(rp) rp.onclick = function(){
        var rl = repriceLines(last.lines);   /* today's prices; gone/hidden dishes dropped */
        rl.lines.forEach(function(l){ addLine(l.id, l.label || "", l.price, l.q); });
        callLines(); shopToast("Same as last time — check the sizes." + (rl.gone ? " " + rl.gone + " no longer on the menu, left out." : ""));
      };
      return;
    }
    var hits = d.length >= 4 ? STORE.customerMatch(CALL.phone, 6) : [];
    if(!hits.length){
      box.innerHTML = d.length >= 10 ? '<p class="shopnote left">New number — nothing in the book yet.</p>' : '';
      return;
    }
    box.innerHTML = '<div class="matches">' + hits.map(function(c){
      var cs = custStats(c);
      return '<button class="cmatch" data-pick="' + esc(c.phone) + '">' +
        '<b>' + esc(c.name || "No name") + '</b>' +
        '<span>' + esc(prettyPhone(c.phone)) + '</span>' +
        '<small>' + esc(shortAddr(c.addr) || "no address") + (cs.n ? ' · ' + cs.n + ' orders' : '') + '</small>' +
      '</button>';
    }).join("") + '</div>';
    box.querySelectorAll("[data-pick]").forEach(function(b){
      b.onclick = function(){
        var c = STORE.customer(b.dataset.pick);
        CALL.phone = c.phone; ph.value = c.phone;
        useKnown(c, false); callCust(); callUsual();
        STORE.customerFetch(c.phone).then(function(){ callCust(); });
        el("clName").focus();
      };
    });
  }

  /* what this number usually has: the three most-ordered dishes,
     one tap each, priced from today's menu */
  function callUsual(){
    var box = el("clUsual"); if(!box) return;
    var id = phoneKey(CALL.phone || "");
    if(id.length < 10){ box.innerHTML = ""; return; }
    var tally = {};
    STORE.orders().forEach(function(o){
      if(phoneKey(o.phone) !== id || o.status === "cancelled") return;
      (o.lines || []).forEach(function(l){
        var k = l.id + "|" + (l.label || "");
        tally[k] = tally[k] || { id:l.id, label:l.label || "", name:l.name, n:0, price:l.price };
        tally[k].n += l.q;
      });
    });
    var top = Object.keys(tally).map(function(k){ return tally[k]; })
      .sort(function(a,b){ return b.n - a.n; }).slice(0, 3);
    if(!top.length){ box.innerHTML = ""; return; }
    box.innerHTML = '<div class="usual"><span class="ulbl">Usual</span>' + top.map(function(t){
      var it = dishById(t.id), ch = it ? choices(it).filter(function(c){ return c.label === t.label; })[0] : null;
      var price = ch ? ch.price : t.price;
      return '<button class="chip" data-usual="' + esc(t.id) + '|' + esc(t.label) + '|' + price + '">' +
        esc(t.name) + (t.label ? ' · ' + esc(t.label) : '') + ' <small>×' + t.n + '</small></button>';
    }).join("") + '</div>';
    box.querySelectorAll("[data-usual]").forEach(function(b){
      b.onclick = function(){ var p = b.dataset.usual.split("|"); addLine(p[0], p[1], +p[2], 1); callLines(); };
    });
  }

  function callLines(){
    var box = el("clLines"); if(!box) return;
    var m = callMoney(), sub = m.total, n = CALL.lines.reduce(function(a,l){ return a + l.q; }, 0);
    box.innerHTML = ticketLines(CALL.lines, { open: ST.open, empty: "Tap dishes to add them.", chips: LINE_CHIPS }) +
      (CALL.lines.length ? (m.off || m.charge ? '<div class="total sub"><span>Subtotal</span><b>' + rupee(m.sub) + '</b></div>' : '') +
        (m.off ? '<div class="total sub off"><span>' + esc(discountLabel({ discount: CALL.discount })) + '</span><b>\u2212 ' + rupee(m.off) + '</b></div>' : '') +
        (m.charge ? '<div class="total sub"><span>Delivery / packing</span><b>' + rupee(m.charge) + '</b></div>' : '') +
        '<div class="total"><span>Total</span><b>' + rupee(sub) + '</b></div>' : '');
    wireTicket(box, CALL.lines, function(fn){ fn(CALL.lines); callLines(); }, ST);
    /* pay now: the tender widget, kept in step with the total */
    var tb = el("clTender");
    if(tb){ TN.total = sub; CALL.tn = TN; tb.innerHTML = CALL.payNow ? tenderHtml(TN) : ''; wireTender(tb, TN, callLines); }
    var go = el("clGo");
    if(go) go.textContent = !sub ? "Put it on the board" : CALL.payNow ? "Take " + rupee(sub) + (CALL.type === "counter" ? " \u00b7 done" : " \u00b7 to the board") : "Put it on the board \u00b7 " + rupee(sub);
    var sm = el("tlSum");
    if(sm){ sm.innerHTML = n ? '<span>' + n + (n === 1 ? ' item' : ' items') + ' · <b>' + rupee(sub) + '</b></span><button class="shopbtn" id="tlToTicket">Ticket ↑</button>' : ''; var tt = el("tlToTicket"); if(tt) tt.onclick = function(){ el("tlTicket").scrollIntoView({ behavior:"smooth", block:"start" }); }; }
    var pk = el("tlPark"), held = holdList();
    if(pk){ pk.textContent = held.length ? "Parked " + held.length : "Parked"; pk.hidden = !held.length; }
  }

  function parkedSheet(){
    var list = holdList(); if(!list.length){ shopToast("Nothing on hold."); return; }
    var old = el("parkSheet"); if(old) old.remove();
    var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "parkSheet";
    box.innerHTML = '<div class="panel small"><h3 class="mini">Tickets on hold</h3>' + list.map(function(h, i){
      var sub = (h.lines || []).reduce(function(n,l){ return n + l.q * l.price; }, 0);
      return '<div class="parked"><div><b>' + esc(h.name || prettyPhone(h.phone) || "No number") + '</b>' +
        '<small>' + (h.lines || []).length + ' lines · ' + rupee(sub) + ' · ' + when(h.heldAt) + '</small>' +
        '<small>' + esc(orderLine(h).slice(0, 80)) + '</small></div>' +
        '<button class="shopbtn" data-recall="' + i + '">Recall</button><button class="linky warn" data-drop="' + i + '">✕</button></div>';
    }).join("") + '<button class="linky" id="pkX">Close</button></div>';
    document.body.appendChild(box);
    box.onclick = function(e){ if(e.target === box) box.remove(); };
    el("pkX").onclick = function(){ box.remove(); };
    box.querySelectorAll("[data-recall]").forEach(function(b){ b.onclick = function(){
      var i = +b.dataset.recall, L = holdList(), h = L[i]; if(!h) return;
      if(CALL.lines.length || digitsOnly(CALL.phone)){ L[i] = Object.assign({}, CALL, { heldAt: Date.now() }); } else L.splice(i, 1);
      holdSave(L); delete h.heldAt; CALL = h; box.remove(); rebuild(); }; });
    box.querySelectorAll("[data-drop]").forEach(function(b){ b.onclick = function(){
      var L = holdList(); L.splice(+b.dataset.drop, 1); holdSave(L); box.remove(); callLines(); if(L.length) parkedSheet(); }; });
  }

  function callRefresh(){ callCust(); callUsual(); callLines(); }
  window.__callRefresh = callRefresh;
}

/* ---- the office editing one order -------------------------- */
function viewEdit(main, id){
  gate(main, function(){ paintEdit(main, id); });
}

function paintEdit(main, id){
  var o = STORE.order(id);
  if(!o){
    main.innerHTML = shell("Not found", '<p class="shopsub">That order is gone.</p>' +
      '<button class="shopbtn ghost" data-go="#/admin/who">The customer book</button>' +
      '<button class="shopbtn ghost" data-go="#/admin">Back to orders</button>', true);
    return;
  }
  main.innerHTML = shell("Order " + o.id, '<div class="editwrap wide" id="oedPage">' + orderBody(o, false) + '</div>', true);
  wireOrder(el("oedPage"), id, function(){ paintEdit(main, id); });
}

/* ============================================================
   ONE ORDER, OPENED

   The same editor everywhere: a panel that slides over the board
   (the board stays where it was, nothing to find again), or the
   full page at #/admin/o/<id> for a link somebody was sent.
   Items on the left, the customer and the money on the right,
   the one thing to do next in a bar that never scrolls away.
   Fields save when you leave them - there is no Save to forget.
   ============================================================ */
function stPill(o){
  var t = o.status === "cancelled" ? "Cancelled"
        : (STEP[o.status] ? STEP[o.status].t : o.status);
  return '<span class="stpill s-' + esc(o.status) + '">' + esc(t) + '</span>';
}

function orderBody(o, inPanel){
  var m = money(o), d = o.discount || { type:"pct", value:0 };
  var at = FLOW.indexOf(o.status), next = FLOW[at + 1];
  var rider = o.riderId ? STORE.rider(o.riderId) : null;
  var lines = o.lines || [];
  var ticket = (o.kind === "ticket") && !lines.length;
  var open = o.status !== "cancelled" && o.status !== "delivered";
  var cust = STORE.customer(o.phone), cs = cust ? custStats(cust) : null;

  var waText = (o.status === "placed") ? msgAsk(o)
             : (o.status === "accepted") ? msgAccepted(o)
             : (o.status === "delivered") ? msgThanks(o)
             : msgOnWay(o);

  /* the one thing to do next */
  var step = "";
  if(ticket) step = callBtn(o.phone, "Call " + (o.name || "them"), "shopbtn");
  else if(!lines.length) step = '<span class="oedhint">No items yet — add from the menu.</span>';
  else if(o.status === "accepted" && walkIn(o)) step = '<button class="shopbtn" data-adv="' + esc(o.id) + '|delivered">Collected</button>';  /* nobody rides */
  else if(o.status === "accepted") step = '<button class="shopbtn" data-assignpick="' + esc(o.id) + '">Assign a rider</button>';
  else if(next && open) step = '<button class="shopbtn" data-adv="' + esc(o.id) + '|' + next + '">' + esc(doWord(next)) + '</button>';

  return '<div class="oed' + (inPanel ? " inpanel" : "") + '">' +
    '<div class="oedhead">' +
      (inPanel ? '<button class="oedx" data-oclose="1" title="Close">✕</button>'
               : '<button class="oedx" data-go="#/admin" title="Back to orders">‹</button>') +
      '<div class="oedwho"><b>' + esc(o.name || prettyPhone(o.phone)) + '</b>' +
        '<small>' + esc(o.id) + ' · ' + when(o.at) +
          (o.source === "phone" ? ' · by phone' : '') +
          (cs && cs.n > 1 ? ' \u00b7 ' + cs.n + ' orders, ' + rupee(cs.spend) : ' \u00b7 first order') +
        '</small></div>' +
      stPill(o) +
    '</div>' +

    '<div class="oedquick">' +
      callBtn(o.phone, "Call", "qbtn") +
      '<a class="qbtn wa" target="_blank" rel="noopener" href="' + esc(waCustomer(o, waText)) + '">WhatsApp</a>' +
      (o.lat ? '<a class="qbtn gm" target="_blank" rel="noopener" href="' + esc(mapsFromShop(o)) + '">Map</a>' : '') +
      (lines.length && o.status !== "placed"
        ? '<button class="qbtn pr" data-print="' + esc(o.id) + '|kot">KOT</button>' +
          '<button class="qbtn pr" data-print="' + esc(o.id) + '|bill">Bill</button>' : '') +
      (cust ? '<a class="qbtn" href="#/admin/c/' + esc(cust.id) + '">History</a>' : '') +
      (inPanel ? '<a class="qbtn nopanel" href="#/admin/o/' + esc(o.id) + '">Full page</a>' : '') +
    '</div>' +

    '<div class="oedgrid">' +
      '<section class="oedcol">' +
        '<h3 class="mini">Items</h3>' +
        (lines.length
          ? (open ? ticketLines(lines, { open: EDST.id === o.id ? EDST.open : null })
                  : '<div class="lines">' + lines.map(function(l){
                      return '<div class="line"><div class="ln"><b>' + esc(l.name) + '</b>' +
                        (l.label ? '<small>' + esc(l.label) + '</small>' : '') +
                        (l.note ? '<em class="lnote">\u270E ' + esc(l.note) + '</em>' : '') + '</div>' +
                        '<span class="qty"><span>' + l.q + '×</span></span>' +
                        '<div class="lp">' + rupee(l.q * l.price) + '</div></div>';
                    }).join("") + '</div>')
          : '<p class="shopsub">' + (ticket ? "They asked us to call. Ring them and tap the items in." : "Nothing on it.") + '</p>') +
        (open ? '<button class="shopbtn ghost findbtn" id="edFind"><span class="fi">🔍</span> Add from the menu</button>' : '') +
        '<div class="disc">' +
          '<span class="dlbl">Discount</span>' +
          '<button class="dtab' + (d.type==="pct"?" on":"") + '" data-dt="pct">%</button>' +
          '<button class="dtab' + (d.type==="rs"?" on":"") + '" data-dt="rs">₹</button>' +
          '<input class="fld" id="edDisc" inputmode="numeric" placeholder="0" value="' + (d.value || "") + '">' +
          '<span class="dlbl">Charge</span><input class="fld" id="edCharge" inputmode="numeric" placeholder="0" title="Delivery / packing" value="' + (o.charge || "") + '">' +
        '</div>' +
        '<div class="total sub"><span>Subtotal</span><b>' + rupee(m.sub) + '</b></div>' +
        (m.off ? '<div class="total sub off"><span>' + esc(discountLabel(o)) + '</span><b>− ' + rupee(m.off) + '</b></div>' : '') +
        (m.charge ? '<div class="total sub"><span>Delivery / packing</span><b>' + rupee(m.charge) + '</b></div>' : '') +
        '<div class="total"><span>Total</span><b>' + rupee(m.total) + '</b></div>' +
        payBlock(o, "office") +
      '</section>' +

      '<section class="oedcol">' +
        '<h3 class="mini">Customer</h3>' +
        '<input class="fld" id="edName"  placeholder="Name" value="' + esc(o.name) + '">' +
        '<input class="fld" id="edPhone" placeholder="Phone" inputmode="tel" value="' + esc(o.phone) + '">' +
        '<textarea class="fld" id="edAddr" placeholder="Address">' + esc(o.addr || "") + '</textarea>' +
        (o.doorAddr ? '<p class="shopnote left">Door last time: ' + esc(o.doorAddr) + '</p>' : '') +
        '<input class="fld" id="edNote"  placeholder="Note for the kitchen" value="' + esc(o.note||"") + '">' +

        '<h3 class="mini">Wanted for</h3>' +
        '<div class="whenrow">' +
          '<button class="wbtn' + (!o.wantAt ? " on" : "") + '" data-when="now">As soon as possible</button>' +
          '<input class="fld" id="edWhen" type="datetime-local" value="' + esc(o.wantAt ? localStamp(o.wantAt) : "") + '">' +
        '</div>' +

        '<h3 class="mini">Rider</h3>' +
        '<div class="oedrider">' +
          (rider ? '<b>🏍 ' + esc(rider.name) + '</b><small>' + esc(riderState(rider).t) + '</small>'
                 : '<span class="oedhint">Nobody yet</span>') +
          (open && at >= FLOW.indexOf("accepted")
            ? '<button class="linky" data-assignpick="' + esc(o.id) + '">' + (rider ? "Change" : "Assign") + '</button>' : '') +
        '</div>' +
      '</section>' +
    '</div>' +

    noteThread(o, "A note for the rider or the customer…") +

    '<div class="oedbar">' +
      step +
      (open ? '<button class="linky warn" data-cancel="' + esc(o.id) + '">Cancel order</button>' : '') +
      '<span class="oedsaved" id="edSaved"></span>' +
    '</div>' +
  '</div>';
}

function wireOrder(root, id, repaint){
  var o = STORE.order(id); if(!o) return;
  var d = o.discount || { type:"pct", value:0 };
  var flash = function(t){ var s = el("edSaved"); if(s){ s.textContent = t; setTimeout(function(){ if(s.textContent === t) s.textContent = ""; }, 1800); } };

  wireNotes(root, id, repaint);
  wirePaid(root, repaint);
  wireCards(root);                         /* adv, assign, print, decline: one place */

  root.querySelectorAll("[data-oclose]").forEach(function(b){ b.onclick = closePanel; });

  /* the ticket: qty, a comment per line, remove - saved as a whole */
  if(EDST.id !== id){ EDST.id = id; EDST.open = null; }
  var tk = root.querySelector(".lines.ticket");
  if(tk){
    var L = (STORE.order(id).lines || []).map(function(l){ return Object.assign({}, l); });
    wireTicket(root, L, function(fn){ fn(L); STORE.edit(id, { lines: L.map(function(l){ var c = Object.assign({}, l); if(!c.note) delete c.note; return c; }) }); repaint(); }, EDST);
  }
  var disc = function(type){
    STORE.edit(id, { discount: { type: type || d.type, value: +(el("edDisc").value || 0) } }); repaint();
  };
  root.querySelectorAll("[data-dt]").forEach(function(b){ b.onclick = function(){ disc(b.dataset.dt); }; });
  var ed = el("edDisc"); if(ed){ ed.onchange = function(){ disc(); }; }
  var ec = el("edCharge"); if(ec){ ec.onchange = function(){ STORE.edit(id, { charge: +(ec.value || 0) }); repaint(); }; }

  var f = el("edFind");
  if(f) f.onclick = function(){
    openFinder(function(did, lbl, price){
      var lines = (STORE.order(id).lines || []).slice();
      var it = dishById(did), k = did + "|" + lbl;
      var hit = lines.filter(function(l){ return (l.id + "|" + (l.label||"")) === k; })[0];
      if(hit) hit.q += 1;
      else lines.push({ k:k, id:did, name: it ? label(it.name) : did, label:lbl, price:price, q:1 });
      STORE.edit(id, { lines: lines }); repaint();
    }, "Add");
  };

  root.querySelectorAll("[data-when]").forEach(function(b){
    b.onclick = function(){ STORE.edit(id, { wantAt: null }); repaint(); };
  });
  var ew = el("edWhen");
  if(ew) ew.onchange = function(){
    var v = ew.value ? new Date(ew.value).getTime() : null;
    STORE.edit(id, { wantAt: v || null }); repaint();
  };

  /* the customer fields save themselves when you leave them */
  var save = function(){
    var patch = {
      name:  el("edName").value.trim(),
      phone: el("edPhone").value.trim(),
      addr:  el("edAddr").value.trim(),
      note:  el("edNote").value.trim()
    };
    var live = STORE.order(id), changed = false;
    for(var k in patch) if((live[k] || "") !== patch[k]) changed = true;
    if(!changed) return;
    STORE.edit(id, patch);
    STORE.rememberCustomer(STORE.order(id));
    flash("Saved");
  };
  ["edName","edPhone","edAddr","edNote"].forEach(function(k){
    var n = el(k); if(n) n.onchange = save;
  });

  root.querySelectorAll("[data-cancel]").forEach(function(b){
    b.onclick = function(){ declineSheet(id); };
  });
}

/* ---- the panel over the board ---------------------------- */
var OPANEL = null;
function orderPanel(id){
  closePanel();
  var box = document.createElement("div");
  box.className = "sheetwrap opanel"; box.id = "oPanel";
  box.innerHTML = '<div class="panel"><div id="oPanelBody"></div></div>';
  document.body.appendChild(box);
  OPANEL = id;
  box.onclick = function(e){ if(e.target === box) closePanel(); };
  panelPaint();
}
function panelPaint(){
  if(!OPANEL) return;
  var body = el("oPanelBody"), o = STORE.order(OPANEL);
  if(!body || !o){ closePanel(); return; }
  if(isTyping() && body.contains(document.activeElement)){ MISSED = true; return; }
  var top = body.parentNode.scrollTop;
  body.innerHTML = orderBody(o, true);
  wireOrder(body, OPANEL, panelPaint);
  body.parentNode.scrollTop = top;
}
function closePanel(){
  var b = el("oPanel"); if(b) b.remove();
  OPANEL = null;
}
/* on any office console, an order link opens the panel; the page
   behind stays. A link marked nopanel, or one from anywhere else,
   goes to the full page as before. */
document.addEventListener("click", function(e){
  var a = e.target && e.target.closest ? e.target.closest('a[href^="#/admin/o/"]') : null;
  if(!a || a.classList.contains("nopanel")) return;
  if(!/^#\/?admin(\/(who|riders|call|cash|menu|google|c\/[^/]*))?$/.test(location.hash || "")) return;
  e.preventDefault();
  orderPanel(decodeURIComponent(a.getAttribute("href").split("/").pop()));
}, true);
document.addEventListener("keydown", function(e){ if(e.key === "Escape" && OPANEL) closePanel(); });

/* the id of the rider whose row is open for editing, or null */
var REDIT = null;

function viewRiders(main){
  gate(main, function(){ paintRiders(main); });
}
var MENDED = false;
/* v296: what the rider app shows - switchable, for a pooled rider service later */
function riderAppCard(){
  var R = STORE.riderSettings();
  var tg = function(k, t, sub){ var on = R[k] !== false; return '<button class="opt rtog' + (on ? " on" : "") + '" data-rset="' + k + '" aria-pressed="' + on + '"><b>' + (on ? "\u2705 " : "\u2B1C ") + esc(t) + '</b><small>' + esc(sub) + '</small></button>'; };
  return '<div class="rappcard"><h3 class="mini">Rider app</h3>' +
    tg("today", "Today strip", "jobs to go, done today, cash with them") +
    tg("slide", "Slide to mark delivered", "a pocket tap can't mark a delivery") +
    '<label class="rearn">Earnings per delivery (\u20b9, 0 = hidden)<input class="fld" id="rEarn" inputmode="numeric" value="' + esc(String(+R.earn || 0)) + '"></label>' +
  '</div>';
}
function wireRiderAppCard(main, again){
  main.querySelectorAll("[data-rset]").forEach(function(b){ b.onclick = function(){ var k = b.dataset.rset, R = STORE.riderSettings(), p = {}; p[k] = R[k] === false; STORE.saveRiderSettings(p); again(); }; });
  var e = el("rEarn"); if(e) e.onchange = function(){ var v = Math.max(0, Math.round(+e.value || 0)); STORE.saveRiderSettings({ earn:v }); shopToast(v ? "Riders see \u20b9" + v + " a delivery." : "Earnings hidden."); };
}

function paintRiders(main){
  if(!MENDED){ MENDED = true; STORE.mendRiders(); }
  var riders = STORE.riders();
  main.innerHTML = shell("Riders",
    connBanner() +
    (riders.length ? '<div class="lines">' + riders.map(function(r){
        if(REDIT === r.id){
          return '<div class="line redit"><div class="ln">' +
            '<input class="fld" id="e_' + esc(r.id) + '_n" value="' + esc(r.name) + '">' +
            '<input class="fld" id="e_' + esc(r.id) + '_p" value="' + esc(r.phone) + '" inputmode="tel">' +
            '</div>' +
            '<button class="linky" data-save="' + esc(r.id) + '">Save</button>' +
            '<button class="linky" data-rcancel="1">Cancel</button></div>';
        }
        var st = riderState(r), pouch = pouchOf(r);
        return '<div class="line rline s-' + st.k + (st.lost ? " lost" : "") + '">' +
          '<span class="rdot" title="' + esc(st.t) + '"></span>' +
          '<div class="ln"><b>' + esc(r.name) + '</b>' +
            '<small>' + esc(prettyPhone(r.phone)) + ' \u00b7 ' + esc(st.t) + '</small>' +
            (pouch.cash || pouch.due
              ? '<small class="pouch">' + (pouch.cash ? rupee(pouch.cash) + ' cash in pouch (' + pouch.n + ')' : '') +
                (pouch.cash && pouch.due ? ' \u00b7 ' : '') + (pouch.due ? rupee(pouch.due) + ' still to collect' : '') + '</small>'
              : '') +
            (r.uid || r.claimedAt ? '' :
              '<small class="pend">Has not signed in \u2014 code ' +
              esc(r.code || "?") + '</small>') +
          '</div>' +
          /* where they are, if their phone has said recently */
          (st.lat
            ? '<a class="linky" target="_blank" rel="noopener" ' +
              'href="https://www.google.com/maps/search/?api=1&query=' +
              st.lat + ',' + st.lng + '" title="Where they were last seen">Locate</a>'
            : '') +
          /* the office's two levers over a rider's phone */
          '<button class="linky" data-toggle="' + esc(r.id) + '" title="' +
            (r.avail === false ? "Put them back on duty" : "Take them off duty") + '">' +
            (r.avail === false ? "On duty" : "Off duty") + '</button>' +
          (r.uid || r.claimedAt
            ? '<button class="linky warn" data-kick="' + esc(r.id) + '" ' +
              'title="Sign their phone out and issue a new code">Sign out</button>' +
              '<a class="linky" href="' + esc(riderInvite(r)) + '" target="_blank" ' +
              'rel="noopener" title="Send the link again">Resend</a>'
            : '<a class="linky go" href="' + esc(riderInvite(r)) + '" target="_blank" ' +
              'rel="noopener">Send code</a>') +
          '<button class="linky" data-edit="' + esc(r.id) + '">Edit</button>' +
          '<button class="linky warn" data-drop="' + esc(r.id) + '">Remove</button></div>';
      }).join("") + '</div>'
     : '<p class="shopsub">No riders yet.</p>') +
    '<input class="fld" id="rName"  placeholder="Rider name">' +
    '<input class="fld" id="rPhone" placeholder="Phone with country code, e.g. 919844326842" inputmode="tel">' +
    '<button class="shopbtn" id="rAdd">Add rider</button>' +
    dispatchCard() +
    riderAppCard() +
    '<div class="dockroom"></div>' +
    officeDock("riders"));
  wireRiderAppCard(main, function(){ paintRiders(main); });
  wireDispatchCard(main, function(){ paintRiders(main); });

  var addRider = function(){
    var n = el("rName").value.trim(), p = el("rPhone").value.trim();
    if(!n || !p){ shopToast("Name and phone, please."); return; }
    var id = STORE.addRider(n, p);
    if(id){
      el("rName").value = ""; el("rPhone").value = "";
      /* the invite goes the same moment: link plus code, on WhatsApp,
         so nobody has to find the rider later to hand it over */
      var r = STORE.rider(id);
      if(r){ try{ window.open(riderInvite(r), "_blank", "noopener"); }catch(e){} }
      shopToast(n + " added \u2014 WhatsApp is open with their link and code.");
    }
  };
  el("rAdd").onclick = addRider;
  onEnter(el("rName"),  addRider);
  onEnter(el("rPhone"), addRider);
  main.querySelectorAll("[data-edit]").forEach(function(b){
    b.onclick = function(){ REDIT = b.dataset.edit; paintRiders(main); };
  });
  main.querySelectorAll("[data-rcancel]").forEach(function(b){
    b.onclick = function(){ REDIT = null; paintRiders(main); };
  });
  main.querySelectorAll("[data-save]").forEach(function(b){
    b.onclick = function(){
      var id = b.dataset.save;
      var n = el("e_" + id + "_n").value.trim();
      var p = el("e_" + id + "_p").value.trim();
      if(!n || !p){ shopToast("Name and phone, please."); return; }
      var was = STORE.rider(id);
      var moved = was && digits(was.phone) !== digits(p);
      STORE.editRider(id, { name:n, phone:p });
      REDIT = null;
      paintRiders(main);
      shopToast(moved ? "Saved. They sign in with the new number now."
                      : "Rider updated.");
    };
  });
  main.querySelectorAll("[data-toggle]").forEach(function(b){
    b.onclick = function(){
      var r = STORE.rider(b.dataset.toggle);
      if(!r) return;
      var now = STORE.setAvailable(r.id, r.avail === false);
      shopToast(r.name + (now ? " is on duty." : " is off duty."));
    };
  });

  main.querySelectorAll("[data-kick]").forEach(function(b){
    b.onclick = function(){
      var r = STORE.rider(b.dataset.kick);
      if(!r) return;
      if(!window.confirm("Sign " + r.name + "'s phone out?\n\n" +
         "Their app will ask for a code again, and they get a new one. " +
         "Anything they are carrying stays assigned to them.")) return;
      var code = STORE.signOutRider(r.id);
      shopToast(r.name + " signed out. New code " + code + " \u2014 send it when they are back.");
    };
  });

  main.querySelectorAll("[data-drop]").forEach(function(b){
    b.onclick = function(){ REDIT = null; STORE.dropRider(b.dataset.drop); };
  });
}

/* ============================================================
   RIDER
   ------------------------------------------------------------
   The rider signs in once with the phone number the office
   registered, and from then on this phone shows only their own
   jobs. Installed from the browser menu it opens like an app.

   While a job is open the phone posts its position every few
   seconds so the customer's map moves. A browser stops that the
   moment the screen locks — that is the rule on every phone, and
   the honest limit of a web app. Nothing is sent when there is no
   live job, and nothing is kept once the job is delivered.
   ============================================================ */
/* ---- the alarm -------------------------------------------
   A rider is not staring at the screen. When a job lands their
   phone has to make a noise they cannot miss, and keep making it
   until they look.

   A browser will not make a sound until the person has tapped
   something, so the audio is armed on the sign-in tap and kept
   alive from then on. The tone is generated, not a file — one
   less thing to load on a bad connection.

   None of this reaches a phone with the app fully closed. That
   needs a push server, which needs a paid Firebase plan. Until
   then the office's WhatsApp message is what wakes them.
   ---------------------------------------------------------- */
var AC = null, RINGING = false, RINGSTOP = null;

function armSound(){
  try{
    if(!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if(AC.state === "suspended") AC.resume();
  }catch(e){}
}

function beep(at, freq, len){
  if(!AC) return;
  var osc = AC.createOscillator(), gain = AC.createGain();
  osc.type = "square";
  osc.frequency.setValueAtTime(freq, at);
  /* a hard edge carries across a road; a soft tail stops it grating */
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.35, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
  osc.connect(gain); gain.connect(AC.destination);
  osc.start(at); osc.stop(at + len + 0.02);
}

function ring(){
  if(RINGING) return;
  RINGING = true;
  armSound();

  var round = function(){
    if(!RINGING || !AC) return;
    var t = AC.currentTime;
    /* two rising pairs, like a doorbell that means business */
    beep(t,        880, 0.18);
    beep(t + 0.22, 1175, 0.18);
    beep(t + 0.60, 880, 0.18);
    beep(t + 0.82, 1175, 0.30);
    try{ navigator.vibrate && navigator.vibrate([300,120,300,120,500]); }catch(e){}
  };
  round();
  RINGSTOP = setInterval(round, 2600);   /* until they look at it */
}

function hush(){
  RINGING = false;
  if(RINGSTOP){ clearInterval(RINGSTOP); RINGSTOP = null; }
  try{ navigator.vibrate && navigator.vibrate(0); }catch(e){}
}

/* the phone's own notification, for when the app is behind something */
function nudge(o){
  try{
    if(!("Notification" in window) || Notification.permission !== "granted") return;
    var n = new Notification("New delivery \u00b7 " + o.id, {
      body: o.name + "\n" + o.addr + "\n" + rupee(o.total) + " to collect",
      icon: "assets/icon-192.png",
      badge: "assets/icon-192.png",
      tag: "job-" + o.id,
      requireInteraction: true,
      vibrate: [300,120,300,120,500]
    });
    n.onclick = function(){
      window.focus();
      location.hash = "#/drive/" + o.id;
      hush();
      n.close();
    };
  }catch(e){}
}

/* ---- watching for work ---- */
var SEEN = null;
function seenJobs(){
  if(SEEN) return SEEN;
  try{ SEEN = JSON.parse(localStorage.getItem("hayat_seen") || "[]"); }
  catch(e){ SEEN = []; }
  return SEEN;
}
function markSeen(ids){
  SEEN = ids;
  try{ localStorage.setItem("hayat_seen", JSON.stringify(ids.slice(-60))); }catch(e){}
}

function checkForWork(){
  var me = whoAmI();
  if(!me) return;
  var mine = STORE.orders().filter(function(o){
    return o.riderId === me.id && (o.status === "assigned" || o.status === "on_way");
  });
  var ids = mine.map(function(o){ return o.id; });
  var known = seenJobs();
  var fresh = mine.filter(function(o){ return known.indexOf(o.id) < 0; });

  if(fresh.length){
    ring();
    fresh.forEach(nudge);
    showAlert(fresh);
  }
  markSeen(known.concat(ids.filter(function(i){ return known.indexOf(i) < 0; })));
}

/* the banner that will not be ignored */
function showAlert(jobs){
  var o = jobs[0];
  var box = el("jobalert");
  if(!box){
    box = document.createElement("div");
    box.id = "jobalert";
    document.body.appendChild(box);
  }
  box.innerHTML =
    '<div class="jacard">' +
      '<div class="jah">New delivery</div>' +
      '<div class="jaid">' + esc(o.id) + '</div>' +
      '<div class="janame">' + esc(o.name) + '</div>' +
      '<div class="jaaddr">' + esc(o.addr) + '</div>' +
      '<div class="jatot">' + rupee(o.total) + ' to collect</div>' +
      (jobs.length > 1 ? '<div class="jamore">and ' + (jobs.length-1) + ' more</div>' : '') +
      '<button class="shopbtn" id="jaGo">Open it</button>' +
      '<button class="shopbtn ghost" id="jaLater">Later</button>' +
    '</div>';
  box.hidden = false;
  el("jaGo").onclick = function(){
    hush(); box.hidden = true; location.hash = "#/drive/" + o.id;
  };
  el("jaLater").onclick = function(){ hush(); box.hidden = true; };
}

function riderPhone(){
  try{ return localStorage.getItem("hayat_rider") || ""; }catch(e){ return ""; }
}
function setRiderPhone(p){
  try{ p ? localStorage.setItem("hayat_rider", p) : localStorage.removeItem("hayat_rider"); }catch(e){}
  ME.riderPhone = p || null;
  if(ME.role !== "office") ME.role = p ? "rider" : "guest";
}
function digits(p){ return String(p || "").replace(/\D/g, "").slice(-10); }

function whoAmI(){
  var mine = digits(riderPhone());
  if(!mine) return null;
  var r = STORE.riders().filter(function(r){ return digits(r.phone) === mine; })[0] || null;

  /* The office signed this phone out. Let go quietly rather than
     carrying on as somebody the shop no longer recognises. */
  if(r && r.kicked && !r.uid && !r.claimedAt){
    var seen = 0;
    try{ seen = +localStorage.getItem("hayat_kicked") || 0; }catch(e){}
    if(r.kicked > seen){
      try{ localStorage.setItem("hayat_kicked", String(r.kicked)); }catch(e){}
      setRiderPhone("");
      stopPing();
      return null;
    }
  }
  return r;
}

/* ------------------------------------------------------------
   IS THIS PHONE ACTUALLY READY TO WORK

   A web app is only asked for GPS the first time it needs it,
   which without this panel was halfway through a delivery, with
   a customer waiting. That is the worst possible moment. So the
   rider is asked at sign-in instead, told plainly why, and shown
   whether it worked.
   ------------------------------------------------------------ */
var GPSOK = null;          /* null unknown, true granted, false refused */

function gpsState(){
  return new Promise(function(done){
    if(!navigator.geolocation) return done("none");
    if(!navigator.permissions || !navigator.permissions.query) return done("ask");
    navigator.permissions.query({ name:"geolocation" })
      .then(function(r){ done(r.state); })      /* granted | prompt | denied */
      .catch(function(){ done("ask"); });
  });
}

/* Resolves with the position itself, not just a yes. Asking a
   second time to actually get the coordinates is how this stalled
   once: the permission prompt is one thing, the fix is another,
   and the second request can sit there for a long time. */
function askGps(){
  return new Promise(function(done){
    if(!navigator.geolocation) return done(false);
    navigator.geolocation.getCurrentPosition(
      function(pos){ GPSOK = true;  done(pos); },
      function(){ GPSOK = false; done(false); },
      { enableHighAccuracy:true, timeout:15000, maximumAge:0 });
  });
}

/* ------------------------------------------------------------
   WHERE THEY WERE WHEN THEY LAST LOOKED

   Useful to the office: somebody rings, and the book can say
   "their phone was near the bypass an hour ago" instead of
   nothing. But it is their location, so there are three rules,
   and all three are load-bearing.

   1. It NEVER asks. If the browser has not already been given
      permission - for a delivery pin, usually - this does
      nothing at all and shows no prompt. Asking a hungry person
      for their location on the way in is how apps get deleted.
   2. It only runs for somebody we can already name, because a
      location with no phone number attached is surveillance
      with no purpose.
   3. Once an hour at most, and it never touches the delivery
      address.
   ------------------------------------------------------------ */
var SEEN_EVERY = 3600000;        /* an hour */

/* Named pingWhereabouts and not markSeen: the rider code above
   already has a markSeen(ids) that remembers which jobs have been
   rung for. v100 shipped a second markSeen() here, the later one
   won, and every rider check found nothing remembered and rang
   again - on every phone that had ever signed in as a rider,
   including the owner's, in the customer app. */
function pingWhereabouts(){
  if(riderApp() || kiosk()) return;              /* customers only */
  if(!navigator.geolocation || !navigator.permissions) return;

  var me = knownMe();
  var phone = phoneKey(me && me.phone);
  if(!phone) return;                             /* rule 2 */

  var last = 0;
  try{ last = +localStorage.getItem("hayat_seen_at") || 0; }catch(e){}
  if(Date.now() - last < SEEN_EVERY) return;     /* rule 3 */

  navigator.permissions.query({ name: "geolocation" }).then(function(st){
    /* rule 1: granted, not prompt, not denied */
    if(st.state !== "granted") return;
    navigator.geolocation.getCurrentPosition(function(pos){
      try{ localStorage.setItem("hayat_seen_at", String(Date.now())); }catch(e){}
      STORE.pingSeen(phone, pos.coords.latitude, pos.coords.longitude);
    }, function(){}, { enableHighAccuracy:false, timeout:8000, maximumAge:300000 });
  }).catch(function(){});
}

/* ------------------------------------------------------------
   TROUBLE, AND ONLY TROUBLE

   This screen used to carry a panel explaining that the app was
   running in a browser, that location was needed, that alerts
   were needed - a wall of machinery on the front page of a
   working app. A rider cannot act on most of it and should not
   have to read any of it.

   So: nothing at all when things work. One line, and a button
   that fixes it, when something is genuinely broken. Permission
   is asked once at sign-in, where a tap is already happening.
   ------------------------------------------------------------ */
function troubleStrip(){
  if(GPSOK === false && PINGJOB == null)
    return '<div class="trouble" id="troubleBox">' +
      '<div class="tt"><b>Location is off</b>' +
      '<small>The shop cannot see you, and the customer cannot follow you.</small></div>' +
      '<button class="shopbtn small" id="tbFix">Turn on</button>' +
    '</div>';
  return '<div id="troubleBox"></div>';
}

function paintTrouble(main, again){
  var box = el("troubleBox");
  if(!box) return;

  gpsState().then(function(st){
    /* Granted is granted: one timed-out fix does not mean the
       phone's location is off, and saying so while the position
       is visibly streaming made the rider distrust the whole line. */
    var bad = (st === "denied") || (st === "none") ||
              (st !== "granted" && GPSOK === false);
    if(!bad){ box.innerHTML = ""; return; }

    box.className = "trouble";
    box.innerHTML =
      '<div class="tt"><b>Location is off</b>' +
      '<small>' + (st === "none"
        ? "This phone cannot share a position."
        : "The shop cannot see you, and the customer cannot follow you.") +
      '</small></div>' +
      (st === "none" ? "" : '<button class="shopbtn small" id="tbFix">Turn on</button>');

    var fix = el("tbFix");
    if(fix) fix.onclick = function(){
      fix.disabled = true;
      fix.textContent = "Waiting\u2026";
      askGps().then(function(ok){
        if(!ok) shopToast("Still blocked. Allow location for this site in your browser settings.");
        if(again) again();
      });
    };
  });
}

/* ---- the sign-in and the job list ---- */
function viewDriveHome(main){
  var me = whoAmI();

  if(!me){
    /* The link the office sent carries the number; the code came
       with it in the same WhatsApp message. Number plus code, once.
       After that the phone is remembered and this screen is never
       seen again. */
    var joinId = "";
    try{ joinId = sessionStorage.getItem("hayat_join") || ""; }catch(e){}
    var known = joinId || riderPhone();
    main.innerHTML = shell("Rider",
      '<p class="revsub">Type your number and the code the restaurant sent you on WhatsApp.</p>' +
      '<input class="fld" id="rvPhone" placeholder="Your phone number" inputmode="tel" ' +
        'autocomplete="tel" value="' + esc(known) + '">' +
      '<input class="fld big" id="rvCode" placeholder="6-digit code" inputmode="numeric" ' +
        'autocomplete="one-time-code" maxlength="6">' +
      '<button class="shopbtn" id="rvGo">Sign in</button>' +
      '<p class="shopnote" id="rvWhy"></p>' +
      backToMenu());
    var signIn = function(){
      var ph = el("rvPhone").value.trim(), code = el("rvCode").value.trim();
      var why = el("rvWhy");
      if(!phoneKey(ph)){ why.textContent = "Your phone number, please."; el("rvPhone").focus(); return; }
      if(code.length < 4){ why.textContent = "The code from the WhatsApp message."; el("rvCode").focus(); return; }
      /* This tap is the only gesture the browser will let us spend.
         Sound, alerts and location all have to be asked for here,
         while a finger is still on the screen - not later, in the
         middle of a delivery. */
      armSound();
      try{ if("Notification" in window && Notification.permission === "default")
             Notification.requestPermission(); }catch(e){}
      var b = el("rvGo"); b.disabled = true; b.textContent = "Checking\u2026";
      var ok = function(){
        setRiderPhone(phoneKey(ph));
        askGps().then(function(){ viewDriveHome(main); });
        viewDriveHome(main);
      };
      var no = function(msg){
        b.disabled = false; b.textContent = "Sign in";
        why.textContent = msg || "That code does not match this number. Check the WhatsApp message, or ask the office.";
        el("rvCode").focus();
      };
      var r = STORE.rider(phoneKey(ph));
      if(!r || r.off){ no("That number is not on the rider list. Ask the office to add you."); return; }
      if(STORE.live() && ME.uid){
        /* the rules do the comparing; a wrong code is refused */
        STORE.claimRider(ph, code).then(ok).catch(function(e){
          var c = (e && e.code) || "";
          no(c === "permission-denied" ? "" : "Could not sign in - check your connection and try again.");
        });
      } else {
        /* no identity to claim with (anonymous sign-in off, or
           offline): compare here. Until the rules are published
           this is what runs. */
        if(String(r.code) === code) ok(); else no();
      }
    };
    el("rvGo").onclick = signIn;
    onEnter(el("rvPhone"), function(){ el("rvCode").focus(); });
    onEnter(el("rvCode"), signIn);
    (known ? el("rvCode") : el("rvPhone")).focus();
    return;
  }

  var mine = STORE.orders().filter(function(o){
    return o.riderId === me.id && o.status !== "delivered" && o.status !== "cancelled";
  }).sort(function(a,b){ return (a.tripSeq || 99) - (b.tripSeq || 99) || (a.at || 0) - (b.at || 0); });   /* v400: a grouped trip reads in drop order */
  var tripN = mine.filter(function(o){ return o.trip && o.tripN > 1; }).length;
  /* today = this business day (05:00 cut), from the delivered step in each order's log */
  var d0 = dayStartOf(Date.now());
  var doneToday = STORE.orders().filter(function(o){
    if(o.riderId !== me.id || o.status !== "delivered") return false;
    var dl = (o.log || []).filter(function(l){ return l.s === "delivered"; })[0];
    return (dl ? dl.at : o.at) >= d0;
  });
  var done = doneToday.length, RS = STORE.riderSettings(), pouch = pouchOf(me);

  var on = me.avail !== false;

  main.innerHTML = shell("Your deliveries",
    installBar() +
    (canOfferInstall() ? "" : riderApkCard()) +
    '<div class="rhello"><span class="rav">' + esc(String(me.name || "R").charAt(0).toUpperCase()) + '</span>' +
      '<div><b>Hi, ' + esc(me.name) + '</b><small>' + esc(new Date().toLocaleDateString("en-IN", { weekday:"long", day:"numeric", month:"short" })) + '</small></div>' +
      '<button class="linky" id="rvOut">Not ' + esc(me.name) + '?</button></div>' +
    (RS.today !== false
      ? '<div class="rtoday"><div><b>' + mine.length + '</b><small>to go</small></div><div><b>' + done + '</b><small>done today</small></div>' +
          '<div><b>' + rupee(pouch.cash || 0) + '</b><small>cash with you</small></div>' +
          (+RS.earn > 0 ? '<div class="earn"><b>' + rupee(done * RS.earn) + '</b><small>earned today</small></div>' : '') + '</div>'
      : '<div class="adminbar"><span class="pill">' + mine.length + ' to go</span><span class="pill quiet">' + done + ' done</span></div>') +

    /* One switch, and the shop knows. A rider who has finished
       for the day should not have to answer the phone to say so. */
    '<button class="avail ' + (on ? "on" : "off") + '" id="rvAvail" ' +
      'aria-pressed="' + (on ? "true" : "false") + '">' +
      '<span class="adot"></span>' +
      '<span class="at"><b>' + (on ? "Available" : "Off duty") + '</b>' +
      '<small>' + (on ? "The shop can send you deliveries."
                      : "The shop will not assign you anything.") + '</small></span>' +
      '<span class="asw"></span>' +
    '</button>' +

    troubleStrip() +
    (tripN > 1 ? '<div class="tripbar"><b>🛵 One trip · ' + tripN + ' drops</b><small>Take all the parcels together. Deliver in this order.</small></div>' : '') +
    (mine.length ? mine.map(function(o){
        return '<a class="jobcard" href="#/drive/' + esc(o.id) + '">' +
          '<div class="brow"><b>' + esc(o.id) + '</b>' + (o.trip && o.tripN > 1 ? '<span class="stoptag">Stop ' + o.tripSeq + ' of ' + o.tripN + '</span>' : '') +
            '<span class="status s-' + o.status + '">' + esc(STEP[o.status].t) + '</span>' +
            '<span class="btime">' + when(o.at) + '</span></div>' +
          '<div class="bname">' + esc(o.name) + '</div>' +
          '<div class="baddr">' + esc(o.addr) + '</div>' +
          (distLabel(o) ? '<div class="bdist">' + esc(distLabel(o)) + ' from the shop</div>' : '') +
          '<div class="brow"><span class="btot">' + rupee(o.total) + '</span>' +
            '<span class="rname">' + (o.paid ? "paid \u2713" : "collect on delivery") + '</span><span class="bgo">Open \u203a</span></div></a>';
      }).join("")
      : '<p class="shopsub">Nothing assigned to you right now.</p>') +
    backToMenu());

  el("rvOut").onclick = function(){ setRiderPhone(""); viewDriveHome(main); };

  wireInstall(function(){ viewDriveHome(main); });

  el("rvAvail").onclick = function(){
    var now = STORE.setAvailable(me.id, me.avail === false);
    shopToast(now ? "You are available." : "Marked off duty.");
    viewDriveHome(main);
  };

  paintTrouble(main, function(){ viewDriveHome(main); });

  armSound();
  checkForWork();
}

/* ---- one job ---- */
function viewDrive(main, id){
  if(!id) return viewDriveHome(main);

  var o = STORE.order(id);
  if(!o){
    main.innerHTML = shell("Not found",
      '<p class="shopsub">No order with that number.</p>' +
      '<button class="shopbtn ghost" data-go="#/drive">Your deliveries</button>');
    return;
  }
  /* only the rider it is assigned to gets the buttons and the tracking */
  var me = whoAmI();
  if(!me && riderPhone()){   /* signed in, riders not read yet: wait for the repaint */
    main.innerHTML = shell("Delivery " + esc(o.id), '<p class="shopsub">Loading\u2026</p>' +
      '<button class="shopbtn ghost" data-go="#/drive">Your deliveries</button>');
    return;
  }
  if(!me) return viewDriveHome(main);
  if(o.riderId !== me.id){
    stopPing();
    main.innerHTML = shell("Delivery " + esc(o.id),
      '<p class="shopsub">This delivery was moved to another rider.</p>' +
      '<button class="shopbtn ghost" data-go="#/drive">Your deliveries</button>');
    return;
  }
  var at = FLOW.indexOf(o.status), next = FLOW[at+1];

  main.innerHTML = shell("Delivery " + esc(o.id),
    '<div class="dvcard"><div class="who big">' + esc(o.name) + '</div>' +
    '<div class="addr">' + esc(o.addr) +
      (distLabel(o) ? ' <b class="dist">\u00b7 ' + esc(distLabel(o)) + '</b>' : '') + '</div>' +
    (o.note ? '<div class="addr note">' + esc(o.note) + '</div>' : '') +
    '<div class="rowbtns">' +
      '<a class="shopbtn small" target="_blank" rel="noopener" href="' + esc(mapsPin(o)) +
        '">Navigate</a>' +
      '<a class="shopbtn small ghost" target="_blank" rel="noopener" href="' +
        esc(waCustomer(o, msgRiderHere(o))) + '">WhatsApp</a>' +
      callBtn(o.phone, "Call", "shopbtn small ghost") +
      appCallBtn(o.id, "customer", me.name, o.name, "shopbtn small ghost") +
    '</div>' +
    '<div class="items">' + (o.lines||[]).map(function(l){
      return l.q + "\u00d7 " + esc(l.name) + (l.label ? " <i>" + esc(l.label) + "</i>" : "");
    }).join(" \u00b7 ") + '</div>' +
    '<div class="total"><span>Collect</span><b>' + rupee(o.total) + '</b></div></div>' +
    '<div class="status big s-' + o.status + '">' + esc(STEP[o.status].t) + '</div>' +
    (o.trip && o.tripN > 1 ? '<p class="shopnote tripline">Stop ' + o.tripSeq + ' of ' + o.tripN + ' on this trip' +
      (stopsBefore(o) ? ' · ' + stopsBefore(o) + ' drop' + (stopsBefore(o) > 1 ? 's' : '') + ' before this one' : ' · this one is next') + '</p>' : '') +
    payBlock(o, "rider") +
    (next && next === "delivered" && STORE.riderSettings().slide !== false
      ? '<div class="slide" id="dvSlide" role="slider" aria-label="Slide to mark delivered" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">' +
          '<span class="slt">Slide to mark delivered</span><span class="slk">\u203a</span></div>' +
        '<button class="linky slidealt" id="dvGo">or tap here to mark delivered</button>'
      : next ? '<button class="shopbtn" id="dvGo">' + esc(doWord(next)) + '</button>'
          : '<p class="shopnote">Done. Thank you.</p>' + (o.status === "delivered" && o.phone ? '<a class="shopbtn revask" target="_blank" rel="noopener" href="' + esc(waCustomer(o, reviewAskText(o))) + '">📲 Ask for a Google review</a>' : '') +
            (function(){ var nx = riderLive(me.id).sort(function(a,b){ return (a.tripSeq || 99) - (b.tripSeq || 99); })[0];
              return nx ? '<button class="shopbtn" id="dvNext" data-go="#/drive/' + esc(nx.id) + '">Next stop: ' + esc(nx.name || nx.id) + ' ›</button>' : ''; })()) +
    /* Read from the order, not set by hand, so a repaint cannot
       quietly undo it - that is how the last one went wrong. */
    '<div class="gpsrow"><span class="gpsdot' + (o.rAt ? " on" : "") + '" id="gpsDot"></span>' +
      '<span id="gpsTxt">' + esc(gpsLine(o)) + '</span></div>' +
    troubleStrip() +
    noteThread(o, "Held up? Cannot find the door? Say so here\u2026") +
    '<button class="shopbtn ghost" data-go="#/drive">Your other deliveries</button>');

  wireNotes(main, id, function(){ viewDrive(main, id); });
  wirePaid(main, function(){ viewDrive(main, id); });
  paintTrouble(main, function(){ viewDrive(main, id); });

  wireSlide(el("dvSlide"), function(){ var g = el("dvGo"); if(g) g.click(); });
  if(next) el("dvGo").onclick = function(){
    /* This tap is a gesture, and a gesture is the only moment a
       browser will show a location prompt. Starting to track on
       a repaint asks silently, gets refused silently, and the
       shop then watches a rider who never appears to move -
       which is exactly what happened. So ask here, out loud. */
    var moving = (next === "assigned" || next === "on_way");

    /* Move the order first. Waiting on a GPS fix before changing
       the status makes the button look dead for up to fifteen
       seconds, which is how a rider decides the app is broken.
       The permission ask still rides on this same tap. */
    STORE.setStatus(id, next);
    /* v400: one trip leaves the shop together - picking up one parcel picks up the rest */
    if(next === "on_way" && o.trip) riderLive(me.id).forEach(function(x){ if(x.id !== id && x.trip === o.trip && x.status === "assigned") STORE.setStatus(x.id, "on_way"); });

    if(moving && !native()){
      askGps().then(function(ok){
        if(!ok){
          shopToast("Location is off - turn it on so the shop can see you.");
          paintTrouble(main, function(){ viewDrive(main, id); });
        }
      });
    }
    /* the money is the last thing on their mind and the first
       thing the shop will ask about, so say it once, here */
    if(next === "delivered" && !STORE.order(id).paid)
      shopToast("Delivered. Now mark how it was paid.");
  };

  hush();                       /* they are looking at it now */
  if(o.status === "assigned" || o.status === "on_way") startPing(id);
  else stopPing();
}

/* v296 slide-to-confirm: drag the knob past 85% (or Enter / → on the keyboard) - a pocket tap can't mark a delivery */
function wireSlide(box, done){
  if(!box) return; var k = box.querySelector(".slk"), x0 = 0, dx = 0, dragging = false, max = 1;
  var set = function(v){ dx = Math.max(0, Math.min(max, v)); k.style.transform = "translateX(" + dx + "px)"; box.style.setProperty("--p", (dx / max) || 0); box.setAttribute("aria-valuenow", Math.round(100 * dx / max) || 0); };
  var fire = function(){ box.classList.add("ok"); set(max); if(navigator.vibrate) try{ navigator.vibrate(40); }catch(e){} setTimeout(done, 120); };
  box.addEventListener("pointerdown", function(e){ max = box.clientWidth - k.offsetWidth - 8; dragging = true; x0 = e.clientX - dx; try{ box.setPointerCapture(e.pointerId); }catch(x){} box.classList.add("drag"); });
  box.addEventListener("pointermove", function(e){ if(dragging) set(e.clientX - x0); });
  var up = function(){ if(!dragging) return; dragging = false; box.classList.remove("drag"); if(dx >= max * 0.85) fire(); else set(0); };
  box.addEventListener("pointerup", up); box.addEventListener("pointercancel", up);
  box.addEventListener("keydown", function(e){ if(e.key === "Enter" || e.key === "ArrowRight"){ e.preventDefault(); max = box.clientWidth - k.offsetWidth - 8; fire(); } });
}

function gpsLine(o){
  var next = FLOW[FLOW.indexOf(o.status) + 1];
  if(!next) return "Not sharing";
  if(!o.rAt) return native() ? "Starting\u2026" : "Sharing while this screen is on";
  var f = staleness(o.rAt);
  if(native()) return "Position shared " + f.txt + " \u00b7 keeps going with the screen off";
  return f.state === "live"
    ? "Position shared just now \u00b7 keep this screen on"
    : "Last sent " + f.txt + " \u2014 the screen slept, tap to resume";
}

/* ---- the position, while the job is open ----
   Sampled every five seconds; WRITTEN only when it matters. A phone
   parked at a red light was sending the same point twelve times a
   minute to Firestore, and every write repainted three screens.
   That is the heat Majid felt in his pocket. */
var LASTW = { lat:null, lng:null, at:0 };
function worthWriting(lat, lng){
  var now = Date.now();
  if(!LASTW.at) return true;
  if(now - LASTW.at >= 30000) return true;                 /* a heartbeat, half a minute */
  var d = kmBetween(LASTW.lat, LASTW.lng, lat, lng) * 1000;
  return d >= 20;                                          /* or twenty metres */
}
function kmBetween(a1, b1, a2, b2){
  var R = 6371, rad = Math.PI/180;
  var dLat = (a2 - a1) * rad, dLng = (b2 - b1) * rad;
  var a = Math.sin(dLat/2)*Math.sin(dLat/2) +
          Math.cos(a1*rad)*Math.cos(a2*rad)*Math.sin(dLng/2)*Math.sin(dLng/2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
function sendPing(id, lat, lng){
  var me = whoAmI(), job = STORE.order(id);
  if(!me || !job || job.riderId !== me.id){ stopPing(); return; }   /* moved to another rider: stop writing their position */
  if(!worthWriting(lat, lng)) return;
  LASTW = { lat:lat, lng:lng, at:Date.now() };
  STORE.ping(id, lat, lng);
}

var PINGID = null, PINGJOB = null, WAKE = null;

/* Android and iOS both stop a browser's GPS when the screen sleeps.
   Holding a wake lock while a delivery is live is the only thing a web
   app can do about it. A real always-on tracker needs the native app
   and a foreground service. */
function holdScreen(){
  try{
    if(navigator.wakeLock && !WAKE){
      navigator.wakeLock.request("screen").then(function(w){
        WAKE = w;
        w.addEventListener("release", function(){ WAKE = null; });
      }).catch(function(){});
    }
  }catch(e){}
}
function releaseScreen(){
  try{ if(WAKE){ WAKE.release(); WAKE = null; } }catch(e){}
}

function stopPing(){
  if(PINGID != null){ try{ navigator.geolocation.clearWatch(PINGID); }catch(e){} }
  PINGID = null; PINGJOB = null;

  /* the notification must go the moment the delivery does - a
     tracker that outlives the job is the thing riders rightly
     resent about every app like this */
  if(NATIVEJOB){ clearInterval(NATIVEJOB); NATIVEJOB = null; }
  var N = native();
  if(N){ try{ N.stop(); }catch(e){} }

  releaseScreen();
}
/* The native tracker, if this is the rider app rather than a
   browser tab. It is the only thing that keeps a position
   flowing once the screen sleeps. */
function native(){
  try{ return (window.HayatTrack && typeof window.HayatTrack.start === "function")
         ? window.HayatTrack : null; }catch(e){ return null; }
}

var NATIVEJOB = null;

function startPing(id){
  if(PINGJOB === id) return;
  stopPing();
  LASTW = { lat:null, lng:null, at:0 };

  /* ---- the app: hand the job to the foreground service ---- */
  var N = native();
  if(N){
    PINGJOB = id;
    try{ N.start(id); }catch(e){}
    var seen = 0;
    NATIVEJOB = setInterval(function(){
      var raw = "";
      try{ raw = N.fix() || ""; }catch(e){}
      if(!raw){
        var t = el("gpsTxt");
        if(t && !STORE.order(id).rAt) t.textContent = "Waiting for a fix\u2026";
        return;
      }
      var p = raw.split(",");
      var at = +p[2];
      if(at === seen) return;          /* nothing new since last look */
      seen = at;
      sendPing(id, +p[0], +p[1]);
    }, 5000);
    return;
  }

  /* ---- a browser: the best a web page is allowed to do ---- */
  if(!navigator.geolocation) return;
  PINGJOB = id;
  holdScreen();
  var last = 0;
  PINGID = navigator.geolocation.watchPosition(function(pos){
    var now = Date.now();
    GPSOK = true;                          /* a fix is the proof */
    var tb = el("troubleBox"); if(tb && tb.innerHTML){ tb.innerHTML = ""; tb.className = ""; }
    if(now - last < 5000) return;         /* five seconds, as agreed */
    last = now;
    sendPing(id, pos.coords.latitude, pos.coords.longitude);
  }, function(){
    var t = el("gpsTxt");
    if(t) t.textContent = "Location is off \u2014 the customer cannot see you move";
  }, { enableHighAccuracy:true, maximumAge:5000, timeout:20000 });
}

/* ============================================================
   chrome
   ============================================================ */
function shell(title, body, wide){
  /* The crumb bar belongs to the customer's app, where there is
     a menu behind you. In the rider's app there is nothing
     behind you, so it is a button that lies. */
  if(riderApp())
    return '<div class="shopwrap' + (wide ? " wide" : "") + '">' +
      '<h2 class="shoph">' + esc(title) + '</h2>' + body + '</div>';

  /* office pages go back to the board, not to the customer's menu */
  var office = /^#\/?admin/.test(location.hash || "");
  return '<div class="backbar">' +
      '<button class="back" data-go="' + (office ? "#/admin" : "#/") + '"><span class="a">‹</span>' + (office ? "Orders" : "Menu") + '</button>' +
      '<span class="crumbtxt">' + esc(title) + '</span></div>' +
    '<div class="shopwrap' + (wide ? " wide" : "") + '">' +
      '<h2 class="shoph">' + esc(title) + '</h2>' + body + '</div>';
}

/* The office runs on a desktop all day. It gets the whole window:
   no category rail, no menu chrome, just the work. */
/* Two different office screens, two different layouts.

   deskwork  any office screen: no menu chrome, wide
   deskboard the board, list and map only: a fixed frame that
             owns the window and scrolls inside itself

   Editing an order is an ordinary page and must scroll like one,
   or the message thread at the foot of it cannot be reached. */
function deskMode(on, board){
  try{
    document.body.classList.toggle("deskwork", !!on);
    document.body.classList.toggle("deskboard", !!on && !!board);
    /* the same flag on <html>, so the no-scroll rule does not
       depend on :has() being understood */
    document.documentElement.classList.toggle("deskboard", !!on && !!board);
  }catch(e){}
}

/* The rider is not browsing a restaurant. They are working, on a
   phone, one-handed, often in the sun. Everything that belongs to
   the customer's menu - the category rail, the search, the footer,
   the cart button - is noise on their screen, so it goes away. */
function rideMode(on){
  try{ document.body.classList.toggle("ridework", !!on); }catch(e){}
}
/* Enter should submit. Every single-field form in this app is
   someone standing up, one-handed, wanting to be done - making
   them reach for a button is a small rudeness repeated all day. */
function onEnter(node, run){
  if(!node) return;
  node.addEventListener("keydown", function(e){
    if(e.key !== "Enter") return;
    if(e.shiftKey && node.tagName === "TEXTAREA") return;
    e.preventDefault();
    /* Let go of the field before acting. Submitting leaves the
       caret sitting in the input, and the repaint guard quite
       rightly refuses to redraw a page somebody is typing into -
       so without this the list never refreshes and the keyboard
       stays up over the result. */
    try{ node.blur(); }catch(err){}
    run();
  });
}

/* 📞 in-app call (call.js): free WebRTC voice, rings while the other side has the site open */
function appCallBtn(orderId, to, myName, peerName, cls){
  if(!window.HayatCall || !window.RTCPeerConnection) return "";
  return '<button class="' + cls + ' wcall" data-wcall="' + esc(orderId) + '" data-wto="' + esc(to) + '" data-wname="' + esc(myName || "") +
    '" data-wpeer="' + esc(peerName || "") + '" title="Free voice call inside the app">\uD83D\uDCDE In app</button>';
}
/* which orders should ring on this phone: a rider's active jobs, a customer's own orders once a rider has them */
function callSync(){
  if(!window.HayatCall) return;
  var live = { assigned:1, on_way:1 }, list = [];
  try{
    /* the page decides the role: the rider app / #/drive pages ring the rider, the menu's order pages ring the customer */
    var asRider = riderApp() || /^#\/drive/.test(location.hash), me = asRider && riderPhone() ? whoAmI() : null;
    if(me){ STORE.orders().forEach(function(o){ if(o.riderId === me.id && live[o.status]) list.push({ id:o.id, role:"rider" }); }); }
    else if(!asRider){ var mine = localOrderIds(); STORE.orders().forEach(function(o){ if(mine.indexOf(o.id) >= 0 && o.riderId && live[o.status]) list.push({ id:o.id, role:"customer" }); }); }
  }catch(e){}
  window.HayatCall.sync(list);
}
window.shopToast = function(m){ shopToast(m); };
function shopToast(m){
  try{ if(window.toast) return window.toast(m); }catch(e){}
  alert(m);
}

/* ---------- add to order, on a dish page ------------------- *
   ADD until they tap it, then a stepper in the same footprint.
   Nobody should have to open the cart to order a second one.    */
function qtyOf(id, lbl){
  var hit = CART.filter(function(l){ return l.k === id + "|" + lbl; })[0];
  return hit ? hit.q : 0;
}

function addControl(id, lbl, price){
  var q = qtyOf(id, lbl);
  if(!q) return '<button class="add" data-add="' + esc(id) + '|' + esc(lbl) + '|' + price + '">Add</button>';
  return '<span class="step">' +
    '<button data-q="' + esc(id + "|" + lbl) + '|-1" aria-label="one less">&minus;</button>' +
    '<b>' + q + '</b>' +
    '<button data-q="' + esc(id + "|" + lbl) + '|1" aria-label="one more">+</button></span>';
}

function dishButtons(it){
  var cs = choices(it);
  if(!cs.length) return "";
  return '<h3 class="mini addhead">' + (cs.length === 1 ? "Order it" : "Choose a size") + '</h3>' +
    '<div class="addwrap">' + cs.map(function(c){
      return '<div class="arow" data-row="' + esc(it.id) + '|' + esc(c.label) + '">' +
        '<span class="an">' + (c.label ? esc(c.label) : esc(it.name)) + '</span>' +
        '<span class="ap">' + rupee(c.price) + '</span>' +
        addControl(it.id, c.label, c.price) + '</div>';
    }).join("") + '</div>';
}

/* redraw the rows in place, so the stepper appears where ADD was */
function repaintRows(){
  var rows = document.querySelectorAll("[data-row]");
  if(!rows.length) return;
  rows.forEach(function(row){
    var parts = row.dataset.row.split("|");
    var id = parts[0], lbl = parts.slice(1).join("|"), price = 0;
    try{
      (window.MENU||[]).forEach(function(c){ c.items.forEach(function(x){
        if(x.id === id) choices(x).forEach(function(ch){ if(ch.label === lbl) price = ch.price; });
      }); });
    }catch(e){}
    var ctrl = row.querySelector(".add, .step");
    if(ctrl) ctrl.outerHTML = addControl(id, lbl, price);
  });
  /* the count on a Choose button, for dishes with sizes */
  document.querySelectorAll(".mrow[data-dish]").forEach(function(r){
    var id = r.dataset.dish, pick = r.querySelector(".mpick");
    if(!pick) return;
    var n = CART.filter(function(l){ return l.id === id; }).reduce(function(a,l){ return a + l.q; }, 0);
    var badge = pick.querySelector(".mqty");
    if(n && !badge){ badge = document.createElement("b"); badge.className = "mqty"; pick.insertBefore(badge, pick.firstChild); }
    if(badge){ if(n) badge.textContent = n; else badge.remove(); }
  });
}

/* ------------------------------------------------------------
   INSTALLING, IN ONE TAP

   No browser lets a page install itself. Chrome will not even
   let us open its own prompt without a tap to answer for, and
   iOS has no prompt at all - Apple only offers Share -> Add to
   Home Screen, by hand, forever.

   So one tap is the floor, and this is how we get there: catch
   Chrome's offer the moment it arrives, keep it, and put our
   own button in front of the person. Their tap opens the real
   prompt. No digging through a three-dot menu.

   On iPhone there is nothing to catch, so we show the two
   steps instead - and only on the rider's app, where an icon
   is the point. Nagging a customer who wants dinner is how you
   stop them ordering dinner.
   ------------------------------------------------------------ */
var OFFER = null;                 /* Chrome's deferred prompt */
/* a prompt can be shown once: after userChoice, whatever the answer, forget it here AND in the head's copy */
function spendOffer(){ OFFER = null; window.__hayatOffer = null; }
var INSTALLWATCH = [];

function onOffer(f){ INSTALLWATCH.push(f); }
function offerFire(){ INSTALLWATCH.slice().forEach(function(f){ try{ f(); }catch(e){} }); }

function installed(){
  try{
    return window.matchMedia("(display-mode: standalone)").matches ||
           window.navigator.standalone === true;
  }catch(e){ return false; }
}
function isApple(){
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
         (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
/* "Not now" used to mean "never again", which is how the owner
   himself ended up unable to find the install offer. Now it means
   a week. And the footer keeps a small permanent link, so nobody
   has to wait for a bar to come back. */
var INSTALL_SNOOZE = 7 * 86400000;
function installDismissed(){
  try{
    var v = localStorage.getItem("hayat_noinstall");
    if(!v) return false;
    if(v === "1") return false;                /* the old forever flag: forgiven */
    return (Date.now() - (+v || 0)) < INSTALL_SNOOZE;
  }catch(e){ return false; }
}
function dismissInstall(){
  try{ localStorage.setItem("hayat_noinstall", String(Date.now())); }catch(e){}
  offerFire();
}
/* the always-there way in, for the footer */
function installLink(){
  if(installed()) return "";
  if(!theOffer() && !isApple()) return "";
  return '<button class="landlink" id="getAppLink">Install the app</button>';
}
function wireInstallLink(repaint){
  var l = el("getAppLink");
  if(!l) return;
  l.onclick = function(){
    try{ localStorage.removeItem("hayat_noinstall"); }catch(e){}
    if(theOffer()){
      OFFER.prompt();
      OFFER.userChoice.then(function(){
        spendOffer();
        if(repaint) repaint();
      });
    } else installSheet(true);                 /* Apple: the sheet with the two steps */
  };
}

/* The page caught this in its head, before we existed - Chrome
   fires it early and it is gone if nobody is listening. Take
   whatever is waiting, and keep listening for a later one. */
function takeOffer(){
  if(window.__hayatOffer && OFFER !== window.__hayatOffer){
    OFFER = window.__hayatOffer;
    offerFire();
  }
}
takeOffer();
window.addEventListener("hayat-offer", takeOffer);
window.addEventListener("beforeinstallprompt", function(e){
  e.preventDefault();             /* keep it; we will open it ourselves */
  OFFER = e;
  offerFire();
});

window.addEventListener("appinstalled", function(){
  spendOffer();
  try{ localStorage.removeItem("hayat_noinstall"); }catch(e){}
  offerFire();
  shopToast("Installed. Open it from your home screen.");
});

/* Read the head's catch every time rather than trusting an
   event to arrive after we started listening. shop.js and that
   snippet race on a big page, and a race decided the offer
   never appeared. */
function theOffer(){
  if(!OFFER && window.__hayatOffer) OFFER = window.__hayatOffer;
  return OFFER;
}

/* true when there is something worth showing a person */
function canOfferInstall(){
  if(installed() || installDismissed()) return false;
  /* Android hands us a prompt to open. Apple never will - Safari
     has no install prompt and never has - so there the offer is
     the two steps, written out, for the customer as well as the
     rider. Nobody gets left without a way to keep this. */
  return !!theOffer() || isApple();
}

/* ------------------------------------------------------------
   INSTALL, AS A SHEET

   Not a bar wedged into the page. One sheet, from the bottom,
   after the moment they have something worth keeping - an order
   on its way - and only once a day. Two buttons: Install, Not
   now. On an iPhone the same sheet shows the two Safari steps.
   ------------------------------------------------------------ */
function installSheet(asked){
  if(riderApp()) return;
  if(!asked){
    if(!canOfferInstall()) return;
    try{ if(sessionStorage.getItem("hayat_sheet_shown") === "1") return; }catch(e){}
  }
  var stale = el("instSheet"); if(stale){ if(!asked) return; stale.remove(); }
  var apple = !theOffer() && isApple();
  var safari = /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
  var box = document.createElement("div");
  box.className = "sheetwrap"; box.id = "instSheet";
  box.innerHTML =
    '<div class="sheet install">' +
      '<img class="sheeticon" src="assets/icon-192.png" alt="">' +
      '<b class="sheett">Keep Hayat on your phone</b>' +
      (apple
        ? /* iPhones have no install button a page can press. Only
             Safari's own Share button does it, so say where that is
             and what it looks like, and make this a note, not a
             button that seems to do nothing. */
          '<div class="iossteps">' +
            '<div><span class="ioss">1</span>Tap the <span class="iosshare">\u2B06</span> <b>Share</b> button ' +
              (safari ? 'at the bottom of Safari' : 'in <b>Safari</b> (open this page there first)') + '</div>' +
            '<div><span class="ioss">2</span>Scroll and tap <b>Add to Home Screen</b></div>' +
          '</div>' +
          '<button class="shopbtn big" id="instNo">Got it</button>'
        : '<p class="sheetsub">Opens like an app. Order again in two taps, and follow your rider.</p>' +
          '<button class="shopbtn big" id="instGo">Install</button>' +
          '<button class="linky center" id="instNo">Not now</button>') +
    '</div>';
  document.body.appendChild(box);
  try{ sessionStorage.setItem("hayat_sheet_shown", "1"); }catch(e){}
  var close = function(){ box.remove(); };
  el("instNo").onclick = function(){ dismissInstall(); close(); };
  box.onclick = function(e){ if(e.target === box) close(); };
  var go = el("instGo");
  if(go) go.onclick = function(){
    if(!theOffer()){ close(); return; }
    OFFER.prompt();
    OFFER.userChoice.then(function(){ spendOffer(); close(); });
  };
}

/* The real rider app: a foreground service that keeps the position
   flowing with the screen off. Built by GitHub and published as a
   release asset at a fixed address, so the rider page can link it.
   Android only; inside the app itself there is nothing to offer. */
function riderApkUrl(){ var r = C().riderApp || {}; return r.apk || ""; }
function riderApkCard(){
  if(!riderApkUrl() || native()) return "";
  if(!/android/i.test(navigator.userAgent)) return "";
  return '<a class="getapp apk" href="' + esc(riderApkUrl()) + '">' +
    '<div class="gt"><b>Get the Hayat Rider app</b>' +
      '<small>Location keeps going with the screen off, and jobs ring even when the phone is in your pocket. ' +
      'Tap, then allow \u201cinstall from this source\u201d.</small></div>' +
    '<span class="shopbtn small">Download</span></a>';
}
function installBar(){
  if(!canOfferInstall()) return "";
  var rider = riderApp();
  if(rider && riderApkUrl() && /android/i.test(navigator.userAgent)) return riderApkCard();
  if(theOffer()){
    return '<div class="getapp" id="getApp">' +
      '<div class="gt"><b>' + (rider ? "Install the rider app" : "Add Hayat to your phone") + '</b>' +
        '<small>' + (rider
          ? "One tap. Opens from your home screen, and location keeps working."
          : "One tap. Order again without hunting for the link.") + '</small></div>' +
      '<button class="shopbtn small" id="getAppGo">Install</button>' +
      '<button class="gx" id="getAppNo" aria-label="Not now">\u00d7</button>' +
    '</div>';
  }
  /* an iPhone: no prompt exists, so say the two steps plainly.
     Only Safari can do it, so say that too rather than let
     somebody tap Share in Chrome and find nothing there. */
  var safari = /safari/i.test(navigator.userAgent) &&
               !/crios|fxios|edgios/i.test(navigator.userAgent);
  return '<div class="getapp ios" id="getApp">' +
    '<div class="gt"><b>' + (rider ? "Keep the rider app" : "Add Hayat to your phone") + '</b>' +
      '<small>' + (safari
        ? "Tap <b>Share</b> at the bottom, then <b>Add to Home Screen</b>."
        : "Open this page in <b>Safari</b>, then Share \u2192 Add to Home Screen.") +
      '</small></div>' +
    '<button class="gx" id="getAppNo" aria-label="Not now">\u00d7</button>' +
  '</div>';
}

function wireInstall(repaint){
  var go = el("getAppGo"), no = el("getAppNo");
  if(go) go.onclick = function(){
    if(!theOffer()) return;
    go.disabled = true;
    OFFER.prompt();
    OFFER.userChoice.then(function(){
      spendOffer(); go.disabled = false;
      if(repaint) repaint();
    }).catch(function(){ spendOffer(); go.disabled = false; });
  };
  if(no) no.onclick = function(){ dismissInstall(); if(repaint) repaint(); };
}

/* ---------- routing ---------------------------------------- */

/* Something is being typed right now.

   The rider's page repaints every time their position is sent,
   which is every five seconds. A repaint replaces the whole
   view, so a half-written message was being thrown away and
   the keyboard closed with it. Nothing may redraw the page
   while a field has focus; the next event repaints instead. */
function isTyping(){
  try{
    var a = document.activeElement;
    if(!a) return false;
    var t = (a.tagName || "").toLowerCase();
    return t === "textarea" || t === "select" ||
           (t === "input" && !/^(button|submit|checkbox|radio)$/i.test(a.type || "text"));
  }catch(e){ return false; }
}

var REPAINT = null;
var MISSED  = false;

/* every repaint goes through here, so the rule holds everywhere */
function repaintNow(){
  if(!REPAINT) return;
  if(isTyping()){ MISSED = true; return; }
  MISSED = false;
  REPAINT();
  if(OPANEL) panelPaint();               /* the order open over the board follows too */
}

/* when they finish typing, catch up on whatever was held back */
document.addEventListener("focusout", function(){
  setTimeout(function(){ if(MISSED && !isTyping()) repaintNow(); }, 60);
}, true);

/* ============================================================
   THE COUNTER  —  #/admin/pos

   The phone-order page asks who they are first, because on a
   call that is the first thing you learn. At the counter it is
   the last thing, and often never: somebody says "two chicken
   mandi half", takes a token and walks away. So the menu is the
   page, the token writes itself, and who it is for is a small
   strip at the side that most orders never touch.

   The layout is not a matter of taste. Four findings decide it:

     CommandMaps (Scarr & Cockburn, CHI'11) - showing the whole
     command set at once, in positions that never move, was 34%
     faster than menus and 25% faster than a ribbon, with errors
     at 0.6% against 9%. The win is spatial memory, and spatial
     memory dies the moment the layout reorders itself. So the
     usual grid is computed ONCE per page load and frozen.

     Zaphiris, depth vs breadth - 8 wide by 2 deep took 20.3s,
     2 wide by 6 deep took 36s. So nothing is ever a page away.
     Choosing a category SHORTLISTS the grid underneath; it does
     not navigate, and it does not move the scroll.

     Search beats scoping. A search that quietly only looked
     inside the open category is the classic failed search -
     the dish is on the menu, the screen says nothing matches,
     and the cashier types it again. So typing searches the
     WHOLE menu and the category steps aside, visibly, with one
     tap to put it back if that is really what was wanted.

     Parhi/Karlson/Bederson via NN/g - a touch target wants to
     be at least 1cm square. Tiles are 96px with 10px gutters.

   Everything writes to the same orders collection the website
   writes to. There is no second database: the kitchen screen,
   the print agent, the riders and the day ledger all read
   orders, and a counter sale that lives somewhere else is a
   counter sale that never reaches any of them.
   ============================================================ */

var POS = null;        /* the ticket being built */
window.__hayatBusy = function(){ return !!(POS && POS.lines && POS.lines.length); };   /* fresh.js: no new version while an order is on the till */
var POS_FAV = null;    /* the frozen usual, computed once */
var POS_CAT = "";      /* "" is the usual grid; otherwise a category id */
var POS_SCOPE = false; /* true = keep the search inside that category */
var POS_SPACE = ""; try{ POS_SPACE = localStorage.getItem("hayat-pos-space") || ""; }catch(e){}   /* the hall chip on the dine-in plan */

function posFresh(){
  return { lines: [], mode: "takeaway", table: "", name: "", phone: "", addr: "", note: "",
           editing: null,   /* an order id when an open bill was resumed */
           base: null,      /* its lines as they were, so only additions are fired */
           kot: null };     /* which kitchens to print; null = all of them */
}

/* ---- the token ---------------------------------------------
   One running number a day, said out loud and printed on the
   slip. It is read from the orders already on the board rather
   than kept anywhere, so two tablets ringing up at once cannot
   drift apart for long, and a reload never restarts at one.
   The order id stays what it always was; this is only the
   number a person shouts across a counter.
   ------------------------------------------------------------ */
function posNextToken(){
  var from = dayStartOf(Date.now());
  var top = 0;
  try{
    STORE.orders().forEach(function(o){
      if(!o || o.at < from) return;
      var t = +o.token;
      if(t > top) top = t;
    });
  }catch(e){}
  return top + 1;
}

/* ---- the open bills ----------------------------------------
   Everything still live: rung up and not yet delivered or
   cancelled, whatever took it - the counter, a table, a phone
   call or the website. A till that cannot see what is still
   open is a till you have to remember things for.
   Newest first, because the one you want is almost always the
   one you just made.
   ------------------------------------------------------------ */
function posOpenBills(){
  var out = [];
  try{
    STORE.orders().forEach(function(o){
      if(!o || o.status === "delivered" || o.status === "cancelled") return;
      out.push(o);
    });
  }catch(e){}
  return out.sort(function(a, b){ return (b.at || 0) - (a.at || 0); });
}

function posWhereFrom(o){
  if(o.source === "counter") return o.mode === "dinein" ? "Table" : o.mode === "delivery" ? "Delivery" : "Counter";
  if(o.source === "captain") return "Table";
  if(o.source === "phone")  return "Phone";
  if(o.source === "ticket") return "Call-back";
  return "Website";
}

/* The kitchens these lines actually reach. kotStation() already
   knows which is which; this only counts them, so the chips can
   say Main 3 / Front 2 rather than making somebody guess. */
function posStations(lines){
  var by = {};
  (lines || []).forEach(function(l){
    var st = kotStation(l);
    by[st] = (by[st] || 0) + (l.q || 1);
  });
  return by;
}

/* What was added since the bill was reopened. A second helping
   at table 4 should send the kitchen the second helping, not
   the whole meal again. */
function posDelta(now, base){
  var was = {};
  (base || []).forEach(function(l){ was[l.k] = (was[l.k] || 0) + l.q; });
  var out = [];
  (now || []).forEach(function(l){
    var had = was[l.k] || 0;
    if(l.q > had) out.push(Object.assign({}, l, { q: l.q - had }));
  });
  return out;
}

/* ---- the usual ---------------------------------------------
   Every line ever sold, tallied, best first; computed once and
   kept, so the grid a cashier learned this morning is the same
   grid at nine tonight. A reload re-ranks it, which happens
   between rushes rather than during one.
   ------------------------------------------------------------ */
function posFavourites(){
  if(POS_FAV) return POS_FAV;
  var tally = {};
  try{
    STORE.orders().forEach(function(o){
      if(o.status === "cancelled") return;
      (o.lines || []).forEach(function(l){
        var k = l.id + "|" + (l.label || "");
        tally[k] = (tally[k] || 0) + (l.q || 1);
      });
    });
  }catch(e){}

  var idx = findIndex(), byKey = {};
  idx.forEach(function(r){ byKey[r.id + "|" + r.label] = r; });

  var ranked = Object.keys(tally)
    .filter(function(k){ return byKey[k]; })
    .sort(function(a, b){ return tally[b] - tally[a]; })
    .map(function(k){ return byKey[k]; });

  var seen = {}, out = [];
  ranked.concat(idx).forEach(function(r){
    var k = r.id + "|" + r.label;
    if(seen[k] || out.length >= 24) return;
    seen[k] = 1; out.push(r);
  });
  /* freeze only once the server's orders are in; ranked from an empty list it would stay in menu order all session */
  var cf = C().firebase;
  if(ORDERS_LOADED || !(cf && cf.projectId)) POS_FAV = out;
  return out;
}

function posCats(){
  var out = [];
  (window.MENU || []).forEach(function(c){
    var n = findIndex().filter(function(r){ return r.catId === c.id; }).length;
    if(n) out.push({ id: c.id, name: label(c.name), n: n });
  });
  return out;
}

/* The categories the kitchen actually sells, busiest first, so
   the four on the bar are the four worth a thumb. Frozen with
   the usual grid for the same reason. */
function posCatOrder(){
  var tally = {};
  try{
    STORE.orders().forEach(function(o){
      if(o.status === "cancelled") return;
      (o.lines || []).forEach(function(l){
        var d = dishById(l.id); if(!d) return;
        (window.MENU || []).forEach(function(c){
          if((c.items || []).some(function(i){ return i.id === l.id; }))
            tally[c.id] = (tally[c.id] || 0) + (l.q || 1);
        });
      });
    });
  }catch(e){}
  return posCats().slice().sort(function(a, b){ return (tally[b.id] || 0) - (tally[a.id] || 0); });
}

function posItemsIn(catId){
  return findIndex().filter(function(r){ return r.catId === catId; });
}

function posSub(){ return POS.lines.reduce(function(n, l){ return n + l.q * l.price; }, 0); }

function posAdd(id, lbl, price, q){
  var it = dishById(id), key = id + "|" + (lbl || "");
  var hit = POS.lines.filter(function(l){ return l.k === key; })[0];
  if(hit) hit.q += (q || 1);
  else POS.lines.push({ k:key, id:id, name: it ? label(it.name) : id,
                        label: lbl || "", price: price, q: q || 1 });
}

function posBump(key, by){
  for(var i = 0; i < POS.lines.length; i++){
    if(POS.lines[i].k !== key) continue;
    POS.lines[i].q += by;
    if(POS.lines[i].q <= 0) POS.lines.splice(i, 1);
    return;
  }
}

/* v297: like the captain app - one card per dish, its sizes as buttons side by side.
   Each size button is still a .postile with data-pos, so the frozen order, arrow keys
   and Enter work exactly as before; only consecutive sizes of one dish share a card. */
function posSize(l){ var t = String(l || ""); return /^quarter$/i.test(t) ? "Qtr" : t; }
function posCardsHtml(rows){
  var cards = [], by = {};
  rows.forEach(function(r){
    var parts = String(r.label || "").split(/\s*\u00b7\s*/), size = parts.pop(), variant = parts.join(" \u00b7 ");
    var key = r.id + "|" + variant, c = by[key];
    if(!c){ c = by[key] = { name: r.name, variant: variant, rows: [] }; cards.push(c); }
    c.rows.push({ r: r, size: size });
  });
  return cards.map(function(c){
    return '<div class="posdish"><div class="pdn"><b>' + esc(c.name) + '</b>' +
        (c.variant ? '<small>' + esc(c.variant) + '</small>' : '') + '</div>' +
      '<div class="possz">' + c.rows.map(function(x){
        var r = x.r;
        return '<button class="postile" data-pos="' + esc(r.id + "|" + r.label + "|" + r.price) + '" title="' + esc(r.name + (r.label ? " \u00b7 " + r.label : "")) + '">' +
          '<span class="pls">' + esc(posSize(x.size) || "Add") + '</span>' +
          '<span class="plp">' + rupee(r.price) + '</span></button>';
      }).join("") + '</div></div>';
  }).join("");
}
function posKbd(){ try{ return matchMedia("(hover:hover) and (pointer:fine)").matches; }catch(e){ return true; } }

function posTileHtml(r){
  return '<button class="postile" data-pos="' + esc(r.id + "|" + r.label + "|" + r.price) + '">' +
    '<b>' + esc(r.name) + '</b>' +
    (r.label ? '<span class="pls">' + esc(r.label) + '</span>' : '') +
    '<span class="plp">' + rupee(r.price) + '</span>' +
  '</button>';
}

/* ============================================================
   POS WORKFLOW - the way VMENU keeps a bill, on the web counter.

   Every line remembers when it first went to the kitchen and by
   whom (at, by) and every round after it (rounds: [{n,q,at,by}]).
   o.kots is the history of tickets: {n, kind:"kot"|"cancel", at,
   by, lines, reason}. o.edits is every change after a KOT:
   {at, by, item, from, to, reason, void}. o.dueAt / o.dueCount is
   the bill being printed, as VMENU's "due". Nothing is rewritten:
   an item taken off after it was cooked leaves an edit and prints
   a CANCEL ticket at the kitchen that cooked it.
   ============================================================ */
function posWho(){ var m = STORE.me && STORE.me(); return (m && m.name) || myVoice() || ""; }
/* the kitchens, as set in Printing; until then the two the shop always had */
function posKitchens(){
  var ps = STORE.printSettings();
  if(ps.kitchens && ps.kitchens.length) return ps.kitchens;
  return [{ key:"main",  name:"Main kitchen", printer: ps.main  || "", copies: +(ps.copies_main  || 1), cancel: true },
          { key:"front", name:"Front",        printer: ps.front || "", copies: +(ps.copies_front || 1), cancel: true }];
}
function kitchenName(k){
  var x = posKitchens().filter(function(z){ return z.key === k; })[0];
  return x ? x.name : (k === "main" ? "Main kitchen" : k === "front" ? "Front" : k);
}
/* what was taken off since the bill was reopened */
function posVoids(now, base){
  var cur = {};
  (now || []).forEach(function(l){ cur[l.k] = (cur[l.k] || 0) + l.q; });
  var out = [];
  (base || []).forEach(function(l){
    var q = cur[l.k] || 0;
    if(q < l.q) out.push({ k: l.k, id: l.id, name: l.name, label: l.label || "", price: l.price, from: l.q, to: q, d: l.q - q });
  });
  return out;
}
function posKotCount(o){ return o.kotN || ((o.kots || []).filter(function(k){ return k.kind === "kot"; }).length) || ((o.lines || []).length ? 1 : 0); }
/* one bill line per dish, whatever rounds it came in */
function posMerged(o){
  var by = {}, out = [];
  (o.lines || []).forEach(function(l){
    if(!(l.q > 0)) return;
    var k = l.k || (l.id + "|" + (l.label || ""));
    if(!by[k]){ by[k] = Object.assign({}, l, { q: 0 }); out.push(by[k]); }
    by[k].q += l.q;
  });
  return out;
}
/* write a change to an open bill: new rounds, voids, the history, then the tickets */
function posCommit(id, lines, adds, voids, reason, picked, note){
  var o = STORE.order(id); if(!o) return null;
  var now = Date.now(), who = posWho();
  var n = posKotCount(o) + (adds.length ? 1 : 0);
  var prev = {};
  (o.lines || []).forEach(function(l){ prev[l.k || (l.id + "|" + (l.label || ""))] = l; });
  var out = lines.filter(function(l){ return l.q > 0; }).map(function(l){
    var p = prev[l.k];
    var x = Object.assign({}, p || {}, { k: l.k, id: l.id, name: l.name, label: l.label || "", price: l.price, q: l.q });
    x.rounds = (p && p.rounds) ? p.rounds.slice() : (p ? [{ n: 1, q: p.q, at: p.at || o.at, by: p.by || o.by || "" }] : []);
    if(!p){ x.at = now; x.by = who; }
    return x;
  });
  adds.forEach(function(a){ var x = out.filter(function(l){ return l.k === a.k; })[0]; if(x) x.rounds.push({ n: n, q: a.q, at: now, by: who }); });
  voids.forEach(function(v){ var x = out.filter(function(l){ return l.k === v.k; })[0]; if(x) x.rounds.push({ n: "void", q: -v.d, at: now, by: who, reason: reason }); });
  var kots = (o.kots || []).slice(), edits = (o.edits || []).slice();
  if(!kots.length && (o.lines || []).length) kots.push({ n: 1, kind: "kot", at: o.at, by: o.by || "", lines: (o.lines || []).map(function(l){ return { k: l.k, name: l.name, label: l.label || "", q: l.q, station: kotStation(l) }; }) });
  if(adds.length) kots.push({ n: n, kind: "kot", at: now, by: who, lines: adds.map(function(a){ return { k: a.k, name: a.name, label: a.label || "", q: a.q, station: kotStation(a) }; }) });
  if(voids.length){
    kots.push({ n: n, kind: "cancel", at: now, by: who, reason: reason, lines: voids.map(function(v){ return { k: v.k, name: v.name, label: v.label, q: v.d, station: kotStation(v) }; }) });
    voids.forEach(function(v){ edits.push({ at: now, by: who, item: v.name, label: v.label, from: v.from, to: v.to, reason: reason, void: v.to === 0 }); });
  }
  var patch = { lines: out, kots: kots, edits: edits, kotN: n };
  if(note != null) patch.note = note;
  STORE.edit(id, patch);
  var o2 = STORE.order(id);
  if(adds.length && picked && picked.length)
    printJob(Object.assign({}, o2, { lines: adds, kotRound: n }), "kot", false, picked);
  if(voids.length)
    printJob(Object.assign({}, o2, { lines: voids.map(function(v){ return Object.assign({}, v, { q: v.d }); }), kotRound: n, kotCancel: true, kotReason: reason }), "kot", false, null);
  return o2;
}
/* a whole bill called off: every cooked item gets a CANCEL ticket */
function posCancelBill(id, reason){
  var o = STORE.order(id); if(!o) return false;
  if(!statusMoveOk(o, "cancelled")){ shopToast("That bill is already closed."); return false; }   /* no cancel tickets for a settled bill */
  var now = Date.now(), who = posWho(), live = posMerged(o);
  var kots = (o.kots || []).slice(), edits = (o.edits || []).slice();
  if(live.length){
    kots.push({ n: posKotCount(o), kind: "cancel", at: now, by: who, reason: reason, lines: live.map(function(l){ return { k: l.k, name: l.name, label: l.label || "", q: l.q, station: kotStation(l) }; }) });
    live.forEach(function(l){ edits.push({ at: now, by: who, item: l.name, label: l.label || "", from: l.q, to: 0, reason: reason, void: true, bill: true }); });
    STORE.edit(id, { kots: kots, edits: edits });
    printJob(Object.assign({}, STORE.order(id), { lines: live, kotRound: posKotCount(o), kotCancel: true, kotReason: reason }), "kot", false, null);
  }
  STORE.cancel(id, "office", reason);
}
var POS_REASONS = ["Customer changed mind", "Wrong entry", "Out of stock", "Taking too long", "Complimentary", "Staff food"];
/* why something cooked is coming off - a reason is required, as in VMENU */
function posReasonSheet(title, rows, cb){
  var old = el("posReason"); if(old) old.remove();
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "posReason";
  box.innerHTML = '<div class="panel small posrs">' +
    '<div class="shead"><div><b>' + esc(title) + '</b><small>A cancel ticket prints at the kitchen that has it.</small></div></div>' +
    '<div class="posrsl">' + rows.map(function(r){ return '<div class="posrsrow"><span>' + esc(r.name) + (r.label ? ' <small>' + esc(r.label) + '</small>' : '') + '</span><b>' + (r.to != null ? r.from + ' → ' + r.to : '−' + r.q) + '</b></div>'; }).join("") + '</div>' +
    '<div class="posrsc">' + POS_REASONS.map(function(t){ return '<button class="pkchip" data-rsn="' + esc(t) + '">' + esc(t) + '</button>'; }).join("") + '</div>' +
    '<input class="fld" id="posRsnTxt" placeholder="Or type the reason" autocomplete="off">' +
    '<div class="posbar"><button class="posbtn ghost" id="posRsnX">Back</button><button class="posbtn" id="posRsnGo" disabled>Confirm &amp; print cancel</button></div></div>';
  document.body.appendChild(box);
  var pick = "", txt = el("posRsnTxt"), go = el("posRsnGo");
  function ready(){ go.disabled = !(pick || txt.value.trim()); }
  box.querySelectorAll("[data-rsn]").forEach(function(b){ b.onclick = function(){ pick = b.dataset.rsn; box.querySelectorAll("[data-rsn]").forEach(function(x){ x.classList.toggle("on", x === b); }); ready(); }; });
  txt.oninput = ready;
  el("posRsnX").onclick = function(){ box.remove(); };
  go.onclick = function(){ var r = txt.value.trim() || pick; if(!r) return; box.remove(); cb(r); };
  txt.focus();
}
/* the due bill, on screen first: print it from here, then take the money */
function posBillSheet(id, after){
  var o = STORE.order(id); if(!o) return;
  var old = el("posBill"); if(old) old.remove();
  var m = money(o), L = posMerged(o);
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "posBill";
  var who = o.token ? "Token " + o.token : o.table ? "Table " + o.table : (o.name || o.id);
  box.innerHTML = '<div class="panel small posbillp">' +
    '<div class="posreceipt">' +
      '<div class="prh"><b>HAYAT</b><small>Fish &amp; Mandi Restaurant</small></div>' +
      '<div class="prr"><span><b>' + esc(who) + '</b> · ' + esc(posWhereFrom(o)) + '</span><span>' + esc(when(Date.now())) + '</span></div>' +
      '<div class="prr small"><span>' + posKotCount(o) + ' KOT' + (posKotCount(o) > 1 ? 's' : '') + (o.by ? ' · ' + esc(o.by) : '') + '</span><span>' + (o.dueCount ? 'printed ' + o.dueCount + '×' : 'not printed yet') + '</span></div>' +
      '<hr>' + L.map(function(l){ return '<div class="pri"><span class="q">' + l.q + '×</span><span class="n">' + esc(l.name) + (l.label ? '<small>' + esc(l.label) + '</small>' : '') + '</span><span class="a">' + rupee(l.q * l.price) + '</span></div>'; }).join("") +
      '<hr>' + (m.off ? '<div class="prr"><span>Subtotal</span><span>' + rupee(m.sub) + '</span></div><div class="prr"><span>' + esc(discountLabel(o) || "Discount") + '</span><span>− ' + rupee(m.off) + '</span></div>' : '') +
      (m.charge ? '<div class="prr"><span>Charges</span><span>' + rupee(m.charge) + '</span></div>' : '') +
      '<div class="prt"><span>TOTAL</span><span>' + rupee(m.total) + '</span></div>' +
      (o.paid ? '<div class="prpaid">PAID · ' + esc(payWord(o)) + '</div>' : '') +
    '</div>' +
    '<div class="posbar"><button class="posbtn ghost" id="pbX">Close</button><button class="posbtn ghost" id="pbPrint">Print bill</button>' +
      (o.paid ? '' : '<button class="posbtn" id="pbPay">Settle ' + rupee(m.total) + '</button>') + '</div></div>';
  document.body.appendChild(box);
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  el("pbX").onclick = function(){ box.remove(); };
  el("pbPrint").onclick = function(){
    var cur = STORE.order(id);
    STORE.edit(id, { dueAt: Date.now(), dueCount: (cur.dueCount || 0) + 1 });
    printJob(Object.assign({}, STORE.order(id), { lines: posMerged(STORE.order(id)) }), "bill", true);
    shopToast("Bill printed · " + rupee(money(STORE.order(id)).total));
    box.remove(); posBillSheet(id, after);
  };
  var pay = el("pbPay"); if(pay) pay.onclick = function(){ box.remove(); posSettle(id, after); };
}
/* take the money; a counter or table bill that is paid is done */
function posSettle(id, after){
  settleSheet(id, function(){
    var o = STORE.order(id);
    /* only till bills that nobody rides out; website/phone orders have no mode and must not jump to delivered */
    if(o && o.paid && (o.source === "counter" || o.source === "captain") && o.mode !== "delivery" && o.type !== "delivery" && o.status !== "delivered") STORE.setStatus(id, "delivered");
    if(after) after();
  });
}
/* everything that happened to a bill, in order */
function posHistory(id){
  var o = STORE.order(id); if(!o) return;
  var ev = [];
  (o.kots || []).forEach(function(k){ ev.push({ at: k.at, t: (k.kind === "cancel" ? "CANCEL ticket" : "KOT #" + k.n) + (k.by ? " · " + k.by : ""), d: (k.lines || []).map(function(l){ return l.q + "× " + l.name + (l.label ? " (" + l.label + ")" : "") + " → " + kitchenName(l.station); }).join(", ") + (k.reason ? " · “" + k.reason + "”" : ""), c: k.kind }); });
  (o.edits || []).forEach(function(e){ ev.push({ at: e.at, t: (e.void ? "Voided" : "Changed") + " · " + e.item + (e.by ? " · " + e.by : ""), d: e.from + " → " + e.to + (e.reason ? " · “" + e.reason + "”" : ""), c: "edit" }); });
  (o.moves || []).forEach(function(mv){ ev.push({ at: mv.at, t: "Table moved · " + mv.from + " → " + mv.to, d: mv.by || "", c: "move" }); });
  if(o.dueAt) ev.push({ at: o.dueAt, t: "Bill printed" + (o.dueCount > 1 ? " (" + o.dueCount + "×)" : ""), d: "", c: "due" });
  if(o.paidAt) ev.push({ at: o.paidAt, t: "Paid · " + payWord(o), d: o.paidBy || "", c: "paid" });
  if(o.status === "cancelled") ev.push({ at: (o.log || []).slice(-1)[0] ? (o.log || []).slice(-1)[0].at : Date.now(), t: "Bill cancelled", d: o.cancelWhy || "", c: "cancel" });
  ev.sort(function(a, b){ return (a.at || 0) - (b.at || 0); });
  var old = el("posHist"); if(old) old.remove();
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "posHist";
  box.innerHTML = '<div class="panel small"><div class="shead"><div><b>History · ' + esc(o.token ? "Token " + o.token : o.table ? "Table " + o.table : o.id) + '</b><small>opened ' + esc(when(o.at)) + '</small></div></div>' +
    '<div class="poshist">' + ev.map(function(e){ return '<div class="phe ' + e.c + '"><span class="pht">' + esc(when(e.at)) + '</span><div><b>' + esc(e.t) + '</b>' + (e.d ? '<small>' + esc(e.d) + '</small>' : '') + '</div></div>'; }).join("") + '</div>' +
    '<div class="posbar"><button class="posbtn ghost" id="phX">Close</button></div></div>';
  document.body.appendChild(box);
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  el("phX").onclick = function(){ box.remove(); };
}
/* ---- the open bills, full screen ----------------------------- */
var POSB = { f: "all", q: "" };
function posBoard(onOpen){
  var old = el("posBoard"); if(old) old.remove();
  var box = document.createElement("div"); box.id = "posBoard"; box.className = "posboard";
  document.body.appendChild(box);
  function age(o){ return Math.max(0, Math.round((Date.now() - (o.at || Date.now())) / 60000)); }
  function draw(){
    if(!document.body.contains(box)) return;
    var all = posOpenBills();
    var F = [["all","All"],["dinein","Tables"],["takeaway","Takeaway"],["delivery","Delivery"],["web","Website / phone"],["due","Bill printed"]];
    var rows = all.filter(function(o){
      var f = POSB.f;
      if(f === "dinein" && !(o.mode === "dinein" || o.table)) return false;
      if(f === "takeaway" && !(o.source === "counter" && (o.mode || "takeaway") === "takeaway")) return false;
      if(f === "delivery" && o.mode !== "delivery" && o.type !== "delivery") return false;
      if(f === "web" && o.source === "counter") return false;
      if(f === "due" && !o.dueAt) return false;
      if(POSB.q){ var s = (String(o.token || "") + " " + (o.table || "") + " " + (o.name || "") + " " + (o.phone || "") + " " + (o.lines || []).map(function(l){ return l.name; }).join(" ")).toLowerCase(); if(s.indexOf(POSB.q.toLowerCase()) < 0) return false; }
      return true;
    });
    var tot = rows.reduce(function(n, o){ return n + (money(o).total || 0); }, 0);
    box.innerHTML = '<div class="pbhead"><div><b>Open bills</b><small>' + rows.length + ' · ' + rupee(tot) + ' to collect</small></div>' +
        '<input class="fld" id="pbFind" placeholder="Token, table, name, dish…" value="' + esc(POSB.q) + '" autocomplete="off">' +
        '<button class="posbtn ghost" id="pbClose">Close ✕</button></div>' +
      '<div class="pbfil">' + F.map(function(x){ var n = x[0] === "all" ? all.length : null; return '<button class="pkchip' + (POSB.f === x[0] ? ' on' : '') + '" data-pbf="' + x[0] + '">' + x[1] + (n != null ? ' <small>' + n + '</small>' : '') + '</button>'; }).join("") + '</div>' +
      '<div class="pbgrid">' + (rows.length ? rows.map(function(o){
          var a = age(o), m = money(o), who = o.token ? "#" + o.token : o.table ? "T" + o.table : (o.name || prettyPhone(o.phone) || o.id);
          var items = posMerged(o);
          return '<div class="pbcard ' + (a < 20 ? 'g' : a < 40 ? 'a' : 'r') + '">' +
            '<div class="pbtop"><span class="pbwho">' + esc(who) + '</span><span class="pbage">' + a + '′</span></div>' +
            '<div class="pbwhere">' + esc(posWhereFrom(o)) + (o.table && o.token ? ' · T' + esc(o.table) : '') + (o.by ? ' · ' + esc(o.by) : '') + '</div>' +
            '<div class="pbamt">' + rupee(m.total) + '</div>' +
            '<div class="pbitems">' + items.slice(0, 4).map(function(l){ return l.q + '× ' + esc(l.name); }).join('<br>') + (items.length > 4 ? '<br>+' + (items.length - 4) + ' more' : '') + '</div>' +
            '<div class="pbtags"><span>' + posKotCount(o) + ' KOT' + (posKotCount(o) > 1 ? 's' : '') + '</span>' + (o.dueAt ? '<span class="due">Bill ' + (o.dueCount > 1 ? o.dueCount + '×' : 'printed') + '</span>' : '') + (o.paid ? '<span class="paid">Paid</span>' : '') + ((o.edits || []).length ? '<span class="ed">' + o.edits.length + ' change' + (o.edits.length > 1 ? 's' : '') + '</span>' : '') + '</div>' +
            '<div class="pbacts"><button class="posbtn" data-pba="open|' + esc(o.id) + '">Open</button><button class="posbtn ghost" data-pba="bill|' + esc(o.id) + '">Bill</button><button class="posbtn ghost" data-pba="pay|' + esc(o.id) + '"' + (o.paid ? ' disabled' : '') + '>Settle</button></div>' +
            '<div class="pbmore"><button class="linky" data-pba="kot|' + esc(o.id) + '">Reprint KOT</button><button class="linky" data-pba="move|' + esc(o.id) + '">Move table</button><button class="linky" data-pba="hist|' + esc(o.id) + '">History</button><button class="linky bad" data-pba="cancel|' + esc(o.id) + '">Cancel bill</button></div>' +
          '</div>'; }).join("") : '<p class="posnone">No open bills' + (POSB.f !== "all" || POSB.q ? ' here.' : '. Everything is paid ✓') + '</p>') + '</div>';
    el("pbClose").onclick = function(){ box.remove(); };
    var f = el("pbFind"); f.oninput = function(){ POSB.q = f.value; var p = f.selectionStart; draw(); var n = el("pbFind"); n.focus(); try{ n.setSelectionRange(p, p); }catch(e){} };
    box.querySelectorAll("[data-pbf]").forEach(function(b){ b.onclick = function(){ POSB.f = b.dataset.pbf; draw(); }; });
    box.querySelectorAll("[data-pba]").forEach(function(b){ b.onclick = function(){
      var p = b.dataset.pba.split("|"), act = p[0], id = p.slice(1).join("|"), o = STORE.order(id); if(!o){ draw(); return; }
      if(act === "open"){ box.remove(); if(onOpen) onOpen(id); }
      else if(act === "bill") posBillSheet(id, draw);
      else if(act === "pay") posSettle(id, draw);
      else if(act === "hist") posHistory(id);
      else if(act === "kot"){ printJob(Object.assign({}, o, { lines: posMerged(o), kotRound: posKotCount(o), kotReprint: true }), "kot", false, null); shopToast("KOT reprinted."); }
      else if(act === "move"){ posMoveSheet(id, draw); }
      else if(act === "cancel"){ posReasonSheet("Cancel the whole bill?", posMerged(o).map(function(l){ return { name: l.name, label: l.label, q: l.q }; }), function(r){ if(posCancelBill(id, r) === false) return; shopToast("Bill cancelled · cancel tickets printed."); draw(); }); }
    }; });
  }
  POSB.draw = draw;
  draw();
  return box;
}
function posMoveSheet(id, after){
  var o = STORE.order(id); if(!o) return;
  var old = el("posMove"); if(old) old.remove();
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "posMove";
  box.innerHTML = '<div class="panel small"><div class="shead"><div><b>Move ' + esc(o.token ? "token " + o.token : "bill") + '</b><small>now ' + esc(o.table ? "table " + o.table : posWhereFrom(o)) + '</small></div></div>' +
    '<input class="fld big" id="pmT" inputmode="numeric" placeholder="New table" autocomplete="off">' +
    '<div class="posbar"><button class="posbtn ghost" id="pmX">Back</button><button class="posbtn" id="pmGo">Move</button></div></div>';
  document.body.appendChild(box);
  var t = el("pmT"); t.focus();
  el("pmX").onclick = function(){ box.remove(); };
  el("pmGo").onclick = function(){
    var to = t.value.trim(); if(!to){ t.focus(); return; }
    var mv = (o.moves || []).concat([{ from: o.table || posWhereFrom(o), to: to, at: Date.now(), by: posWho() }]);
    STORE.edit(id, { table: to, addr: "Table " + to, mode: "dinein", type: "counter", moves: mv });
    box.remove(); shopToast("Moved to table " + to + "."); if(after) after();
  };
}

/* ============================================================
   v298 - tables, paying, and learning the till (Majid, 16 Oct)
   "most of it is takeaway or delivery; when they still select dine
   in, tables shall be shown" · "when a person comes to pay his bill
   we need a list of due bills so the cashier can quickly check which
   table" · "easy onboarding of new and old cashiers".
   Research behind the shape:
   - recognition over recall (Nielsen): pick the table from the real
     floor, never remember or type its code; the pay list shows the
     table, the items and the amount, so "the man in blue from N4" is
     found by what is visible, not by a bill number;
   - Hick-Hyman: the pay list puts the likeliest first (bill already
     printed, then the oldest) so the answer is usually the top row;
   - contextual help beats an up-front manual (NN/g, "onboarding
     tutorials vs contextual help"): a 4-step spotlight on first use,
     one tip a day where it applies, and ? to see it all again;
   - Fitts: the big actions sit at the thumb (phone bottom bar).
   ============================================================ */
var POS_DEF_FLOOR = [
  { id:"ac", name:"AC", t:[1,2,3,4,5,6,7,8,9,10].map(function(n){ return ["A" + n, n <= 6 ? 6 : 2]; }) },
  { id:"nonac", name:"Non AC", t:[[1,12],[2,6],[3,6],[4,6],[5,4],[6,4],[7,4]].map(function(x){ return ["N" + x[0], x[1]]; }) },
  { id:"hut", name:"Hut", t:[["H1",12],["H2",12]] },
  { id:"juicy", name:"Juicy Hut", t:[1,2,3,4,5,6].map(function(n){ return ["J" + n, 4]; }) }
];
/* the floor the captain app uses (settings/floor), else the same default it seeds */
function posSpaces(){
  var f = DB.settings && DB.settings.floor;
  if(f && f.spaces && f.spaces.length) return f.spaces.map(function(sp){ return { id: sp.id, name: sp.name, t: (sp.tables || []).map(function(t){ return [t.name, t.seats || 0, t.id]; }) }; });
  return POS_DEF_FLOOR;
}
function posNorm(t){ return String(t == null ? "" : t).trim().toUpperCase().replace(/\s+/g, ""); }
/* which open bill sits on each table (the captain app writes table + tableId, the till writes table) */
function posTableBills(){
  var by = {};
  posOpenBills().forEach(function(o){
    if(o.paid) return;
    var k = posNorm(o.table); if(!k) return;
    if(!by[k] || (o.at || 0) > (by[k].at || 0)) by[k] = o;
  });
  return by;
}
function posPaidSoFar(o){ return o.paid ? money(o).total : (o.pays || []).reduce(function(n, p){ return n + (+p.amt || 0); }, 0); }
function posBalance(o){ return Math.max(0, Math.round(money(o).total - posPaidSoFar(o))); }
function posWhoLabel(o){ return o.table ? "Table " + o.table : o.token ? "Token #" + o.token : (o.name || prettyPhone(o.phone) || o.id); }

/* ---- 💰 Pay a bill: who is standing at the counter? ---------- */
var POSP = { q: "" };
function posPaySheet(onOpen){
  var old = el("posPaySheet"); if(old) old.remove();
  var box = document.createElement("div"); box.id = "posPaySheet"; box.className = "pospaywrap";
  document.body.appendChild(box);
  function age(o){ return Math.max(0, Math.round((Date.now() - (o.at || Date.now())) / 60000)); }
  function rank(o){ return o.dueAt ? 0 : (o.table ? 1 : 2); }
  function exact(o){ var q = posNorm(POSP.q), d = q.replace(/^#/, ""); return !!q && (posNorm(o.table) === q || (o.token != null && String(o.token) === d)); }
  function list(){
    var q = posNorm(POSP.q), qq = String(POSP.q || "").trim().toLowerCase();
    return posOpenBills().filter(function(o){
      if(o.paid || posBalance(o) <= 0) return false;
      if(!q) return true;
      if(exact(o)) return true;
      var dig = q.replace(/^#/, "");
      if(/^\d{1,3}$/.test(dig)) return posNorm(o.table).indexOf(dig) >= 0;   /* a short number is a token or a table, never part of a phone */
      var s = (posNorm(o.table) + " " + (o.token || "") + " " + (o.name || "") + " " + String(o.phone || "").replace(/\D/g, "") + " " + (o.lines || []).map(function(l){ return l.name; }).join(" ")).toLowerCase();
      return s.indexOf(qq) >= 0 || s.indexOf(q.toLowerCase()) >= 0;
    }).sort(function(a, b){
      var ea = q && exact(a) ? -1 : 0, eb = q && exact(b) ? -1 : 0;   /* the exact table / token first */
      return (ea - eb) || (rank(a) - rank(b)) || ((a.dueAt || a.at || 0) - (b.dueAt || b.at || 0));
    });
  }
  function draw(){
    if(!document.body.contains(box)) return;
    var rows = list(), all = posOpenBills().filter(function(o){ return !o.paid && posBalance(o) > 0; });
    var tables = all.filter(function(o){ return o.table; }).map(function(o){ return o.table; }).filter(function(t, i, a){ return a.indexOf(t) === i; }).sort();
    box.innerHTML = '<div class="pospay" role="dialog" aria-label="Pay a bill">' +
      '<div class="ppy-h"><div><b>Who is paying?</b><small>' + all.length + ' open \u00b7 ' + rupee(all.reduce(function(n, o){ return n + posBalance(o); }, 0)) + ' to collect</small></div>' +
        '<button class="ppy-x" id="ppyX" aria-label="Close">\u2715</button></div>' +
      '<input class="fld big ppy-q" id="ppyQ" autocomplete="off" enterkeyhint="go" placeholder="Table, token, name or phone" value="' + esc(POSP.q) + '">' +
      (tables.length ? '<div class="ppy-t">' + tables.map(function(t){ return '<button class="pkchip' + (posNorm(t) === posNorm(POSP.q) ? ' on' : '') + '" data-ppyt="' + esc(t) + '">' + esc(t) + '</button>'; }).join("") + '</div>' : '') +
      '<div class="ppy-l">' + (rows.length ? rows.map(function(o, i){
        var a = age(o), items = posMerged(o), bal = posBalance(o), part = posPaidSoFar(o);
        return '<div class="ppy-r' + (i === 0 && POSP.q ? ' top' : '') + '">' +
          '<div class="ppy-w"><b>' + esc(posWhoLabel(o)) + '</b><small>' + esc(posWhereFrom(o)) + (o.by ? ' \u00b7 ' + esc(o.by) : '') + ' \u00b7 ' + a + ' min</small>' +
            '<span class="ppy-i">' + items.slice(0, 3).map(function(l){ return l.q + '\u00d7 ' + esc(l.name); }).join(', ') + (items.length > 3 ? ' +' + (items.length - 3) : '') + '</span>' +
            '<span class="ppy-tags">' + (o.dueAt ? '<em class="due">\ud83e\uddfe bill printed ' + esc(when(o.dueAt)) + '</em>' : '<em>still open</em>') + (part ? '<em class="part">\u20b9' + part + ' paid already</em>' : '') + '</span></div>' +
          '<div class="ppy-a"><b>' + rupee(bal) + '</b>' +
            '<button class="posbtn" data-ppy="pay|' + esc(o.id) + '">Take ' + rupee(bal) + '</button>' +
            '<span class="ppy-s"><button class="linky" data-ppy="bill|' + esc(o.id) + '">Bill</button>' + (onOpen ? '<button class="linky" data-ppy="open|' + esc(o.id) + '">Add items</button>' : '') + '</span></div>' +
        '</div>'; }).join("") : '<p class="posnone">' + (all.length ? 'Nothing matches \u201c' + esc(POSP.q) + '\u201d. Try the table name, the token number or a dish they ate.' : 'No bills waiting \u2713 Everything is paid.') + '</p>') + '</div>' +
      '<p class="ppy-hint">Tip: ask \u201cwhich table?\u201d and tap it above \u2014 or type the token. Enter takes the top bill.</p></div>';
    el("ppyX").onclick = function(){ box.remove(); };
    var q = el("ppyQ");
    q.oninput = function(){ POSP.q = q.value; var p = q.selectionStart; draw(); var n = el("ppyQ"); n.focus(); try{ n.setSelectionRange(p, p); }catch(e){} };
    q.onkeydown = function(e){ if(e.key === "Enter"){ var r = list()[0]; if(r){ e.preventDefault(); posSettle(r.id, function(){ POSP.q = ""; draw(); }); } } if(e.key === "Escape") box.remove(); };
    box.querySelectorAll("[data-ppyt]").forEach(function(b){ b.onclick = function(){ POSP.q = posNorm(POSP.q) === posNorm(b.dataset.ppyt) ? "" : b.dataset.ppyt; draw(); }; });
    box.querySelectorAll("[data-ppy]").forEach(function(b){ b.onclick = function(){
      var p = b.dataset.ppy.split("|"), act = p[0], id = p.slice(1).join("|"); if(!STORE.order(id)){ draw(); return; }
      if(act === "pay") posSettle(id, function(){ POSP.q = ""; draw(); });
      else if(act === "bill") posBillSheet(id, draw);
      else if(act === "open"){ box.remove(); onOpen(id); }
    }; });
  }
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  POSP.draw = draw; POSP.q = ""; draw();
  try{ if(posKbd()) el("ppyQ").focus(); }catch(e){}
  return box;
}

/* ---- learning the till: a 4-step spotlight, a daily tip, ? -------- */
var POS_TIPS = [
  ["phone", "A dish card shows its sizes \u2014 one tap on a size adds it. The gold badge counts how many are on the bill."],
  ["all", "Customer at the counter to pay? \ud83d\udcb0 Pay a bill \u2014 tap their table, then Take \u20b9."],
  ["all", "Changed your mind? Undo last takes back the last thing you added."],
  ["desk", "Type to search the whole menu, \u2191\u2193 to move, Enter to add, Esc to clear."],
  ["desk", "F2 shows every open bill full screen."],
  ["all", "Dine-in: tap the table on the plan \u2014 a busy table shows its bill; tapping it adds to that bill."],
  ["all", "Delivery needs a phone number and an address \u2014 Send KOT tells you what is missing."]
];
function posTipToday(){
  var kb = posKbd(), L = POS_TIPS.filter(function(t){ return t[0] === "all" || (kb ? t[0] === "desk" : t[0] === "phone"); });
  var seen = {}; try{ seen = JSON.parse(localStorage.getItem("hayat-pos-tips") || "{}"); }catch(e){}
  var day = String(dayStartOf(Date.now())); if(seen.day === day) return seen.off ? null : L[seen.i % L.length];
  var i = ((seen.i == null ? -1 : seen.i) + 1) % L.length; try{ localStorage.setItem("hayat-pos-tips", JSON.stringify({ day: day, i: i })); }catch(e){}
  return L[i];
}
function posTour(force){
  var key = "hayat-pos-tour1|" + (posWho() || "me");
  try{ if(!force && localStorage.getItem(key)) return; localStorage.setItem(key, "1"); }catch(e){}
  var phone = !posKbd() && innerWidth <= 720;
  var steps = [
    [".posdish", "Tap a size to add it", "Every dish is a card. Tap Qtr, Half or Full \u2014 the gold badge counts it."],
    [phone ? "#posDockBill" : "#posMode", phone ? "The bill opens from here" : "Takeaway, Dine-in or Delivery", phone ? "Tap it to see the items, pick Takeaway / Dine-in / Delivery and a table." : "Most orders are takeaway. Dine-in shows the tables to tap."],
    [phone ? "#posDockGo" : "#posGo", "Send KOT", "Sends the kitchen ticket and writes the bill. When it is grey it says what is missing."],
    ["#posPay", "\ud83d\udcb0 Pay a bill", "When someone comes to pay: tap their table or type the token, then Take \u20b9."]
  ];
  var i = 0, ov = document.createElement("div"); ov.id = "posTour"; ov.className = "postour"; document.body.appendChild(ov);
  /* it never blocks the till: the dimming lets taps through, and a tap anywhere but its card ends it */
  var off = function(e){ if(!document.body.contains(ov)){ document.removeEventListener("pointerdown", off, true); return; } if(!e.target.closest(".ptr-card")){ ov.remove(); document.removeEventListener("pointerdown", off, true); } };
  document.addEventListener("pointerdown", off, true);
  function show(){
    var st = steps[i], t = document.querySelector(st[0]);
    if(!t){ if(++i < steps.length) return show(); ov.remove(); return; }
    try{ t.scrollIntoView({ block: "center" }); }catch(e){}
    var r = t.getBoundingClientRect(), pad = 6;
    var below = r.top < innerHeight / 2;
    ov.innerHTML = '<div class="ptr-spot" style="left:' + (r.left - pad) + 'px;top:' + (r.top - pad) + 'px;width:' + (r.width + 2 * pad) + 'px;height:' + (r.height + 2 * pad) + 'px"></div>' +
      '<div class="ptr-card" style="' + (below ? 'top:' + Math.min(innerHeight - 190, r.bottom + 14) + 'px' : 'bottom:' + Math.min(innerHeight - 190, innerHeight - r.top + 14) + 'px') + '">' +
        '<small>' + (i + 1) + ' of ' + steps.length + '</small><b>' + st[1] + '</b><p>' + st[2] + '</p>' +
        '<div class="ptr-b"><button class="linky" id="ptrSkip">Skip</button><button class="posbtn" id="ptrNext">' + (i === steps.length - 1 ? 'Got it' : 'Next') + '</button></div></div>';
    el("ptrSkip").onclick = function(){ ov.remove(); };
    el("ptrNext").onclick = function(){ if(++i < steps.length) show(); else ov.remove(); };
  }
  setTimeout(show, 120);
}
function posHelp(){
  var old = el("posHelp"); if(old) old.remove();
  var box = document.createElement("div"); box.className = "sheetwrap top"; box.id = "posHelp";
  var kb = posKbd();
  box.innerHTML = '<div class="panel small poshelp"><div class="shead"><div><b>How the counter works</b><small>for new and old cashiers</small></div></div>' +
    '<ol class="phl">' +
      '<li><b>Add</b> \u2014 tap a size on a dish card' + (kb ? ', or type a few letters and press Enter' : '') + '. Wrong one? <b>Undo last</b>.</li>' +
      '<li><b>Who is it for</b> \u2014 Takeaway needs nothing (the token is printed). Dine-in: tap the table. Delivery: phone + address.</li>' +
      '<li><b>Send KOT</b> \u2014 the kitchen gets the ticket. Adding later to the same bill sends only the new items.</li>' +
      '<li><b>\ud83d\udcb0 Pay a bill</b> \u2014 ask \u201cwhich table?\u201d or the token, tap it, <b>Take \u20b9</b>. Bill shows and prints the bill first.</li>' +
      '<li><b>Open bills</b> \u2014 every bill not paid yet' + (kb ? ' (F2 = full screen)' : '') + ': add items, move table, reprint, cancel with a reason.</li>' +
    '</ol>' +
    (kb ? '<p class="poshint flat">Keys: type = search \u00b7 \u2191\u2193 move \u00b7 Enter add \u00b7 Esc clear \u00b7 F2 open bills</p>' : '') +
    '<div class="posbar"><button class="posbtn ghost" id="phTour">Show me again</button><button class="posbtn" id="phOk">Got it</button></div></div>';
  document.body.appendChild(box);
  box.onclick = function(e){ if(e.target === box) box.remove(); };
  el("phOk").onclick = function(){ box.remove(); };
  el("phTour").onclick = function(){ box.remove(); posTour(true); };
}

function viewPos(main){
  gateRoles(main, ["office", "captain", "waiter"], function(){ paintPos(main); });
}

function paintPos(main){
  if(!POS) POS = posFresh();
  if(el("posWrap")){ if(window.__posRefresh) window.__posRefresh(); return; }

  var hot = posCatOrder();
  var TOP = hot.slice(0, 3);          /* the bar; the rest live in the sheet */

  main.innerHTML = shell("Counter",
    '<div class="poswrap" id="posWrap">' +
      '<div class="poscols">' +

        '<section class="posleft">' +
          '<div class="posfindrow"><span class="posfindin">' +
            '<input class="posfind" id="posFind" autocomplete="off" ' +
              'placeholder="Search the whole menu…">' +
            '<button class="posclear" id="posClear" hidden aria-label="Clear">×</button></span>' +
            '<button class="pospaybtn" id="posPay" title="Someone came to pay">\ud83d\udcb0 Pay a bill<b id="posPayN" hidden></b></button>' +
            '<button class="poshelpbtn" id="posHelpBtn" aria-label="How the counter works" title="How the counter works">?</button>' +
          '</div>' +
          '<div class="postip" id="posTip" hidden></div>' +

          '<div class="posbarrow">' +
            '<div class="posbartabs">' +
              '<button class="postab" data-poscat="">★ Usual</button>' +
              TOP.map(function(c){
                return '<button class="postab" data-poscat="' + esc(c.id) + '">' + esc(c.name) + '</button>';
              }).join("") +
            '</div>' +
            '<button class="postab more" id="posMore">All categories ▾</button>' +
          '</div>' +

          '<div class="poswhat" id="posWhat"></div>' +
          '<div class="posgrid" id="posGrid"></div>' +
        '</section>' +

        '<aside class="posright">' +
          '<div class="posopen" id="posOpen"></div>' +
          '<div class="postoken" id="posToken"></div>' +
          '<div class="posmode" id="posMode">' +
            '<button class="pmode" data-mode="takeaway">Takeaway</button>' +
            '<button class="pmode" data-mode="dinein">Dine-in</button>' +
            '<button class="pmode" data-mode="delivery">Delivery</button>' +
          '</div>' +
          '<div class="posticket" id="posTicket"></div>' +
          '<div class="postotal" id="posTotal"></div>' +
          '<div class="poskot" id="posKot"></div>' +
          '<div class="posbar">' +
            '<button class="posbtn ghost" id="posUndo">Undo last</button>' +
            '<button class="posbtn" id="posGo">Send KOT</button>' +
          '</div>' +
          '<div class="posgowhy" id="posGoWhy"></div>' +
          '<div class="posacts" id="posActs"></div>' +
          '<details class="poswho" id="posWhoBox"><summary>Who it is for</summary>' +
            '<div id="posWho"></div>' +
          '</details>' +
          '<p class="poshint">↑↓ to move · Enter to add · Esc to clear</p>' +
        '</aside>' +

      '</div>' +
      /* v297 phone: total + Send at the thumb; the bill opens as a sheet */
      '<div class="posscrim" id="posScrim"></div>' +
      '<div class="posdock" id="posDock">' +
        '<div class="pdwhy" id="posDockWhy"></div>' +
        '<button class="pdtot" id="posDockBill"><b>\u20b90</b><small>0 items \u00b7 bill \u25b4</small></button>' +
        '<button class="posbtn" id="posDockGo">Send KOT</button>' +
      '</div>' +
      '<div class="poscatsheet" id="posSheet" hidden>' +
        '<div class="poscatbox" role="dialog" aria-label="All categories">' +
          '<div class="poscathead"><b>All categories</b>' +
            '<button class="posclear" id="posSheetX" aria-label="Close">×</button></div>' +
          '<div class="poscatgrid">' +
            '<button class="poscat" data-poscat="">★ Usual</button>' +
            hot.map(function(c){
              return '<button class="poscat" data-poscat="' + esc(c.id) + '">' +
                esc(c.name) + '<small>' + c.n + '</small></button>';
            }).join("") +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>', true);

  posStyle();

  var find = el("posFind"), grid = el("posGrid");
  var at = 0;

  function catName(id){
    var c = posCats().filter(function(x){ return x.id === id; })[0];
    return c ? c.name : "";
  }

  /* ---- what the grid is showing, said in words -------------
     The grid changing under you is only confusing when nothing
     tells you why it changed. One quiet line does. */
  function drawWhat(){
    var q = find.value.trim(), box = el("posWhat");
    if(q){
      box.innerHTML =
        '<span class="pwl">' + (POS_SCOPE && POS_CAT
          ? 'Searching <b>' + esc(catName(POS_CAT)) + '</b>'
          : 'Searching the whole menu') + '</span>' +
        (POS_CAT
          ? '<button class="pwchip' + (POS_SCOPE ? ' on' : '') + '" id="posScope">' +
            (POS_SCOPE ? '✓ ' : '') + 'Only ' + esc(catName(POS_CAT)) + '</button>'
          : '');
      var sc = el("posScope");
      if(sc) sc.onclick = function(){ POS_SCOPE = !POS_SCOPE; drawWhat(); drawGrid(); if(posKbd()) find.focus(); };
      return;
    }
    POS_SCOPE = false;
    box.innerHTML = '<span class="pwl">' +
      (POS_CAT ? esc(catName(POS_CAT)) + ' · ' + posItemsIn(POS_CAT).length + ' items'
               : 'The usual · what sells most, in the same place every day') + '</span>';
  }

  function rowsNow(){
    var q = find.value.trim();
    if(q){
      var hits = findDishes(q, 60);
      if(POS_SCOPE && POS_CAT) hits = hits.filter(function(r){ return r.catId === POS_CAT; });
      return hits;
    }
    return POS_CAT ? posItemsIn(POS_CAT) : posFavourites();
  }

  /* The grid is refilled, never replaced, and the page is not
     scrolled: shortlisting below the bar is the whole point. */
  function drawGrid(){
    var rows = rowsNow(), q = find.value.trim();
    if(!rows.length){
      grid.innerHTML = '<p class="posnone">Nothing matches “' + esc(q) + '”' +
        (POS_SCOPE && POS_CAT ? ' in ' + esc(catName(POS_CAT)) + '.' : '.') + '</p>';
      return;
    }
    grid.innerHTML = posCardsHtml(rows); syncDock();
    at = 0; markGrid(!!q);
    grid.querySelectorAll("[data-pos]").forEach(function(b, i){
      b.onclick = function(){ takeTile(b); };
      b.onmouseenter = function(){ if(find.value.trim()){ at = i; markGrid(true); } };
    });
  }

  function markGrid(on){
    var list = grid.querySelectorAll("[data-pos]");
    for(var i = 0; i < list.length; i++) list[i].classList.toggle("on", !!on && i === at);
  }

  function takeTile(b){
    var p = b.dataset.pos.split("|");
    posAdd(p[0], p.slice(1, -1).join("|"), +p[p.length - 1], 1);
    b.classList.add("hit");
    setTimeout(function(){ b.classList.remove("hit"); }, 170);
    drawTicket(); drawKot();
    /* a phone keyboard must not jump up on every tap (Majid, 16 Oct):
       back into the search only with a real keyboard, or mid-search */
    if(find.value.trim()){ find.select(); find.focus(); }
    else if(posKbd()) find.focus();
  }

  function drawTabs(){
    el("posWrap").querySelectorAll("[data-poscat]").forEach(function(t){
      t.classList.toggle("on", t.dataset.poscat === POS_CAT);
    });
    /* a category picked from the sheet, not on the bar, still
       has to look picked - the More button carries it */
    var onBar = [].slice.call(el("posWrap").querySelectorAll(".posbarrow [data-poscat]"))
                  .some(function(t){ return t.dataset.poscat === POS_CAT; });
    var more = el("posMore");
    more.classList.toggle("on", !!POS_CAT && !onBar);
    more.textContent = (POS_CAT && !onBar) ? catName(POS_CAT) + " ▾"
                                           : "All categories ▾";
  }

  function pickCat(id){
    POS_CAT = id;
    drawTabs(); drawWhat(); drawGrid();
    el("posSheet").hidden = true;
    if(posKbd()) find.focus();
  }

  /* ---- the open bills -------------------------------------
     A strip at the top of the panel: tap one and it comes back
     into the ticket to be added to. Folded shut when there is
     nothing live, which is most of a quiet afternoon. */
  function drawOpen(){
    var box = el("posOpen"), live = posOpenBills();
    if(!live.length){ box.innerHTML = ""; return; }
    box.innerHTML = '<button class="posbtn ghost posboardbtn" id="posBoardBtn">⤢ Open bills · ' + live.length + ' · ' + rupee(live.reduce(function(n, o){ return n + (money(o).total || 0); }, 0)) + '</button>' +
      '<details class="posopenbox"' + (POS.editing ? ' open' : '') + '>' +
        '<summary>' + live.length + ' open ' + (live.length === 1 ? 'bill' : 'bills') + '</summary>' +
        '<div class="posopenlist">' + live.map(function(o){
          var who = o.token ? ("#" + o.token)
                  : o.table ? ("T" + o.table)
                  : (o.name || prettyPhone(o.phone) || o.id);
          return '<div class="posopenrow' + (POS.editing === o.id ? ' on' : '') + '">' +
            '<span class="pot">' + esc(who) + '</span>' +
            '<span class="pon"><b>' + esc(posWhereFrom(o)) + '</b>' +
              '<small>' + (o.lines || []).length +
                ((o.lines || []).length === 1 ? ' item \u00b7 ' : ' items \u00b7 ') +
                esc(STEP[o.status] ? STEP[o.status].t : o.status) + '</small></span>' +
            '<span class="pov">' + rupee(o.total || 0) + '</span>' +
            '<button class="poedit" data-resume="' + esc(o.id) + '">' +
              (POS.editing === o.id ? 'Editing' : 'Edit') + '</button>' +
          '</div>';
        }).join("") + '</div>' +
      '</details>';
    box.querySelectorAll("[data-resume]").forEach(function(b){
      b.onclick = function(){ resume(b.dataset.resume); };
    });
    var bb = el("posBoardBtn"); if(bb) bb.onclick = function(){ posBoard(function(id){ resume(id); }); };
  }

  /* Pulling an open bill back onto the till. Its lines become
     the ticket, and a copy of them is kept so that pressing
     Update sends the kitchen only what was added. */
  function resume(id){
    var o = STORE.order(id);
    if(!o){ shopToast("That bill is gone."); drawOpen(); return; }
    if(POS.lines.length && !POS.editing &&
       !confirm("The ticket has items on it. Replace them with bill " +
                (o.token ? "#" + o.token : id) + "?")) return;
    var last = POS.last;
    POS = posFresh(); POS.last = last;
    POS.editing = id;
    POS.lines = posMerged(o).map(function(l){
      return { k: l.k || (l.id + "|" + (l.label || "")), id: l.id, name: l.name,
               label: l.label || "", price: l.price, q: l.q };
    });
    POS.base  = POS.lines.map(function(l){ return Object.assign({}, l); });
    POS.mode  = o.mode || (o.table ? "dinein" : "takeaway");
    POS.table = o.table || "";
    POS.name  = o.name || ""; POS.phone = o.phone || ""; POS.note = o.note || "";
    POS.addr  = o.addr || "";
    drawOpen(); drawWho(); drawTicket(); drawToken(); drawKot();
    shopToast("Bill " + (o.token ? "#" + o.token : id) + " is on the till. Add to it, then Update.");
    find.focus();
  }

  function stopEditing(){
    var keepMode = POS.mode, last = POS.last;
    POS = posFresh(); POS.mode = keepMode; POS.last = last;
    drawOpen(); drawWho(); drawTicket(); drawToken(); drawKot();
    find.value = ""; el("posClear").hidden = true;
    drawWhat(); drawGrid(); find.focus();
  }

  /* ---- which kitchens get a ticket ------------------------
     The chips are the items' own doing: a ticket with no bread
     on it never shows a Main chip. Both start ticked, so the
     normal order is still one press, and unticking one is how
     you stop the grill printing a plate of ice cream. */
  function drawKot(){
    var box = el("posKot");
    var lines = POS.editing ? posDelta(POS.lines, POS.base) : POS.lines;
    var by = posStations(lines), keys = Object.keys(by);
    if(!keys.length){ box.innerHTML = ""; return; }
    if(!POS.kot) POS.kot = {};
    /* The printing page already has a say: if KOTs were set to
       print automatically the chips start ticked, and if they
       were not, they start clear and ticking one is how you
       send it. Either way nothing prints that is not lit. */
    keys.forEach(function(k){ if(POS.kot[k] == null) POS.kot[k] = autoKot(); });

    var names = {}; keys.forEach(function(k){ names[k] = kitchenName(k); });
    box.innerHTML =
      '<span class="pkl">Kitchen ticket</span>' +
      keys.map(function(k){
        return '<button class="pkchip' + (POS.kot[k] ? ' on' : '') + '" data-kot="' + esc(k) + '">' +
          (POS.kot[k] ? '\u2713 ' : '') + esc(names[k] || k) + ' <small>' + by[k] + '</small></button>';
      }).join("") +
      (keys.every(function(k){ return !POS.kot[k]; })
        ? '<span class="pkn">nothing will print</span>' : '');
    box.querySelectorAll("[data-kot]").forEach(function(b){
      b.onclick = function(){ POS.kot[b.dataset.kot] = !POS.kot[b.dataset.kot]; drawKot(); };
    });
  }

  function kotChosen(){
    if(!POS.kot) return null;
    var out = Object.keys(POS.kot).filter(function(k){ return POS.kot[k]; });
    return out;
  }

  /* ---- the ticket ----------------------------------------- */
  function drawToken(){
    var where = POS.mode === "dinein" ? "Dine-in"
              : POS.mode === "delivery" ? "Delivery" : "Takeaway";
    if(POS.editing){
      var o = STORE.order(POS.editing);
      el("posToken").innerHTML =
        '<span class="ptk">Editing</span><b>' + (o && o.token ? o.token : "\u2014") + '</b>' +
        '<small>' + esc(where) + ' \u00b7 open bill</small>' +
        '<button class="poexit" id="posExit">New bill</button>';
      var x = el("posExit"); if(x) x.onclick = stopEditing;
      return;
    }
    el("posToken").innerHTML =
      '<span class="ptk">Token</span><b>' + posNextToken() + '</b>' +
      '<small>' + esc(where) + '</small>';
  }

  function drawTicket(){
    var box = el("posTicket");
    if(!POS.lines.length){
      box.innerHTML = '<p class="posnone left">Nothing on the ticket yet.</p>';
    } else {
      box.innerHTML = POS.lines.map(function(l){
        return '<div class="posline">' +
          '<span class="ptn"><b>' + esc(l.name) + '</b>' +
            (l.label ? '<small>' + esc(l.label) + '</small>' : '') + '</span>' +
          '<span class="ptq">' +
            '<button class="pq" data-less="' + esc(l.k) + '">−</button>' +
            '<b>' + l.q + '</b>' +
            '<button class="pq" data-more="' + esc(l.k) + '">+</button>' +
          '</span>' +
          '<span class="ptp">' + rupee(l.q * l.price) + '</span>' +
        '</div>';
      }).join("");
      box.querySelectorAll("[data-less]").forEach(function(b){
        b.onclick = function(){ posBump(b.dataset.less, -1); drawTicket(); drawKot(); };
      });
      box.querySelectorAll("[data-more]").forEach(function(b){
        b.onclick = function(){ posBump(b.dataset.more, 1); drawTicket(); drawKot(); };
      });
    }
    if(POS.editing){
      /* what is already cooking says so; what comes off is shown struck until it is sent */
      var src = STORE.order(POS.editing), byK = {};
      if(src) (src.lines || []).forEach(function(l){ var k = l.k || (l.id + "|" + (l.label || "")); (byK[k] = byK[k] || []).push(l); });
      var baseQ = {}; (POS.base || []).forEach(function(l){ baseQ[l.k] = l.q; });
      box.querySelectorAll(".posline").forEach(function(row, i){
        var l = POS.lines[i]; if(!l) return; var had = baseQ[l.k] || 0, meta = [];
        (byK[l.k] || []).forEach(function(x){ (x.rounds && x.rounds.length ? x.rounds : [{ n: 1, q: x.q, at: x.at || src.at }]).forEach(function(r){ if(r.n !== "void") meta.push("KOT " + r.n + " · " + r.q + "× " + when(r.at)); }); });
        var tag = l.q > had ? '<i class="pnew">+' + (l.q - had) + ' new</i>' : l.q < had ? '<i class="pvoid">−' + (had - l.q) + ' to cancel</i>' : '';
        if(meta.length || tag) row.insertAdjacentHTML("beforeend", '<div class="pmeta">' + esc(meta.join(" · ")) + tag + '</div>');
      });
      posVoids(POS.lines, POS.base).filter(function(v){ return v.to === 0; }).forEach(function(v){
        box.insertAdjacentHTML("beforeend", '<div class="posline gone"><span class="ptn"><b>' + esc(v.name) + '</b>' + (v.label ? '<small>' + esc(v.label) + '</small>' : '') + '</span><span class="ptq"><i class="pvoid">−' + v.d + ' to cancel</i><button class="pq" data-back="' + esc(v.k) + '">↩</button></span><span class="ptp">' + rupee(0) + '</span></div>');
      });
      box.querySelectorAll("[data-back]").forEach(function(b){
        b.onclick = function(){ var v = (POS.base || []).filter(function(x){ return x.k === b.dataset.back; })[0]; if(v){ posAdd(v.id, v.label || "", v.price, v.q); } drawTicket(); drawKot(); };
      });
    }
    var n = POS.lines.reduce(function(a, l){ return a + l.q; }, 0);
    el("posTotal").innerHTML = '<span>' + n + (n === 1 ? ' item' : ' items') + '</span>' +
                               '<b>' + rupee(posSub()) + '</b>';
    drawGo(); drawActs();
  }

  /* the big button says exactly what it will do, and why it cannot yet */
  function goState(){
    if(POS.editing){
      var o = STORE.order(POS.editing), adds = posDelta(POS.lines, POS.base), voids = posVoids(POS.lines, POS.base);
      var noteCh = o && (POS.note || "") !== (o.note || "");
      if(adds.length && voids.length) return { t: "Send KOT #" + (posKotCount(o) + 1) + " + cancel", ok: true };
      if(adds.length) return { t: "Send KOT #" + (posKotCount(o) + 1), ok: true };
      if(voids.length) return { t: "Cancel " + voids.reduce(function(n, v){ return n + v.d; }, 0) + " item" + (voids.reduce(function(n, v){ return n + v.d; }, 0) > 1 ? "s" : ""), ok: true };
      if(noteCh) return { t: "Save note", ok: true };
      return { t: "No changes", ok: false, why: "Add or take off items, or use Bill / Settle below." };
    }
    if(!POS.lines.length) return { t: "Send KOT", ok: false, why: "Add what they ordered first." };
    if(POS.mode === "dinein" && !String(POS.table).trim()) return { t: "Send KOT", ok: false, why: "Which table? Open “Who it is for”." };
    if(POS.mode === "delivery" && (!digitsOnly(POS.phone) || !String(POS.addr).trim())) return { t: "Send KOT", ok: false, why: "Delivery needs a phone number and an address." };
    return { t: "Send KOT", ok: true };
  }
  function drawGo(){
    var g = goState(), go = el("posGo"), why = el("posGoWhy");
    if(go){ go.textContent = g.t; go.classList.toggle("off", !g.ok); }
    if(why) why.textContent = g.ok ? "" : (g.why || "");
  }
  /* what can be done to the bill on the till, or to the one just sent */
  function drawActs(){
    var box = el("posActs"); if(!box) return;
    var id = POS.editing || (POS.last && STORE.order(POS.last) && !STORE.order(POS.last).paid ? POS.last : null);
    if(!id){ box.innerHTML = ""; return; }
    var o = STORE.order(id); if(!o){ box.innerHTML = ""; return; }
    box.innerHTML = (POS.editing ? '' : '<span class="palast">Last: <b>' + esc(o.token ? "Token " + o.token : o.table ? "Table " + o.table : o.id) + '</b> · ' + rupee(money(o).total) + '</span>') +
      '<button class="posbtn ghost" data-pact="bill">🧾 Bill</button>' +
      (o.paid ? '<span class="papaid">Paid ✓</span>' : '<button class="posbtn ghost" data-pact="pay">Settle</button>') +
      '<button class="posbtn ghost" data-pact="hist">History</button>' +
      (POS.editing ? '<button class="posbtn ghost bad" data-pact="cancel">Cancel bill</button>' : '<button class="posbtn ghost" data-pact="open">Open</button>');
    box.querySelectorAll("[data-pact]").forEach(function(b){ b.onclick = function(){
      var a = b.dataset.pact;
      if(a === "bill") posBillSheet(id, function(){ drawOpen(); drawActs(); });
      else if(a === "pay") posSettle(id, function(){ if(POS.editing === id && STORE.order(id) && STORE.order(id).status === "delivered") stopEditing(); else { drawOpen(); drawActs(); } });
      else if(a === "hist") posHistory(id);
      else if(a === "open") resume(id);
      else if(a === "cancel"){ var cur = STORE.order(id); posReasonSheet("Cancel the whole bill?", posMerged(cur).map(function(l){ return { name: l.name, label: l.label, q: l.q }; }), function(r){ if(posCancelBill(id, r) === false) return; shopToast("Bill cancelled · cancel tickets printed."); stopEditing(); }); }
    }; });
  }

  /* ---- who it is for --------------------------------------
     Folded away, because most counter sales are a token and a
     total. Dine-in and delivery open it themselves, since they
     genuinely cannot go out without a table or a door. */
  function drawWho(){
    var box = el("posWho"), m = POS.mode, bits = "";
    if(m === "dinein"){
      var SP = posSpaces(), busy = posTableBills(), cur = posNorm(POS.table), pick = POS_SPACE;
      if(pick && !SP.some(function(x){ return x.id === pick; })) pick = "";
      bits = '<div class="postbl" id="posTbl">' +
        '<div class="ptsp">' + [["", "All"]].concat(SP.map(function(x){ return [x.id, x.name]; })).map(function(x){ return '<button class="pkchip' + (pick === x[0] ? ' on' : '') + '" data-ptsp="' + esc(x[0]) + '">' + esc(x[1]) + '</button>'; }).join("") + '</div>' +
        SP.filter(function(x){ return !pick || x.id === pick; }).map(function(x){
          return '<div class="ptsec"><small>' + esc(x.name) + '</small><div class="ptgrid">' + x.t.map(function(t){
            var b = busy[posNorm(t[0])], on = posNorm(t[0]) === cur;
            return '<button class="pttab' + (b ? ' busy' : '') + (on ? ' on' : '') + '" data-ptbl="' + esc(t[0]) + '"' + (b ? ' data-ptbill="' + esc(b.id) + '"' : '') + '>' +
              '<b>' + esc(t[0]) + '</b><small>' + (b ? rupee(posBalance(b)) + ' \u00b7 ' + Math.max(0, Math.round((Date.now() - (b.at || Date.now())) / 60000)) + "\u2032" : (t[1] ? t[1] + ' seats' : 'free')) + '</small></button>';
          }).join("") + '</div></div>';
        }).join("") + '</div>' +
        '<input class="fld" id="poTable" autocomplete="off" ' +
               'placeholder="or type the table" value="' + esc(POS.table) + '">';
    } else if(m === "delivery"){
      bits = '<input class="fld" id="poPhone" inputmode="tel" autocomplete="off" ' +
               'placeholder="Phone number" value="' + esc(POS.phone) + '">' +
             '<textarea class="fld" id="poAddr" placeholder="Address — house, landmark, area">' +
               esc(POS.addr) + '</textarea>' +
             '<input class="fld" id="poName" autocomplete="off" ' +
               'placeholder="Name (optional)" value="' + esc(POS.name) + '">';
    } else {
      bits = '<p class="poshint flat">The token is enough. A name only if they ask for one.</p>' +
             '<input class="fld" id="poName" autocomplete="off" ' +
               'placeholder="Name (optional)" value="' + esc(POS.name) + '">';
    }
    box.innerHTML = bits +
      '<input class="fld" id="poNote" autocomplete="off" placeholder="Note for the kitchen" value="' +
        esc(POS.note) + '">';

    [["poTable","table"],["poPhone","phone"],["poName","name"],
     ["poAddr","addr"],["poNote","note"]].forEach(function(p){
      var n = el(p[0]); if(!n) return;
      n.oninput = function(){ POS[p[1]] = n.value; drawGo(); };
    });
    el("posMode").querySelectorAll("[data-mode]").forEach(function(b){
      b.classList.toggle("on", b.dataset.mode === m);
    });
    el("posWhoBox").open = (m !== "takeaway");
    box.querySelectorAll("[data-ptsp]").forEach(function(b){ b.onclick = function(){ POS_SPACE = b.dataset.ptsp; try{ localStorage.setItem("hayat-pos-space", POS_SPACE); }catch(e){} drawWho(); }; });
    box.querySelectorAll("[data-ptbl]").forEach(function(b){ b.onclick = function(){
      if(b.dataset.ptbill && b.dataset.ptbill !== POS.editing){ resume(b.dataset.ptbill); return; }   /* a busy table: add to its bill */
      POS.table = b.dataset.ptbl; drawWho(); drawToken(); drawGo();
    }; });
  }

  /* ---- wiring --------------------------------------------- */
  /* data-tab, data-go, data-var, data-star and data-start are
     all claimed by the document-level click handler in
     index.html - a tab named data-tab here was swallowed by the
     gallery and the counter navigated away mid-order. */
  el("posWrap").querySelectorAll("[data-poscat]").forEach(function(t){
    t.onclick = function(){ pickCat(t.dataset.poscat); };
  });

  el("posMore").onclick = function(){
    var sh = el("posSheet");
    sh.hidden = !sh.hidden;
  };
  el("posSheetX").onclick = function(){ el("posSheet").hidden = true; };
  el("posSheet").addEventListener("mousedown", function(e){
    if(e.target === el("posSheet")) el("posSheet").hidden = true;
  });

  el("posMode").querySelectorAll("[data-mode]").forEach(function(b){
    b.onclick = function(){ POS.mode = b.dataset.mode; drawWho(); drawToken(); drawGo(); };
  });

  el("posClear").onclick = function(){
    find.value = ""; el("posClear").hidden = true;
    drawWhat(); drawGrid(); find.focus();
  };

  var job = null;
  find.addEventListener("input", function(){
    el("posClear").hidden = !find.value;
    clearTimeout(job);
    job = setTimeout(function(){ drawWhat(); drawGrid(); }, 80);
  });
  find.addEventListener("keydown", function(e){
    var list = grid.querySelectorAll("[data-pos]");
    if(e.key === "Escape"){
      e.preventDefault(); find.value = ""; el("posClear").hidden = true;
      drawWhat(); drawGrid(); return;
    }
    if(!find.value.trim()) return;
    if(e.key === "ArrowDown"){ e.preventDefault(); at = Math.min(at + 1, list.length - 1); markGrid(true); return; }
    if(e.key === "ArrowUp"){   e.preventDefault(); at = Math.max(at - 1, 0); markGrid(true); return; }
    if(e.key === "Enter"){     e.preventDefault(); if(list[at]) takeTile(list[at]); return; }
  });

  el("posUndo").onclick = function(){
    if(!POS.lines.length){ shopToast("Nothing to undo."); return; }
    posBump(POS.lines[POS.lines.length - 1].k, -1);
    drawTicket(); drawKot();
  };

  el("posGo").onclick = function(){
    var gs = goState();
    if(!POS.editing && !POS.lines.length){ shopToast("Add what they ordered first."); find.focus(); return; }

    /* ---- changing an open bill ------------------------------
       Additions go out as the next KOT round; anything already
       sent that comes off needs a reason and prints a cancel
       ticket. Every change is kept on the bill. */
    if(POS.editing){
      var id = POS.editing, was = STORE.order(id);
      if(!was){ shopToast("That bill is gone."); stopEditing(); return; }
      if(!gs.ok){ shopToast(gs.why || "No changes."); return; }
      var added = posDelta(POS.lines, POS.base), voids = posVoids(POS.lines, POS.base);
      var picked = kotChosen();
      var finish = function(reason){
        var now = posCommit(id, POS.lines, added, voids, reason, picked, POS.note || "");
        if(!now){ shopToast("Could not save."); return; }
        var bits = [];
        if(added.length) bits.push("KOT #" + now.kotN + " · " + added.reduce(function(n,l){ return n + l.q; }, 0) + " added");
        if(voids.length) bits.push(voids.reduce(function(n,v){ return n + v.d; }, 0) + " cancelled");
        shopToast("Bill " + (now.token ? "#" + now.token : id) + " · " + (bits.join(" · ") || "saved") + " · " + rupee(now.total));
        POS.last = id; stopEditing();
      };
      if(voids.length) posReasonSheet("Take these off?", voids, finish);
      else finish(null);
      return;
    }

    /* ---- a new bill --------------------------------------- */
    if(POS.mode === "dinein" && !String(POS.table).trim()){
      el("posWhoBox").open = true;
      shopToast("Which table?"); var t = el("poTable"); if(t) t.focus(); return;
    }
    if(POS.mode === "delivery"){
      el("posWhoBox").open = true;
      if(!digitsOnly(POS.phone)){ shopToast("A phone number, please."); var p = el("poPhone"); if(p) p.focus(); return; }
      if(!String(POS.addr).trim()){ shopToast("Where is it going?"); var a = el("poAddr"); if(a) a.focus(); return; }
    }

    var token = posNextToken();
    var o = {
      name:  POS.name || "",
      phone: POS.phone || "",
      addr:  POS.mode === "delivery" ? POS.addr
           : POS.mode === "dinein"   ? ("Table " + String(POS.table).trim())
           : ("Takeaway \u00b7 token " + token),
      note:  POS.note || "",
      lines: POS.lines.map(function(l){ var at0 = Date.now(), by0 = posWho(); return Object.assign({}, l, { at: at0, by: by0, rounds: [{ n: 1, q: l.q, at: at0, by: by0 }] }); }),
      total: posSub(),
      source: "counter",
      mode:  POS.mode,
      type:  POS.mode === "delivery" ? "delivery" : "counter",   /* board/settle/day split read type */
      token: token,
      by:    (STORE.me() && STORE.me().name) || "",
      byRole:(STORE.me() && STORE.me().role) || ""
    };
    if(POS.mode === "dinein") o.table = String(POS.table).trim();
    o.kotN = 1;
    o.kots = [{ n: 1, kind: "kot", at: Date.now(), by: o.by, lines: o.lines.map(function(l){ return { k: l.k, name: l.name, label: l.label || "", q: l.q, station: kotStation(l) }; }) }];

    var nid = STORE.place(o);
    if(!nid){ shopToast("Something went wrong."); return; }
    STORE.setStatus(nid, "accepted");
    var placed = STORE.order(nid);
    if(placed && phoneKey(placed.phone)) STORE.rememberCustomer(placed);

    var want = kotChosen();
    if(placed && placed.lines.length && want && want.length) printJob(Object.assign({}, placed, { kotRound: 1 }), "kot", true, want);

    var keepMode = POS.mode;
    POS = posFresh(); POS.mode = keepMode; POS.last = nid;
    drawOpen(); drawWho(); drawTicket(); drawToken(); drawKot();
    find.value = ""; el("posClear").hidden = true;
    drawWhat(); drawGrid(); find.focus();
    shopToast("KOT #1 sent \u00b7 token " + token + " \u00b7 " + rupee(o.total) + ". Bill it from the bar below or from Open bills.");
  };

  /* a cloud update: the open list and the next token move on
     their own, the half-built ticket in front of somebody does not */
  window.__posRefresh = function(){ drawOpen(); drawTicket(); drawToken(); drawKot(); drawPayN(); if(el("posBoard") && POSB.draw) POSB.draw(); if(el("posPaySheet") && POSP.draw) POSP.draw();
    if(POS.mode === "dinein" && el("posTbl") && !isTyping()) drawWho();
    if(!POS_FAV && !POS_CAT && !find.value.trim()) drawGrid(); };   /* the usual is not frozen yet (or the menu changed): refill it */
  /* F2 = every open bill, full screen */
  if(!window.__posF2){ window.__posF2 = true; document.addEventListener("keydown", function(e){ if(e.key === "F2" && el("posWrap")){ e.preventDefault(); posBoard(function(id){ if(window.__posResume) window.__posResume(id); }); } }); }
  window.__posResume = resume;

  /* v297 phone dock: mirrors the panel's total and Send button; the panel itself
     becomes a sheet that slides up (the same elements, so every guard still applies) */
  function syncDock(){
    var g = el("posGo"), b = el("posDockBill"), d = el("posDockGo"), w = el("posDockWhy");
    if(!g || !b || !d) return;
    var tb = el("posTotal").querySelector("b"), ts = el("posTotal").querySelector("span");   /* the panel's own words */
    b.innerHTML = '<b>' + (tb ? tb.textContent : "\u20b90") + '</b><small>' + (ts ? ts.textContent : "0 items") + ' \u00b7 bill ' + (document.body.classList.contains("posbill") ? "\u25be" : "\u25b4") + '</small>';
    d.textContent = g.textContent; d.classList.toggle("off", g.classList.contains("off") || g.disabled);
    var why = (el("posGoWhy").textContent || "").trim(); w.textContent = why; w.hidden = !why;
    /* how many of each size are on the ticket, as a badge on its button (captain app style) */
    var n = {}; (POS.lines || []).forEach(function(l){ if(l.q > 0) n[l.k] = (n[l.k] || 0) + l.q; });
    grid.querySelectorAll(".posdish .postile").forEach(function(t){
      var p = t.dataset.pos.split("|"), k = p[0] + "|" + p.slice(1, -1).join("|");
      if(n[k]) t.setAttribute("data-n", n[k]); else t.removeAttribute("data-n");
    });
  }
  function billSheet(on){ document.body.classList.toggle("posbill", on); syncDock(); }
  el("posDockBill").onclick = function(){ billSheet(!document.body.classList.contains("posbill")); };
  el("posScrim").onclick = function(){ billSheet(false); };
  el("posDockGo").onclick = function(){
    var g = el("posGo");
    if(g.classList.contains("off") || g.disabled){ billSheet(true); return; }   /* say why, where it can be fixed */
    g.click(); setTimeout(syncDock, 60);
  };
  try{ new MutationObserver(syncDock).observe(el("posWrap").querySelector(".posright"), { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:["class","disabled"] }); }catch(e){}
  document.body.classList.remove("posbill");
  if(innerWidth <= 720) find.placeholder = "Search menu\u2026";   /* the phone row also holds Pay a bill and ? */
  function drawPayN(){ var n = posOpenBills().filter(function(o){ return !o.paid && posBalance(o) > 0; }).length, b = el("posPayN"); if(b){ b.textContent = n; b.hidden = !n; } }
  el("posPay").onclick = function(){ posPaySheet(function(id){ billSheet(false); resume(id); }); };
  el("posHelpBtn").onclick = posHelp;
  (function(){ var t = posTipToday(), box = el("posTip"); if(!t || !box) return;
    box.innerHTML = '<span>\ud83d\udca1 ' + esc(t[1]) + '</span><button class="linky" id="posTipX">Got it</button>'; box.hidden = false;
    el("posTipX").onclick = function(){ box.hidden = true; try{ var s = JSON.parse(localStorage.getItem("hayat-pos-tips") || "{}"); s.off = 1; localStorage.setItem("hayat-pos-tips", JSON.stringify(s)); }catch(e){} };
  })();

  drawTabs(); drawWhat(); drawGrid(); drawWho();
  drawOpen(); drawTicket(); drawToken(); drawKot(); syncDock(); drawPayN();
  if(posKbd()) find.focus();   /* a phone keyboard stays down until search is tapped */
  if(!window.__posNoTour) posTour(false);   /* first time for this person on this device */
}

/* The counter is the only page with this layout, so its styles
   ride with it rather than growing app.css by a screen nobody
   else loads. Every colour comes from the palette in app.css,
   so the counter follows the house theme instead of guessing
   at one - the first cut guessed dark and looked wrong on the
   paper skin the restaurant actually runs. */
function posStyle(){
  if(el("posCss")) return;
  var s = document.createElement("style");
  s.id = "posCss";
  s.textContent =
  ".poswrap{max-width:none}" +
  ".poscols{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:18px;align-items:start}" +
  ".posleft{min-width:0}" +

  /* search */
  ".posfindrow{position:relative;margin:0 0 10px}" +
  ".posfind{width:100%;height:52px;padding:0 44px 0 16px;border-radius:var(--r2);" +
    "border:1px solid var(--line2);background:var(--card);color:var(--ink);" +
    "font-family:inherit;font-size:16px;font-weight:600;outline:none}" +
  ".posfind::placeholder{color:var(--muted);font-weight:500}" +
  ".posfind:focus{border-color:var(--gold);box-shadow:0 0 0 3px var(--accentwash2)}" +
  ".posclear{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:34px;height:34px;" +
    "border-radius:50%;border:0;background:var(--soft2);color:var(--muted);font-size:20px;line-height:1;cursor:pointer}" +

  /* the bar: a few, then everything in a sheet */
  ".posbarrow{display:flex;gap:7px;margin:0 0 9px;align-items:center}" +
  ".posbartabs{display:flex;gap:7px;flex:1 1 auto;min-width:0;overflow:hidden;flex-wrap:nowrap}" +
  ".posbartabs .postab{flex:0 0 auto}" +
  ".postab{height:var(--tap);padding:0 16px;border-radius:var(--r2);min-width:0;" +
    "overflow:hidden;text-overflow:ellipsis;" +
    "border:1px solid var(--line);background:var(--card);color:var(--ink);" +
    "font-family:inherit;font-size:var(--t-h3);font-weight:600;cursor:pointer;" +
    "white-space:nowrap;transition:background .15s,border-color .15s}" +
  ".postab:hover{background:var(--soft)}" +
  ".postab.on{background:var(--accentwash);border-color:var(--gold);color:var(--gold2)}" +
  ".postab.more{flex:0 0 auto;color:var(--muted)}" +
  ".postab.more.on{color:var(--gold2)}" +

  /* the one line that says what is below */
  ".poswhat{display:flex;align-items:center;gap:8px;min-height:26px;margin:0 0 8px}" +
  ".poswhat .pwl{font-size:var(--t-small);color:var(--muted);letter-spacing:.2px}" +
  ".poswhat .pwl b{color:var(--ink)}" +
  ".pwchip{height:40px;padding:0 11px;border-radius:999px;border:1px solid var(--line2);" +
    "background:transparent;color:var(--muted);font-family:inherit;font-size:var(--t-small);cursor:pointer}" +
  ".pwchip.on{background:var(--accentwash);border-color:var(--gold);color:var(--gold2);font-weight:700}" +

  /* the grid */
  ".posgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(146px,1fr));gap:10px}" +
  ".postile{min-height:96px;padding:12px;border-radius:var(--r2);cursor:pointer;text-align:left;" +
    "border:1px solid var(--line);background:var(--card);color:var(--ink);" +
    "display:flex;flex-direction:column;gap:3px;justify-content:space-between;" +
    "font-family:inherit;transition:transform .12s,border-color .15s,background .15s}" +
  ".postile:hover{border-color:var(--line2);background:var(--soft3)}" +
  ".postile:active{transform:scale(.97)}" +
  ".postile b{font-size:var(--t-h3);font-weight:650;line-height:1.3}" +
  ".postile .pls{font-size:var(--t-tiny);color:var(--muted);letter-spacing:.3px;text-transform:uppercase}" +
  ".postile .plp{font-size:var(--t-body);font-weight:700;color:var(--gold2)}" +
  ".postile.on{border-color:var(--gold);box-shadow:0 0 0 2px var(--accentwash)}" +
  ".postile.hit{background:var(--accentwash);border-color:var(--gold)}" +
  ".posnone{color:var(--muted);font-size:var(--t-body);padding:14px 2px;margin:0;grid-column:1/-1}" +
  ".posnone.left{padding:10px 2px}" +

  /* the floating full list */
  ".poscatsheet{position:fixed;inset:0;z-index:60;background:var(--veil);" +
    "display:flex;align-items:center;justify-content:center;padding:20px}" +
  ".poscatsheet[hidden]{display:none}" +
  ".poscatbox{width:min(640px,100%);max-height:78vh;overflow:auto;background:var(--card);" +
    "border:1px solid var(--line2);border-radius:var(--r);box-shadow:var(--shadow);padding:16px}" +
  ".poscathead{display:flex;align-items:center;justify-content:space-between;margin:0 0 12px}" +
  ".poscathead b{font-size:var(--t-h2)}" +
  ".poscathead .posclear{position:static;transform:none}" +
  ".poscatgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:8px}" +
  ".poscat{min-height:var(--tap);padding:0 14px;border-radius:var(--r2);border:1px solid var(--line);" +
    "background:transparent;color:var(--ink);font-family:inherit;font-size:var(--t-h3);font-weight:600;" +
    "cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left}" +
  ".poscat:hover{background:var(--soft)}" +
  ".poscat.on{background:var(--accentwash);border-color:var(--gold);color:var(--gold2)}" +
  ".poscat small{color:var(--muted);font-weight:600}" +

  /* the ticket side */
  ".posright{position:sticky;top:12px;display:flex;flex-direction:column;gap:10px}" +
  ".posopenbox{border:1px solid var(--line);border-radius:var(--r2);background:var(--card);padding:0 12px}" +
  ".posopenbox > summary{list-style:none;cursor:pointer;padding:11px 0;font-size:var(--t-small);" +
    "font-weight:700;color:var(--gold2);letter-spacing:.3px;text-transform:uppercase}" +
  ".posopenbox > summary::-webkit-details-marker{display:none}" +
  ".posopenlist{max-height:30vh;overflow:auto;display:flex;flex-direction:column;gap:5px;padding-bottom:11px}" +
  ".posopenrow{display:grid;grid-template-columns:auto 1fr auto auto;gap:8px;align-items:center;" +
    "padding:7px 9px;border-radius:var(--r3);background:var(--soft3);border:1px solid var(--line)}" +
  ".posopenrow.on{border-color:var(--gold);background:var(--accentwash)}" +
  ".posopenrow .pot{font-weight:700;font-size:var(--t-body);color:var(--gold2);min-width:30px}" +
  ".posopenrow .pon{display:flex;flex-direction:column;min-width:0}" +
  ".posopenrow .pon b{font-size:var(--t-small);font-weight:650}" +
  ".posopenrow .pon small{font-size:var(--t-tiny);color:var(--muted)}" +
  ".posopenrow .pov{font-size:var(--t-small);font-weight:700}" +
  ".poedit{height:40px;padding:0 10px;border-radius:var(--r3);border:1px solid var(--line2);" +
    "background:transparent;color:var(--ink);font-family:inherit;font-size:var(--t-tiny);" +
    "font-weight:700;text-transform:uppercase;letter-spacing:.3px;cursor:pointer}" +
  ".poedit:hover{background:var(--soft2)}" +
  ".poexit{margin-left:8px;height:40px;padding:0 10px;border-radius:var(--r3);" +
    "border:1px solid var(--line2);background:transparent;color:var(--muted);" +
    "font-family:inherit;font-size:var(--t-tiny);cursor:pointer}" +
  ".poskot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:32px}" +
  ".poskot .pkl{font-size:var(--t-tiny);text-transform:uppercase;letter-spacing:1px;color:var(--muted)}" +
  ".pkchip{height:40px;padding:0 10px;border-radius:999px;border:1px solid var(--line2);" +
    "background:transparent;color:var(--muted);font-family:inherit;font-size:var(--t-small);cursor:pointer}" +
  ".pkchip.on{background:var(--accentwash);border-color:var(--gold);color:var(--gold2);font-weight:700}" +
  ".pkchip small{opacity:.7;margin-left:2px}" +
  ".poskot .pkn{font-size:var(--t-tiny);color:var(--hot)}" +
  ".postoken{display:flex;align-items:baseline;gap:9px;padding:12px 14px;border-radius:var(--r2);" +
    "background:var(--accentwash2);border:1px solid var(--line)}" +
  ".postoken .ptk{font-size:var(--t-tiny);letter-spacing:1.4px;text-transform:uppercase;color:var(--muted)}" +
  ".postoken b{font-size:30px;line-height:1;color:var(--gold2)}" +
  ".postoken small{margin-left:auto;font-size:var(--t-small);color:var(--muted)}" +
  ".posmode{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}" +
  ".pmode{height:42px;border-radius:var(--r2);border:1px solid var(--line);background:var(--card);" +
    "color:var(--muted);font-family:inherit;font-size:var(--t-small);font-weight:600;cursor:pointer}" +
  ".pmode.on{background:var(--accentwash);border-color:var(--gold);color:var(--gold2)}" +
  ".posticket{max-height:38vh;overflow:auto;display:flex;flex-direction:column;gap:6px}" +
  ".posline{display:grid;grid-template-columns:1fr auto auto;gap:9px;align-items:center;" +
    "padding:8px 10px;border-radius:var(--r3);background:var(--soft3);border:1px solid var(--line)}" +
  ".posline .ptn{display:flex;flex-direction:column;min-width:0}" +
  ".posline .ptn b{font-size:var(--t-body);font-weight:650}" +
  ".posline .ptn small{font-size:var(--t-tiny);color:var(--muted);text-transform:uppercase;letter-spacing:.3px}" +
  ".ptq{display:flex;align-items:center;gap:7px}" +
  ".ptq b{min-width:16px;text-align:center;font-size:var(--t-body)}" +
  ".pq{width:32px;height:32px;border-radius:var(--r3);border:1px solid var(--line2);" +
    "background:transparent;color:var(--ink);font-family:inherit;font-size:17px;line-height:1;cursor:pointer}" +
  ".pq:hover{background:var(--soft2)}" +
  ".ptp{font-weight:700;font-size:var(--t-body);min-width:64px;text-align:right}" +
  ".postotal{display:flex;justify-content:space-between;align-items:baseline;padding-top:10px;" +
    "border-top:1px solid var(--line2);font-size:var(--t-small);color:var(--muted)}" +
  ".postotal b{font-size:24px;color:var(--ink)}" +
  ".posbar{display:grid;grid-template-columns:1fr 1.3fr;gap:8px}" +
  ".posbtn{height:52px;border-radius:var(--r2);border:1px solid transparent;background:var(--gold);" +
    "color:#FFF;font-family:inherit;font-size:var(--t-h3);font-weight:700;cursor:pointer}" +
  ".posbtn:hover{filter:brightness(1.06)}" +
  ".posbtn.ghost{background:transparent;border-color:var(--line2);color:var(--muted)}" +
  ".posbtn.ghost:hover{background:var(--soft);filter:none}" +
  ".poswho{border:1px solid var(--line);border-radius:var(--r2);padding:0 12px;background:var(--card)}" +
  ".poswho > summary{list-style:none;cursor:pointer;padding:12px 0;font-size:var(--t-small);" +
    "font-weight:650;color:var(--muted);letter-spacing:.3px;text-transform:uppercase}" +
  ".poswho > summary::-webkit-details-marker{display:none}" +
  ".poswho[open]{padding-bottom:12px}" +
  ".poswho .fld{margin:0 0 8px}" +
  ".poshint{margin:0;font-size:var(--t-tiny);color:var(--muted);text-align:center;letter-spacing:.3px}" +
  ".poshint.flat{text-align:left;margin:0 0 8px}" +

  "@media(max-width:980px){.poscols{grid-template-columns:1fr}.posright{position:static}" +
    ".posgrid{grid-template-columns:repeat(auto-fill,minmax(124px,1fr))}" +
    ".posbartabs{overflow-x:auto;scrollbar-width:none}" +
    ".posbartabs::-webkit-scrollbar{display:none}}" +
  /* the workflow: go button state, actions, rounds, voids, board, bill, history */
  ".posbtn.off{opacity:.45}" +
  ".kitlist{display:flex;flex-direction:column;gap:8px} .kitrow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;border:1px solid var(--line,#ddd);border-radius:12px;padding:8px 10px} .kitrow .fld{flex:1 1 160px;margin:0} .kchk{display:flex;align-items:center;gap:5px;font-size:13px}" +
  ".posgowhy{font-size:13px;color:var(--warn,#a8701a);min-height:0;margin:4px 2px 0}" +
  ".posacts{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px}" +
  ".posacts .posbtn{flex:0 0 auto;padding:8px 12px;font-size:14px}" +
  ".posbtn.bad{color:#b4452f;border-color:#b4452f}" +
  ".palast{font-size:13px;flex:1 1 100%;color:var(--muted)} .papaid{font-weight:800;color:#2e7d4f}" +
  ".pmeta{grid-column:1/-1;font-size:11.5px;color:var(--muted);margin-top:2px}" +
  ".pnew{font-style:normal;font-weight:800;color:#2e7d4f;margin-left:6px} .pvoid{font-style:normal;font-weight:800;color:#b4452f;margin-left:6px}" +
  ".posline.gone .ptn{text-decoration:line-through;opacity:.6}" +
  ".posboardbtn{width:100%;margin-bottom:6px;font-weight:800}" +
  ".posboard{position:fixed;inset:0;z-index:940;background:var(--bg,#fff);overflow:auto;padding:14px 18px 40px}" +
  ".pbhead{display:flex;flex-wrap:wrap;gap:10px;align-items:center;position:sticky;top:0;background:var(--bg,#fff);padding:6px 0 10px;z-index:2}" +
  ".pbhead>div{flex:1 1 200px} .pbhead b{font-size:24px;display:block} .pbhead small{color:var(--muted)} .pbhead .fld{flex:1 1 260px;max-width:420px;margin:0}" +
  ".pbfil{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}" +
  ".pbgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}" +
  ".pbcard{border:2px solid var(--line,#ddd);border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;background:var(--card,#fff)}" +
  ".pbcard.g{border-color:#2e7d4f} .pbcard.a{border-color:#c0882c} .pbcard.r{border-color:#b4452f}" +
  ".pbtop{display:flex;justify-content:space-between;align-items:baseline} .pbwho{font-size:28px;font-weight:900} .pbage{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}" +
  ".pbcard.g .pbage{color:#2e7d4f} .pbcard.a .pbage{color:#a8701a} .pbcard.r .pbage{color:#b4452f}" +
  ".pbwhere{font-size:13px;color:var(--muted)} .pbamt{font-size:30px;font-weight:900;font-variant-numeric:tabular-nums}" +
  ".pbitems{font-size:13.5px;line-height:1.45}" +
  ".pbtags{display:flex;flex-wrap:wrap;gap:4px} .pbtags span{font-size:11px;font-weight:800;border-radius:999px;padding:2px 8px;background:var(--soft,#f2ede4)} .pbtags .due{background:#f3dfb5} .pbtags .paid{background:#cfe8d8} .pbtags .ed{background:#f2d3cc}" +
  ".pbacts{display:grid;grid-template-columns:repeat(3,1fr);gap:6px} .pbacts .posbtn{padding:10px 6px;font-size:14px}" +
  ".pbmore{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:13px} .linky.bad{color:#b4452f}" +
  ".posbillp{max-width:420px} .posreceipt{background:#fff;color:#111;border:1px dashed #999;border-radius:6px;padding:14px 16px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13.5px}" +
  ".prh{text-align:center;margin-bottom:6px} .prh b{display:block;font-size:20px;letter-spacing:.08em} .prh small{font-size:11px;letter-spacing:.12em;text-transform:uppercase}" +
  ".prr{display:flex;justify-content:space-between;gap:8px} .prr.small{font-size:11.5px;color:#555}" +
  ".pri{display:grid;grid-template-columns:30px 1fr auto;gap:6px;padding:2px 0} .pri small{display:block;font-size:11px;color:#555} .pri .a{text-align:right}" +
  ".prt{display:flex;justify-content:space-between;font-size:20px;font-weight:900;margin-top:4px} .prpaid{text-align:center;background:#111;color:#fff;font-weight:900;padding:4px;margin-top:6px}" +
  ".posrs .posrsl{margin:6px 0 8px} .posrsrow{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line,#ddd)} .posrsc{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}" +
  ".poshist{display:flex;flex-direction:column;gap:2px;max-height:60vh;overflow:auto} .phe{display:grid;grid-template-columns:58px 1fr;gap:8px;padding:7px 0;border-bottom:1px solid var(--line,#ddd)} .phe small{display:block;color:var(--muted);font-size:12px} .pht{font-variant-numeric:tabular-nums;color:var(--muted);font-size:13px}" +
  ".phe.cancel b,.phe.edit b{color:#b4452f} .phe.kot b{color:#1f4d4a} .phe.paid b{color:#2e7d4f}" +
  /* v297: dish cards like the captain app */
  ".posgrid{grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}" +
  ".posdish{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:12px 12px 12px 14px;" +
    "box-shadow:0 1px 2px rgba(27,26,23,.05),0 6px 16px rgba(27,26,23,.05);display:flex;flex-direction:column;gap:10px}" +
  ".posdish .pdn b{display:block;font-size:16px;font-weight:750;line-height:1.25;color:var(--cream)}" +
  ".posdish .pdn small{display:block;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--muted);margin-top:2px}" +
  ".possz{display:grid;grid-template-columns:repeat(auto-fit,minmax(68px,1fr));gap:8px}" +
  ".posdish .postile{min-height:58px;padding:6px 4px;border:0;border-radius:12px;background:var(--card2);" +
    "align-items:center;justify-content:center;text-align:center;gap:1px}" +
  ".posdish .postile .pls{font-size:13px;font-weight:750;color:var(--cream);text-transform:none;letter-spacing:0}" +
  ".posdish .postile .plp{font-size:14px;font-weight:650;color:var(--muted)}" +
  ".posdish .postile:hover{background:var(--soft2)}" +
  ".posdish .postile.on{box-shadow:0 0 0 2px var(--gold)}" +
  ".posdish .postile.hit{background:var(--accentwash)}" +
  ".posdish .postile{position:relative}" +
  ".posdish .postile[data-n]::after{content:attr(data-n);position:absolute;top:-7px;right:-5px;min-width:22px;height:22px;padding:0 6px;" +
    "border-radius:11px;background:var(--gold);color:#fff;font-size:12px;font-weight:800;line-height:22px;box-shadow:0 2px 6px rgba(0,0,0,.18)}" +
  ".posdock,.posscrim{display:none}" +
  /* v298: pay, help, tip, tables, pay sheet, tour */
  ".posfindrow{display:flex;gap:8px;align-items:center}.posfindin{position:relative;flex:1 1 auto;min-width:0;display:block}" +
  ".pospaybtn{flex:0 0 auto;height:52px;padding:0 16px;border-radius:var(--r2);border:1px solid var(--gold);background:var(--accentwash);color:var(--cream);" +
    "font-family:inherit;font-size:15px;font-weight:750;cursor:pointer;display:flex;align-items:center;gap:8px;white-space:nowrap}" +
  ".pospaybtn b{min-width:24px;height:24px;padding:0 7px;border-radius:12px;background:var(--gold);color:#fff;font-size:12.5px;line-height:24px}" +
  ".pospaybtn b[hidden]{display:none}" +
  ".poshelpbtn{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:1px solid var(--line2);background:var(--card);color:var(--muted);font:inherit;font-size:18px;font-weight:800;cursor:pointer}" +
  ".postip{display:flex;align-items:center;gap:10px;margin:0 0 10px;padding:9px 12px;border-radius:12px;background:var(--accentwash2);font-size:13px;color:var(--cream)}" +
  ".postip span{flex:1}.postip[hidden]{display:none}" +
  ".postbl{display:flex;flex-direction:column;gap:10px;margin:0 0 10px}.ptsp{display:flex;gap:6px;flex-wrap:wrap}" +
  ".ptsec small{display:block;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--muted);margin:0 0 6px}" +
  ".ptgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:6px}" +
  ".pttab{min-height:56px;padding:4px;border-radius:12px;border:1px solid var(--line2);background:var(--card);color:var(--cream);font-family:inherit;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px}" +
  ".pttab b{font-size:16px;font-weight:800}.pttab small{font-size:10.5px;color:var(--muted);white-space:nowrap}" +
  ".pttab.busy{background:#F6E7CF;border-color:#D9A85B}.pttab.busy small{color:#8A5A12;font-weight:700}" +
  ".pttab.on{background:var(--pri);border-color:var(--pri);color:var(--onaccent)}.pttab.on small{color:inherit;opacity:.8}" +
  ".pospaywrap{position:fixed;inset:0;z-index:950;background:var(--veil);display:flex;align-items:flex-end;justify-content:center}" +
  ".pospay{width:min(760px,100%);max-height:92vh;overflow:auto;background:var(--bg);border-radius:22px 22px 0 0;padding:14px 14px calc(18px + env(safe-area-inset-bottom,0px))}" +
  "@media(min-width:900px){.pospaywrap{align-items:center}.pospay{border-radius:20px}}" +
  ".ppy-h{display:flex;justify-content:space-between;align-items:center;margin:0 0 10px}.ppy-h b{font-size:22px;display:block}.ppy-h small{color:var(--muted);font-size:13px}" +
  ".ppy-x{width:40px;height:40px;border-radius:50%;border:0;background:var(--soft2);color:var(--cream);font-size:16px;cursor:pointer}" +
  ".ppy-q{margin:0 0 10px;font-size:18px}.ppy-t{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.ppy-t .pkchip{height:38px;padding:0 14px;font-size:15px;font-weight:700}" +
  ".ppy-l{display:flex;flex-direction:column;gap:8px}" +
  ".ppy-r{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:12px;border-radius:16px;background:var(--card);border:1px solid var(--line)}" +
  ".ppy-r.top{border-color:var(--gold);box-shadow:0 0 0 2px var(--accentwash)}" +
  ".ppy-w b{display:block;font-size:19px;font-weight:800;color:var(--cream)}.ppy-w small{display:block;font-size:12px;color:var(--muted)}" +
  ".ppy-i{display:block;font-size:13px;margin-top:4px;color:var(--cream);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
  ".ppy-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.ppy-tags em{font-style:normal;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--soft2);color:var(--muted)}" +
  ".ppy-tags em.due{background:#F3DFB5;color:#7A4F00}.ppy-tags em.part{background:#CFE8D8;color:#1E5C38}" +
  ".ppy-a{display:flex;flex-direction:column;align-items:flex-end;gap:6px}.ppy-a > b{font-size:22px;font-weight:850;color:var(--cream)}" +
  ".ppy-a .posbtn{height:46px;padding:0 16px;font-size:15px}.ppy-s{display:flex;gap:12px}.ppy-hint{font-size:12.5px;color:var(--muted);margin:12px 2px 0}" +
  ".postour{position:fixed;inset:0;z-index:960;pointer-events:none}" +
  ".ptr-spot{position:fixed;border-radius:14px;box-shadow:0 0 0 9999px rgba(15,12,8,.55);transition:all .25s ease}" +
  ".ptr-card{position:fixed;left:50%;transform:translateX(-50%);width:min(360px,calc(100% - 28px));pointer-events:auto;background:var(--card);border-radius:16px;padding:14px 16px;box-shadow:0 14px 40px rgba(0,0,0,.3)}" +
  ".ptr-card small{color:var(--muted);font-size:11.5px;font-weight:700}.ptr-card b{display:block;font-size:18px;margin:2px 0 4px;color:var(--cream)}.ptr-card p{margin:0 0 10px;font-size:14px;color:var(--cream)}" +
  ".ptr-b{display:flex;justify-content:space-between;align-items:center}.ptr-b .posbtn{height:42px;padding:0 18px}" +
  ".poshelp .phl{margin:6px 0 12px;padding-left:20px;display:flex;flex-direction:column;gap:8px;font-size:14px;line-height:1.45}" +
  "@media(max-width:720px){.pospaybtn{height:46px;padding:0 12px;font-size:14px}.posfind{height:46px}.poshelpbtn{width:40px;height:40px}}" +
  "@media(max-width:720px){" +
    ".posgrid{grid-template-columns:1fr;gap:10px}" +
    ".posfindrow{position:sticky;top:0;z-index:5;background:var(--bg);padding:6px 0;margin:0 0 6px}" +
    ".posbarrow{gap:6px}.postab{height:40px;padding:0 13px;border-radius:999px;font-size:14px}" +
    ".poswhat{display:none}" +
    ".poswrap{padding-bottom:120px}" +
    ".posdock{display:grid;grid-template-columns:1fr auto;gap:8px;position:fixed;left:0;right:0;bottom:0;z-index:72;" +
      "padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px));background:var(--card);border-top:1px solid var(--line2);" +
      "box-shadow:0 -8px 24px rgba(27,26,23,.10)}" +
    ".posdock .pdwhy{grid-column:1/-1;font-size:12.5px;font-weight:600;color:var(--hot);margin:0 2px}" +
    ".posdock .pdwhy[hidden]{display:none}" +
    ".pdtot{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;min-height:54px;padding:0 14px;" +
      "border-radius:14px;border:1px solid var(--line2);background:var(--bg);color:var(--cream);font-family:inherit;cursor:pointer}" +
    ".pdtot b{font-size:20px;font-weight:800;line-height:1.1}.pdtot small{font-size:12px;color:var(--muted)}" +
    ".posdock .posbtn{height:54px;min-width:150px;padding:0 18px;border-radius:14px}" +
    ".posright{position:fixed;left:0;right:0;top:auto;bottom:0;z-index:71;max-height:84vh;overflow:auto;background:var(--bg);" +
      "border-radius:22px 22px 0 0;padding:16px 14px calc(96px + env(safe-area-inset-bottom,0px));" +
      "box-shadow:0 -12px 40px rgba(0,0,0,.22);transform:translateY(105%);transition:transform .25s ease;visibility:hidden}" +
    "body.posbill .posright{transform:none;visibility:visible}" +
    "body.posbill .posscrim{display:block;position:fixed;inset:0;z-index:70;background:var(--veil)}" +
    ".posticket{max-height:none}" +
  "}";
  document.head.appendChild(s);
}


function route(p, main){
  REPAINT = null;
  closePanel();                           /* a new page; the order panel belongs to the old one */
  /* cart, checkout, an order: the customer is mid-task. The menu
     search in the header is for browsing and only distracts here. */
  try{ document.body.classList.toggle("inflow",
    /^(cart|checkout|o|quick|orders|seen)$/.test(p[0] || "")); }catch(e){}
  /* the landing carries its own brand row; the header above it is a second one */
  try{ document.body.classList.toggle("onland", !p.length); }catch(e){}
  /* the board owns the window; every other office page does not */
  deskMode(p[0] === "admin",
           p[0] === "admin" && p[1] !== "o" && p[1] !== "riders" &&
           p[1] !== "call" && p[1] !== "cash" && p[1] !== "c" && p[1] !== "menu" && p[1] !== "google" &&
           p[1] !== "print" && p[1] !== "pos");
  rideMode(p[0] === "drive");
  if(p[0] !== "admin") liveWatch(false, main);
  if(p[0] !== "drive") stopPing();      /* never track off the job page */
  if(!p.length && wantsLanding()){
    REPAINT = function(){ viewLanding(main); };
    REPAINT();
    return true;
  }
  if(p[0] === "quick")    { REPAINT = function(){ if(isTyping()) return; viewQuick(main); }; REPAINT(); return true; }
  if(p[0] === "seen")     { REPAINT = function(){ if(isTyping()) return; viewSeeOld(main); }; REPAINT(); return true; }
  if(p[0] === "orders")   { REPAINT = function(){ viewMyOrders(main); }; REPAINT(); return true; }
  if(p[0] === "cart")     { viewCart(main); return true; }
  if(p[0] === "checkout") { viewCheckout(main); return true; }
  if(p[0] === "o")        { REPAINT = function(){ viewOrder(main, p[1]); }; REPAINT(); return true; }
  if(p[0] === "drive")    { REPAINT = function(){ viewDrive(main, p[1]); }; REPAINT(); return true; }
  if(p[0] === "admin"){
    if(p[1] === "riders") { REPAINT = function(){ if(REDIT) return; viewRiders(main); }; REPAINT(); return true; }
    if(p[1] === "call")   { REPAINT = function(){ if(isTyping()) return; viewCall(main); }; REPAINT(); return true; }
    if(p[1] === "cash")   { REPAINT = function(){ if(isTyping()) return; viewCounter(main); }; REPAINT(); return true; }
    /* isTyping() guards the LATER repaints - a cloud update must
       not yank a half-typed table number away. Arriving here is
       not a repaint, so it paints even if a box elsewhere still
       had the caret when the dock was tapped. */
    if(p[1] === "pos")    { REPAINT = function(){ if(isTyping()) return; viewPos(main); }; viewPos(main); return true; }
    if(p[1] === "who")    { REPAINT = function(){ if(isTyping()) return; viewCustomers(main); }; REPAINT(); return true; }
    if(p[1] === "menu")   { REPAINT = function(){ viewMenuAdmin(main); }; REPAINT(); return true; }
    if(p[1] === "google") { REPAINT = function(){ viewGoogleAdmin(main); }; REPAINT(); return true; }
    if(p[1] === "print")  { REPAINT = function(){ viewPrintAdmin(main); }; REPAINT(); return true; }
    if(p[1] === "c" && p[2]) { REPAINT = function(){ viewCustomer(main, p[2]); }; REPAINT(); return true; }
    if(p[1] === "o" && p[2]) { REPAINT = function(){ viewEdit(main, p[2]); }; REPAINT(); return true; }
    REPAINT = function(){ viewAdmin(main); }; REPAINT(); return true;
  }
  return false;
}
/* Everything about the data EXCEPT where the riders are right now.
   If this has not changed since the last paint, the change was a
   ping, and a ping moves a dot; it does not rebuild a page. */
function quietSig(){
  var o = {}, ids = Object.keys(DB.orders);
  for(var i = 0; i < ids.length; i++){
    var x = DB.orders[ids[i]];
    o[ids[i]] = [x.status, x.editedAt, x.paid, x.payMode, x.riderId, x.total, x.lat, x.lng,
                 (x.notes || []).length, x.cancelWhy, x.wantAt, x.doorAt, x.roadKm, x.kitchenAt, x.readyAt, x.trip, x.tripSeq, x.tripN];
  }
  var r = {}, rk = Object.keys(DB.riders);
  for(var j = 0; j < rk.length; j++){
    var y = DB.riders[rk[j]];
    r[rk[j]] = [y.name, y.phone, y.avail, y.off, y.uid, y.claimedAt, y.code];
  }
  var mm = DB.menus || {};
  return JSON.stringify([o, r, Object.keys(DB.customers).length, Object.keys(DB.verify).length,
                         Object.keys(DB.pings).length, mm.layout && mm.layout.at, mm.active && mm.active.id,
                         Object.keys(mm).map(function(k){ return k + ":" + (mm[k] && mm[k].at); }).join(","),
                         Object.keys(DB.crowd || {}).map(function(k){ return DB.crowd[k] && DB.crowd[k].at; }).join(","),
                         POS_LOADED, Object.keys(DB.pos || {}).map(function(k){ return k + ":" + (DB.pos[k] && DB.pos[k].updatedAt); }).join(",")]);  /* the drawer repaints on pos_days */
}
var LASTSIG = "";

function nudgePins(){
  var h = (location.hash || "").replace(/^#\/?/, "").split("/");
  try{
    /* the customer's tracker */
    if(h[0] === "o" && h[1] && TMAP && TDOTS){
      var o = STORE.order(h[1]);
      if(o && o.rLat){
        TDOTS.setLatLng([o.rLat, o.rLng]);
        trackFollow();
        var n = el("trackNote"); if(n) n.innerHTML = trackLine(o);
        wireTrackPin(h[1]);
      }
    }
    /* the office map */
    if(h[0] === "admin" && !h[1] && AMAP){
      var live = STORE.orders();
      ridersOnMap(live).forEach(function(s){
        var m = RMARKS[s.id];
        if(m && s.lat) m.setLatLng([s.lat, s.lng]);
      });
      var box = el("admap"); if(box) riderStrip(box, ridersOnMap(live));
    }
    /* the rider's own line */
    if(h[0] === "drive" && h[1]){
      var job = STORE.order(h[1]); var t = el("gpsTxt"); var d = el("gpsDot");
      if(job && t){ t.textContent = gpsLine(job); if(d) d.classList.toggle("on", !!job.rAt); }
    }
  }catch(e){}
}

/* Seven collections arrive one after another at boot, each firing a
   change. Painting once per collection rebuilt the office map seven
   times. Real changes are coalesced into one paint a beat later. */
var PAINT_DUE = null;
STORE.onChange(callSync);
window.addEventListener("hashchange", callSync);
/* v400 delivery autopilot: tried after every change and every 5 s (a hold running out is not a change) */
STORE.onChange(dispatchSoon);
setInterval(function(){ if(STORE.dispatchSettings().assign){ dispatchTick(); if(Object.keys(DISPATCH_HOLD).some(function(k){ return DISPATCH_HOLD[k].until; }) && /^#\/admin\/?$/.test(location.hash) && ADVIEW !== "map" && !document.querySelector(".sheetwrap")){ LASTSIG = ""; fire(); }   /* the "waiting n min" line counts down */ } }, 5000);
STORE.onChange(function(){
  if(applyMenu()){ LASTSIG = ""; }        /* a menu switch is a repaint, always */
  var sig = quietSig();
  if(sig === LASTSIG){ nudgePins(); return; }
  LASTSIG = sig;
  if(PAINT_DUE) return;
  PAINT_DUE = setTimeout(function(){ PAINT_DUE = null; repaintNow(); }, 250);
  /* a rider signed in on this phone gets told about work wherever
     they are in the RIDER app. The customer app is a different
     front door; a phone that once signed in as a rider must not
     ring like one when its owner is ordering dinner. */
  try{ if(riderApp() && riderPhone()) checkForWork(); }catch(e){}
});

document.addEventListener("click", function(e){
  var a = e.target.closest("[data-add]");
  if(a){
    var p = a.dataset.add.split("|");
    var it = null;
    try{ (window.MENU||[]).forEach(function(c){
      c.items.forEach(function(x){ if(x.id === p[0]) it = x; }); }); }catch(err){}
    addLine(p[0], it ? it.name : p[0], p[1], Number(p[2]));
    repaintRows();
    return;
  }
  var q = e.target.closest("[data-q]");
  if(q){
    var parts = q.dataset.q.split("|");
    bump(parts.slice(0, parts.length-1).join("|"), Number(parts[parts.length-1]));
    if(/^#\/cart/.test(location.hash)) viewCart(document.getElementById("main"));
    else repaintRows();
  }
});

window.addEventListener("hashchange", paintFab);

/* Chrome decides when a site is installable, and tells us late.
   Repaint when it does, so the offer appears rather than waiting
   for the next thing the person happens to tap. */
onOffer(function(){ repaintNow(); });
document.addEventListener("visibilitychange", function(){
  if(document.visibilityState === "visible" && PINGJOB) holdScreen();
});

/* ------------------------------------------------------------
   THE RIDER APP DRIVES ITSELF

   In the customer's app, index.html owns the router and calls
   SHOP.route for the ordering screens. rider.html has no menu
   and no router of its own, so when shop.js finds itself there
   it takes the wheel - and answers only to rider routes. A
   delivery app that can be navigated to a biryani page is not
   a delivery app.
   ------------------------------------------------------------ */
function riderApp(){ return !!window.HAYAT_RIDER_APP; }

/* In the rider's own app there is no menu to go back to, so the
   button should not be there at all. Redirecting it was papering
   over an offer that never made sense on that screen. */
function backToMenu(txt){
  if(riderApp()) return "";
  return '<button class="shopbtn ghost" data-go="#/">' +
         esc(txt || "Back to the menu") + '</button>';
}

if(riderApp()){
  (function(){
    var main = document.getElementById("main");

    var bar = '<div class="ridebar"><b>Hayat \u00b7 website orders</b><a class="sp linky" href="rider.html">\ud83e\uddfe Till orders \u203a</a></div>';   /* v708: the till deliveries are the rider app's main screen */

    function paint(){
      var h = (location.hash || "").replace(/^#\/?/, "");
      var p = h.split("/").filter(Boolean);

      /* the invite link arrives as #join=<phone>: keep the number
         for the sign-in form, then settle on the normal hash */
      var jm = h.match(/^join=(\d+)/);
      if(jm){ try{ sessionStorage.setItem("hayat_join", jm[1]); }catch(e){} }

      /* a rider app has exactly two screens */
      if(p[0] === "drive" && p[1]){
        REPAINT = function(){ viewDrive(main, p[1]); };
      } else {
        REPAINT = function(){ viewDriveHome(main); };
        if(p[0] !== "drive"){ location.replace("#/drive"); }
      }
      stopPing();
      repaintNow();

      /* the bar sits above whatever was just drawn */
      if(main.firstChild && !main.querySelector(".ridebar")){
        main.insertAdjacentHTML("afterbegin", bar);
      }
    }

    window.addEventListener("hashchange", paint);
    document.addEventListener("DOMContentLoaded", paint);
    if(document.readyState !== "loading") paint();

    /* "still here", once a minute while the app is on screen */
    var beat = function(){
      if(document.visibilityState !== "visible") return;
      var me = whoAmI(); if(me) STORE.beat(me.id);
    };
    setInterval(beat, 60000);
    document.addEventListener("visibilitychange", beat);
    setTimeout(beat, 1500);

    /* data-go is how every button in shop.js navigates */
    document.addEventListener("click", function(e){
      var g = e.target.closest && e.target.closest("[data-go]");
      if(!g) return;
      e.preventDefault();
      var to = g.dataset.go;
      /* anything pointing back at the menu means nothing here */
      location.hash = /^#\/drive/.test(to) ? to : "#/drive";
    });
  })();
}

/* ---------- boot ------------------------------------------- */
try{ applyMenu(); }catch(e){}          /* an imported menu, before anything draws */
(function(){
  var cfg = C().firebase;
  if(!cfg || !cfg.projectId) return;          /* demo mode, this browser only */
  connectFirebase(cfg).then(function(){
    console.log("[hayat] orders are live on Firestore");
    fire();
  }).catch(function(e){
    console.warn("[hayat] Firestore did not connect, staying local:", e && e.message);
  });
})();

/* For a category row on a phone: a dish with one price gets Add
   right there; a dish with sizes says Choose and opens. The row
   is a [data-row] so repaintRows() turns Add into a stepper in
   place after the first tap. */
function rowControl(it){
  var ch = choices(it);
  if(ch.length === 1) return '<span class="rowadd" data-row="' + esc(it.id) + '|' +
    esc(ch[0].label) + '">' + addControl(it.id, ch[0].label, ch[0].price) + '</span>';
  return '<span class="rowpick">Choose \u203A</span>';
}

window.SHOP = {
  kmHead: kmHead,                     /* v653: the Kuzhimandi header for the wide menu */
  searchDishes: searchDishes,         /* v657: the forgiving search, for the wide menu too */
  catArt: catArt,                     /* v650: the wall cartoon for a section, used by the wide menu */
  parseMenuCsv: parseMenuCsv,        /* so a test can feed it a file */
  gate: gateRoles,                   /* so a test can knock on the door */
  dockAllows: dockAllows,
  route: route,
  dishButtons: dishButtons,
  rowControl: rowControl,
  repaintRows: repaintRows,
  paintFab: paintFab,
  /* the menu as guests may see it now (active menu, hidden categories/dishes out); index.html reads it at render time */
  liveMenu: function(){ return liveMenu().map(function(c){ return Object.assign({}, c, { items: (c.items || []).filter(onSale) }); })
                                         .filter(function(c){ return c.items.length; }); },
  store: STORE,
  flow: FLOW,
  dispatch: { tick: dispatchTick, order: bestDropOrder, resequence: tripResequence, holds: function(){ return DISPATCH_HOLD; } },   /* test hooks */
  /* test hooks: where a map is looking ('admin' office map, 'track' the customer's), and a person's zoom */
  mapView: function(w){ var m = w === "track" ? TMAP : AMAP; if(!m) return null;
    try{ var c = m.getCenter(); return { lat: c.lat, lng: c.lng, z: m.getZoom(), id: m._leaflet_id, on: document.contains(m.getContainer()) }; }catch(e){ return null; } },
  mapZoom: function(w, dz){ var m = w === "track" ? TMAP : AMAP; if(!m) return false; if(w === "track") TMAP_HAND = true;
    m.setZoom(m.getZoom() + (dz || 1), { animate:false }); return true; }
};
paintFab();

/* After the page is up and doing its job, not before. Nothing on
   screen waits for this and nothing breaks if it never runs. */
try{ setTimeout(pingWhereabouts, 4000); }catch(e){}

})();
