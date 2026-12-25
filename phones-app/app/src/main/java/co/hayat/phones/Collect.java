package co.hayat.phones;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CallLog;
import android.provider.ContactsContract;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/** Reads new call-log and SMS rows into the outbox. Each row is read once (by _id). */
public class Collect {

  private static final Map<String, String[]> NAMES = new HashMap<>();   // number -> [name, saved]
  private static final int BACKFILL = 2000;   // most rows a single check-in READS while filling old history (Majid, 23 Dec: was 400); they still go up 400 a request

  static boolean can(Context c, String p) { return c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

  /** a stable id for this phone: ANDROID_ID is the same across a reinstall of an app signed with the same key,
   *  so the server reconnects a reinstalled app to its old record instead of making a duplicate. */
  static String androidId(Context c) {
    try { String a = android.provider.Settings.Secure.getString(c.getContentResolver(), android.provider.Settings.Secure.ANDROID_ID); return a == null ? "" : a; }
    catch (Exception e) { return ""; }
  }

  /** the phone's own number, when a SIM reports it and we have the permission (often empty — only a help to tell phones apart) */
  static String phoneNumber(Context c) {
    try {
      boolean okNum = android.os.Build.VERSION.SDK_INT >= 33 && can(c, Manifest.permission.READ_PHONE_NUMBERS);
      if (!okNum && !can(c, Manifest.permission.READ_PHONE_STATE)) return "";
      android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager) c.getSystemService(Context.TELEPHONY_SERVICE);
      String n = tm == null ? null : tm.getLine1Number();
      return n == null ? "" : n;
    } catch (Exception e) { return ""; }
  }

