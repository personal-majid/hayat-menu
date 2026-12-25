package co.hayat.phones;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.database.ContentObserver;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.provider.CallLog;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.util.List;

/**
 * The always-on part. A visible notification says what it is doing.
 *  - watches the call log and SMS, sends new rows within seconds (every 2 min anyway)
 *  - dining phones: records the mic while the chosen app (e.g. VMENU) is open,
 *    in 30-second pieces; quiet pieces are thrown away; the rest go to the Worker,
 *    which turns them into text.
 */
public class PhoneService extends Service {

  private static final String CH = "hayat_phones";
  private static final int NOTE = 7;
  private static final int RATE = 16000;
  private static final int CHUNK_SEC = 30;

  static volatile PhoneService me;
  public static volatile String state = "not running";
  public static volatile boolean micOk = false, recording = false;
  static volatile int lastLevel = 0;
  public static volatile String fgApp = "";
  public static volatile long lastSync = 0;
  public static volatile String lastErr = "";

  private Handler main, work;
  private boolean syncQueued = false;
  private long lastCfg = 0, lastApps = 0, offSince = 0, lastUse = 0;
  private Thread recThread;
  private volatile boolean recWanted = false;

  public static void start(Context c, boolean fromUi) {
    Intent i = new Intent(c, PhoneService.class).putExtra("ui", fromUi);
    try { c.startForegroundService(i); } catch (Exception e) { lastErr = "start: " + e.getMessage(); }
  }

  /** something new arrived: send it in a few seconds */
  public static void poke(Context c) { PhoneService s = me; if (s != null) s.soon(4000); }

