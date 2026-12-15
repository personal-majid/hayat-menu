package co.hayat.phones;

import android.app.admin.DeviceAdminReceiver;

/**
 * While this is an active device admin, Android blocks uninstalling the app and
 * blocks turning admin off unless the phone's screen lock is entered. The owner
 * switches it on from the setup screen; it can be switched off there too.
 * This is the strongest "cannot be removed" Android allows without wiping the
 * phone to make the app a full Device Owner (that needs a computer and a reset).
 */
public class Admin extends DeviceAdminReceiver {
}
