package co.hayat.phones;

import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.provider.MediaStore;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * v455 Hayat Cashier: photos of bills (camera folder, and WhatsApp vendor bills when switched on) go to the
 * owner, shrunk to at most 1600 px (JPEG ~200-400 KB), to be checked and turned into spends.
 * v517: picks up OLD photos too. NEW photos (added after this build first ran) flow at once (forward cursor).
 * OLD photos backfill newest-first (backward cursor) so recent bills arrive before ancient ones. Capped at
 * {@link #SYNC_CAP} a sync and {@link #DAY_CAP} a day — the free store takes ~1,000 saves a day, shared with
 * audio / pulled files / screen pictures. The worker keeps the photo's capture time, so the owner app tells a
 * freshly-taken bill from a backfilled old one. GPay-safe: READ_MEDIA_IMAGES only, no new permission.
 */
final class Photos {
  private Photos() { }

  static final int SYNC_CAP = 20;    // uploads a sync
  static final int DAY_CAP = 150;    // uploads a day, so backfill trickles in and never floods the free store

  static void send(Context c, Store st) {
    if (!Collect.can(c, MainActivity.PHOTO)) return;
    boolean waBills = Store.get(c).cfg().optInt("wabills", 1) != 0;   // v492: vendor bill images from WhatsApp; v517: on by default (off only when set to 0)
    long nowSec = System.currentTimeMillis() / 1000, dayNum = System.currentTimeMillis() / 86400000L;
    if (st.l("photoDayNum", -1) != dayNum) { st.put("photoDayNum", dayNum); st.put("photoDayN", 0); }
    int budget = Math.min(SYNC_CAP, DAY_CAP - (int) st.l("photoDayN", 0));
    if (budget <= 0) return;
    int[] sent = { 0 };

    // NEW photos first: everything added after this build first ran (forward cursor starts at "now")
    long last = st.l("lastPhoto", -1);
    if (last < 0) { last = nowSec; st.put("lastPhoto", last); }
    scan(c, st, waBills, true, last, budget, sent);

    // then backfill OLDER photos, newest-first, with whatever budget is left
    long back = st.l("backPhoto", -1);
    if (back < 0) { back = nowSec; st.put("backPhoto", back); }
    if (back > 1 && sent[0] < budget) scan(c, st, waBills, false, back, budget, sent);

    if (sent[0] > 0) st.put("photoDayN", (int) st.l("photoDayN", 0) + sent[0]);
  }

  /** v517: the owner tapped "Pull bill photos now" — upload up to cap bills at once, past the daily cap. */
  static int burst(Context c, Store st, int cap) {
    if (!Collect.can(c, MainActivity.PHOTO)) return -1;   // -1 = no photo permission on this phone
    boolean waBills = Store.get(c).cfg().optInt("wabills", 1) != 0;
    long nowSec = System.currentTimeMillis() / 1000;
    int[] sent = { 0 };
    long last = st.l("lastPhoto", -1); if (last < 0) { last = nowSec; st.put("lastPhoto", last); }
    scan(c, st, waBills, true, last, cap, sent);
    long back = st.l("backPhoto", -1); if (back < 0) { back = nowSec; st.put("backPhoto", back); }
    if (back > 1 && sent[0] < cap) scan(c, st, waBills, false, back, cap, sent);
    if (sent[0] > 0) st.put("photoDayN", (int) st.l("photoDayN", 0) + sent[0]);
    return sent[0];
  }

  // forward = new photos (DATE_ADDED ascending from the cursor); backward = older photos (descending)
  private static void scan(Context c, Store st, boolean waBills, boolean forward, long cursorSec, int budget, int[] sent) {
    String[] cols = { MediaStore.Images.Media._ID, MediaStore.Images.Media.DATE_ADDED, MediaStore.Images.Media.DATE_TAKEN,
        MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.BUCKET_DISPLAY_NAME };
    String sel = MediaStore.Images.Media.DATE_ADDED + (forward ? ">?" : "<?");
    String ord = MediaStore.Images.Media.DATE_ADDED + (forward ? " ASC" : " DESC");
    boolean any = false;
    try (Cursor k = c.getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols,
        sel, new String[] { String.valueOf(cursorSec) }, ord)) {
      if (k == null) return;
      while (k.moveToNext() && sent[0] < budget) {
        any = true;
        long id = k.getLong(0), added = k.getLong(1), taken = k.getLong(2);
        String name = k.getString(3), bucket = k.getString(4);
        String bl = bucket == null ? "" : bucket.toLowerCase();
        boolean cam = bl.contains("camera"), wa = waBills && bl.contains("whatsapp");
        if (cam || wa) {
          Uri u = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
          byte[] jpg = shrink(c, u);
          if (jpg != null) {
            long at = taken > 0 ? taken : added * 1000;
            String q = "?id=p" + id + "&at=" + at + "&src=" + (cam ? "cam" : "wa") + "&bucket=" + Uri.encode(bucket == null ? "" : bucket) + "&name=" + Uri.encode(name == null ? "" : name);
            JSONObject r = Net.post(st.url() + "/photo" + q, st.tok(), "image/jpeg", jpg);
            if (!r.optBoolean("ok") && !r.has("skip")) return;   // network fail: stop, retry next sync, keep the cursor
            if (r.optBoolean("ok") && !r.has("skip")) sent[0]++;  // a real new upload (a dedup "skip" costs nothing)
          }
        }
        if (forward) st.put("lastPhoto", added); else st.put("backPhoto", added);   // advance past this row either way
      }
      if (!forward && !any) st.put("backPhoto", 0);   // nothing older left — backfill done
    } catch (Exception e) { st.put("err", "photos: " + e.getMessage()); }
  }

  private static byte[] shrink(Context c, Uri u) {
    try {
      BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true;
      try (InputStream in = c.getContentResolver().openInputStream(u)) { BitmapFactory.decodeStream(in, null, o); }
      int big = Math.max(o.outWidth, o.outHeight), s = 1;
      while (big / (s * 2) >= 1600) s *= 2;
      BitmapFactory.Options o2 = new BitmapFactory.Options(); o2.inSampleSize = s;
      Bitmap b; try (InputStream in = c.getContentResolver().openInputStream(u)) { b = BitmapFactory.decodeStream(in, null, o2); }
      if (b == null) return null;
      int m = Math.max(b.getWidth(), b.getHeight());
      if (m > 1600) { float f = 1600f / m; Bitmap b2 = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * f), Math.round(b.getHeight() * f), true); b.recycle(); b = b2; }
      ByteArrayOutputStream out = new ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, 72, out); b.recycle();
      return out.toByteArray();
    } catch (Exception e) { return null; }
  }
}
