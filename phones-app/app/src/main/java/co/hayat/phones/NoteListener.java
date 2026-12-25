package co.hayat.phones;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

/**
 * Every notification that shows on this phone (WhatsApp messages and WhatsApp
 * missed calls included) goes to the outbox: app, title (sender / group), text.
 * Android only lets this run after someone turns it on in Settings.
 */
public class NoteListener extends NotificationListenerService {

  public static volatile long lastAt = 0;
  public static volatile boolean connected = false;

  private static final String[] SKIP = {"android", "com.android.systemui", "co.hayat.phones", "com.android.vending", "com.google.android.gms", "com.android.providers.downloads"};

  @Override public void onListenerConnected() { connected = true; }
  @Override public void onListenerDisconnected() { connected = false; }

  @Override public void onNotificationPosted(StatusBarNotification sbn) {
    try {
      String pkg = sbn.getPackageName();
      for (String s : SKIP) if (s.equals(pkg)) return;
      Notification n = sbn.getNotification();
      if (pkg.contains("dialer") || pkg.contains("incallui") || pkg.equals("com.android.phone") || pkg.contains("telecom")) {   // the phone app itself: who it says is calling
        try {
          String nm = Collect.callerName(n.extras.getCharSequence(Notification.EXTRA_TITLE));
          if (nm.length() == 0) nm = Collect.callerName(n.extras.getCharSequence(Notification.EXTRA_TEXT));
          long pt = sbn.getPostTime(), w = n.when > 0 && n.when <= pt && pt - n.when < 2 * 3600000L ? n.when : pt;
          if (nm.length() > 0) Collect.ring(this, w, nm);
        } catch (Exception ignore) { }
      }
      if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;     // "5 new messages" summaries
      if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0 && !pkg.contains("whatsapp")) return;   // music, downloads
      Bundle e = n.extras;
      CharSequence title = e.getCharSequence(Notification.EXTRA_TITLE);
      CharSequence text = e.getCharSequence(Notification.EXTRA_BIG_TEXT);
      if (text == null) text = e.getCharSequence(Notification.EXTRA_TEXT);
      if (title == null && text == null) return;
      String t = title == null ? "" : title.toString(), x = text == null ? "" : text.toString();
      long at = sbn.getPostTime();
      // the same message is re-posted when the chat updates: one row per app + title + text
      String id = Integer.toHexString((pkg + "|" + t + "|" + x).hashCode()) + "-" + (at / 60000);
      JSONObject o = new JSONObject().put("id", id).put("app", pkg).put("title", t).put("text", x).put("at", at);
      Store.get(this).add("note", o);
      lastAt = System.currentTimeMillis();
      PhoneService.poke(this);
    } catch (Exception ignore) { }
  }
}
