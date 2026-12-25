package app.reckon;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Updates from this project's GitHub releases. The file is downloaded once and kept until it is installed, so nothing
 * has to start again when Android's question is closed by accident. Android's answers come here and not to a window,
 * so they arrive whatever is on the screen. Where Android allows it (12 and newer), the update installs without a question.
 */
public class Updates extends BroadcastReceiver {
  static final String FROM = "https://github.com/" + BuildConfig.REPO + "/releases/download/", ANSWER = "app.reckon.INSTALL";
  static final int NOTE = 14;
  private static final Handler ui = new Handler(Looper.getMainLooper());
  /** Android's question, kept until it has been answered. */
  private static Intent ask;
  /** Waiting for the permission to install. */
  private static String wanted;
  private static boolean busy;

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("updates", Context.MODE_PRIVATE); }
  private static void tell(String what, String detail) { ui.post(() -> { Main m = Focus.main; if (m != null) m.tell(what, detail); }); }

  /** The button in the app. Continues wherever the last attempt stopped. */
  static void start(Main m, String address) {
    if (busy || !address.startsWith(FROM)) return;
    if (ask != null) { show(m); return; }
    if (!m.getPackageManager().canRequestPackageInstalls()) {
      wanted = address;
      tell("permission", "");
      try { m.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + m.getPackageName()))); } catch (RuntimeException e) { wanted = null; tell("error", "Open App info for Reckon and allow it to install apps. Then tap Update again."); }
      return;
    }
    busy = true;
    Context c = m.getApplicationContext();
    new Thread(() -> { try { install(c, load(c, address)); } catch (IOException | RuntimeException e) { Log.w("Reckon", "update", e); tell("error", "The download failed. Check your connection and try again."); } finally { busy = false; } }).start();
  }
  /** Back in the app, from the permission screen or from Android's question. */
  static void back(Main m) {
    m.getSystemService(NotificationManager.class).cancel(NOTE);
    if (wanted != null) {
      String address = wanted;
      wanted = null;
      if (m.getPackageManager().canRequestPackageInstalls()) start(m, address); else tell("error", "Reckon needs the permission to install its update. Tap Update again and turn it on.");
    } else if (ask != null) tell("ready", "");
  }

  private static File load(Context c, String address) throws IOException {
    File dir = new File(c.getCacheDir(), "update"), done = new File(dir, address.substring(FROM.length()).replaceAll("[^A-Za-z0-9.-]", "_")), part = new File(dir, "part");
    if (fits(c, done)) return done;
    File[] old = dir.listFiles();
    if (old != null) for (File f : old) f.delete();
    dir.mkdirs();
    HttpURLConnection h = null;
    URL url = new URL(address);
    for (int hop = 0; hop < 6; hop++) { // GitHub forwards downloads to its file server
      if (!"https".equals(url.getProtocol())) throw new IOException("address");
      h = (HttpURLConnection) url.openConnection();
      h.setInstanceFollowRedirects(false); h.setConnectTimeout(15000); h.setReadTimeout(30000); h.setRequestProperty("User-Agent", "Reckon");
      int code = h.getResponseCode();
      if (code < 300 || code > 399) break;
      url = new URL(url, h.getHeaderField("Location"));
      h.disconnect();
    }
    if (h.getResponseCode() != 200) throw new IOException("status");
    long size = h.getContentLengthLong(), got = 0;
    int said = -1;
    try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(part)) {
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0; ) {
        out.write(b, 0, n); got += n;
        int percent = size > 0 ? (int) (got * 100 / size) : 0;
        if (percent != said) { said = percent; tell("progress", String.valueOf(percent)); }
      }
    }
    if (size > 0 && got != size) throw new IOException("incomplete");
    if (!part.renameTo(done) || !fits(c, done)) { done.delete(); throw new IOException("file"); }
    return done;
  }
  /** A whole file of this app, newer than what runs now. */
  private static boolean fits(Context c, File f) {
    if (!f.isFile()) return false;
    PackageInfo p = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
    return p != null && c.getPackageName().equals(p.packageName) && p.versionCode > BuildConfig.VERSION_CODE;
  }

  private static void install(Context c, File apk) throws IOException {
    tell("restart", "");
    PackageInstaller pi = c.getPackageManager().getPackageInstaller();
    for (PackageInstaller.SessionInfo s : pi.getMySessions()) try { pi.abandonSession(s.getSessionId()); } catch (RuntimeException e) { /* already gone */ }
    PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    p.setAppPackageName(c.getPackageName()); // Android accepts only this app, signed with the same key
    p.setSize(apk.length());
    if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    int id = pi.createSession(p);
    try (PackageInstaller.Session s = pi.openSession(id)) {
      try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("app", 0, apk.length())) {
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        s.fsync(out);
      }
      prefs(c).edit().putLong("reopen", System.currentTimeMillis()).commit();
      int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, Updates.class).setAction(ANSWER), flags).getIntentSender());
    }
  }

  private static void show(Context c) {
    Main m = Focus.main;
    if (m != null && Main.visible) try { tell("confirm", ""); m.startActivity(ask); return; } catch (RuntimeException e) { Log.w("Reckon", "ask", e); }
    note(c, "The update is ready", "Tap to install it", PendingIntent.getActivity(c, 6, ask, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
  }
  @Override public void onReceive(Context c, Intent in) {
    if (!ANSWER.equals(in.getAction())) return;
    int status = in.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent q = in.getParcelableExtra(Intent.EXTRA_INTENT);
      if (q == null) { tell("error", "Android could not open the installer."); return; }
      ask = q.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      show(c);
      return;
    }
    ask = null;
    if (status == PackageInstaller.STATUS_SUCCESS) return;
    prefs(c).edit().remove("reopen").apply();
    if (status == PackageInstaller.STATUS_FAILURE_ABORTED) { tell("ready", ""); return; }
    Log.w("Reckon", "install " + status + " " + in.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
    tell("error", status == PackageInstaller.STATUS_FAILURE_STORAGE ? "There is not enough free space for the update." : status == PackageInstaller.STATUS_FAILURE_BLOCKED ? "Your phone blocked the installation. Play Protect or another app may be the reason." : "Android could not install the update. Tap Update to try again.");
  }

  /** The new version is in place. Android has closed the app for that, so this leads back. */
  static void replaced(Context c) {
    long at = prefs(c).getLong("reopen", 0);
    prefs(c).edit().remove("reopen").apply();
    File[] old = new File(c.getCacheDir(), "update").listFiles();
    if (old != null) for (File f : old) f.delete();
    if (System.currentTimeMillis() - at > 10 * 60_000L) return;
    Intent open = new Intent(c, Main.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    note(c, "Reckon is up to date", "Version " + BuildConfig.VERSION_NAME + " is installed. Tap to open.", PendingIntent.getActivity(c, 7, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    if (Settings.canDrawOverlays(c)) try { c.startActivity(open); } catch (RuntimeException e) { /* the notification is there */ }
  }
  private static void note(Context c, String title, String text, PendingIntent tap) {
    NotificationManager nm = c.getSystemService(NotificationManager.class);
    nm.createNotificationChannel(new NotificationChannel("updates", "App updates", NotificationManager.IMPORTANCE_HIGH));
    nm.notify(NOTE, new Notification.Builder(c, "updates").setSmallIcon(R.drawable.note).setColor(0xFFA62BFF).setAutoCancel(true).setContentTitle(title).setContentText(text).setContentIntent(tap).build());
  }
}
