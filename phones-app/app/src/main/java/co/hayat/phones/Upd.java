package co.hayat.phones;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageInfo;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Is there a newer Hayat Phones? The GitHub build copies the APK and phones-version.json into the website (apk/). */
public class Upd {
  public static final String BASE = "https://personal-majid.github.io/hayat-menu/apk/";
  public static final String APK = BASE + App.APK;

  public static long mine(Context c) {
    try { PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0); return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode; }
    catch (Exception e) { return 0; }
  }
  public static String mineName(Context c) {
    try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
  }
  /** newest build number seen (0 = not checked yet) */
  public static long latest(Context c) { return Store.get(c).l("upd_code", 0); }
  public static boolean waiting(Context c) { return latest(c) > mine(c); }

  /** call from a background thread; checks at most every 6 h unless forced */
  public static void check(Context c, boolean force) {
    Store st = Store.get(c);
    if (!force && System.currentTimeMillis() - st.l("upd_at", 0) < 6 * 3600000L) return;
    st.put("upd_at", System.currentTimeMillis());
    try {
      HttpURLConnection h = (HttpURLConnection) new URL(BASE + App.VER + "?t=" + System.currentTimeMillis()).openConnection();
      h.setConnectTimeout(15000); h.setReadTimeout(20000); h.setInstanceFollowRedirects(true);
      int code = h.getResponseCode();
      if (code >= 300 && code < 400) {   // github.com -> objects.githubusercontent.com
        String loc = h.getHeaderField("Location"); h.disconnect();
        h = (HttpURLConnection) new URL(loc).openConnection(); h.setConnectTimeout(15000); h.setReadTimeout(20000); code = h.getResponseCode();
      }
      if (code != 200) return;
      InputStream in = h.getInputStream(); ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n;
      while ((n = in.read(buf)) > 0) b.write(buf, 0, n); in.close(); h.disconnect();
      JSONObject j = new JSONObject(b.toString("UTF-8"));
      st.put("upd_code", j.optLong("code", 0)); st.put("upd_name", j.optString("name", "")); st.put("upd_notes", j.optString("notes", ""));
    } catch (Exception ignore) { }
  }

  /** v514: a newer build is waiting, so install it by itself — no prompt, no owner push. Only the silent
   *  path (needs "Install unknown apps" allowed); a failed try is not repeated for 30 min. Runs on every
   *  check-in, so an owner ping / FCM wake triggers it within seconds. */
  static void autoInstall(Context c) {
    if (!waiting(c)) return;
    if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) return;   // can't do it silently
    Store st = Store.get(c);
    long code = latest(c);
    if (st.l("upd_try_code", 0) == code && System.currentTimeMillis() - st.l("upd_try_at", 0) < 30 * 60000L) return;
    st.put("upd_try_code", code); st.put("upd_try_at", System.currentTimeMillis());
    try { install(c); } catch (Exception ignore) { }
  }

  /** the owner pressed "Update" on the Phones page: download the APK and hand it to Android's installer.
   *  Android 12+: once this app installed itself one time, later updates go in without a tap. Otherwise Android
   *  shows its Update screen (the robot can press it). Needs "Install unknown apps" allowed for Hayat Phones. */
  static String install(Context c) throws Exception {
    if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls())
      return "need: on the phone open Hayat Phones → tick \"Install its own updates\" (Install unknown apps → allow)";
    HttpURLConnection h = (HttpURLConnection) new URL(APK).openConnection(); h.setConnectTimeout(20000); h.setReadTimeout(60000);
    int code = h.getResponseCode();
    for (int k = 0; k < 4 && code >= 300 && code < 400; k++) { String loc = h.getHeaderField("Location"); h.disconnect(); h = (HttpURLConnection) new URL(loc).openConnection(); h.setConnectTimeout(20000); h.setReadTimeout(60000); code = h.getResponseCode(); }
    if (code != 200) return "download failed: HTTP " + code;
    PackageInstaller pi = c.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    sp.setAppPackageName(c.getPackageName());
    if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    int id = pi.createSession(sp); long n = 0;
    try (PackageInstaller.Session ss = pi.openSession(id)) {
      try (InputStream in = h.getInputStream(); OutputStream out = ss.openWrite("app.apk", 0, -1)) {
        byte[] buf = new byte[65536]; int r; while ((r = in.read(buf)) > 0) { out.write(buf, 0, r); n += r; } ss.fsync(out);
      }
      int fl = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
      PendingIntent done = PendingIntent.getBroadcast(c, id, new Intent(c, InstallReceiver.class), fl | PendingIntent.FLAG_UPDATE_CURRENT);
      ss.commit(done.getIntentSender());
    }
    h.disconnect();
    Store.get(c).put("upd_msg", "installing");
    return "downloaded " + (n / 1024) + " KB · installing (was " + mineName(c) + "). The phone checks in again with the new version in about a minute"
        + (Robot.on() ? "" : "; if Android asks, someone must tap Update on the phone (turn on the robot to do it from here)") + ".";
  }
}
