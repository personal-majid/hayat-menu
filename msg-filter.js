/* v745 (Majid, 25 Dec: "aren't those messages on phone not properly filtered"). 8 days of the shop's phones: 571 of 650 SMS were bank texts, 40 from
   people; most WhatsApp lines were call status, system notes and Just Dial adverts. One place that says what a message is; phones.html shows People first. */
window.MSGF = (function(){
  var OTP = /\botp\b|one[- ]?time (pass|code)|(verification|security|validation|login|account|confirmation) code|use code \d|code (for login )?is ?:?\s?\d|\bis your (code|login)|do not share (this|it|the code)/i, MONEY = /credited|debited|\ba\/c\b|\bacct?\b|\bupi\b|\bimps\b|\bneft\b|\brtgs\b|avl\.? ?bal|balance|statement|\bemi\b|\bloan\b/i;
  var BANK = /FED(BNK|SMS|BK|MOB)|BNK|BANK|HDFC|ICICI|SBI|AXISB|KOTAK|CANBNK|PNB|IOB|UNIONB|YESB|IDFC|INDUS|KBLBNK|SIBSMS|PAYTM|PHONPE|GPAY|BHRTPE|BHARATP/i;
  var AD = /\b(offer|sale|discount|cashback|win|free|deal|shop now|apply now|limited time|hurry|recharge now|pre-?approved|% off|download (the )?app|click)\b/i;
  /* people · bank · otp · co (a company, not an advert) · ad */
  function sms(m){ var num = String(m.num || ""), d = num.replace(/\D/g, ""), t = m.body || "";
    if(/^sensitive notification content hidden/i.test(t)) return "otp";   /* Android 15+ hides login codes from other apps */
    if(m.box === "chat" && !d && !String(m.name || "").trim()) return "co";
    if(m.box === "out") return "people"; if(m.saved && !BANK.test(num)) return "people";
    if(/^\+?[\d\s-]+$/.test(num) && /[6-9]\d{9}$/.test(d)) return "people";
    if(OTP.test(t)) return "otp"; if(BANK.test(num)) return /-P$/i.test(num) ? "ad" : "bank";
    if(/-P$/i.test(num)) return "ad";   /* India: a sender name ending -P is a promotion */
    if(m.box === "chat") return /[A-Za-z]/.test(m.name || num) && AD.test(t) ? "ad" : "people";
    if(AD.test(t) && !MONEY.test(t)) return "ad"; return "co"; }
  var SYS = /^(ongoing (voice|video) call|(voice|video) call|calling\u2026?|calling\.\.\.|ringing\u2026?|ringing\.\.\.|connecting\u2026?|on hold|checking for new messages|you may have new messages|backup (in progress|complete|paused)|\d+ (new )?messages?( from \d+ chats?)?|\d+ missed (voice |video )?calls?|preparing.*|finishing.*|restoring.*)$/i, SYST = /^(whatsapp( business)?|some messages not sent|message not sent|whatsapp web|backup)$/i;
  var COMP = /just ?dial|airtel|\bjio\b|\bvi\b|zomato|swiggy|indiamart|amazon|flipkart|myntra|meesho|bank|finance|insurance|loan|recharge|foodoor|google|meta|facebook/i;
  /* people · call (missed calls: a person waiting) · ad · sys */
  function wa(n){ var t = String(n.text || "").trim(), ti = String(n.title || "").trim(); if(/missed (voice|video) call/i.test(t)) return "people"; if(SYST.test(ti) || SYS.test(t)) return "sys"; if(/^Hello ,?\s+BEWARE/i.test(t) || COMP.test(ti)) return "ad"; return "people"; }
  var SHOP = /bharatpe|paisa|phonepe|paytm|fedmobile|foodoor|zomato|swiggy|ubereats|hdfc|icici|sbi/i;
  /* wa · shop (money and order apps) · junk (weather, video, phone care, the SMS app's copy) */
  var PAID = /paid you|received|settle|credited|debited|new order|order #|payment (from|of)|\bpaid\b|cancelled|failed/i;
  /* the one OnePlus that joined on 20 Dec sent a set of sample texts: kept (Majid: never delete it), but not shown among real messages */
  function test(x){ return x.dev === 'dbd99b223'; }
  function shopAd(n){ return !PAID.test((n.title || '') + ' ' + (n.text || '')); }
  function app(n){ return /whatsapp/.test(n.app) ? "wa" : SHOP.test(n.app) ? "shop" : "junk"; }
  return { sms: sms, wa: wa, app: app, test: test, shopAd: shopAd, KIND: [["people", "👤 People"], ["bank", "🏦 Bank"], ["otp", "🔑 OTP"], ["co", "🏢 Companies"], ["ad", "📣 Adverts"], ["all", "All"]] };
})();
