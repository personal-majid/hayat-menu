package co.hayat.phones;

import android.Manifest;
import android.app.Activity;
import android.app.AppOpsManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Pair the phone with a code from the owner app, then tick off what Android must allow. */
public class MainActivity extends Activity {

  private LinearLayout box;
  private final Handler h = new Handler(Looper.getMainLooper());
  private String msg = "";

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    ScrollView sv = new ScrollView(this);
    box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    int p = dp(18);
    box.setPadding(p, p, p, p);
    sv.addView(box);
    setContentView(sv);
  }

  @Override protected void onResume() {
    super.onResume();
    if (Store.get(this).paired()) PhoneService.start(this, true);   // on screen: Android lets the mic start now
    draw();
    h.removeCallbacksAndMessages(null);
    h.postDelayed(new Runnable() { @Override public void run() { draw(); h.postDelayed(this, 2500); } }, 2500);
  }

  @Override protected void onPause() { super.onPause(); h.removeCallbacksAndMessages(null); }

  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

  private TextView text(String s, int sp, boolean bold, int color) {
    TextView t = new TextView(this);
    t.setText(s); t.setTextSize(sp); t.setTextColor(color);
    if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
    t.setPadding(0, dp(6), 0, dp(6));
    box.addView(t);
    return t;
  }

  private Button button(String s, View.OnClickListener on) {
    Button b = new Button(this);
    b.setText(s); b.setAllCaps(false); b.setOnClickListener(on);
    box.addView(b);
    return b;
  }

  private static final int INK = Color.parseColor("#2b2116"), MUTE = Color.parseColor("#7a6a55"), OK = Color.parseColor("#2f7d32"), BAD = Color.parseColor("#b3261e");

  private void row(String label, boolean ok, String btn, View.OnClickListener on) {
    LinearLayout r = new LinearLayout(this);
    r.setOrientation(LinearLayout.HORIZONTAL);
    r.setGravity(Gravity.CENTER_VERTICAL);
    r.setPadding(0, dp(4), 0, dp(4));
    TextView t = new TextView(this);
    t.setText((ok ? "✅ " : "⬜ ") + label); t.setTextSize(16); t.setTextColor(ok ? OK : INK);
    r.addView(t, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
    if (!ok) { Button b = new Button(this); b.setText(btn); b.setAllCaps(false); b.setOnClickListener(on); r.addView(b); }
    box.addView(r);
  }

  private boolean has(String p) { return checkSelfPermission(p) == android.content.pm.PackageManager.PERMISSION_GRANTED; }

  public static boolean notesOn(Context c) {
    String s = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
    return s != null && s.contains(new ComponentName(c, NoteListener.class).flattenToString());
  }

  public static boolean usageOn(Context c) {
    AppOpsManager a = c.getSystemService(AppOpsManager.class);
    int m = Build.VERSION.SDK_INT >= 29 ? a.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), c.getPackageName()) : a.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), c.getPackageName());
    return m == AppOpsManager.MODE_ALLOWED;
  }

  private boolean batteryOk() { return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()); }
  private boolean adminOn() { return getSystemService(android.app.admin.DevicePolicyManager.class).isAdminActive(new ComponentName(this, Admin.class)); }

  private void ask(String... p) { requestPermissions(p, 1); }

  private void open(String action, boolean withPkg) {
    try { Intent i = new Intent(action); if (withPkg) i.setData(Uri.parse("package:" + getPackageName())); startActivity(i); }
    catch (Exception e) { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
  }

  private void draw() {
    // do not redraw while someone types the code
    View f = getCurrentFocus();
    if (f instanceof EditText && box.getChildCount() > 0) return;
    box.removeAllViews();
    Store st = Store.get(this);
    text("Hayat Phones", 26, true, INK);

    if (!st.paired()) {
      text("Shop phone log. Calls, SMS and notifications on this phone go to the owner's Phones page.\n\nOn the owner app: More → 📞 Phones → ＋ Add a phone. Type the 6-digit code here.", 15, false, MUTE);
      EditText code = new EditText(this);
      code.setHint("6-digit code"); code.setInputType(InputType.TYPE_CLASS_NUMBER); code.setTextSize(24);
      box.addView(code);
      button("Pair this phone", v -> pair(code.getText().toString().trim()));
      if (msg.length() > 0) text(msg, 15, false, BAD);
      return;
    }

    boolean dining = "dining".equals(st.role());
    text(st.s("name", "") + " · " + roleName(st.role()), 18, true, INK);
    String last = PhoneService.lastSync == 0 ? "not sent yet" : "last sent " + new SimpleDateFormat("h:mm a", Locale.US).format(new Date(PhoneService.lastSync));
    text("Log: " + PhoneService.state + " · " + last + " · " + st.waiting() + " waiting" + (dining ? " · " + Store.clips(this).size() + " talk pieces waiting" : ""), 14, false, MUTE);
    if (PhoneService.lastErr.length() > 0) text("⚠ " + PhoneService.lastErr, 14, false, BAD);

    text("Android must allow these (once):", 16, true, INK);
    row("Call log (who called, missed calls)", has(Manifest.permission.READ_CALL_LOG), "Allow", v -> ask(Manifest.permission.READ_CALL_LOG));
    row("SMS", has(Manifest.permission.READ_SMS), "Allow", v -> ask(Manifest.permission.READ_SMS));
    row("Contacts (is the number saved?)", has(Manifest.permission.READ_CONTACTS), "Allow", v -> ask(Manifest.permission.READ_CONTACTS));
    if (Build.VERSION.SDK_INT >= 33) row("Show its own notification", has(Manifest.permission.POST_NOTIFICATIONS), "Allow", v -> ask(Manifest.permission.POST_NOTIFICATIONS));
    row("Read notifications (WhatsApp orders)", notesOn(this), "Open", v -> open(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS, false));
    row("Keep running (battery)", batteryOk(), "Open", v -> open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true));
    row("All files access (owner can fetch files)", Cmd.allFiles(this), "Open", v -> {
      try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName()))); }
      catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); } catch (Exception e2) { ask(Manifest.permission.READ_EXTERNAL_STORAGE); } } });
    boolean adm = adminOn();
    row("Block uninstall (device admin)", adm, "Turn on", v -> {
      Intent i = new Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
          .putExtra(android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN, new ComponentName(this, Admin.class))
          .putExtra(android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION, "Stops this phone-log app being removed without the screen lock.");
      try { startActivity(i); } catch (Exception e) { msg = e.getMessage(); }
    });
    if (adm) { Button off = button("Allow uninstall again (turn admin off)", v -> {
      try { getSystemService(android.app.admin.DevicePolicyManager.class).removeActiveAdmin(new ComponentName(this, Admin.class)); } catch (Exception e) { }
      draw();
    }); off.setTextColor(MUTE); }
    if (dining) {
      row("Microphone (table talk)", has(Manifest.permission.RECORD_AUDIO), "Allow", v -> ask(Manifest.permission.RECORD_AUDIO));
      row("App usage (know when the order app is open)", usageOn(this), "Open", v -> open(Settings.ACTION_USAGE_ACCESS_SETTINGS, false));
    }
    text("If \"Allow\" does nothing or says \"Restricted setting\": App info → ⋮ (top right) → Allow restricted settings, then come back.", 13, false, MUTE);
    button("App info", v -> open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true));

    if (dining) {
      JSONObject cfg = st.cfg();
      String mode = cfg.optString("rec", "off");
      String s = "off".equals(mode) ? "Table talk: OFF (the owner turns it on)" :
          "on".equals(mode) ? "Table talk: recording whenever this app runs" :
          "Table talk: recording while " + cfg.optString("app", "the order app") + " is open";
      text(s + (PhoneService.recording ? "\n🎙 Recording now" : ""), 15, true, PhoneService.recording ? BAD : INK);
      if (!PhoneService.micOk && !"off".equals(mode)) text("The mic turns on only after this screen has been opened (Android rule). Open it once after every restart.", 13, false, MUTE);
      text("Staff and customers must be told: a sign at the tables says conversations are recorded to improve service.", 13, false, MUTE);
    }

    button("Send now", v -> { PhoneService.start(this, true); PhoneService.poke(this); });
    Button un = button("Unpair (hold)", v -> msg = "Hold the button to unpair.");
    un.setOnLongClickListener(v -> { st.put("tok", ""); draw(); return true; });
  }

  private static String roleName(String r) {
    switch (r) { case "cashier": return "Cashier phone"; case "delivery": return "Delivery orders phone"; case "dining": return "Dining area phone"; default: return r; }
  }

  private void pair(String code) {
    if (code.length() != 6) { msg = "The code has 6 digits."; draw(); return; }
    msg = "Pairing…"; draw();
    new Thread(() -> {
      Store st = Store.get(this);
      try {
        JSONObject r = Net.postJson(st.url() + "/pair", null, new JSONObject().put("code", code).put("model", Build.MANUFACTURER + " " + Build.MODEL));
        if (r.has("tok") && !r.optBoolean("owner")) {
          st.put("tok", r.getString("tok")); st.put("name", r.optString("name")); st.put("role", r.optString("role"));
          st.put("cfg", r.optJSONObject("cfg") == null ? "{}" : r.getJSONObject("cfg").toString());
          msg = "";
        } else msg = r.optBoolean("owner") ? "That is an owner code, not a phone code." : r.optString("error", "Could not pair");
      } catch (Exception e) { msg = "No connection: " + e.getMessage(); }
      runOnUiThread(() -> { getCurrentFocus(); if (getCurrentFocus() != null) getCurrentFocus().clearFocus(); draw(); if (Store.get(this).paired()) PhoneService.start(this, true); });
    }).start();
  }
}
