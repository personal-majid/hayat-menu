package co.hayat.phones;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Plain HTTPS to the Hayat phones Worker. */
public class Net {

  public static JSONObject post(String url, String tok, String contentType, byte[] body) throws Exception {
    HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
    h.setConnectTimeout(15000);
    h.setReadTimeout(90000);
    h.setRequestMethod("POST");
    h.setDoOutput(true);
    h.setRequestProperty("content-type", contentType);
    if (tok != null && tok.length() > 0) h.setRequestProperty("authorization", "Bearer " + tok);
    h.setFixedLengthStreamingMode(body.length);
    try (OutputStream o = h.getOutputStream()) { o.write(body); }
    int st = h.getResponseCode();
    InputStream in = st >= 400 ? h.getErrorStream() : h.getInputStream();
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    if (in != null) { byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); in.close(); }
    h.disconnect();
    String s = b.toString("UTF-8");
    JSONObject r;
    try { r = new JSONObject(s); } catch (Exception e) { r = new JSONObject().put("error", "HTTP " + st + " " + s.substring(0, Math.min(120, s.length()))); }
    r.put("_status", st);
    return r;
  }

  public static JSONObject postJson(String url, String tok, JSONObject o) throws Exception {
    return post(url, tok, "application/json", o.toString().getBytes(StandardCharsets.UTF_8));
  }
}
