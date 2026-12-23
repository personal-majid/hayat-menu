package co.hayat.phones;

import android.content.ContentProviderOperation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Environment;
import android.provider.ContactsContract;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.net.URLEncoder;
import java.nio.file.Files;
import java.util.ArrayList;

/**
 * Runs the commands the owner queues from the Phones page. A command's text
 * answer goes back inside the next /up as results[]; a fetched file is POSTed
 * to /file and the owner downloads it.
 *
 * What files are reachable depends on Android's rules: with "All files access"
 * granted, most of shared storage (Downloads, WhatsApp media, Pictures, the
 * card) can be listed and pulled. Truly protected system files and other apps'
 * private folders are never readable without rooting the phone.
 */
public class Cmd {

  /** run every command the server handed back; put text answers in results[] */
  static void run(Context c, JSONArray cmds, JSONArray results) {
    for (int k = 0; k < cmds.length(); k++) {
      JSONObject o = cmds.optJSONObject(k);
      if (o == null) continue;
      String cid = o.optString("cid"), cmd = o.optString("cmd"), arg = o.optString("arg");
      try {
        String r = one(c, cmd, arg, cid);
        if (r != null) results.put(new JSONObject().put("cid", cid).put("result", r));
      } catch (Throwable e) {
        try { results.put(new JSONObject().put("cid", cid).put("result", "error: " + e.getMessage())); } catch (Exception ignore) { }
      }
    }
  }

  private static String one(Context c, String cmd, String arg, String cid) throws Exception {
    switch (cmd) {
      case "ping": return "pong · " + Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE;
      case "redump": { Store s = Store.get(c); s.put("lastCall", -1); s.put("lastSms", -1); return "sending the WHOLE call log and SMS history again (2,000 a check-in)"; }
      case "files": return list(c, arg);
      case "get": return get(c, arg, cid);
      case "info": return info(c);
      case "update": Upd.check(c, true); return Upd.install(c);   // v514: force a fresh version check, then install silently
      case "uninstall": return uninstall(c);
      case "photos": { int n = Photos.burst(c, Store.get(c), 60); return n < 0 ? "need: photo access (open the app → allow Photos)" : "uploaded " + n + " bill photo(s) — more trickle in on the usual sync"; }
      case "sendsms": return sendSms(c, arg);
      case "savecontacts": return saveContacts(c);
      case "contacts": return pullContacts(c);
      case "robotoff": { Robot r = Robot.me; if (r == null) return "robot was already off"; r.disableSelf(); return "robot turned off — turn it on again on the phone (Accessibility → Hayat Phones)"; }
      case "shot": case "tap": case "hold": case "swipe": case "key": case "type": case "open": case "unlock": return robot(c, cmd, arg, cid);
    }
    return "unknown command: " + cmd;
  }

  /** the folders Android lets us read from, as a starting point */
  private static File root() { return Environment.getExternalStorageDirectory(); }

  private static File at(String path) {
    File base = root();
    if (path == null || path.isEmpty() || path.equals("/")) return base;
    File f = new File(base, path);
    try { if (!f.getCanonicalPath().startsWith(base.getCanonicalPath())) return base; } catch (Exception e) { return base; }
    return f;
  }

  private static String list(Context c, String path) throws Exception {
    if (!allFiles(c)) return "need: All files access (open the app → Allow all files)";
    File d = at(path);
    JSONObject out = new JSONObject().put("path", rel(d));
    if (!d.isDirectory()) { out.put("error", "not a folder"); return out.toString(); }
    File[] fs = d.listFiles();
    JSONArray a = new JSONArray();
    if (fs != null) {
      java.util.Arrays.sort(fs, (x, y) -> x.isDirectory() != y.isDirectory() ? (x.isDirectory() ? -1 : 1) : x.getName().compareToIgnoreCase(y.getName()));
      for (File f : fs) {
        if (f.getName().startsWith(".")) continue;
        a.put(new JSONObject().put("n", f.getName()).put("d", f.isDirectory()).put("sz", f.isFile() ? f.length() : 0).put("at", f.lastModified()));
        if (a.length() >= 400) break;
      }
    }
    return out.put("items", a).toString();
  }

