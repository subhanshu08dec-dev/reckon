package app.reckon;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The part of the chats that needs Android: a look for new messages about every 15 minutes while the app is closed (the shortest
 * Android allows without a push service), and files that are opened or saved. The chats themselves are in src/services/chat.ts.
 */
public final class Chats extends JobService {
  private static final int JOB = 71;
  private static final String CHANNEL = "chat";
  private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("chat", Context.MODE_PRIVATE); }

  static void set(Context c, String secret, String server, String key) {
    JobScheduler jobs = c.getSystemService(JobScheduler.class);
    if (secret.isEmpty()) { prefs(c).edit().clear().apply(); jobs.cancel(JOB); return; }
    if (!server.startsWith("https://")) return;
    prefs(c).edit().putString("secret", secret).putString("server", server).putString("key", key).apply();
    if (jobs.getPendingJob(JOB) == null) jobs.schedule(new JobInfo.Builder(JOB, new ComponentName(c, Chats.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60_000L).setPersisted(true).build());
  }
  static void seen(Context c, String person) { c.getSystemService(NotificationManager.class).cancel(person, JOB); }

  @Override public boolean onStartJob(JobParameters p) {
    new Thread(() -> { try { look(this); } catch (IOException | JSONException | RuntimeException e) { Log.i("Reckon", "chats: " + e); } jobFinished(p, false); }).start();
    return true;
  }
  @Override public boolean onStopJob(JobParameters p) { return false; }

  static void look(Context c) throws IOException, JSONException {
    SharedPreferences s = prefs(c);
    String secret = s.getString("secret", "");
    if (secret.isEmpty() || Main.visible) return;
    HttpURLConnection h = (HttpURLConnection) new URL(s.getString("server", "") + "/rest/v1/rpc/reckon_inbox").openConnection();
    h.setConnectTimeout(15_000); h.setReadTimeout(15_000); h.setRequestMethod("POST"); h.setDoOutput(true);
    h.setRequestProperty("apikey", s.getString("key", "")); h.setRequestProperty("content-type", "application/json");
    try (OutputStream o = h.getOutputStream()) { o.write(new JSONObject().put("secret", secret).toString().getBytes(StandardCharsets.UTF_8)); }
    if (h.getResponseCode() != 200) { h.disconnect(); return; }
    String text;
    try (InputStream in = h.getInputStream()) { java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[8192]; for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n); text = b.toString("UTF-8"); }
    JSONObject box = new JSONObject(text);
    JSONArray chats = box.getJSONArray("chats");
    for (int i = 0; i < chats.length(); i++) {
      JSONObject chat = chats.getJSONObject(i), last = chat.getJSONObject("last");
      String person = chat.getString("person");
      long id = last.getLong("id");
      int unread = chat.getInt("unread");
      if (unread == 0 || last.getString("from").equals(box.getString("me")) || id <= s.getLong("told-" + person, 0)) continue;
      s.edit().putLong("told-" + person, id).apply();
      JSONObject file = last.optJSONObject("file");
      String body = "ink".equals(last.optString("fx")) ? "Sent with invisible ink" : last.has("body") ? last.getString("body") : file != null && file.optString("type").startsWith("image/") ? "Photo" : file != null ? file.optString("name", "PDF") : "New message";
      note(c, person, chat.optString("name", "Friend"), body, unread, last.optLong("at", System.currentTimeMillis()));
    }
  }
  private static void note(Context c, String person, String name, String text, int unread, long at) {
    NotificationManager nm = c.getSystemService(NotificationManager.class);
    nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Messages from friends", NotificationManager.IMPORTANCE_HIGH));
    Intent open = new Intent(c, Main.class).setAction(Main.OPEN).putExtra("page", "chat").putExtra("person", person).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).setData(Uri.parse("reckon:chat/" + person));
    nm.notify(person, JOB, new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.note).setContentTitle(name).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setNumber(unread).setWhen(at).setShowWhen(true)
      .setCategory(Notification.CATEGORY_MESSAGE).setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(PendingIntent.getActivity(c, person.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
  }

  /* ---- Files ---- */
  static void file(Main m, String url, String name, String type, String what) {
    String server = prefs(m).getString("server", "?");
    if (!url.startsWith(server + "/storage/v1/object/sign/reckon-chat/")) return; // Nothing else is ever fetched here.
    new Thread(() -> {
      try {
        boolean pdf = "application/pdf".equals(type);
        String end = pdf ? ".pdf" : "image/png".equals(type) ? ".png" : "image/webp".equals(type) ? ".webp" : "image/gif".equals(type) ? ".gif" : ".jpg", base = name.replaceAll("(?i)\\.(pdf|jpe?g|png|webp|gif|heic)$", "").replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").trim();
        if (base.isEmpty()) base = pdf ? "Document" : "Photo";
        if (base.length() > 80) base = base.substring(0, 80).trim();
        File dir = new File(m.getCacheDir(), "share"), f = new File(dir, base + end);
        dir.mkdirs();
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(20_000); h.setReadTimeout(30_000);
        if (h.getResponseCode() != 200) throw new IOException("status " + h.getResponseCode());
        try (InputStream in = h.getInputStream()) { Files.copy(in, f.toPath(), StandardCopyOption.REPLACE_EXISTING); }
        if ("edit".equals(what)) { Pdf.bringFile(m, f); return; }
        if ("save".equals(what)) { save(m, f, type); say(m, pdf ? "Saved in Downloads" : "Saved in your gallery"); return; }
        Uri u = Uri.parse("content://" + m.getPackageName() + ".share/" + Uri.encode(f.getName()));
        m.runOnUiThread(() -> { try { m.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (ActivityNotFoundException e) { say(m, "No app on this phone opens this file. Use Open in PDF editor."); } });
      } catch (IOException | RuntimeException e) { Log.w("Reckon", "chat file", e); say(m, "The file couldn\u2019t be loaded. Check your connection."); }
    }).start();
  }
  private static void say(Main m, String text) { m.runOnUiThread(() -> { if (m.web != null) m.web.evaluateJavascript("window.__say&&window.__say(" + JSONObject.quote(text) + ")", null); }); }
  private static void save(Context c, File f, String type) throws IOException {
    boolean picture = type.startsWith("image/");
    if (Build.VERSION.SDK_INT < 29) {
      File to = new File(c.getExternalFilesDir(picture ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOCUMENTS), f.getName());
      Files.copy(f.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING);
      return;
    }
    ContentValues v = new ContentValues();
    v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName()); v.put(MediaStore.MediaColumns.MIME_TYPE, type); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
    v.put(MediaStore.MediaColumns.RELATIVE_PATH, picture ? Environment.DIRECTORY_PICTURES + "/Reckon" : Environment.DIRECTORY_DOWNLOADS);
    Uri u = c.getContentResolver().insert(picture ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
    if (u == null) throw new IOException("store");
    try (OutputStream o = c.getContentResolver().openOutputStream(u)) { if (o == null) throw new IOException("store"); Files.copy(f.toPath(), o); }
    v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0);
    c.getContentResolver().update(u, v, null, null);
  }
}