  /** v524: the SIM cards in this phone: slot, carrier and the number each SIM reports (Indian SIMs often report none -
   *  then the owner types it on the Phones page). acct = the call log's PHONE_ACCOUNT_ID for that SIM, sub = SMS sub_id. */
  static org.json.JSONArray sims(Context c) {
    org.json.JSONArray a = new org.json.JSONArray();
    try {
      if (!can(c, Manifest.permission.READ_PHONE_STATE)) return a;
      android.telephony.SubscriptionManager sm = c.getSystemService(android.telephony.SubscriptionManager.class);
      java.util.List<android.telephony.SubscriptionInfo> L = sm == null ? null : sm.getActiveSubscriptionInfoList();
      Map<Integer, String> acct = new HashMap<>();
      try {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
          android.telecom.TelecomManager tm = c.getSystemService(android.telecom.TelecomManager.class);
          android.telephony.TelephonyManager tel = c.getSystemService(android.telephony.TelephonyManager.class);
          for (android.telecom.PhoneAccountHandle h : tm.getCallCapablePhoneAccounts()) {
            int sub = tel.getSubscriptionId(h);
            if (sub >= 0) acct.put(sub, h.getId());
          }
        }
      } catch (Exception ignore) { }
      if (L != null) for (android.telephony.SubscriptionInfo i : L) {
        int sub = i.getSubscriptionId();
        String num = "";
        try {
          if (android.os.Build.VERSION.SDK_INT >= 33) { if (can(c, Manifest.permission.READ_PHONE_NUMBERS)) num = sm.getPhoneNumber(sub); }
          else num = i.getNumber();
        } catch (Exception ignore) { }
        a.put(new JSONObject().put("slot", i.getSimSlotIndex() + 1).put("sub", sub)
          .put("carrier", String.valueOf(i.getCarrierName() == null ? "" : i.getCarrierName()))
          .put("name", String.valueOf(i.getDisplayName() == null ? "" : i.getDisplayName()))
          .put("num", num == null ? "" : num).put("acct", acct.containsKey(sub) ? acct.get(sub) : ""));
      }
    } catch (Exception e) { try { a.put(new JSONObject().put("err", String.valueOf(e.getMessage()))); } catch (Exception ignore) { } }
    return a;
  }

  /** contact name for a number, "" when the number is not in the phone's contacts (Google contacts sync there) */
  static String[] who(Context c, String num) {
    if (num == null || num.length() < 3) return new String[]{"", "0"};
    String[] hit = NAMES.get(num);
    if (hit != null) return hit;
    String[] r = {"", "0"};
    if (can(c, Manifest.permission.READ_CONTACTS)) {
      Uri u = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(num));
      try (Cursor k = c.getContentResolver().query(u, new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME}, null, null, null)) {
        if (k != null && k.moveToFirst()) r = new String[]{k.getString(0), "1"};
      } catch (Exception ignore) { }
    }
    if (NAMES.size() > 2000) NAMES.clear();
    NAMES.put(num, r);
    return r;
  }

  /* ---------- the caller's name as the NETWORK sends it (CNAP: India's operators show the registered name, no app needed) ----------
   * Majid, 25 Dec: "even the mobile phones give suggested names without any third party app". Two places on the phone hold it:
   *  1. the call log, in a column that differs by maker (cnap_name on many, asserted_display_name from Android 15);
   *  2. the dialer's own ringing / missed-call notification (NoteListener), matched to the call by its time.
   * A name here is never "saved": it goes up with saved=false, so the pages show it as a name nobody typed. */
  private static final String[] NET_NAMES = {"cnap_name", "asserted_display_name", "sec_cnap_name", "caller_name"};
  private static String[] netCols;

  private static synchronized String[] netCols(Context c) {
    if (netCols != null) return netCols;
    java.util.ArrayList<String> hit = new java.util.ArrayList<>(), all = new java.util.ArrayList<>();
    try (Cursor k = c.getContentResolver().query(CallLog.Calls.CONTENT_URI.buildUpon().appendQueryParameter("limit", "1").build(), null, null, null, null)) {
      if (k == null) return new String[0];
      java.util.List<String> have = java.util.Arrays.asList(k.getColumnNames());
      for (String n : NET_NAMES) if (have.contains(n)) hit.add(n);
      for (String n : have) if (n.contains("name") && all.size() < 12) all.add(n);
    } catch (Exception e) { return new String[0]; }                     // ask again next time
    Store.get(c).put("cnCols", android.text.TextUtils.join(",", all));
    return netCols = hit.toArray(new String[0]);
  }

  private static final java.util.regex.Pattern NOT_A_NAME = java.util.regex.Pattern.compile(
      "(?i)\\b(call|calls|calling|dialing|dialling|ringing|connecting|hold|sim|jio|airtel|vodafone|bsnl|vi india|unknown|private|hidden|number|tap|answer|decline|reject|speaker|mute|voicemail|duration|recording|mobile|india)\\b");
  private static final java.util.regex.Pattern SPAM = java.util.regex.Pattern.compile("(?i)\\b(spam|scam|fraud)\\b");

  /** a person's or business's name out of what the dialer wrote; "" when it is a number, a place or a button text */
  static String callerName(CharSequence a) {
    String t = a == null ? "" : a.toString().trim();
    if (t.length() < 2 || t.length() > 60) return "";
    if (SPAM.matcher(t).find()) return "Suspected spam";
    int letters = 0, digits = 0;
    for (int i = 0; i < t.length(); i++) { if (Character.isLetter(t.charAt(i))) letters++; else if (Character.isDigit(t.charAt(i))) digits++; }
    if (letters < 2 || digits >= 5 || NOT_A_NAME.matcher(t).find()) return "";
    return t;
  }

  /** NoteListener: the dialer showed this name at this moment. The last 40 are kept until the call log row is read. */
  static synchronized void ring(Context c, long at, String name) {
    try {
      Store st = Store.get(c);
      org.json.JSONArray a = new org.json.JSONArray(st.s("rings", "[]")), b = new org.json.JSONArray();
      for (int i = Math.max(0, a.length() - 39); i < a.length(); i++) {
        JSONObject o = a.getJSONObject(i);
        if (name.equals(o.optString("n")) && Math.abs(at - o.optLong("t")) < 90000) return;   // the same ring, posted again
        b.put(o);
      }
      st.put("rings", b.put(new JSONObject().put("t", at).put("n", name)).toString());
    } catch (Exception ignore) { }
  }

  /** the one name the dialer showed while this call rang; "" when there was none or two different ones */
  static String ringName(org.json.JSONArray rings, long at) {
    String hit = "";
    for (int i = 0; i < rings.length(); i++) {
      JSONObject o = rings.optJSONObject(i); if (o == null) continue;
      long d = o.optLong("t") - at; String n = o.optString("n");
      if (d < -5000 || d > 60000 || n.length() == 0) continue;
      if (hit.length() > 0 && !hit.equals(n)) return "";
      hit = n;
    }
    return hit;
  }

  static String type(int t) {
    switch (t) {
      case CallLog.Calls.INCOMING_TYPE: return "in";
      case CallLog.Calls.OUTGOING_TYPE: return "out";
      case CallLog.Calls.MISSED_TYPE: return "missed";
      case CallLog.Calls.VOICEMAIL_TYPE: return "voicemail";
      case CallLog.Calls.REJECTED_TYPE: return "rejected";
      case CallLog.Calls.BLOCKED_TYPE: return "blocked";
      case 7: return "elsewhere";   // answered on another device
      default: return "t" + t;
    }
  }

  /** new calls since the last one sent; the first run reaches back over the WHOLE call log,
   *  paged BACKFILL rows per run so one check-in never sends a giant blob. */
  public static int calls(Context c) {
    if (!can(c, Manifest.permission.READ_CALL_LOG)) return 0;
    Store st = Store.get(c);
    String[] net = netCols(c);
    if (net.length > 0 && st.l("cnBack", 0) == 0) { st.put("cnBack", 1); st.put("lastCall", -1); }   // once: read the whole call log again, now with the network's names
    long last = st.l("lastCall", -1);
    String where; String[] args;
    if (last < 0) { where = null; args = null; }                       // first run: the whole call log
    else { where = CallLog.Calls._ID + ">?"; args = new String[]{String.valueOf(last)}; }
    int n = 0; long max = Math.max(last, 0);
    ContentResolver cr = c.getContentResolver();
    String[] base = {CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.PHONE_ACCOUNT_ID, CallLog.Calls.CACHED_NAME};
    String[] cols = java.util.Arrays.copyOf(base, base.length + net.length);
    System.arraycopy(net, 0, cols, base.length, net.length);
    org.json.JSONArray rings; try { rings = new org.json.JSONArray(st.s("rings", "[]")); } catch (Exception e) { rings = new org.json.JSONArray(); }
    long got = st.l("cnGot", 0);
    Cursor k0;
    try { k0 = cr.query(CallLog.Calls.CONTENT_URI, cols, where, args, CallLog.Calls._ID + " ASC"); }
    catch (Exception e) { cols = base; try { k0 = cr.query(CallLog.Calls.CONTENT_URI, base, where, args, CallLog.Calls._ID + " ASC"); } catch (Exception e2) { st.put("err", "calls: " + e2.getMessage()); return 0; } }
    try (Cursor k = k0) {
      while (k != null && k.moveToNext()) {
        if (n >= BACKFILL) break;                                      // the rest come on the next check-in
        long id = k.getLong(0); max = Math.max(max, id);
        String num = k.getString(1);
        String[] w = who(c, num);
        String name = w[0];
        for (int i = 7; name.length() == 0 && i < cols.length; i++) name = callerName(k.getString(i));
        if (name.length() == 0) name = callerName(k.getString(6));
        if (name.length() == 0 && k.getInt(2) != CallLog.Calls.OUTGOING_TYPE) name = ringName(rings, k.getLong(3));
        if (name.length() > 0 && w[0].length() == 0) got++;
        JSONObject o = new JSONObject();
        o.put("id", String.valueOf(id)).put("num", num == null ? "" : num).put("name", name).put("saved", "1".equals(w[1]))
         .put("type", type(k.getInt(2))).put("at", k.getLong(3)).put("dur", k.getLong(4)).put("sim", k.getString(5) == null ? "" : k.getString(5));
        st.add("call", o); n++;
      }
    } catch (Exception e) { st.put("err", "calls: " + e.getMessage()); }
    if (got != st.l("cnGot", 0)) st.put("cnGot", got);
    if (max > 0 || last < 0) st.put("lastCall", max);
    return n;
  }

  /** new SMS (inbox and sent) since the last one sent; first run = the WHOLE inbox/sent,
   *  paged BACKFILL rows per run. */
  public static int sms(Context c) {
    if (!can(c, Manifest.permission.READ_SMS)) return 0;
    Store st = Store.get(c);
    long last = st.l("lastSms", -1);
    String where; String[] args;
    if (last < 0) { where = null; args = null; }                       // first run: the whole message store
    else { where = "_id>?"; args = new String[]{String.valueOf(last)}; }
    int n = 0; long max = Math.max(last, 0);
    String[] cols = {"_id", "address", "type", "date", "body", "sub_id"};   // v524: sub_id = which SIM (not on every phone)
    Cursor k0;
    try { k0 = c.getContentResolver().query(Uri.parse("content://sms"), cols, where, args, "_id ASC"); }
    catch (Exception e) { cols = new String[]{"_id", "address", "type", "date", "body"}; k0 = null; }
    if (k0 == null) {
      try { k0 = c.getContentResolver().query(Uri.parse("content://sms"), cols, where, args, "_id ASC"); }
      catch (Exception e) { st.put("err", "sms: " + e.getMessage()); return 0; }
    }
    final boolean hasSub = cols.length > 5;
    try (Cursor k = k0) {
      while (k != null && k.moveToNext()) {
        if (n >= BACKFILL) break;                                      // the rest come on the next check-in
        long id = k.getLong(0); max = Math.max(max, id);
        int t = k.getInt(2);
        if (t != 1 && t != 2) continue;   // 1 inbox, 2 sent; drafts / failed left out
        String num = k.getString(1);
        String[] w = who(c, num);
        JSONObject o = new JSONObject();
        o.put("id", String.valueOf(id)).put("num", num == null ? "" : num).put("name", w[0]).put("saved", "1".equals(w[1]))
         .put("box", t == 1 ? "in" : "out").put("at", k.getLong(3)).put("body", k.getString(4) == null ? "" : k.getString(4));
        if (hasSub && !k.isNull(5)) o.put("sim", String.valueOf(k.getInt(5)));
        st.add("sms", o); n++;
      }
    } catch (Exception e) { st.put("err", "sms: " + e.getMessage()); }
    if (max > 0 || last < 0) st.put("lastSms", max);
    return n;
  }
}
