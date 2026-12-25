package app.reckon;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The daily revision reminder and the daily backup, which must work while the app is closed.
 * An alarm rings at the chosen time. A job every 4 hours sets the alarm again and delivers a
 * reminder that was missed. The web app sends the list of due dates here whenever it changes.
 */
public class Reminders extends BroadcastReceiver {
  static final String DAILY = "app.reckon.DAILY", SNOOZE = "app.reckon.SNOOZE", MAIN = "revision", EACH = "topics", GROUP = "revision";
  static final String TIMER = "app.reckon.TIMER";
  static final int TIMER_NOTE = 9, SUMMARY = 1, MAX_EACH = 5, JOB = 7, KEEP = 7;
  private static final Object LOCK = new Object();

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("revision", Context.MODE_PRIVATE); }
  static JSONObject plan(Context c) { try { return new JSONObject(prefs(c).getString("plan", "{}")); } catch (JSONException e) { return new JSONObject(); } }

  @Override public void onReceive(Context c, Intent in) {
    String action = in.getAction();
    if (DAILY.equals(action)) post(c, false);
    else if (SNOOZE.equals(action)) snooze(c, in.getIntExtra("id", -1));
    if (TIMER.equals(action)) { timeUp(c); return; }
    Living.refresh(c);
    if (Living.CHANGE.equals(action)) return;
    Focus.wake(c); // a session that was going on before a restart or an update
    arm(c); // after a restart, an update, a new time or time zone, and for tomorrow
    job(c);
  }

  static class Topic {
    final int id, number; final String name, subject; final LocalDate due;
    Topic(JSONObject o) throws JSONException { id = o.getInt("id"); number = o.getInt("n"); name = o.getString("name"); subject = o.optString("subject"); due = LocalDate.parse(o.getString("due")); }
    String line(LocalDate today) {
      long late = ChronoUnit.DAYS.between(due, today);
      return (subject.isEmpty() ? "" : subject + ": ") + name + ", revision " + number + (late < 1 ? " is due today" : late == 1 ? " is 1 day overdue" : " is " + late + " days overdue");
    }
  }
  static List<Topic> due(Context c) {
    List<Topic> out = new ArrayList<>();
    JSONArray all = plan(c).optJSONArray("topics");
    LocalDate today = LocalDate.now();
    for (int i = 0; all != null && i < all.length(); i++) try { Topic t = new Topic(all.getJSONObject(i)); if (!t.due.isAfter(today)) out.add(t); } catch (JSONException | RuntimeException e) { /* skip a damaged row */ }
    out.sort((a, b) -> a.due.compareTo(b.due));
    return out;
  }

  static void sync(Context c, String plan, String backup) {
    synchronized (LOCK) {
      prefs(c).edit().putString("plan", plan).apply();
      try { write(new File(folder(c), "latest.json"), backup); } catch (IOException e) { Log.w("Reckon", "backup", e); }
    }
    arm(c); job(c); daily(c);
    if (due(c).isEmpty()) c.getSystemService(NotificationManager.class).cancelAll();
  }

  /* ---- Alarm and safety net ---- */
  static LocalTime time(Context c) { try { return LocalTime.parse(plan(c).optString("at", "19:00")); } catch (RuntimeException e) { return LocalTime.of(19, 0); } }
  static boolean exact(Context c) { return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }
  static void arm(Context c) {
    AlarmManager am = c.getSystemService(AlarmManager.class);
    PendingIntent ring = PendingIntent.getBroadcast(c, 0, new Intent(c, Reminders.class).setAction(DAILY), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    am.cancel(ring);
    if (!plan(c).optBoolean("remind")) return;
    ZonedDateTime now = ZonedDateTime.now(), at = now.with(time(c));
    if (!at.isAfter(now)) at = at.plusDays(1);
    long ms = at.toInstant().toEpochMilli();
    try { if (exact(c)) { am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, ring); return; } } catch (SecurityException e) { /* the permission was just taken away */ }
    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, ring);
  }
  /** The end of a break. Inside the app the page rings by itself, this one is for when it is out of sight. */
  static void timer(Context c, long at) {
    AlarmManager am = c.getSystemService(AlarmManager.class);
    PendingIntent ring = PendingIntent.getBroadcast(c, 2, new Intent(c, Reminders.class).setAction(TIMER), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    am.cancel(ring);
    if (at <= 0) { c.getSystemService(NotificationManager.class).cancel(TIMER_NOTE); return; }
    try { if (exact(c)) { am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring); return; } } catch (SecurityException e) { /* the permission was just taken away */ }
    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring);
  }
  static void timeUp(Context c) {
    if (Living.visible || !allowed(c)) return;
    NotificationManager nm = c.getSystemService(NotificationManager.class);
    NotificationChannel ch = new NotificationChannel("timer", "Relax timer", NotificationManager.IMPORTANCE_HIGH);
    ch.enableVibration(true); ch.setVibrationPattern(new long[] { 0, 400, 200, 400, 200, 700 });
    ch.setSound(android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM), new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build());
    nm.createNotificationChannel(ch);
    PendingIntent show = PendingIntent.getActivity(c, 3, new Intent(c, Main.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    nm.notify(TIMER_NOTE, new Notification.Builder(c, "timer").setSmallIcon(R.drawable.note).setColor(0xFF7A5BEA).setAutoCancel(true).setCategory(Notification.CATEGORY_ALARM)
      .setContentTitle("Time\u2019s up").setContentText("Your break is over. Welcome back.").setContentIntent(show).setTimeoutAfter(10 * 60_000L).build());
  }
  static void job(Context c) {
    JobScheduler js = c.getSystemService(JobScheduler.class);
    if (js.getPendingJob(JOB) == null) js.schedule(new JobInfo.Builder(JOB, new ComponentName(c, Check.class)).setPeriodic(4 * 3_600_000L).setPersisted(true).build());
  }
  public static class Check extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
      new Thread(() -> {
        arm(this);
        if (!LocalTime.now().isBefore(time(this))) post(this, false);
        daily(this);
        Living.refresh(this);
        jobFinished(p, false);
      }).start();
      return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }
  }

  /* ---- Notifications ---- */
  static boolean allowed(Context c) { return c.getSystemService(NotificationManager.class).areNotificationsEnabled(); }
  /** At most once a day, and only when something is due. A test ignores both. */
  static void post(Context c, boolean test) {
    synchronized (LOCK) {
      JSONObject plan = plan(c);
      String today = LocalDate.now().toString();
      if (!allowed(c) || (!test && (!plan.optBoolean("remind") || today.equals(prefs(c).getString("told", ""))))) return;
      List<Topic> due = due(c);
      if (due.isEmpty() && !test) return; // stays unmarked, but the topics of a new day are known already
      if (!test) prefs(c).edit().putString("told", today).commit();
      NotificationManager nm = c.getSystemService(NotificationManager.class);
      nm.createNotificationChannel(new NotificationChannel(MAIN, "Revision reminder", NotificationManager.IMPORTANCE_DEFAULT));
      NotificationChannel quiet = new NotificationChannel(EACH, "Single topics", NotificationManager.IMPORTANCE_LOW);
      nm.createNotificationChannel(quiet);
      boolean each = plan.optBoolean("each") && !due.isEmpty();
      Notification.InboxStyle lines = new Notification.InboxStyle();
      for (Topic t : due.subList(0, Math.min(6, due.size()))) lines.addLine(t.line(LocalDate.now()));
      if (due.size() > 6) lines.setSummaryText("and " + (due.size() - 6) + " more");
      Notification.Builder b = new Notification.Builder(c, MAIN).setSmallIcon(R.drawable.note).setColor(0xFF7A5BEA).setAutoCancel(true).setOnlyAlertOnce(!test).setCategory(Notification.CATEGORY_REMINDER)
        .setContentTitle(due.isEmpty() ? "Reminders are working" : due.size() == 1 ? "1 topic due" : due.size() + " topics due")
        .setContentText(due.isEmpty() ? "Nothing is due today." : due.get(0).line(LocalDate.now())).setContentIntent(open(c, 0));
      if (!due.isEmpty()) b.setStyle(lines);
      if (each) b.setGroup(GROUP).setGroupSummary(true);
      else if (!due.isEmpty()) b.addAction(new Notification.Action.Builder(null, "Snooze 1 day", snoozeIntent(c, 0)).build());
      nm.notify(SUMMARY, b.build());
      if (each) for (Topic t : due.subList(0, Math.min(MAX_EACH, due.size())))
        nm.notify("topic", t.id, new Notification.Builder(c, EACH).setSmallIcon(R.drawable.note).setColor(0xFF7A5BEA).setAutoCancel(true).setGroup(GROUP).setContentTitle(t.name).setContentText(t.line(LocalDate.now()))
          .setContentIntent(open(c, t.id)).addAction(new Notification.Action.Builder(null, "Snooze 1 day", snoozeIntent(c, t.id)).build()).build());
    }
  }
  static PendingIntent open(Context c, int id) {
    Intent in = new Intent(c, Main.class).setAction(Main.OPEN).setData(Uri.parse("reckon:" + id)).putExtra("id", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    return PendingIntent.getActivity(c, id, in, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }
  static PendingIntent snoozeIntent(Context c, int id) {
    return PendingIntent.getBroadcast(c, id, new Intent(c, Reminders.class).setAction(SNOOZE).setData(Uri.parse("reckon:" + id)).putExtra("id", id), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }
  /** Moves the date here at once and leaves a note for the web app, which owns the data. id 0 means everything due. */
  static void snooze(Context c, int id) {
    synchronized (LOCK) {
      try {
        JSONObject plan = plan(c);
        JSONArray all = plan.optJSONArray("topics"), notes = new JSONArray(prefs(c).getString("snoozes", "[]"));
        LocalDate today = LocalDate.now();
        for (int i = 0; all != null && i < all.length(); i++) {
          JSONObject o = all.getJSONObject(i);
          if ((id != 0 && o.getInt("id") != id) || LocalDate.parse(o.getString("due")).isAfter(today)) continue;
          o.put("due", today.plusDays(1).toString());
          notes.put(new JSONArray().put(o.getInt("id")).put(today.toString()));
        }
        prefs(c).edit().putString("plan", plan.toString()).putString("snoozes", notes.toString()).commit();
      } catch (JSONException | RuntimeException e) { Log.w("Reckon", "snooze", e); }
    }
    NotificationManager nm = c.getSystemService(NotificationManager.class);
    if (id == 0) nm.cancelAll(); else nm.cancel("topic", id);
    if (due(c).isEmpty()) nm.cancelAll();
  }
  static String takeSnoozes(Context c) {
    synchronized (LOCK) { String s = prefs(c).getString("snoozes", "[]"); prefs(c).edit().remove("snoozes").commit(); return s; }
  }

  /* ---- Backups, one file a day ---- */
  static File folder(Context c) { File f = new File(c.getFilesDir(), "backups"); f.mkdirs(); return f; }
  static void write(File to, String text) throws IOException {
    File part = new File(to.getPath() + ".part"); // a crash half way never damages the last good copy
    Files.write(part.toPath(), text.getBytes(StandardCharsets.UTF_8));
    Files.move(part.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING);
  }
  static void daily(Context c) {
    synchronized (LOCK) {
      JSONArray topics = plan(c).optJSONArray("topics");
      File latest = new File(folder(c), "latest.json"), day = new File(folder(c), "auto-" + LocalDate.now() + ".json");
      if (topics == null || topics.length() == 0 || !latest.exists()) return;
      try { Files.copy(latest.toPath(), day.toPath(), StandardCopyOption.REPLACE_EXISTING); } catch (IOException e) { Log.w("Reckon", "backup", e); return; }
      String[] old = folder(c).list((d, n) -> n.startsWith("auto-") && n.endsWith(".json"));
      if (old == null) return;
      Arrays.sort(old);
      for (int i = 0; i < old.length - KEEP; i++) new File(folder(c), old[i]).delete();
    }
  }
}
