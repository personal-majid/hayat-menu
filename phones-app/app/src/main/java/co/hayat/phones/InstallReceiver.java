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
      if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); try { c.startActivity(confirm); } catch (Exception e) { msg = "tap needed on the phone: " + e.getMessage(); } }
      Store.get(c).put("upd_msg", "waiting for a tap on Update");
      return;
    }
    Store.get(c).put("upd_msg", st == PackageInstaller.STATUS_SUCCESS ? "updated" : "update failed (" + st + "): " + msg);
  }
}
