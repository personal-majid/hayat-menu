HAYAT WHATSAPP BOT  (Cloudflare Worker "hayat-whatsapp", free plan)
=====================================================================
Live at:  https://hayat-whatsapp.majidkhn.workers.dev
Open that link: "ready": true once the three secrets below are set.

WHAT IT DOES
- Hi / anything -> welcome with 3 buttons: Menu · Order · Location & time.
- Menu -> sections (9 a page + "More sections") -> dishes with prices -> one dish with every size.
  The menu is the WEBSITE's live menu (Firestore menus/active + menus/layout), so a price changed
  in the office menu admin changes in WhatsApp within 10 minutes. Dishes hidden today are not shown.
- Typing a dish ("alfaham mandi", "beef mandi price", even "alfham mandhi") -> that dish's prices. No AI.
- Order -> a button that opens the menu page (map pin, cash/UPI to the rider, live tracking).
  The bot does NOT take orders itself.
- Location -> map pin + hours (from config.js: 11:30 am - 12:30 am) + open / closing soon / closed.
- Real questions ("is it spicy?", "ningal evide aanu?") -> free Workers AI with the live menu, hours and
  address. It may not invent prices or offers. Complaints, parties, bookings, "talk to a person" ->
  hand-off to staff (below).
- Talk to staff:
    bot on its OWN number  -> "Chat with staff" button opens the shop WhatsApp (8296 786 116).
    bot on the SHOP number -> bot goes quiet for that customer for 2 hours so staff reply in the app;
                              a staff reply from the app also quiets it; "menu" brings it back.
  + a Telegram alert to the owner chat when TG_TOKEN is set.

COST
- Meta: free. The bot only REPLIES to customers who message first (service conversations are free);
  it never sends templates or starts chats.
- Cloudflare: Workers free plan + Workers AI free 10,000 neurons a day, SHARED with the bill reader and
  anything else on the account. One AI answer is about 120 neurons. On 18 Dec 2026 the day's free
  allocation was already used up when this was tested, so expect AI answers to stop on some days.
  The buttons and dish lookups never need AI and keep working. Never move to a paid plan for this.

IMPORTANT BEFORE USING THE SHOP NUMBER (8296 786 116)
That number is in the WhatsApp Business APP on the shop phone. Registering a number on the Cloud API
normally REMOVES it from the app. Meta's "coexistence" (keep the app + the API together) exists, but
Meta only offers it through its Embedded Signup flow, which this setup has not been checked against.
So: START WITH META'S FREE TEST NUMBER (step 1), try it, and decide about the shop number later.

SET UP (Majid, once, about 20 minutes)
1. developers.facebook.com -> My Apps -> Create app -> type "Business" -> name "Hayat WhatsApp"
   -> add the product "WhatsApp" -> it gives a free TEST number and a temporary access token (24 h).
   In "API Setup" add your own phone as a recipient (you can message the test number from it).
2. Secrets (in this folder; type the values yourself - they never go in the repo or chat):
     npx.cmd wrangler secret put WA_VERIFY_TOKEN   -> any word you make up, e.g. hayat-wa-2026
     npx.cmd wrangler secret put WA_APP_SECRET     -> App settings -> Basic -> App secret
     npx.cmd wrangler secret put WA_TOKEN          -> the access token from API Setup
                                                     (for good: Business settings -> System users ->
                                                      add -> Generate token with whatsapp_business_messaging,
                                                      it does not expire)
3. Meta app -> WhatsApp -> Configuration -> Webhook -> Edit:
     Callback URL   https://hayat-whatsapp.majidkhn.workers.dev
     Verify token   the same word as WA_VERIFY_TOKEN  -> Verify and save
   Then "Webhook fields" -> Subscribe to "messages" (and "smb_message_echoes" if it is listed).
4. Send "hi" to the test number from your phone. You should get the welcome with three buttons.

OPTIONAL
- Telegram alert on hand-off: TG_TOKEN secret (same as hayat-traffic) + the chat already in settings/telegram.
- Firestore settings/wa_bot {on:false} switches the bot off (silent); {note:"..."} adds facts for the AI
  (e.g. "Family room upstairs. Parking for 20 cars.").
- MODEL secret/var = another Workers AI model id (default @cf/meta/llama-3.3-70b-instruct-fp8-fast).
- settings/wa_health = counts per day (in, out, ai, aiFail, dish, staff, last error). No numbers, no texts.

PRIVACY
Chat memory (last 6 turns, seen ids, quiet time) is in Cloudflare KV "hayat-wa-chats", deleted after
3 days. Nothing from a chat is written to Firestore (its rules are open).

TRY IT ON THIS PC FIRST (no Meta account, no secrets, nothing sent)
Double-click WA-LOCAL.bat (or: node cloudflare/whatsapp/local.mjs). Type like a customer; a number taps a button.
Uses the real live menu + config.js. AI is off there, so questions get the buttons (same as when the free AI runs out).
Set WA_SHOP=1 to pretend the bot is on the shop number (Talk to staff -> bot goes quiet).

TEST
node cloudflare/whatsapp/test.mjs  -> 34 checks offline (reads the live menu, fakes every write).
