package co.hayat.phones;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Is there a newer Hayat Phones? The GitHub build publishes phones-version.json next to the APK. */
public class Upd {
  public static final String BASE = "https://github.com/personal-majid/hayat-menu/releases/download/phones-latest/";
  public static final String APK = BASE + "hayat-phones.apk";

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
      HttpURLConnection h = (HttpURLConnection) new URL(BASE + "phones-version.json?t=" + System.currentTimeMillis()).openConnection();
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
}
