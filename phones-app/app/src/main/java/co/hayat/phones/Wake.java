package co.hayat.phones;

import android.content.Context;

import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * v512: silent wake. The owner's worker sends a DATA-ONLY, high-priority FCM message
 * (no notification block), which Android delivers even in Doze. That lets us start the
 * service and check in within seconds. Whoever is holding the phone sees nothing.
 * FCM is standard Google messaging (no accessibility), so Google Pay is never bothered.
 */
public class Wake extends FirebaseMessagingService {

  @Override public void onMessageReceived(RemoteMessage m) {
    // any push = wake up and check in right now
    try { PhoneService.start(this, false); } catch (Exception ignore) { }
  }

  @Override public void onNewToken(String t) {
    if (t != null && t.length() > 0) Store.get(this).put("fcm", t);
  }

  /** Fetch the current token once and store it, so we have it even if onNewToken already fired. */
  public static void refresh(Context c) {
    try {
      FirebaseMessaging.getInstance().getToken().addOnSuccessListener(t -> {
        if (t != null && t.length() > 0) Store.get(c).put("fcm", t);
      });
    } catch (Throwable ignore) { }
  }
}