  private static String get(Context c, String path, String cid) throws Exception {
    if (!allFiles(c)) return "need: All files access";
    File f = at(path);
    if (!f.isFile()) return "not a file";
    if (f.length() > 24 * 1024 * 1024) return "too big (" + (f.length() / 1024 / 1024) + " MB; 24 MB max)";
    byte[] bytes = Files.readAllBytes(f.toPath());
    Store st = Store.get(c);
    String meta = new JSONObject().put("fn", f.getName()).put("sz", f.length()).put("ct", mime(f.getName())).toString();
    String q = "?cid=" + cid + "&meta=" + URLEncoder.encode(meta, "UTF-8");
    JSONObject r = Net.post(st.url() + "/file" + q, st.tok(), mime(f.getName()), bytes);
    return r.optBoolean("ok") ? null : "upload failed: " + r.optString("error");   // null: the file result lands via /file
  }

  private static String info(Context c) throws Exception {
    Store s = Store.get(c);
    return new JSONObject().put("model", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE)
        .put("name", s.s("name", "")).put("role", s.role()).put("allFiles", allFiles(c)).put("waiting", s.waiting())
        .put("clips", Store.clips(c).size()).put("storage", root().getFreeSpace() / 1048576 + " MB free").toString();
  }

  static boolean allFiles(Context c) {
    if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
    return c.checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED;
  }

  private static String rel(File f) { try { String b = root().getCanonicalPath(), p = f.getCanonicalPath(); return p.equals(b) ? "" : p.substring(b.length() + 1); } catch (Exception e) { return f.getName(); } }

  private static String mime(String n) {
    n = n.toLowerCase();
    if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
    if (n.endsWith(".png")) return "image/png";
    if (n.endsWith(".mp4")) return "video/mp4";
    if (n.endsWith(".opus") || n.endsWith(".ogg")) return "audio/ogg";
    if (n.endsWith(".m4a")) return "audio/mp4";
    if (n.endsWith(".pdf")) return "application/pdf";
    if (n.endsWith(".txt")) return "text/plain";
    return "application/octet-stream";
  }

