package co.hayat.phones;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Starts the log again after the phone restarts or the app is updated. */
public class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    if (Store.get(c).paired()) PhoneService.start(c, false);
  }
}
