package app.reckon;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The app icon follows the day: morning, afternoon, night, and festivals from festivals.json. Each icon is an entry
 * in the manifest and one of them is switched on. That only happens while the app is out of sight, because Android
 * may close the app's window when its icon changes. src/core/occasion.ts makes the same choice inside the app.
 */
final class Living {
  static final String CHANGE = "app.reckon.ICON", PLAIN = "MainActivity";
  static final String[] ICONS = { PLAIN, "Icon_baisakhi", "Icon_bow", "Icon_buddha", "Icon_chhath", "Icon_christmas", "Icon_dhanteras", "Icon_diwali", "Icon_durga", "Icon_gandhi", "Icon_ganesh", "Icon_gurpurab", "Icon_holi", "Icon_janmashtami", "Icon_lohri", "Icon_mahavir", "Icon_morning", "Icon_navratri", "Icon_newyear", "Icon_night", "Icon_onam", "Icon_rakhi", "Icon_rathyatra", "Icon_sankranti", "Icon_shivratri", "Icon_tricolor", "Icon_ugadi", "Icon_vasant" };
  /** Set by the app: it is on screen, or a round is running that must not be lost. */
  static volatile boolean visible, busy;

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("living", Context.MODE_PRIVATE); }
  static void set(Context c, boolean on) { prefs(c).edit().putBoolean("on", on).apply(); }

  static String wanted(Context c, LocalDateTime now) {
    if (!prefs(c).getBoolean("on", true)) return PLAIN;
    try (InputStream in = c.getAssets().open("www/festivals.json")) {
      ByteArrayOutputStream text = new ByteArrayOutputStream();
      byte[] part = new byte[8192];
      for (int n; (n = in.read(part)) > 0;) text.write(part, 0, n);
      JSONObject all = new JSONObject(text.toString("UTF-8"));
      String day = all.getJSONObject("days").optString(now.toLocalDate().toString(), "");
      if (!day.isEmpty()) return "Icon_" + all.getJSONObject("art").optString(day, day);
    } catch (IOException | JSONException e) { Log.w("Reckon", "festivals", e); }
    int h = now.getHour();
    return h >= 5 && h < 12 ? "Icon_morning" : h >= 12 && h < 18 ? PLAIN : "Icon_night";
  }

  /** Changes the icon if it is time to, and sets the clock for the next change. */
  static void refresh(Context c) {
    arm(c);
    if (visible || busy) return;
    synchronized (Living.class) {
      PackageManager pm = c.getPackageManager();
      String want = wanted(c, LocalDateTime.now());
      if (on(c, pm, want) && !othersOn(c, pm, want)) return;
      try {
        if (Build.VERSION.SDK_INT >= 33) {
          List<PackageManager.ComponentEnabledSetting> all = new ArrayList<>();
          for (String i : ICONS) if (on(c, pm, i) != i.equals(want)) all.add(new PackageManager.ComponentEnabledSetting(name(c, i), state(i.equals(want)), PackageManager.DONT_KILL_APP));
          pm.setComponentEnabledSettings(all);
        } else {
          // The new one first, so there is never a moment without an icon.
          pm.setComponentEnabledSetting(name(c, want), state(true), PackageManager.DONT_KILL_APP);
          for (String i : ICONS) if (!i.equals(want) && on(c, pm, i)) pm.setComponentEnabledSetting(name(c, i), state(false), PackageManager.DONT_KILL_APP);
        }
      } catch (RuntimeException e) { Log.w("Reckon", "icon", e); }
    }
  }
  private static int state(boolean on) { return on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED; }
  private static ComponentName name(Context c, String icon) { return new ComponentName(c.getPackageName(), "app.reckon." + icon); }
  private static boolean on(Context c, PackageManager pm, String icon) {
    int s = pm.getComponentEnabledSetting(name(c, icon));
    return s == PackageManager.COMPONENT_ENABLED_STATE_ENABLED || (s == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && icon.equals(PLAIN));
  }
  private static boolean othersOn(Context c, PackageManager pm, String but) { for (String i : ICONS) if (!i.equals(but) && on(c, pm, i)) return true; return false; }

  /** An alarm that never wakes the phone: a sleeping screen has no icon to show. */
  private static void arm(Context c) {
    LocalDateTime now = LocalDateTime.now(), next = now.toLocalDate().plusDays(1).atStartOfDay();
    for (int h : new int[] { 18, 12, 5 }) { LocalDateTime t = now.toLocalDate().atTime(LocalTime.of(h, 0)); if (t.isAfter(now)) next = t; }
    PendingIntent ring = PendingIntent.getBroadcast(c, 1, new Intent(c, Reminders.class).setAction(CHANGE), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    c.getSystemService(AlarmManager.class).set(AlarmManager.RTC, next.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() + 2000, ring);
  }
}