  /** robot: do the action, then send a fresh screenshot (null = the picture went up via /file) */
  private static String robot(Context c, String cmd, String arg, String cid) throws Exception {
    PhoneService.fastFor(5 * 60000L);
    Robot r = Robot.me;
    if (r == null) return "need: the robot is off. On the phone: Hayat Phones → \"Remote control (robot)\" → Accessibility → Hayat Phones → On";
    String[] a = arg.split(",");
    boolean ok = true;
    switch (cmd) {
      case "tap": ok = r.tap(Float.parseFloat(a[0]), Float.parseFloat(a[1])); break;
      case "hold": ok = r.hold(Float.parseFloat(a[0]), Float.parseFloat(a[1])); break;
      case "swipe": ok = r.swipe(Float.parseFloat(a[0]), Float.parseFloat(a[1]), Float.parseFloat(a[2]), Float.parseFloat(a[3]), a.length > 4 ? Long.parseLong(a[4]) : 300); break;
      case "key": ok = r.key(arg); break;
      case "type": ok = r.type(arg); break;
      case "unlock": { String u = r.unlock(); ok = !u.startsWith("still") && !u.startsWith("the lock"); if (!ok) { arg = u; } break; }
      case "open": { if ("dial".equals(arg)) { Intent d = new Intent(Intent.ACTION_DIAL); d.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); r.startActivity(d); break; }
        Intent i = c.getPackageManager().getLaunchIntentForPackage(arg); if (i == null) return "no app " + arg; i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); r.startActivity(i); break; }
    }
    if (!"shot".equals(cmd)) Thread.sleep("key".equals(cmd) && "wake".equals(arg) ? 700 : 1100);   // let the screen settle
    int[] wh = new int[2]; String[] err = new String[1];
    byte[] jpg = r.shot(wh, err);
    String did = "shot".equals(cmd) ? "" : (ok ? cmd + " done" : cmd + " did not work" + ("unlock".equals(cmd) ? ": " + arg : "")) + ("type".equals(cmd) && !ok ? " (tap a text box first)" : "");
    if (jpg == null) return (did.isEmpty() ? "" : did + " · ") + "no screenshot: " + err[0];
    Store st = Store.get(c);
    String meta = new JSONObject().put("fn", "screen.jpg").put("sz", jpg.length).put("ct", "image/jpeg").put("w", wh[0]).put("h", wh[1]).put("did", did).toString();
    JSONObject res = Net.post(st.url() + "/file?cid=" + cid + "&meta=" + URLEncoder.encode(meta, "UTF-8"), st.tok(), "image/jpeg", jpg);
    return res.optBoolean("ok") ? null : "upload failed: " + res.optString("error");
  }

  /** v454: the owner removes the app from a phone. Drops "Block uninstall" (an admin app may remove
   *  itself), opens Android's uninstall question and, when the robot is on, taps OK on it. */
  private static String uninstall(Context c) throws Exception {
    try {
      android.app.admin.DevicePolicyManager dpm = (android.app.admin.DevicePolicyManager) c.getSystemService(Context.DEVICE_POLICY_SERVICE);
      android.content.ComponentName adm = new android.content.ComponentName(c, Admin.class);
      if (dpm != null && dpm.isAdminActive(adm)) { dpm.removeActiveAdmin(adm); Thread.sleep(1500); }
    } catch (Exception ignore) { }
    Intent i = new Intent(Intent.ACTION_DELETE, android.net.Uri.parse("package:" + c.getPackageName()));
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    Robot r = Robot.me;
    if (r != null) r.startActivity(i); else c.startActivity(i);
    if (r == null) return "uninstall question is on the phone's screen; someone there must tap OK (remote control is off)";
    for (int k = 0; k < 8; k++) {
      Thread.sleep(700);
      if (r.clickText("OK", "Uninstall", "UNINSTALL", "Delete", "Remove")) return "uninstalling: tapped OK on the phone. It disappears from this page after a while.";
    }
    return "uninstall question opened but OK was not found; use Open the phone screen and tap OK";
  }

  /** v517: the owner asked this phone to send an SMS. arg = "number|message" (the message may contain | too). */
  private static String sendSms(Context c, String arg) {
    if (c.checkSelfPermission(android.Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED)
      return "need: SMS send permission (open the Hayat Cashier app → allow SMS)";
    if (arg == null) return "nothing to send";
    int bar = arg.indexOf('|');
    if (bar < 0) return "bad request (no message)";
    String num = arg.substring(0, bar).trim(), msg = arg.substring(bar + 1);
    if (num.isEmpty() || msg.isEmpty()) return "need a number and a message";
    try {
      android.telephony.SmsManager sm = Build.VERSION.SDK_INT >= 31 ? c.getSystemService(android.telephony.SmsManager.class) : android.telephony.SmsManager.getDefault();
      if (sm == null) return "no SIM / SMS not available on this phone";
      java.util.ArrayList<String> parts = sm.divideMessage(msg);
      if (parts.size() > 1) sm.sendMultipartTextMessage(num, null, parts, null, null);
      else sm.sendTextMessage(num, null, msg, null, null);
      return "SMS sent to " + num + " · " + parts.size() + " part" + (parts.size() > 1 ? "s" : "");
    } catch (Exception e) { return "send failed: " + e.getMessage(); }
  }

  /** v506: fetch the numbers the owner asked to save and write them into this phone's contacts (Google account). */
  private static String saveContacts(Context c) throws Exception {
    if (c.checkSelfPermission(android.Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED
        || c.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED)
      return "need: Contacts permission (open the app → allow Contacts)";
    Store st = Store.get(c);
    JSONObject r = Net.postJson(st.url() + "/pull", st.tok(), new JSONObject());
    JSONArray ppl = r.optJSONArray("people");
    if (ppl == null || ppl.length() == 0) return "nothing to save";
    int saved = 0, already = 0, failed = 0;
    ArrayList<String> names = new ArrayList<>();
    for (int k = 0; k < ppl.length(); k++) {
      JSONObject p = ppl.optJSONObject(k);
      if (p == null) continue;
      String num = p.optString("num", "").replaceAll("[^0-9]", "");
      if (num.length() < 10) { failed++; continue; }
      String name = p.optString("name", "");
      if (name == null || name.trim().isEmpty()) name = "Hayat customer " + num.substring(num.length() - 4);
      if (hasNumber(c, num)) { already++; continue; }
      try {
        ArrayList<ContentProviderOperation> ops = new ArrayList<>();
        ops.add(ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
            .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null)
            .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null).build());
        ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
            .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name).build());
        ops.add(ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
            .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, num)
            .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE).build());
        c.getContentResolver().applyBatch(ContactsContract.AUTHORITY, ops);
        saved++; names.add(name + " · " + num.substring(Math.max(0, num.length() - 10)));
      } catch (Exception e) { failed++; }
    }
    if (saved > 0) savedNote(c, saved, names);
    String list = names.isEmpty() ? "" : ": " + android.text.TextUtils.join(", ", names.subList(0, Math.min(names.size(), 30))) + (names.size() > 30 ? " +" + (names.size() - 30) + " more" : "");
    return "saved " + saved + " to contacts" + (already > 0 ? " · " + already + " already there" : "") + (failed > 0 ? " · " + failed + " failed" : "") + list;
  }

  /** a quiet notification on the phone: which contacts the owner just saved (tap = open Contacts). */
  private static void savedNote(Context c, int n, ArrayList<String> names) {
    try {
      android.app.NotificationManager nm = c.getSystemService(android.app.NotificationManager.class);
      android.app.NotificationChannel ch = new android.app.NotificationChannel("hayat-saved", "Contacts saved by the owner", android.app.NotificationManager.IMPORTANCE_DEFAULT);
      ch.setSound(null, null); nm.createNotificationChannel(ch);
      android.content.Intent open = new android.content.Intent(android.content.Intent.ACTION_VIEW, ContactsContract.Contacts.CONTENT_URI);
      android.app.PendingIntent pi = android.app.PendingIntent.getActivity(c, 7, open, android.app.PendingIntent.FLAG_IMMUTABLE);
      String body = android.text.TextUtils.join("\n", names.subList(0, Math.min(names.size(), 12))) + (names.size() > 12 ? "\n+" + (names.size() - 12) + " more" : "");
      nm.notify(4711, new android.app.Notification.Builder(c, "hayat-saved").setSmallIcon(android.R.drawable.ic_menu_add)
          .setContentTitle("📇 Saved " + n + " new contact" + (n > 1 ? "s" : "") + " on this phone")
          .setContentText(names.get(0) + (n > 1 ? " and " + (n - 1) + " more" : ""))
          .setStyle(new android.app.Notification.BigTextStyle().bigText(body)).setContentIntent(pi).setAutoCancel(true).build());
    } catch (Exception ignore) { }
  }

  /** v509: read this phone's whole address book (name + numbers) and upload it. */
  private static String pullContacts(Context c) throws Exception {
    if (c.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED)
      return "need: Contacts permission (open the app → allow Contacts)";
    Store st = Store.get(c);
    android.database.Cursor cur = c.getContentResolver().query(
        ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
        new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER},
        null, null, null);
    if (cur == null) return "could not read contacts";
    int total = 0, sent = 0; boolean first = true;
    org.json.JSONArray batch = new org.json.JSONArray();
    try {
      while (cur.moveToNext()) {
        String name = cur.getString(0), num = cur.getString(1);
        if (num == null) continue;
        num = num.replaceAll("[^0-9]", "");
        if (num.length() < 6) continue;
        batch.put(new JSONObject().put("num", num).put("name", name == null ? "" : name));
        total++;
        if (batch.length() >= 500) { sent += upContacts(st, batch, first); first = false; batch = new org.json.JSONArray(); }
      }
    } finally { cur.close(); }
    sent += upContacts(st, batch, first);
    return "uploaded " + sent + " contact numbers";
  }

  private static int upContacts(Store st, org.json.JSONArray batch, boolean first) throws Exception {
    if (batch.length() == 0 && !first) return 0;
    JSONObject body = new JSONObject().put("people", batch).put("first", first);
    JSONObject r = Net.postJson(st.url() + "/contacts", st.tok(), body);
    return r.optInt("saved", 0);
  }

  private static boolean hasNumber(Context c, String num) {
    try {
      android.net.Uri u = android.net.Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, android.net.Uri.encode(num));
      android.database.Cursor cur = c.getContentResolver().query(u, new String[]{ContactsContract.PhoneLookup._ID}, null, null, null);
      boolean has = cur != null && cur.moveToFirst();
      if (cur != null) cur.close();
      return has;
    } catch (Exception e) { return false; }
  }
}
