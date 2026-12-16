package co.hayat.phones;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.io.ByteArrayOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * "Robot": lets the owner see the screen and tap, swipe, type and press Back / Home
 * from the Phones page. Android shows it under Settings → Accessibility, and someone
 * at the phone must turn it on once. It cannot get past a PIN / pattern lock.
 */
public class Robot extends AccessibilityService {
  static volatile Robot me;

  @Override protected void onServiceConnected() { me = this; }
  @Override public boolean onUnbind(Intent i) { me = null; return super.onUnbind(i); }
  @Override public void onDestroy() { me = null; super.onDestroy(); }
  @Override public void onAccessibilityEvent(AccessibilityEvent e) { }
  @Override public void onInterrupt() { }

  static boolean on() { return me != null; }

  /** v454: tap the first button whose text is one of these (in the window on screen) */
  boolean clickText(String... words) {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null) return false;
    for (String w : words) {
      java.util.List<AccessibilityNodeInfo> L = root.findAccessibilityNodeInfosByText(w);
      if (L == null) continue;
      for (AccessibilityNodeInfo n : L) {
        CharSequence t = n.getText();
        if (t == null || !t.toString().trim().equalsIgnoreCase(w)) continue;
        AccessibilityNodeInfo p = n;
        while (p != null && !p.isClickable()) p = p.getParent();
        if (p != null && p.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
      }
    }
    return false;
  }

  boolean gesture(Path p, long ms) {
    GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, Math.max(40, ms))).build();
    CountDownLatch l = new CountDownLatch(1); final boolean[] ok = {false};
    boolean sent = dispatchGesture(g, new GestureResultCallback() {
      @Override public void onCompleted(GestureDescription d) { ok[0] = true; l.countDown(); }
      @Override public void onCancelled(GestureDescription d) { l.countDown(); }
    }, null);
    if (!sent) return false;
    try { l.await(ms + 3000, TimeUnit.MILLISECONDS); } catch (InterruptedException ignore) { }
    return ok[0];
  }

  boolean tap(float x, float y) { Path p = new Path(); p.moveTo(x, y); return gesture(p, 60); }
  boolean hold(float x, float y) { Path p = new Path(); p.moveTo(x, y); return gesture(p, 900); }
  boolean swipe(float x1, float y1, float x2, float y2, long ms) { Path p = new Path(); p.moveTo(x1, y1); p.lineTo(x2, y2); return gesture(p, ms); }

  boolean key(String k) {
    switch (k) {
      case "back": return performGlobalAction(GLOBAL_ACTION_BACK);
      case "home": return performGlobalAction(GLOBAL_ACTION_HOME);
      case "recents": return performGlobalAction(GLOBAL_ACTION_RECENTS);
      case "notifications": return performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
      case "lock": return Build.VERSION.SDK_INT >= 28 && performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
      case "wake": {
        @SuppressWarnings("deprecation") PowerManager.WakeLock w = getSystemService(PowerManager.class)
            .newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "hayat:wake");
        w.acquire(15000); return true;
      }
    }
    return false;
  }

  /** v446: wake the screen and swipe the lock away, twice if needed. A PIN / pattern / fingerprint lock stays (Android never lets an app past it). */
  String unlock() throws InterruptedException {
    key("wake"); Thread.sleep(900);
    android.app.KeyguardManager km = getSystemService(android.app.KeyguardManager.class);
    if (km == null || !km.isKeyguardLocked()) return "screen on, not locked";
    android.util.DisplayMetrics m = new android.util.DisplayMetrics();
    ((android.view.WindowManager) getSystemService(WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(m);
    float w = m.widthPixels, h = m.heightPixels;
    for (int k = 0; k < 2 && km.isKeyguardLocked(); k++) {
      swipe(w / 2, h * 0.93f, w / 2, h * 0.22f, 420); Thread.sleep(1100);
      if (km.isKeyguardLocked() && km.isDeviceSecure()) return "the lock screen asks for a PIN / pattern — set Screen lock to Swipe or None on this phone";
    }
    return km.isKeyguardLocked() ? "still locked — try again or swipe on the picture" : "unlocked";
  }

  /** put text into the box that has the cursor */
  boolean type(String text) {
    AccessibilityNodeInfo n = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
    if (n == null) return false;
    CharSequence old = n.getText();
    String now = (old == null || n.isShowingHintText() ? "" : old.toString()) + text;
    Bundle a = new Bundle(); a.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, now);
    return n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, a);
  }

  /** JPEG of the screen, 540 px wide; out[0] = real width, out[1] = real height. Android 11+. */
  byte[] shot(int[] out, String[] err) {
    if (Build.VERSION.SDK_INT < 30) { err[0] = "screenshots need Android 11 or newer"; return null; }
    CountDownLatch l = new CountDownLatch(1); final byte[][] res = {null};
    takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
      @Override public void onSuccess(ScreenshotResult r) {
        try {
          Bitmap hw = Bitmap.wrapHardwareBuffer(r.getHardwareBuffer(), r.getColorSpace());
          Bitmap b = hw.copy(Bitmap.Config.ARGB_8888, false); hw.recycle(); r.getHardwareBuffer().close();
          out[0] = b.getWidth(); out[1] = b.getHeight();
          int w = Math.min(540, b.getWidth()), h = Math.round(b.getHeight() * (w / (float) b.getWidth()));
          Bitmap s = Bitmap.createScaledBitmap(b, w, h, true);
          ByteArrayOutputStream o = new ByteArrayOutputStream(); s.compress(Bitmap.CompressFormat.JPEG, 70, o);
          res[0] = o.toByteArray(); s.recycle(); b.recycle();
        } catch (Exception e) { err[0] = e.getMessage(); }
        l.countDown();
      }
      @Override public void onFailure(int code) { err[0] = "screenshot refused (" + code + ")"; l.countDown(); }
    });
    try { l.await(8, TimeUnit.SECONDS); } catch (InterruptedException ignore) { }
    if (res[0] == null && err[0] == null) err[0] = "screenshot timed out";
    return res[0];
  }
}
