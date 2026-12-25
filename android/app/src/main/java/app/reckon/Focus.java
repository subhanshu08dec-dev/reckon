package app.reckon;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps the focus session in sight while the app is closed: a notification with the running time, and a bubble over
 * other apps if that is allowed. The session is the same small record the page keeps (src/core/focus.ts): a list of
 * times. Pausing here changes that record and the page takes it over.
 */
public class Focus extends Service {
  static final String FLIP = "app.reckon.FLIP";
  static final int NOTE = 12;
  static volatile Focus running;
  /** The app's window while it exists. */
  static volatile Main main;
  private static final Handler ui = new Handler(Looper.getMainLooper());
  private Bubble bubble;
  /** Swiped away for now. It comes back after the next visit to the app. */
  boolean hidden;

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("focus", Context.MODE_PRIVATE); }
  static String read(Context c) { return prefs(c).getString("live", ""); }

  /** One moment of the session, worked out from the record. */
  static class Now {
    final JSONObject live; final boolean on, study; final long ms, base, goal;
    Now(JSONObject o) throws JSONException {
      live = o;
      long since = o.getLong("since"), sum = 0;
      JSONArray parts = o.getJSONArray("parts");
      for (int i = 0; i < parts.length(); i++) sum += parts.getJSONArray(i).getLong(1) - parts.getJSONArray(i).getLong(0);
      on = since > 0; study = !"practice".equals(o.optString("kind"));
      ms = sum + (on ? Math.max(0, System.currentTimeMillis() - since) : 0);
      base = o.optLong("base"); goal = Math.max(1, o.optLong("goal", 1));
    }
    float share() { return Math.min(1, (base + ms) / (float) goal); }
    String name() { return study ? "Study" : "Practice"; }
    int color() { return study ? 0xFF1F9D5C : 0xFF0A7CF0; }
  }
  static Now now(Context c) { try { String s = read(c); return s.isEmpty() ? null : new Now(new JSONObject(s)); } catch (JSONException e) { return null; } }

  /** The page started, changed or ended a session. */
  static void set(Context c, String live) {
    synchronized (Focus.class) { prefs(c).edit().putString("live", live).commit(); }
    ui.post(() -> { if (!live.isEmpty()) wake(c); else if (running != null) running.end(); });
  }
  static void wake(Context c) {
    if (now(c) == null) return;
    if (running != null) { running.show(); return; }
    try { c.startForegroundService(new Intent(c, Focus.class)); } catch (RuntimeException e) { Log.w("Reckon", "focus", e); }
  }
  /** The app came into view or left it. */
  static void look(Context c) { Focus f = running; if (f == null) return; if (Living.visible) f.hidden = false; f.show(); }

  void flip() {
    synchronized (Focus.class) {
      Now n = now(this);
      if (n == null) { end(); return; }
      try {
        long t = System.currentTimeMillis(), since = n.live.getLong("since");
        if (since > 0) { n.live.getJSONArray("parts").put(new JSONArray().put(since).put(Math.max(since, t))); n.live.put("since", 0); } else n.live.put("since", t);
        prefs(this).edit().putString("live", n.live.toString()).commit();
      } catch (JSONException e) { return; }
    }
    show();
    if (main != null) main.focusChanged();
  }
  void open() {
    try { startActivity(page(this)); } catch (RuntimeException e) { Log.w("Reckon", "open", e); }
  }
  static Intent page(Context c) { return new Intent(c, Main.class).setAction(Main.OPEN).setData(Uri.parse("reckon:focus")).putExtra("page", "focus").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP); }

  @Override public IBinder onBind(Intent in) { return null; }
  @Override public void onCreate() { super.onCreate(); running = this; }
  @Override public int onStartCommand(Intent in, int flags, int id) {
    Now n = now(this);
    // Android wants a notification at once, even if there is nothing left to show.
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE, note(n), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(NOTE, note(n));
    } catch (RuntimeException e) { Log.w("Reckon", "foreground", e); stopSelf(); return START_NOT_STICKY; }
    if (n == null) { end(); return START_NOT_STICKY; }
    if (in != null && FLIP.equals(in.getAction())) flip(); else show();
    return START_STICKY;
  }
  @Override public void onDestroy() { if (bubble != null) bubble.gone(); bubble = null; if (running == this) running = null; super.onDestroy(); }
  void end() { if (bubble != null) bubble.gone(); bubble = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }

  /** Brings the notification and the bubble up to date. */
  void show() {
    Now n = now(this);
    if (n == null) { end(); return; }
    getSystemService(NotificationManager.class).notify(NOTE, note(n));
    boolean want = !Living.visible && !hidden && Settings.canDrawOverlays(this);
    if (want && bubble == null) try { bubble = new Bubble(this); } catch (RuntimeException e) { Log.w("Reckon", "bubble", e); }
    else if (!want && bubble != null) { bubble.gone(); bubble = null; }
    if (bubble != null) bubble.changed();
  }
  private Notification note(Now n) {
    NotificationChannel ch = new NotificationChannel("focus", "Focus timer", NotificationManager.IMPORTANCE_LOW);
    ch.setShowBadge(false);
    getSystemService(NotificationManager.class).createNotificationChannel(ch);
    Notification.Builder b = new Notification.Builder(this, "focus").setSmallIcon(R.drawable.note).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_STOPWATCH).setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(PendingIntent.getActivity(this, 4, page(this), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    if (n == null) return b.setContentTitle("Focus timer").build();
    if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
    b.setColor(n.color()).setContentTitle(n.name() + (n.on ? "" : " paused at " + time(n.ms))).setContentText(n.on ? "Focus timer is running" : "Tap Continue when you\u2019re back")
      .addAction(new Notification.Action.Builder(null, n.on ? "Pause" : "Continue", PendingIntent.getForegroundService(this, 5, new Intent(this, Focus.class).setAction(FLIP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
    if (n.on) b.setUsesChronometer(true).setShowWhen(true).setWhen(System.currentTimeMillis() - n.ms); else b.setShowWhen(false);
    return b.build();
  }
  static String time(long ms) {
    long s = ms / 1000;
    return s >= 3600 ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String.format(java.util.Locale.ROOT, "%02d:%02d", s / 60, s % 60);
  }
}
