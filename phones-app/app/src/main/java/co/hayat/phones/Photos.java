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
 * v455 Hayat Cashier: every NEW photo in the camera folder (DCIM) goes to the owner, shrunk to at most
 * 1600 px (JPEG ~200-400 KB), so bills the cashier photographs can be checked and turned into spends.
 * First run = photos from the last 2 days. At most 20 a sync (the free store takes ~1,000 saves a day).
 * Only the camera folder: WhatsApp, screenshots and downloads are left alone.
 */
final class Photos {
  private Photos() { }

  static void send(Context c, Store st) {
    if (!Collect.can(c, MainActivity.PHOTO)) return;
    boolean waBills = Store.get(c).cfg().optBoolean("wabills", false);   // v492: also read vendor bill images from WhatsApp
    long last = st.l("lastPhoto", -1);
    if (last < 0) { last = System.currentTimeMillis() / 1000 - 2 * 86400; st.put("lastPhoto", last); }
    String[] cols = { MediaStore.Images.Media._ID, MediaStore.Images.Media.DATE_ADDED, MediaStore.Images.Media.DATE_TAKEN,
        MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.BUCKET_DISPLAY_NAME };
    int sent = 0;
    try (Cursor k = c.getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols,
        MediaStore.Images.Media.DATE_ADDED + ">?", new String[] { String.valueOf(last) }, MediaStore.Images.Media.DATE_ADDED + " ASC")) {
      if (k == null) return;
      while (k.moveToNext() && sent < 20) {
        long id = k.getLong(0), added = k.getLong(1), taken = k.getLong(2);
        String name = k.getString(3), bucket = k.getString(4);
        String bl = bucket == null ? "" : bucket.toLowerCase();
        boolean cam = bl.contains("camera"), wa = waBills && bl.contains("whatsapp");
        if (!cam && !wa) { st.put("lastPhoto", added); continue; }   // only the camera, and WhatsApp when the owner turned it on
        Uri u = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
        byte[] jpg = shrink(c, u);
        if (jpg == null) { st.put("lastPhoto", added); continue; }
        long at = taken > 0 ? taken : added * 1000;
        String q = "?id=p" + id + "&at=" + at + "&src=" + (cam ? "cam" : "wa") + "&bucket=" + Uri.encode(bucket == null ? "" : bucket) + "&name=" + Uri.encode(name == null ? "" : name);
        JSONObject r = Net.post(st.url() + "/photo" + q, st.tok(), "image/jpeg", jpg);
        if (!r.optBoolean("ok") && !r.has("skip")) return;   // try again next sync
        st.put("lastPhoto", added); sent++;
      }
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
