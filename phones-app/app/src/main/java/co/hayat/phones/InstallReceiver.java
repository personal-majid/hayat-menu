package co.hayat.phones;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Android's answer to an update the owner pushed. If Android wants a tap, open its screen (the robot can press Update). */
public class InstallReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -99);
    String msg = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
    if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
      if (confirm != null) {
        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // v562: Android 14-16 block a background app from opening the "Update this app?" screen, so the question never
        // appeared and the update was cancelled ("Self update is blocked by unknown source package"). Also post a
        // notification: a tap on it is the person's own action, which Android always allows.
        tapNote(c, confirm);
        try { c.startActivity(confirm); } catch (Exception e) { msg = "tap needed on the phone: " + e.getMessage(); }
      }
      Store.get(c).put("upd_msg", "waiting for a tap on the update notification");
      return;
    }
    if (st == PackageInstaller.STATUS_SUCCESS) try { c.getSystemService(android.app.NotificationManager.class).cancel(4712); } catch (Exception ignore) { }
    Store.get(c).put("upd_msg", st == PackageInstaller.STATUS_SUCCESS ? "updated" : "update failed (" + st + "): " + msg);
  }

  static void tapNote(Context c, Intent confirm) {
    try {
      android.app.NotificationManager nm = c.getSystemService(android.app.NotificationManager.class);
      android.app.NotificationChannel ch = new android.app.NotificationChannel("hayat-update", "App updates", android.app.NotificationManager.IMPORTANCE_HIGH);
      nm.createNotificationChannel(ch);
      android.app.PendingIntent pi = android.app.PendingIntent.getActivity(c, 4712, confirm,
          android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT);
      nm.notify(4712, new android.app.Notification.Builder(c, "hayat-update").setSmallIcon(android.R.drawable.stat_sys_download_done)
          .setContentTitle("Tap to update " + App.NAME).setContentText("A new version is ready. Tap, then tap Update.")
          .setContentIntent(pi).setAutoCancel(true).build());
    } catch (Exception ignore) { }
  }
}
