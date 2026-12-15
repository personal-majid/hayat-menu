package co.hayat.phones;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Starts the log again after the phone restarts, the app is updated, or the 15-minute watchdog finds it stopped. */
public class BootReceiver extends BroadcastReceiver {
  static final String WATCH = "co.hayat.phones.WATCH";
  @Override public void onReceive(Context c, Intent i) {
    watch(c);                                                   // keep the watchdog going whatever woke us
    if (Store.get(c).paired() && PhoneService.me == null) PhoneService.start(c, false);
  }

  /** wake up every ~15 min even in Doze; if the battery saver killed the service, start it again */
  static void watch(Context c) {
    try {
      android.app.PendingIntent pi = android.app.PendingIntent.getBroadcast(c, 11, new Intent(c, BootReceiver.class).setAction(WATCH),
          android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT);
      c.getSystemService(android.app.AlarmManager.class).setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 15 * 60000L, pi);
    } catch (Exception ignore) { }
  }
}
