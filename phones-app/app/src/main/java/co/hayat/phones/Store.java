package co.hayat.phones;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Settings (SharedPreferences) and an outbox of rows waiting to be sent (SQLite). */
public class Store extends SQLiteOpenHelper {

  public static final String DEFAULT_URL = "https://hayat-phones.majidkhn.workers.dev";
  private static Store one;

  public static synchronized Store get(Context c) {
    if (one == null) one = new Store(c.getApplicationContext());
    return one;
  }

  private final SharedPreferences sp;

  private Store(Context c) {
    super(c, "outbox.db", null, 1);
    sp = c.getSharedPreferences("hayat", Context.MODE_PRIVATE);
  }

  @Override public void onCreate(SQLiteDatabase db) {
    db.execSQL("CREATE TABLE q(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, js TEXT)");
  }
  @Override public void onUpgrade(SQLiteDatabase db, int a, int b) { }

  /* ---------- settings ---------- */
  public String s(String k, String d) { return sp.getString(k, d); }
  public long l(String k, long d) { return sp.getLong(k, d); }
  public void put(String k, String v) { sp.edit().putString(k, v).apply(); }
  public void put(String k, long v) { sp.edit().putLong(k, v).apply(); }

  public String url() { return s("url", DEFAULT_URL); }
  public String tok() { return s("tok", ""); }
  public boolean paired() { return tok().length() > 0; }
  public String role() { return s("role", ""); }
  public JSONObject cfg() { try { return new JSONObject(s("cfg", "{}")); } catch (Exception e) { return new JSONObject(); } }

  /* ---------- outbox ---------- */
  public synchronized void add(String kind, JSONObject o) {
    ContentValues v = new ContentValues();
    v.put("kind", kind);
    v.put("js", o.toString());
    getWritableDatabase().insert("q", null, v);
  }

  public static class Batch { public long maxId; public JSONArray calls = new JSONArray(), sms = new JSONArray(), notes = new JSONArray(); public int n; }

  public synchronized Batch take(int max) {
    Batch b = new Batch();
    try (Cursor c = getReadableDatabase().rawQuery("SELECT id,kind,js FROM q ORDER BY id LIMIT " + max, null)) {
      while (c.moveToNext()) {
        b.maxId = c.getLong(0);
        try {
          JSONObject o = new JSONObject(c.getString(2));
          String k = c.getString(1);
          if ("call".equals(k)) b.calls.put(o); else if ("sms".equals(k)) b.sms.put(o); else b.notes.put(o);
          b.n++;
        } catch (Exception ignore) { }
      }
    }
    return b;
  }

  public synchronized void done(long maxId) { getWritableDatabase().delete("q", "id<=?", new String[]{String.valueOf(maxId)}); }

  public synchronized long waiting() {
    try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM q", null)) { return c.moveToFirst() ? c.getLong(0) : 0; }
  }

  /** wav files waiting to be sent live in the app's own folder; this lists them oldest first */
  public static List<java.io.File> clips(Context c) {
    java.io.File d = new java.io.File(c.getFilesDir(), "talk");
    List<java.io.File> L = new ArrayList<>();
    java.io.File[] f = d.listFiles();
    if (f != null) for (java.io.File x : f) if (x.getName().endsWith(".wav")) L.add(x);
    L.sort((a, b) -> a.getName().compareTo(b.getName()));
    return L;
  }
}