  /** the owner is driving this phone from the Phones page: check in every 6 s instead of every 2 min */
  static volatile long fastUntil = 0, liveUntil = 0;   // v444: owner listening live: record any hour, short pieces, send at once
  static boolean live() { return System.currentTimeMillis() < liveUntil; }
  public static void fastFor(long ms) { fastUntil = Math.max(fastUntil, System.currentTimeMillis() + ms); }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public void onCreate() {
    super.onCreate();
    me = this;
    Wake.refresh(this);   // v512: make sure we have an FCM push token to send in the heartbeat
    main = new Handler(Looper.getMainLooper());
    HandlerThread t = new HandlerThread("hayat-sync"); t.start();
    work = new Handler(t.getLooper());
    NotificationManager nm = getSystemService(NotificationManager.class);
    // v456 dining phones: the lowest-priority channel (no sound, no status-bar icon, no app badge). Android still
    // requires a foreground-service notification, but IMPORTANCE_MIN keeps it collapsed and off the status bar.
    int imp = dining() ? NotificationManager.IMPORTANCE_MIN : NotificationManager.IMPORTANCE_LOW;
    NotificationChannel ch = new NotificationChannel(CH, "Shop phone log", imp);
    ch.setShowBadge(false); nm.createNotificationChannel(ch);
    ContentObserver ob = new ContentObserver(main) { @Override public void onChange(boolean self) { soon(3000); } };
    try { getContentResolver().registerContentObserver(CallLog.Calls.CONTENT_URI, true, ob); } catch (Exception ignore) { }
    // v450: Hayat Phones no longer reads SMS; v455 Hayat Cashier does (and new camera photos)
    if (App.CASH) {
      try { getContentResolver().registerContentObserver(android.net.Uri.parse("content://sms"), true, ob); } catch (Exception ignore) { }
      try { getContentResolver().registerContentObserver(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, ob); } catch (Exception ignore) { }
    }
    main.post(tick);
  }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    boolean ui = intent != null && intent.getBooleanExtra("ui", false);
    goForeground(ui);
    soon(1000);
    BootReceiver.watch(this);   // 15-minute watchdog alarm: restarts us if the battery saver kills the service
    return START_STICKY;
  }

  private boolean dining() { return "dining".equals(Store.get(this).role()); }

  private void goForeground(boolean ui) {
    int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
    boolean wantMic = !App.CASH && Collect.can(this, Manifest.permission.RECORD_AUDIO) && (ui || micOk);
    try {
      if (Build.VERSION.SDK_INT >= 30 && wantMic) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note(), type); else startForeground(NOTE, note());
      micOk = wantMic;
    } catch (Exception e) {      // Android refuses the mic when the app was not on screen (e.g. after a restart)
      micOk = false;
      lastErr = "mic needs the app opened once: " + e.getMessage();
      int t2 = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
      try { if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note(), t2); else startForeground(NOTE, note()); } catch (Exception ignore) { }
    }
    state = "running";
  }

  private Notification note() {
    Store st = Store.get(this);
    String t = recording ? "🎙 Recording table talk (order app open)" : (App.CASH ? "Logging calls, SMS, notifications and bill photos" : "Logging calls and notifications");
    String x = "Hayat · " + st.s("name", "phone");
    if (dining() && !micOk) x += " · open the app once to turn the mic on";
    // v514: no update prompt anywhere — updates install by themselves (see Upd.autoInstall)
    PendingIntent pi = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder nb = new Notification.Builder(this, CH).setContentTitle(t).setContentText(x)
        .setSmallIcon(android.R.drawable.stat_sys_phone_call).setOngoing(true).setContentIntent(pi);
    if (dining()) nb.setPriority(Notification.PRIORITY_MIN);   // v456: keep it off the status bar
    return nb.build();
  }

  private void refreshNote() { try { getSystemService(NotificationManager.class).notify(NOTE, note()); } catch (Exception ignore) { } }

  private void soon(long ms) {
    if (syncQueued) return;
    syncQueued = true;
    work.postDelayed(() -> { syncQueued = false; sync(); }, ms);
  }

  /* every 3 s: is the order app on screen? every 2 min: send anyway */
  private final Runnable tick = new Runnable() {
    long n = 0;
    @Override public void run() {
      n++;
      try { watchApp(); } catch (Exception e) { lastErr = "watch: " + e.getMessage(); }
      int every = Math.max(1, Math.min(60, Store.get(PhoneService.this).cfg().optInt("hb", 2))) * 20;   // owner's check-in setting (minutes → 3-s ticks)
      if (n % every == 0 || (System.currentTimeMillis() < fastUntil && n % 2 == 0)) soon(0);
      main.postDelayed(this, 3000);
    }
  };

  /** "12:30-14:30,19:30-21:30" in India time; empty = any time */
  static boolean inWin(String win) {
    if (win == null || win.length() == 0) return true;
    java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Kolkata"));
    int m = c.get(java.util.Calendar.HOUR_OF_DAY) * 60 + c.get(java.util.Calendar.MINUTE);
    for (String w : win.split(",")) {
      try { String[] p = w.split("-"); int a = mins(p[0]), b = mins(p[1]);
        if (a <= b ? (m >= a && m < b) : (m >= a || m < b)) return true; } catch (Exception e) { }
    }
    return false;
  }
  private static int mins(String t) { String[] x = t.trim().split(":"); return Integer.parseInt(x[0]) * 60 + Integer.parseInt(x[1]); }

  private void watchApp() {
    if (live()) { setRec(micOk); return; }   // live listening: any phone, any hour (mic needs the app opened once since the last restart)
    if (!dining()) { setRec(false); return; }
    JSONObject cfg = Store.get(this).cfg();
    String mode = cfg.optString("rec", "off"), app = cfg.optString("app", "");
    boolean want;
    if (!inWin(cfg.optString("win", ""))) { setRec(false); return; }   // owner's recording hours (lunch / dinner rush)
    if ("on".equals(mode)) want = true;
    else if ("app".equals(mode) && app.length() > 0) {
      fgApp = foreground();
      if (app.equals(fgApp)) { want = true; offSince = 0; }
      else { if (offSince == 0) offSince = System.currentTimeMillis(); want = recording && System.currentTimeMillis() - offSince < 30000; }   // 30 s grace
    } else want = false;
    setRec(want && micOk);
  }

  private String foreground() {
    UsageStatsManager u = getSystemService(UsageStatsManager.class);
    long now = System.currentTimeMillis();
    UsageEvents ev = u.queryEvents(now - 60000, now);
    UsageEvents.Event e = new UsageEvents.Event();
    String last = fgApp;
    while (ev.hasNextEvent()) {
      ev.getNextEvent(e);
      if (e.getEventType() == UsageEvents.Event.MOVE_TO_FOREGROUND) last = e.getPackageName();
    }
    return last == null ? "" : last;
  }

  /* ---------------- recording ---------------- */
  private void setRec(boolean on) {
    recWanted = on;
    if (on && recThread == null) {
      recThread = new Thread(this::recLoop, "hayat-rec");
      recThread.start();
    }
  }

  private void recLoop() {
    AudioRecord ar = null;
    try {
      int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
      ar = new AudioRecord(MediaRecorder.AudioSource.MIC, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE));
      // v448: VOICE_RECOGNITION gave a raw, very quiet signal on the vivo (talking read 18-115), so most speech was
      // thrown away as silence. MIC + the phone's own gain control is louder; pieces are also boosted before sending.
      try { if (android.media.audiofx.AutomaticGainControl.isAvailable()) { android.media.audiofx.AutomaticGainControl g = android.media.audiofx.AutomaticGainControl.create(ar.getAudioSessionId()); if (g != null) g.setEnabled(true); } } catch (Exception ignore) { }
      ar.startRecording();
      double floor = 0;                                          // the room's own hum, learnt as we go
      recording = true; refreshNote();
      short[] frame = new short[RATE / 20];                    // 50 ms
      while (recWanted) {
        long at = System.currentTimeMillis();
        String app = fgApp;
        java.io.ByteArrayOutputStream pcm = new java.io.ByteArrayOutputStream(RATE * 2 * CHUNK_SEC);
        int frames = 0, voiced = 0; double peak = 0;
        int piece = live() ? 8 : CHUNK_SEC;                      // live: 8-s pieces so the text shows within ~15 s
        while (recWanted && frames < piece * 20) {
          int n = ar.read(frame, 0, frame.length);
          if (n <= 0) break;
          double sum = 0;
          byte[] b = new byte[n * 2];
          for (int k = 0; k < n; k++) { short v = frame[k]; sum += (double) v * v; b[2 * k] = (byte) v; b[2 * k + 1] = (byte) (v >> 8); }
          pcm.write(b, 0, b.length);
          double rms = Math.sqrt(sum / n); if (rms > peak) peak = rms;
          if (floor == 0) floor = Math.max(rms, 5); else floor = rms < floor ? floor * 0.8 + rms * 0.2 : floor * 0.995 + rms * 0.005;
          if (rms > Math.max(floor * 3, live() ? 40 : 120)) voiced++;   // louder than the room, not a fixed bar
          frames++;
        }
        // keep a piece only when people were talking for at least ~4 s of it
        lastLevel = (int) peak;   // loudest 50 ms of the last piece, shown on the owner's page (silence ~50, talk nearby 500-3000)
        // live: send every piece with any speech-like sound (the server skips pieces with no words);
        // rush-hour recording: keep pieces with ~2 s of speech in 30 s
        if (live() ? frames >= 20 && voiced >= 2 : frames >= 60 && voiced >= 40) saveWav(boost(pcm.toByteArray(), peak), at, frames / 20, app);
      }
    } catch (Exception e) {
      lastErr = "rec: " + e.getMessage();
    } finally {
      try { if (ar != null) { ar.stop(); ar.release(); } } catch (Exception ignore) { }
      recording = false; recThread = null; refreshNote();
      soon(2000);
    }
  }

  /** Raise a quiet piece so its loudest part is about 70% of full scale (at most x12), so speech far from the phone is heard. */
  static byte[] boost(byte[] pcm, double peakRms) {
    int max = 1;
    for (int k = 0; k + 1 < pcm.length; k += 2) { int v = Math.abs((short) ((pcm[k] & 0xff) | (pcm[k + 1] << 8))); if (v > max) max = v; }
    double g = Math.min(12, 23000.0 / max);
    if (g <= 1.2) return pcm;
    for (int k = 0; k + 1 < pcm.length; k += 2) {
      int v = (int) Math.round((short) ((pcm[k] & 0xff) | (pcm[k + 1] << 8)) * g);
      v = Math.max(-32767, Math.min(32767, v));
      pcm[k] = (byte) v; pcm[k + 1] = (byte) (v >> 8);
    }
    return pcm;
  }

  private void saveWav(byte[] pcm, long at, int sec, String app) {
    try {
      File d = new File(getFilesDir(), "talk"); d.mkdirs();
      if (Store.clips(this).size() > 300) return;            // no network for long: stop filling the phone
      File f = new File(d, at + "_" + sec + "_" + app.replaceAll("[^A-Za-z0-9.]", "") + ".wav");
      try (FileOutputStream o = new FileOutputStream(f)) {
        int len = pcm.length;
        java.nio.ByteBuffer h = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        h.put("RIFF".getBytes()).putInt(36 + len).put("WAVE".getBytes()).put("fmt ".getBytes()).putInt(16).putShort((short) 1).putShort((short) 1)
         .putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16).put("data".getBytes()).putInt(len);
        o.write(h.array()); o.write(pcm);
      }
      soon(1000);
    } catch (Exception e) { lastErr = "wav: " + e.getMessage(); }
  }

  /* ---------------- sending ---------------- */
  private void sync() {
    Store st = Store.get(this);
    if (!st.paired()) return;
    try {
      Collect.calls(this);
      Collect.sms(this);
      org.json.JSONArray results = new org.json.JSONArray();
      int rounds = 0;
      do {
        Store.Batch b = st.take(400);
        JSONObject body = new JSONObject().put("calls", b.calls).put("sms", b.sms).put("notes", b.notes).put("hb", hb());
        if (results.length() > 0) { body.put("results", results); results = new org.json.JSONArray(); }
        JSONObject r = Net.postJson(st.url() + "/up", st.tok(), body);
        if (r.optInt("_status") == 401) { lastErr = "Removed on the Phones page. Open the app to connect again."; st.put("tok", ""); return; }
        if (!r.optBoolean("ok")) { lastErr = r.optString("error", "send failed"); return; }
        if (r.has("cfg")) st.put("cfg", r.getJSONObject("cfg").toString());
        if (r.has("role")) st.put("role", r.optString("role"));   // the owner picks the phone's job on the Phones page
        if (r.has("name")) st.put("name", r.optString("name"));
        if (r.optBoolean("fast")) fastFor(60000);
        liveUntil = r.optLong("live", 0);
        if (b.n > 0) st.done(b.maxId);
        org.json.JSONArray cmds = r.optJSONArray("cmds");
        if (cmds != null && cmds.length() > 0) Cmd.run(this, cmds, results);   // run what the owner asked for; answers ride the next /up
        if (b.n < 400 && (cmds == null || cmds.length() == 0)) break;
      } while (++rounds < 20);
      if (results.length() > 0) Net.postJson(st.url() + "/up", st.tok(), new JSONObject().put("hb", hb()).put("results", results));
      sendClips(st);
      if (App.CASH) Photos.send(this, st);   // v455: new bill photos from the camera
      Upd.check(this, false);   // newer app on GitHub? (at most every 6 h)
      Upd.autoInstall(this);    // v514: install it by itself, no prompt, no owner push needed
      lastSync = System.currentTimeMillis(); lastErr = "";
    } catch (Exception e) {
      lastErr = "no connection? " + e.getMessage();
    }
    refreshNote();
  }

  private void sendClips(Store st) throws Exception {
    List<File> L = Store.clips(this);
    for (File f : L) {
      String[] p = f.getName().replace(".wav", "").split("_", 3);
      String q = "?id=" + p[0] + "&at=" + p[0] + "&sec=" + (p.length > 1 ? p[1] : "30") + "&app=" + (p.length > 2 ? p[2] : "");
      JSONObject r = Net.post(st.url() + "/talk" + q, st.tok(), "audio/wav", Files.readAllBytes(f.toPath()));
      if (r.optBoolean("ok") || r.has("skip")) { f.delete(); if (r.has("cfg")) st.put("cfg", r.getJSONObject("cfg").toString()); }
      else { lastErr = "talk: " + r.optString("error"); break; }
    }
  }

  /** a short report on this phone's health, shown on the owner's Phones page */
  private JSONObject hb() throws Exception {
    Store st = Store.get(this);
    JSONObject o = new JSONObject();
    o.put("fp", Collect.androidId(this)).put("num", Collect.phoneNumber(this)).put("model", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE).put("ver", Upd.mine(this)).put("vn", Upd.mineName(this)).put("upd", Upd.latest(this))
     .put("bopt", getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()))
     .put("robot", Robot.on()).put("inst", Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls()).put("updMsg", st.s("upd_msg", ""))
     .put("calls", Collect.can(this, Manifest.permission.READ_CALL_LOG)).put("sms", Collect.can(this, Manifest.permission.READ_SMS))
     .put("contacts", Collect.can(this, Manifest.permission.READ_CONTACTS)).put("mic", Collect.can(this, Manifest.permission.RECORD_AUDIO))
     .put("notes", MainActivity.notesOn(this)).put("usage", MainActivity.usageOn(this)).put("micOk", micOk).put("rec", recording).put("lvl", lastLevel)
     .put("cash", App.CASH).put("photos", Collect.can(this, MainActivity.PHOTO)).put("files", Cmd.allFiles(this)).put("admin", isAdmin())
     .put("fg", fgApp).put("wait", st.waiting()).put("clips", Store.clips(this).size()).put("err", lastErr)
     .put("sims", Collect.sims(this)).put("phst", Collect.can(this, Manifest.permission.READ_PHONE_STATE))   // v524: SIM numbers
     .put("fcm", st.s("fcm", ""))   // v512: the push address, so the worker can wake this phone
     .put("cn", st.s("cnCols", "") + " · " + st.l("cnGot", 0))   // which name columns this phone's call log has, and how many network names were read
     .put("lastNote", NoteListener.lastAt);
    try { BatteryManager bm = getSystemService(BatteryManager.class); o.put("bat", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)); } catch (Exception ignore) { }
    if (System.currentTimeMillis() - lastApps > 6 * 3600000L) {   // apps the owner can open from the page (v446: every phone) or pick as "record while open"
      lastApps = System.currentTimeMillis();
      JSONArray a = new JSONArray();
      PackageManager pm = getPackageManager();
      Intent li = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
      for (ResolveInfo ri : pm.queryIntentActivities(li, 0)) {
        ApplicationInfo ai = ri.activityInfo.applicationInfo;
        if (ai.packageName.equals(getPackageName())) continue;
        a.put(new JSONObject().put("p", ai.packageName).put("n", String.valueOf(ri.loadLabel(pm))));
        if (a.length() >= 120) break;
      }
      o.put("apps", a);
    }
    // v492: dining phones — which apps the phone is actually used for today, and for how long (needs "usage access")
    if ("dining".equals(st.s("role", "")) && MainActivity.usageOn(this) && System.currentTimeMillis() - lastUse > 15 * 60000L) {
      lastUse = System.currentTimeMillis();
      try {
        UsageStatsManager u = getSystemService(UsageStatsManager.class);
        java.util.Calendar cal = java.util.Calendar.getInstance();
        cal.set(java.util.Calendar.HOUR_OF_DAY, 0); cal.set(java.util.Calendar.MINUTE, 0); cal.set(java.util.Calendar.SECOND, 0); cal.set(java.util.Calendar.MILLISECOND, 0);
        long start = cal.getTimeInMillis(), now = System.currentTimeMillis();
        java.util.Map<String, Long> tot = new java.util.HashMap<>();
        for (UsageStats us : u.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, now)) {
          long t = us.getTotalTimeInForeground();
          if (t > 60000 && !us.getPackageName().equals(getPackageName())) { Long had = tot.get(us.getPackageName()); tot.put(us.getPackageName(), (had == null ? 0 : had) + t); }
        }
        java.util.List<java.util.Map.Entry<String, Long>> es = new java.util.ArrayList<>(tot.entrySet());
        es.sort((x, y) -> Long.compare(y.getValue(), x.getValue()));
        PackageManager pm = getPackageManager();
        JSONArray ua = new JSONArray();
        for (int i = 0; i < es.size() && i < 10; i++) { String p = es.get(i).getKey(), n = p;
          try { n = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(p, 0))); } catch (Exception ig) { }
          ua.put(new JSONObject().put("p", p).put("n", n).put("ms", es.get(i).getValue())); }
        st.put("useJson", ua.toString());
      } catch (Exception ignore) { }
    }
    if ("dining".equals(st.s("role", "")) && !st.s("useJson", "").isEmpty()) { try { o.put("use", new JSONArray(st.s("useJson", "[]"))); } catch (Exception ignore) { } }
    return o;
  }

  private boolean isAdmin() { try { return getSystemService(android.app.admin.DevicePolicyManager.class).isAdminActive(new android.content.ComponentName(this, Admin.class)); } catch (Exception e) { return false; } }

  @Override public void onDestroy() {
    recWanted = false; state = "stopped"; me = null;
    // if Android kills us, come back in a few seconds (a restart, not a quiet death)
    try { android.content.Intent i = new android.content.Intent(this, PhoneService.class);
      android.app.PendingIntent pi = android.app.PendingIntent.getForegroundService(this, 9, i, android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_ONE_SHOT);
      android.app.AlarmManager am = getSystemService(android.app.AlarmManager.class);
      am.set(android.app.AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 8000, pi);
    } catch (Exception ignore) { }
    super.onDestroy();
  }

  @Override public void onTaskRemoved(android.content.Intent root) {   // swiped out of recents: schedule a restart
    try { android.content.Intent i = new android.content.Intent(this, PhoneService.class);
      android.app.PendingIntent pi = android.app.PendingIntent.getForegroundService(this, 9, i, android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_ONE_SHOT);
      getSystemService(android.app.AlarmManager.class).set(android.app.AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 3000, pi);
    } catch (Exception ignore) { }
    super.onTaskRemoved(root);
  }
}
