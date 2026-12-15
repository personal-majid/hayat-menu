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
import android.widget.Toast;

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
    if (wiz) h.postDelayed(this::nextStep, 900);   // back from a settings screen: on to the next one
    else if (Store.get(this).l("wiz0", 0) == 0 && !allSet()) { Store.get(this).put("wiz0", 1); h.postDelayed(this::startWizard, 1200); }   // first open: start the set-up by itself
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
    text("App version " + Upd.mineName(this), 12, false, MUTE);
    if (Upd.waiting(this)) {
      text("⬆ A new version is ready (" + st.s("upd_name", "") + ")." + (st.s("upd_notes", "").length() > 0 ? "\n" + st.s("upd_notes", "") : "")
          + "\n1. Tap Download. 2. Open the downloaded file (from the notification or the Files app). 3. Tap Update. Your pairing and settings stay.", 15, true, OK);
      button("⬇ Download the update", v -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Upd.APK))); } catch (Exception e) { msg = e.getMessage(); } });
    }

    if (!st.paired()) {
      text("Shop phone log. Calls, SMS and notifications on this phone go to the owner's Phones page.\n\nOn the owner app: More → 📞 Phones → ＋ Add a phone. Type the 6-digit code here.", 15, false, MUTE);
      EditText code = new EditText(this);
      code.setHint("6-digit code"); code.setInputType(InputType.TYPE_CLASS_NUMBER); code.setTextSize(24);
      box.addView(code);
      button("Pair this phone", v -> pair(code.getText().toString().trim()));
      if (msg.length() > 0) text(msg, 15, false, BAD);
      if (!allSet()) {
        text("You can allow what the app needs now, before the code:", 14, false, MUTE);
        button(wiz ? "⏳ Setting up… (press Back after each screen)" : "▶ Allow everything, step by step", v -> startWizard());
      }
      return;
    }

    boolean dining = "dining".equals(st.role());
    text(st.s("name", "") + " · " + roleName(st.role()), 18, true, INK);
    String last = PhoneService.lastSync == 0 ? "not sent yet" : "last sent " + new SimpleDateFormat("h:mm a", Locale.US).format(new Date(PhoneService.lastSync));
    text("Log: " + PhoneService.state + " · " + last + " · " + st.waiting() + " waiting" + (dining ? " · " + Store.clips(this).size() + " talk pieces waiting" : ""), 14, false, MUTE);
    if (PhoneService.lastErr.length() > 0) text("⚠ " + PhoneService.lastErr, 14, false, BAD);

    if (!allSet()) {
      Button go = button(wiz ? "⏳ Setting up… (press Back after each screen)" : "▶ Set up everything, step by step", v -> startWizard());
      go.setTextSize(17);
    } else text("✅ Everything is allowed. This phone is fully set up.", 15, true, OK);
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
    row("Install its own updates (owner pushes updates)", Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(), "Allow", v -> open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, true));
    row("Remote control (robot: owner sees the screen, taps)", Robot.on(), "Turn on", v -> open(Settings.ACTION_ACCESSIBILITY_SETTINGS, false));
    if (!Robot.on()) text("Robot: Accessibility → Installed apps / Downloaded apps → Hayat Phones → On → Allow. If it is grey: App info → ⋮ → Allow restricted settings first.", 13, false, MUTE);
    if (dining) {
      row("Microphone (table talk)", has(Manifest.permission.RECORD_AUDIO), "Allow", v -> ask(Manifest.permission.RECORD_AUDIO));
      row("App usage (know when the order app is open)", usageOn(this), "Open", v -> open(Settings.ACTION_USAGE_ACCESS_SETTINGS, false));
    }
    text("If \"Allow\" does nothing, or Android says \"denied access to SMS\" or \"Restricted setting\": App info → ⋮ (top right) → Allow restricted settings, then come back and tap Allow again.", 13, false, BAD);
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

    guide();
    button("Send now", v -> { PhoneService.start(this, true); PhoneService.poke(this); });
    button("Check for an update", v -> { msg = "Checking…"; new Thread(() -> { Upd.check(this, true); msg = Upd.waiting(this) ? "" : "You have the newest version (" + Upd.mineName(this) + ")."; runOnUiThread(this::draw); }).start(); });
    if (msg.length() > 0) text(msg, 14, false, MUTE);
    Button un = button("Unpair (hold)", v -> msg = "Hold the button to unpair.");
    un.setOnLongClickListener(v -> { st.put("tok", ""); draw(); return true; });
  }

  private boolean showGuide = false;
  private String brand() { return (Build.MANUFACTURER + "").toLowerCase(Locale.US); }

  /** tries each settings screen in turn (brand screens move between Android versions) */
  private void openFirst(Intent... L) { for (Intent i : L) { try { startActivity(i); return; } catch (Exception ignore) { } } open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true); }
  private static Intent cmp(String pkg, String cls) { return new Intent().setComponent(new ComponentName(pkg, cls)); }

  /** plain steps so staff can keep the app alive: how it runs, then what to change on THIS brand of phone */
  private void guide() {
    button(showGuide ? "▲ Hide the guide" : "📖 How this app runs · keep it alive (read once)", v -> { showGuide = !showGuide; draw(); });
    if (!showGuide) return;
    boolean bopt = batteryOk();
    text("How it runs", 17, true, INK);
    text("• It works in the background. A small grey notification \"Logging calls, SMS and notifications\" always stays at the top — that notification is the app running. Do not turn it off.\n"
        + "• It sends new calls, SMS and WhatsApp alerts within seconds, and checks in every 2 minutes. If the internet is off it keeps them and sends later.\n"
        + "• It starts by itself after the phone restarts. Swiping it away from recent apps is OK — it comes back in a few seconds.\n"
        + "• Nothing to tap during the day. Only open this screen if the owner says the phone is \"quiet\".", 14, false, INK);
    text("Keep it alive on this phone (" + Build.MANUFACTURER + ")", 17, true, INK);
    row("Battery: Unrestricted / not optimised", bopt, "Fix", v -> open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true));
    String b = brand();
    if (b.contains("samsung")) {
      text("Samsung:\n1. Tap \"Battery settings\" below → Battery → choose Unrestricted.\n2. Settings → Battery (or Device care) → Background usage limits → Never sleeping apps → ＋ → Hayat Phones.\n3. In the same page make sure Hayat Phones is NOT in Sleeping apps or Deep sleeping apps.\n4. Turn off \"Put unused apps to sleep\".", 14, false, INK);
    } else if (b.contains("xiaomi") || b.contains("redmi") || b.contains("poco")) {
      text("Xiaomi / Redmi / POCO:\n1. Tap \"Autostart\" below → turn ON for Hayat Phones.\n2. Tap \"Battery settings\" → Battery saver → No restrictions.\n3. Open recent apps, press and hold Hayat Phones → tap the 🔒 lock.\n4. Security app → Battery → turn off any \"Ultra battery saver\" for this app.", 14, false, INK);
      button("Autostart", v -> openFirst(cmp("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")));
    } else if (b.contains("vivo") || b.contains("iqoo")) {
      text("Vivo / iQOO:\n1. Tap \"Autostart\" below → allow Hayat Phones.\n2. Settings → Battery → Background power consumption management → Hayat Phones → Allow.\n3. Tap \"Battery settings\" → Battery → Unrestricted.\n4. Recent apps → pull Hayat Phones down to lock it.", 14, false, INK);
      button("Autostart", v -> openFirst(cmp("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"), cmp("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager")));
    } else if (b.contains("oppo") || b.contains("realme") || b.contains("oneplus")) {
      text("OPPO / Realme / OnePlus:\n1. Tap \"Battery settings\" below → Battery → Allow background activity ON, Allow auto launch ON (or choose Don't optimise).\n2. Settings → Battery → More settings → turn off \"Optimise battery use\" for Hayat Phones.\n3. Recent apps → tap ⋮ on Hayat Phones → Lock.", 14, false, INK);
      button("Auto launch", v -> openFirst(cmp("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"), cmp("com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity")));
    } else if (b.contains("motorola") || b.contains("google") || b.contains("nokia")) {
      text("This brand is gentle: Battery Unrestricted (above) is enough. Also keep \"Remove permissions if app is unused\" OFF in App info.", 14, false, INK);
    } else {
      text("1. Tap \"Battery settings\" below → Battery → Unrestricted / No restrictions / Don't optimise.\n2. If the phone has Autostart or Auto launch, turn it ON for Hayat Phones.\n3. Lock the app in recent apps if the phone offers it.", 14, false, INK);
    }
    button("Battery settings (App info)", v -> open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true));
    text("Also:\n• Mobile data or Wi-Fi must stay on. Data saver: allow Hayat Phones to use data in the background (App info → Mobile data).\n• Do not use \"Force stop\" or clear its data — that stops it until someone opens it again.\n• After an update, open the app once.\n• More help: dontkillmyapp.com shows every brand.", 13, false, MUTE);
  }

  /* ---------- set-up wizard: opens each setting Android needs, one after another ---------- */
  private boolean wiz = false;
  private long lastStep = 0;
  private final java.util.HashMap<String, Integer> tries = new java.util.HashMap<>();

  private String[] missingPerms() {
    java.util.ArrayList<String> L = new java.util.ArrayList<>();
    L.add(Manifest.permission.READ_CALL_LOG); L.add(Manifest.permission.READ_SMS); L.add(Manifest.permission.READ_CONTACTS);
    if (Build.VERSION.SDK_INT >= 33) L.add(Manifest.permission.POST_NOTIFICATIONS);
    if ("dining".equals(Store.get(this).role())) L.add(Manifest.permission.RECORD_AUDIO);
    java.util.ArrayList<String> out = new java.util.ArrayList<>();
    for (String p : L) if (!has(p)) out.add(p);
    return out.toArray(new String[0]);
  }
  private boolean installOk() { return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(); }
  boolean allSet() {
    boolean dining = "dining".equals(Store.get(this).role());
    return missingPerms().length == 0 && notesOn(this) && batteryOk() && installOk() && Robot.on() && Cmd.allFiles(this) && adminOn() && (!dining || usageOn(this));
  }
  private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }
  private boolean tryStep(String k) { int n = tries.getOrDefault(k, 0); if (n >= 2) return false; tries.put(k, n + 1); return true; }
  private boolean restricted(String k) { return Build.VERSION.SDK_INT >= 33 && tries.getOrDefault(k, 0) == 2; }   // second try: Android 13+ blocks it for sideloaded apps

  void startWizard() { wiz = true; tries.clear(); lastStep = 0; nextStep(); }

  private void nextStep() {
    if (!wiz || isFinishing()) return;
    if (System.currentTimeMillis() - lastStep < 1500) return;
    lastStep = System.currentTimeMillis();
    String[] mp = missingPerms();
    if (mp.length > 0 && tries.getOrDefault("perms", 0) == 1 && tryStep("perms")) {   // refused straight away (e.g. "App was denied access to SMS"): Android's restricted-settings lock
      say("Android locked it. Tap ⋮ (top right) → Allow restricted settings → confirm. Then Permissions → allow SMS, Call logs, Contacts. Then press Back.");
      open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true); return; }
    if (mp.length > 0 && tryStep("perms")) { say("Tap Allow on each question (calls, SMS, contacts, notifications)."); requestPermissions(mp, 7); return; }
    if (!notesOn(this) && tryStep("notes")) {
      if (restricted("notes")) { say("Android blocked it. Tap ⋮ (top right) → Allow restricted settings, then press Back."); open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true); return; }
      say("Find Hayat Phones → turn it ON → Allow. Then press Back."); open(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS, false); return; }
    if (!batteryOk() && tryStep("battery")) { say("Tap Allow so Android never stops Hayat Phones."); open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true); return; }
    if (!installOk() && tryStep("install")) { say("Turn ON \"Allow from this source\" so the owner can push updates. Then press Back."); open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, true); return; }
    if (!Robot.on() && tryStep("robot")) {
      if (restricted("robot")) { say("Android blocked it. Tap ⋮ (top right) → Allow restricted settings, then press Back."); open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true); return; }
      say("Tap Installed / Downloaded apps → Hayat Phones (remote control) → ON → Allow. Then press Back."); open(Settings.ACTION_ACCESSIBILITY_SETTINGS, false); return; }
    if (!Cmd.allFiles(this) && tryStep("files")) {
      say("Turn ON \"Allow access to manage all files\". Then press Back.");
      try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName()))); }
      catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); } catch (Exception e2) { ask(Manifest.permission.READ_EXTERNAL_STORAGE); } }
      return; }
    if ("dining".equals(Store.get(this).role()) && !usageOn(this) && tryStep("usage")) { say("Find Hayat Phones → turn ON usage access. Then press Back."); open(Settings.ACTION_USAGE_ACCESS_SETTINGS, false); return; }
    if (!adminOn() && tryStep("admin")) { say("Tap Activate so the app cannot be removed by mistake."); adminAsk(); return; }
    wiz = false;
    say(allSet() ? "✅ All set. Now open 📖 How this app runs and do the battery steps for this phone." : "Some lines are still not ticked — tap them one by one below.");
    draw();
  }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] g) {
    super.onRequestPermissionsResult(code, p, g); draw();
    if (wiz) { lastStep = 0; h.postDelayed(this::nextStep, 600); }
  }

  private void adminAsk() {
    Intent i = new Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
        .putExtra(android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN, new ComponentName(this, Admin.class))
        .putExtra(android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION, "Stops this phone-log app being removed without the screen lock.");
    try { startActivity(i); } catch (Exception e) { msg = e.getMessage(); }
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
      runOnUiThread(() -> { getCurrentFocus(); if (getCurrentFocus() != null) getCurrentFocus().clearFocus(); draw(); if (Store.get(this).paired()) { PhoneService.start(this, true); h.postDelayed(this::startWizard, 800); } });
    }).start();
  }
}
