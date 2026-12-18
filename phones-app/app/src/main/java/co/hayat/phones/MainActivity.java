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
import android.app.AlertDialog;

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

  private boolean diningAdmin = false;
  private int titleTaps = 0;

  /** v456: the dining-phone screen customers see. */
  private void drawWelcome(Store st) {
    TextView tt = text("Welcome to Hayat Restaurant", 26, true, INK);
    tt.setGravity(Gravity.CENTER);
    tt.setOnClickListener(v -> { if (++titleTaps >= 5) { diningAdmin = true; titleTaps = 0; draw(); } });
    TextView sub = text("Fish & Mandi", 16, false, MUTE); sub.setGravity(Gravity.CENTER);
    Button menu = button("🍽  View our menu", v -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://personal-majid.github.io/hayat-menu/"))); } catch (Exception e) { msg = e.getMessage(); } });
    menu.setTextSize(19);
    TextView soon = text("More coming soon", 16, true, MUTE); soon.setGravity(Gravity.CENTER); soon.setPadding(0, dp(24), 0, dp(6));
  }

  private void draw() {
    // do not redraw while someone types the code
    View f = getCurrentFocus();
    if (f instanceof EditText && box.getChildCount() > 0) return;
    box.removeAllViews();
    Store st = Store.get(this);
    text(App.NAME, 26, true, INK);
    text("App version " + Upd.mineName(this), 12, false, MUTE);
    // v514: updates install by themselves (silently, from the owner's ping). No prompt, nothing for the user to tap.
    if (Upd.waiting(this)) text("⬆ Updating by itself to " + st.s("upd_name", "") + "… nothing to do here.", 12, false, MUTE);

    if (!st.paired()) {   // v438: no code — the phone joins by itself; the owner picks its job on the Phones page
      text("Connecting this phone to the owner's Phones page…", 16, true, INK);
      if (msg.length() > 0) { text(msg, 15, false, BAD); button("Try again", v -> join()); }
      else if (!joining) h.post(this::join);
      if (!allSet()) {
        text("While it connects, allow what the app needs:", 14, false, MUTE);
        button(wiz ? "⏳ Setting up… (press Back after each screen)" : "▶ Allow everything, step by step", v -> startWizard());
        nextBox();
      }
      return;
    }

    boolean dining = "dining".equals(st.role());
    // v456: a dining phone shows a friendly restaurant screen, not the technical log UI. Opening the app
    // still turns the mic on (onResume → PhoneService.start). The owner reaches the setup by tapping the
    // welcome title five times.
    if (dining && !diningAdmin) { drawWelcome(st); return; }

    text(st.s("name", "") + " · " + roleName(st.role()), 18, true, INK);
    String last = PhoneService.lastSync == 0 ? "not sent yet" : "last sent " + new SimpleDateFormat("h:mm a", Locale.US).format(new Date(PhoneService.lastSync));
    text("Log: " + PhoneService.state + " · " + last + " · " + st.waiting() + " waiting" + (dining ? " · " + Store.clips(this).size() + " talk pieces waiting" : ""), 14, false, MUTE);
    if (PhoneService.lastErr.length() > 0) text("⚠ " + PhoneService.lastErr, 14, false, BAD);

    if (!allSet()) {
      Button go = button(wiz ? "⏳ Setting up… (press Back after each screen)" : "▶ Set up everything, step by step", v -> startWizard());
      go.setTextSize(17);
    } else text("✅ Everything is allowed. This phone is fully set up.", 15, true, OK);
    nextBox();
    text("Android must allow these (once):", 16, true, INK);
    row("Call log (who called, missed calls)", has(Manifest.permission.READ_CALL_LOG), "Allow", v -> ask(Manifest.permission.READ_CALL_LOG));
    row("SIM numbers (which number a call or SMS came to)", has(Manifest.permission.READ_PHONE_STATE), "Allow", v -> ask(Build.VERSION.SDK_INT >= 33 ? new String[]{Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_PHONE_NUMBERS} : new String[]{Manifest.permission.READ_PHONE_STATE}));
    row("Contacts (is the number saved?)", has(Manifest.permission.READ_CONTACTS), "Allow", v -> ask(Manifest.permission.READ_CONTACTS));
    if (App.CASH) {   // v455 Hayat Cashier
      row("SMS (bank and UPI messages)", has(Manifest.permission.READ_SMS), "Allow", v -> { if (tries.getOrDefault("sms1", 0) == 0) { tries.put("sms1", 1); ask(Manifest.permission.READ_SMS); } else guideSms(); });
      row("Photos (bill pictures from the camera)", has(PHOTO), "Allow", v -> ask(PHOTO));
    }
    if (Build.VERSION.SDK_INT >= 33) row("Show its own notification", has(Manifest.permission.POST_NOTIFICATIONS), "Allow", v -> ask(Manifest.permission.POST_NOTIFICATIONS));
    row("Read notifications (WhatsApp orders)", notesOn(this), "How", v -> guideNotes());
    row("Keep running (battery)", batteryOk(), "Open", v -> open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true));
    if (!App.CASH) {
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
    }
    row("Install its own updates (owner pushes updates)", Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(), "Allow", v -> open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, true));
    if (!App.CASH) {
    row("Remote control (robot: owner sees the screen, taps)", Robot.on(), "How", v -> guideRobot());
    row("Microphone (table talk + live listening)", has(Manifest.permission.RECORD_AUDIO), "Allow", v -> ask(Manifest.permission.RECORD_AUDIO));
    }
    if (dining && !App.CASH) {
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
    button("Check for an update", v -> { msg = "Checking…"; new Thread(() -> { Upd.check(this, true); Upd.autoInstall(this); msg = Upd.waiting(this) ? "Updating by itself…" : "You have the newest version (" + Upd.mineName(this) + ")."; runOnUiThread(this::draw); }).start(); });
    if (msg.length() > 0) text(msg, 14, false, MUTE);
    Button un = button("Connect again as a new phone (hold)", v -> msg = "Hold the button to connect again.");
    un.setOnLongClickListener(v -> { st.put("tok", ""); msg = ""; draw(); return true; });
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
      text("Samsung:\n1. Tap \"Battery settings\" below → Battery → choose Unrestricted.\n2. Settings → Battery (or Device care) → Background usage limits → Never sleeping apps → ＋ → " + App.NAME + ".\n3. In the same page make sure " + App.NAME + " is NOT in Sleeping apps or Deep sleeping apps.\n4. Turn off \"Put unused apps to sleep\".", 14, false, INK);
    } else if (b.contains("xiaomi") || b.contains("redmi") || b.contains("poco")) {
      text("Xiaomi / Redmi / POCO:\n1. Tap \"Autostart\" below → turn ON for " + App.NAME + ".\n2. Tap \"Battery settings\" → Battery saver → No restrictions.\n3. Open recent apps, press and hold " + App.NAME + " → tap the 🔒 lock.\n4. Security app → Battery → turn off any \"Ultra battery saver\" for this app.", 14, false, INK);
      button("Autostart", v -> openFirst(cmp("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")));
    } else if (b.contains("vivo") || b.contains("iqoo")) {
      text("Vivo / iQOO:\n1. Tap \"Autostart\" below → allow " + App.NAME + ".\n2. Settings → Battery → Background power consumption management → " + App.NAME + " → Allow.\n3. Tap \"Battery settings\" → Battery → Unrestricted.\n4. Recent apps → pull " + App.NAME + " down to lock it.", 14, false, INK);
      button("Autostart", v -> openFirst(cmp("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"), cmp("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager")));
    } else if (b.contains("oppo") || b.contains("realme") || b.contains("oneplus")) {
      text("OPPO / Realme / OnePlus:\n1. Tap \"Battery settings\" below → Battery → Allow background activity ON, Allow auto launch ON (or choose Don't optimise).\n2. Settings → Battery → More settings → turn off \"Optimise battery use\" for " + App.NAME + ".\n3. Recent apps → tap ⋮ on " + App.NAME + " → Lock.", 14, false, INK);
      button("Auto launch", v -> openFirst(cmp("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"), cmp("com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity")));
    } else if (b.contains("motorola") || b.contains("google") || b.contains("nokia")) {
      text("This brand is gentle: Battery Unrestricted (above) is enough. Also keep \"Remove permissions if app is unused\" OFF in App info.", 14, false, INK);
    } else {
      text("1. Tap \"Battery settings\" below → Battery → Unrestricted / No restrictions / Don't optimise.\n2. If the phone has Autostart or Auto launch, turn it ON for " + App.NAME + ".\n3. Lock the app in recent apps if the phone offers it.", 14, false, INK);
    }
    button("Battery settings (App info)", v -> open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true));
    text("Also:\n• Mobile data or Wi-Fi must stay on. Data saver: allow " + App.NAME + " to use data in the background (App info → Mobile data).\n• Do not use \"Force stop\" or clear its data — that stops it until someone opens it again.\n• After an update, open the app once.\n• More help: dontkillmyapp.com shows every brand.", 13, false, MUTE);
  }

  /* ---------- clear steps that stay on screen (a toast vanished after 3 s) ---------- */
  private static final String UNLOCK = "A. UNLOCK FIRST (once per app)\n"
      + "1. Tap \"Unlock first\" below. App info for " + App.NAME + " opens.\n"
      + "2. Tap ⋮ (three dots, top right corner).\n"
      + "3. Tap \"Allow restricted settings\" and confirm with your fingerprint / PIN.\n"
      + "4. Press Back to come back here.\n"
      + "No ⋮ menu or no such line? Do part B once first: Android shows \"Restricted setting\" — tap OK — and then the line appears in ⋮.\n\n";

  private void guide(String title, String steps, String openLabel, Runnable go) {
    try {
      new AlertDialog.Builder(this).setTitle(title).setMessage(steps)
          .setPositiveButton(openLabel, (d, w) -> go.run())
          .setNeutralButton("Unlock first", (d, w) -> open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true))
          .setNegativeButton("Later", (d, w) -> { wiz = false; draw(); })
          .setCancelable(false).show();
    } catch (Exception e) { go.run(); }
  }

  private String accPath() {
    String b = brand();
    if (b.contains("samsung")) return "Tap \"Installed apps\" (older phones: \"Installed services\").";
    if (b.contains("xiaomi") || b.contains("redmi") || b.contains("poco")) return "Tap \"Downloaded apps\" (some phones: \"Installed services\"). If you land in Settings, go Additional settings → Accessibility.";
    if (b.contains("vivo") || b.contains("iqoo")) return "Tap \"Downloaded services\" (or \"Installed services\"). On some phones: Shortcuts & accessibility → Accessibility first.";
    if (b.contains("oppo") || b.contains("realme") || b.contains("oneplus")) return "Tap \"Downloaded apps\" (or \"Installed apps\"). On some phones: Additional settings → Accessibility first.";
    return "Tap \"Downloaded apps\" (other names: \"Installed apps\", \"Installed services\"). Scroll down if you do not see it.";
  }

  /** always on screen: the first thing still missing, with full steps and its buttons */
  private void nextBox() {
    String t = null, steps = null, lab = null; Runnable go = null;
    String[] mp = missingPerms();
    if (mp.length > 0) {   // v520: name exactly what is missing; first tap asks Android (it grants the rest of an allowed group without a question), then App info
      t = "Next: allow " + permNames(mp);
      steps = "Tap the button and tap Allow on each question.\n(If App info already says Allowed: Android counts \"send SMS\", \"change contacts\" and \"all photos\" separately. One tap here fixes it.)\n\nStill showing after that?\n\n" + smsSteps();
      lab = "Allow now"; final String[] mm = mp;
      go = () -> { int n = tries.getOrDefault("nb", 0); tries.put("nb", n + 1); if (n < 2) requestPermissions(mm, 9); else open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true); };
    }
    else if (!notesOn(this)) { t = "Next: notification access"; steps = notesSteps(); lab = "Open notification access"; go = () -> open(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS, false); }
    else if (!App.CASH && !Robot.on()) { t = "Next: remote control (robot)"; steps = robotSteps(); lab = "Open Accessibility"; go = () -> open(Settings.ACTION_ACCESSIBILITY_SETTINGS, false); }
    else if (!batteryOk()) { t = "Next: keep running (battery)"; steps = "1. Tap the button.\n2. Tap Allow.\n3. Then tap 📖 How this app runs below for your phone's battery steps."; lab = "Allow"; go = () -> open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true); }
    else if (!installOk()) { t = "Next: allow updates from the owner"; steps = "1. Tap the button.\n2. Switch ON \"Allow from this source\".\n3. Press Back."; lab = "Open"; go = () -> open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, true); }
    if (t == null) return;
    LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL);
    int p = dp(12); c.setPadding(p, p, p, p); c.setBackgroundColor(Color.parseColor("#fff4d6"));
    TextView h1 = new TextView(this); h1.setText("👉 " + t); h1.setTextSize(18); h1.setTypeface(Typeface.DEFAULT_BOLD); h1.setTextColor(INK); c.addView(h1);
    TextView b = new TextView(this); b.setText(steps); b.setTextSize(15); b.setTextColor(INK); b.setLineSpacing(0, 1.15f); b.setPadding(0, dp(6), 0, dp(6)); c.addView(b);
    Button u = new Button(this); u.setText("A. Unlock first (App info → ⋮ → Allow restricted settings)"); u.setAllCaps(false); u.setOnClickListener(v -> open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true)); c.addView(u);
    final Runnable g = go; Button o = new Button(this); o.setText("B. " + lab); o.setAllCaps(false); o.setTextSize(17); o.setOnClickListener(v -> g.run()); c.addView(o);
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT); lp.setMargins(0, dp(8), 0, dp(10));
    box.addView(c, lp);
  }

  private String robotSteps() { return "Lets the owner see this screen and tap it from the PC.\n\n" + UNLOCK
        + "B. TURN ON\n1. Tap \"Open Accessibility\".\n2. " + accPath() + "\n3. Tap \"" + App.NAME + " (remote control)\".\n4. Switch it ON, then tap Allow / OK on the warning.\n5. Press Back until you are in " + App.NAME + ". The line shows ✅.\n\nSwitch grey, or a \"Restricted setting\" box? Do part A, then B again."; }
  private String notesSteps() { return "Lets the app log WhatsApp messages and missed WhatsApp calls.\n\n" + UNLOCK
        + "B. TURN ON\n1. Tap \"Open notification access\".\n2. Find \"" + App.NAME + "\" in the list and switch it ON.\n3. Tap Allow on the warning.\n4. Press Back to come back here.\n\n"
        + (brand().contains("samsung") ? "By hand on Samsung: Settings → Notifications → Advanced settings → Notification access." : "By hand: Settings → Apps → Special app access → Notification access."); }
  private String smsSteps() { return "If Android said \"denied access to SMS\", that is its lock for apps not from the Play Store.\n\n" + UNLOCK
        + "B. ALLOW\n1. Tap \"Open App info\".\n2. Tap Permissions.\n3. " + (App.CASH ? "SMS → Allow. Photos → Allow. " : "") + "Call logs → Allow. Contacts → Allow. Notifications → Allow.\n4. Press Back to come back here."; }

  void guideRobot() { guide("Turn on remote control (robot)", robotSteps(), "Open Accessibility", () -> open(Settings.ACTION_ACCESSIBILITY_SETTINGS, false)); }
  void guideNotes() { guide("Allow notification access", notesSteps(), "Open notification access", () -> open(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS, false)); }
  void guideSms() { guide("Allow call log and contacts", smsSteps(), "Open App info", () -> open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true)); }

  /* ---------- set-up wizard: opens each setting Android needs, one after another ---------- */
  private boolean wiz = false;
  private long lastStep = 0;
  private final java.util.HashMap<String, Integer> tries = new java.util.HashMap<>();

  static final String PHOTO = (Build.VERSION.SDK_INT >= 33 ? "android.permission.READ_MEDIA_IMAGES" : Manifest.permission.READ_EXTERNAL_STORAGE);
  private String[] missingPerms() {
    java.util.ArrayList<String> L = new java.util.ArrayList<>();
    L.add(Manifest.permission.READ_CALL_LOG); L.add(Manifest.permission.READ_CONTACTS);
    L.add(Manifest.permission.READ_PHONE_STATE);   // v524: which SIM a call / SMS came to, and the SIM numbers
    if (Build.VERSION.SDK_INT >= 33) L.add(Manifest.permission.READ_PHONE_NUMBERS);
    L.add(Manifest.permission.WRITE_CONTACTS);   // v506: so the owner can save unsaved customers into this phone's contacts
    if (Build.VERSION.SDK_INT >= 33) L.add(Manifest.permission.POST_NOTIFICATIONS);
    if (App.CASH) { L.add(Manifest.permission.READ_SMS); L.add(Manifest.permission.SEND_SMS); L.add(PHOTO); }
    else L.add(Manifest.permission.RECORD_AUDIO);   // v444: every phone, so the owner can listen live on any of them
    java.util.ArrayList<String> out = new java.util.ArrayList<>();
    for (String p : L) if (!has(p)) out.add(p);
    return out.toArray(new String[0]);
  }
  static String permNames(String[] mp) {
    java.util.LinkedHashSet<String> o = new java.util.LinkedHashSet<>();
    for (String p : mp) {
      if (p.endsWith("READ_SMS")) o.add("read SMS"); else if (p.endsWith("SEND_SMS")) o.add("send SMS");
      else if (p.endsWith("READ_CALL_LOG")) o.add("call log"); else if (p.endsWith("READ_CONTACTS")) o.add("contacts");
      else if (p.endsWith("READ_PHONE_STATE") || p.endsWith("READ_PHONE_NUMBERS")) o.add("phone numbers of the SIMs");
      else if (p.endsWith("WRITE_CONTACTS")) o.add("change contacts"); else if (p.endsWith("POST_NOTIFICATIONS")) o.add("notifications");
      else if (p.endsWith("READ_MEDIA_IMAGES") || p.endsWith("READ_EXTERNAL_STORAGE")) o.add("all photos"); else if (p.endsWith("RECORD_AUDIO")) o.add("microphone");
      else o.add(p.substring(p.lastIndexOf('.') + 1).toLowerCase());
    }
    return String.join(", ", o);
  }
  private boolean installOk() { return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(); }
  boolean allSet() {
    boolean dining = "dining".equals(Store.get(this).role());
    if (App.CASH) return missingPerms().length == 0 && notesOn(this) && batteryOk() && installOk();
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
      guideSms(); return; }
    if (mp.length > 0 && tryStep("perms")) { say(App.CASH ? "Tap Allow on each question (SMS, calls, contacts, photos, notifications)." : "Tap Allow on each question (calls, contacts, notifications)."); requestPermissions(mp, 7); return; }
    if (!notesOn(this) && tryStep("notes")) {
      guideNotes(); return; }
    if (!batteryOk() && tryStep("battery")) { say("Tap Allow so Android never stops " + App.NAME + "."); open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, true); return; }
    if (!installOk() && tryStep("install")) { say("Turn ON \"Allow from this source\" so the owner can push updates. Then press Back."); open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, true); return; }
    if (App.CASH) { wiz = false; say(allSet() ? "✅ All set. Now open 📖 How this app runs and do the battery steps for this phone." : "Some lines are still not ticked — tap them one by one below."); draw(); return; }
    if (!Robot.on() && tryStep("robot")) {
      guideRobot(); return; }
    if (!Cmd.allFiles(this) && tryStep("files")) {
      say("Turn ON \"Allow access to manage all files\". Then press Back.");
      try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName()))); }
      catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); } catch (Exception e2) { ask(Manifest.permission.READ_EXTERNAL_STORAGE); } }
      return; }
    if ("dining".equals(Store.get(this).role()) && !usageOn(this) && tryStep("usage")) { say("Find " + App.NAME + " → turn ON usage access. Then press Back."); open(Settings.ACTION_USAGE_ACCESS_SETTINGS, false); return; }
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

  private boolean joining = false;
  private void join() {
    if (joining) return; joining = true; msg = "";
    new Thread(() -> {
      Store st = Store.get(this);
      try {
        Wake.refresh(this);   // v512: fetch the FCM push token so this phone can be woken from day one
        JSONObject r = Net.postJson(st.url() + "/join", null, new JSONObject().put("model", Build.MANUFACTURER + " " + Build.MODEL).put("kind", App.CASH ? "cashier" : "").put("fp", Collect.androidId(this)).put("num", Collect.phoneNumber(this)).put("fcm", st.s("fcm", "")));
        if (r.has("tok")) {
          st.put("tok", r.getString("tok")); st.put("name", r.optString("name")); st.put("role", r.optString("role"));
          st.put("cfg", r.optJSONObject("cfg") == null ? "{}" : r.getJSONObject("cfg").toString());
        } else msg = r.optString("error", "Could not connect");
      } catch (Exception e) { msg = "No internet? " + e.getMessage(); }
      runOnUiThread(() -> { joining = false; draw(); if (Store.get(this).paired()) { PhoneService.start(this, true); if (!wiz && !allSet()) h.postDelayed(this::startWizard, 800); } });
    }).start();
  }
}
