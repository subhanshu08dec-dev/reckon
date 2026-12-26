package app.reckon;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;

/** Shows the bundled app from a private https address, so saved progress belongs to one stable origin. */
public class Main extends Activity {
  static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/index.html";
  static final String OPEN = "app.reckon.OPEN";
  static final int SAVE = 1, PICK = 2;
  String pending;
  ValueCallback<Uri[]> picker;
  WebView web;
  FrameLayout root;
  /** Null before Android 13, or if this phone's graphics cannot run it. Then the page draws its own tab bar. */
  GlassBar bar;
  int top, bottom;
  /** The app is on screen. */
  static volatile boolean visible;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    turn();
    boolean night = night();
    getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(room(night)));
    look(night);
    if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
    root = Build.VERSION.SDK_INT >= 33 ? new GlassBar.Stage(this) : new FrameLayout(this);
    setContentView(root);
    cover(night);
    firstInsets();
    if (Build.VERSION.SDK_INT >= 33) try {
      bar = new GlassBar(this, new GlassBar.Host() {
        @Override public void chosen(int tab) { if (web != null) web.evaluateJavascript("window.__tab&&window.__tab(" + tab + ")", null); }
        @Override public void passed() { if (web != null) web.evaluateJavascript("window.__tick&&window.__tick()", null); }
      });
      ((GlassBar.Stage) root).bar = bar;
    } catch (RuntimeException e) { android.util.Log.w("Reckon", "No native glass", e); }
    root.setOnApplyWindowInsetsListener((v, in) -> {
      if (Build.VERSION.SDK_INT >= 30) {
        android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
        top = b.top;
        // With the keyboard open the page ends above it, so the field being typed in stays visible.
        int keys = in.getInsets(WindowInsets.Type.ime()).bottom;
        bottom = keys > 0 ? 0 : b.bottom;
        v.setPadding(0, 0, 0, keys);
      } else { top = in.getSystemWindowInsetTop(); bottom = in.getSystemWindowInsetBottom(); }
      insets();
      return in;
    });
    if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    // Ask for the screen's fastest refresh rate at its current size.
    android.view.Display.Mode now = getWindowManager().getDefaultDisplay().getMode(), best = now;
    for (android.view.Display.Mode m : getWindowManager().getDefaultDisplay().getSupportedModes()) if (m.getPhysicalWidth() == now.getPhysicalWidth() && m.getRefreshRate() > best.getRefreshRate()) best = m;
    android.view.WindowManager.LayoutParams a = getWindow().getAttributes();
    a.preferredDisplayModeId = best.getModeId();
    getWindow().setAttributes(a);
    open(link(getIntent()));
  }
  /** The screen a tapped reminder points to. */
  static String link(Intent in) {
    if (in == null || !OPEN.equals(in.getAction())) return "";
    if ("focus".equals(in.getStringExtra("page"))) return "#/focus";
    if ("chat".equals(in.getStringExtra("page"))) return "#/chat/" + String.valueOf(in.getStringExtra("person")).replaceAll("[^0-9a-f-]", "");
    int id = in.getIntExtra("id", 0);
    return id > 0 ? "#/topic/" + id : "#/revise";
  }

  void open(String link) {
    if (bar != null) { GlassBar.Page p = new GlassBar.Page(this); p.bar = bar; web = p; } else web = new WebView(this);
    web.setBackgroundColor(Color.TRANSPARENT);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setVerticalScrollBarEnabled(false);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    s.setMinimumFontSize(1); s.setMinimumLogicalFontSize(1); // small print on a PDF page stays small
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    web.addJavascriptInterface(new Shell(), "Shell");
    web.setWebViewClient(new Client());
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (picker != null) picker.onReceiveValue(null);
        picker = cb;
        String want = p.getAcceptTypes().length > 0 && !p.getAcceptTypes()[0].isEmpty() ? p.getAcceptTypes()[0] : "*/*";
        boolean many = p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
        Intent pick = want.startsWith("image/") && Build.VERSION.SDK_INT >= 33 ? new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*") : new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(want.contains("/") ? want : "*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many);
        if (many && want.startsWith("image/") && Build.VERSION.SDK_INT >= 33) pick.putExtra(android.provider.MediaStore.EXTRA_PICK_IMAGES_MAX, Math.min(10, android.provider.MediaStore.getPickImagesMaxLimit()));
        try { startActivityForResult(pick, PICK); return true; }
        catch (ActivityNotFoundException e) { picker = null; return false; }
      }
    });
    root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    if (bar != null) {
      if (bar.getParent() == null) root.addView(bar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
      if (bar.crown.getParent() == null) root.addView(bar.crown, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
      bar.crown.bringToFront();
      bar.bringToFront();
      bar.over(web);
    }
    web.loadUrl(HOME + link);
  }
  /* ---- Opening ----
     The page, the glass over it and the space for the status bar are ready at different moments. Until all of them are, the
     opening picture stays in front. Everything behind it is already drawn for real, so then one finished picture appears. */
  private View cover, splash;
  private boolean open;
  private final long born = android.os.SystemClock.uptimeMillis();
  static int room(boolean night) { return night ? Color.BLACK : 0xfff2f2f7; }
  /** The theme the app had last time. The first time it is the phone's. */
  private boolean night() {
    int was = getSharedPreferences("shell", MODE_PRIVATE).getInt("theme", -1);
    return was < 0 ? (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES : was == 1;
  }
  void theme(boolean night) {
    getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(room(night)));
    getSharedPreferences("shell", MODE_PRIVATE).edit().putInt("theme", night ? 1 : 0).apply();
    if (Build.VERSION.SDK_INT >= 31) getSplashScreen().setSplashScreenTheme(night ? R.style.AppDark : R.style.AppLight);
  }
  private void cover(boolean night) {
    cover = new View(this);
    cover.setBackgroundColor(room(night));
    addContentView(cover, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    if (Build.VERSION.SDK_INT >= 31) getSplashScreen().setOnExitAnimationListener((v) -> { splash = v; if (open) lift(v, v::remove); });
    root.postDelayed(this::reveal, 7000); // Whatever happens, the app opens.
  }
  /** The page says it is complete. The next picture of it is the one to show. */
  void ready() {
    if (open || web == null) return;
    android.util.Log.i("Reckon", "page complete after " + (android.os.SystemClock.uptimeMillis() - born) + " ms");
    web.postVisualStateCallback(1, new WebView.VisualStateCallback() { @Override public void onComplete(long id) { root.postOnAnimation(() -> root.postOnAnimation(Main.this::reveal)); } });
    root.postDelayed(this::reveal, 700);
  }
  private void reveal() {
    if (open) return;
    android.util.Log.i("Reckon", "shown after " + (android.os.SystemClock.uptimeMillis() - born) + " ms");
    open = true;
    if (bar != null) bar.awake();
    View c = cover;
    cover = null;
    lift(c, () -> ((ViewGroup) c.getParent()).removeView(c));
    if (Build.VERSION.SDK_INT >= 31 && splash != null) { android.window.SplashScreenView v = (android.window.SplashScreenView) splash; lift(v, v::remove); }
    splash = null;
  }
  private static void lift(View v, Runnable done) { v.animate().alpha(0).setDuration(170).setInterpolator(new android.view.animation.DecelerateInterpolator()).withLayer().withEndAction(done); }
  /** Known before the page is made, so nothing moves down later to make room for the clock. */
  @SuppressLint({ "InternalInsetResource", "DiscouragedApi" }) private void firstInsets() {
    if (Build.VERSION.SDK_INT >= 30) {
      android.graphics.Insets b = getWindowManager().getCurrentWindowMetrics().getWindowInsets().getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
      top = b.top; bottom = b.bottom;
    } else {
      int t = getResources().getIdentifier("status_bar_height", "dimen", "android"), n = getResources().getIdentifier("navigation_bar_height", "dimen", "android");
      top = t > 0 ? getResources().getDimensionPixelSize(t) : 0; bottom = n > 0 ? getResources().getDimensionPixelSize(n) : 0;
    }
    if (bar != null) { bar.topInset = top; bar.insets(bottom); }
  }
  void insets() {
    if (bar != null) { bar.topInset = top; bar.insets(bottom); }
    if (web == null) return;
    float d = getResources().getDisplayMetrics().density;
    web.evaluateJavascript("(r=>{if(!r)return;r.style.setProperty('--safe-top','" + Math.round(top / d) + "px');r.style.setProperty('--safe-bottom','" + Math.round(bottom / d) + "px')})(document.documentElement)", null);
  }
  /** Dark or light status bar icons, to suit the screen behind them. */
  void look(boolean dark) {
    int f = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
    if (!dark) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
    getWindow().getDecorView().setSystemUiVisibility(f);
  }
  /** A phone stays upright. A tablet and an unfolded phone turn freely, and the page lays itself out for the width (styles/tablet.css). */
  void turn() {
    int want = getResources().getConfiguration().smallestScreenWidthDp >= 600 ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
    if (getRequestedOrientation() != want) setRequestedOrientation(want);
  }
  void back() { if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
  @Override public void onBackPressed() { back(); }
  @Override protected void onStart() { super.onStart(); visible = true; Focus.main = this; Focus.look(this); getSystemService(android.app.NotificationManager.class).cancel(Reminders.TIMER_NOTE); }
  @Override protected void onStop() { super.onStop(); visible = false; Focus.look(this); }
  @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
  @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); if (bar != null && open) bar.again(); Updates.back(this); }
  /** The bubble or the notification paused or resumed the session: the page takes that over. */
  void focusChanged() { if (web != null) web.evaluateJavascript("window.__focus&&window.__focus()", null); }
  @Override protected void onDestroy() { if (Focus.main == this) Focus.main = null; if (web != null) { root.removeView(web); web.destroy(); web = null; } super.onDestroy(); }

  @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); turn(); if (web != null) web.evaluateJavascript("window.__dark&&window.__dark()", null); }
  @Override protected void onActivityResult(int what, int result, Intent data) {
    super.onActivityResult(what, result, data);
    Uri u = result == RESULT_OK && data != null ? data.getData() : null;
    if (what == Pdf.IMPORT || what == Pdf.IMAGE || what == Pdf.PLACE) { Pdf.result(this, what, u); return; }
    if (what == PICK && picker != null) { picker.onReceiveValue(all(result, data, u)); picker = null; }
    if (what == SAVE && pending != null) {
      String text = pending;
      pending = null;
      if (u == null) return;
      boolean ok = false;
      try (OutputStream out = getContentResolver().openOutputStream(u, "wt")) { out.write(text.getBytes(StandardCharsets.UTF_8)); ok = true; } catch (IOException | RuntimeException e) { /* told below */ }
      web.evaluateJavascript("window.__file&&window.__file(" + ok + ")", null);
    }
  }
  /** Everything that was chosen: several come in a list, one comes by itself. */
  private static Uri[] all(int result, Intent data, Uri one) {
    if (result != RESULT_OK || data == null) return null;
    ClipData many = data.getClipData();
    if (many == null || many.getItemCount() == 0) return one == null ? null : new Uri[] { one };
    Uri[] out = new Uri[many.getItemCount()];
    for (int i = 0; i < out.length; i++) out[i] = many.getItemAt(i).getUri();
    return out;
  }
  void settings(String action, boolean own) {
    Intent in = new Intent(action);
    if (own) in.setData(Uri.parse("package:" + getPackageName()));
    in.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
    try { startActivity(in); } catch (ActivityNotFoundException | SecurityException e) { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
  }

  class Client extends WebViewClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (!HOST.equals(u.getHost())) return null;
      if (u.getPath() != null && u.getPath().startsWith("/pdf/")) return Pdf.serve(Main.this, u);
      String p = u.getPath() == null || "/".equals(u.getPath()) ? "/index.html" : u.getPath();
      try { return new WebResourceResponse(type(p), p.contains(".woff") || p.endsWith(".png") || p.endsWith(".webp") || p.endsWith(".mp3") ? null : "utf-8", getAssets().open("www" + p)); }
      catch (IOException e) { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", Collections.emptyMap(), null); }
    }
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
    @Override public void onPageFinished(WebView v, String url) { insets(); }
    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
      if (v != web) return true;
      root.removeView(web); web.destroy(); open("");
      return true;
    }
  }
  static String type(String p) {
    return p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".woff2") ? "font/woff2" : p.endsWith(".woff") ? "font/woff"
      : p.endsWith(".png") ? "image/png" : p.endsWith(".webp") ? "image/webp" : p.endsWith(".mp3") ? "audio/mpeg" : p.endsWith(".json") ? "application/json" : p.endsWith(".webmanifest") ? "application/manifest+json" : "text/plain";
  }

  /* ---- Updates from this project's GitHub releases ---- */
  void tell(String what, String detail) {
    runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.__update&&window.__update(" + org.json.JSONObject.quote(what) + "," + org.json.JSONObject.quote(detail) + ")", null); });
  }
  @Override protected void onNewIntent(Intent in) {
    super.onNewIntent(in);
    if (OPEN.equals(in.getAction())) { if (web != null) web.evaluateJavascript("location.hash='" + link(in) + "'", null); return; }
  }

  /** window.Shell in the web code. Only bundled pages are ever loaded, so no other site can reach it. */
  class Shell {
    @JavascriptInterface public int build() { return BuildConfig.VERSION_CODE; }
    /** The space the system bars need, in CSS pixels, before the first picture. */
    @JavascriptInterface public String safe() { float d = getResources().getDisplayMetrics().density; return Math.round(top / d) + "," + Math.round(bottom / d); }
    @JavascriptInterface public void ready() { runOnUiThread(Main.this::ready); }
    @JavascriptInterface public void theme(boolean dark) { runOnUiThread(() -> Main.this.theme(dark)); }
    @JavascriptInterface public boolean glass() { return bar != null; }
    @JavascriptInterface public void bar(int tab, boolean dark, boolean covered) { runOnUiThread(() -> { if (bar != null) bar.state(tab, dark, covered); }); }
    /* The glass at the top, see Crown.java and src/ui/nav.ts */
    @JavascriptInterface public void crown(String wish) { runOnUiThread(() -> { if (bar != null) bar.crown.set(wish); }); }
    @JavascriptInterface public void crownTitle(boolean show) { runOnUiThread(() -> { if (bar != null) bar.crown.title(show); }); }
    @JavascriptInterface public void crownClear(boolean yes) { runOnUiThread(() -> { if (bar != null) bar.crown.clear(yes); }); }
    @JavascriptInterface public void crownTouch(String id) { runOnUiThread(() -> { if (bar != null) bar.crown.touch(id); }); }
    @JavascriptInterface public void edge(float amount, boolean tinted) { runOnUiThread(() -> { if (bar != null) bar.edge(amount, tinted); }); }
    @JavascriptInterface public void awake(boolean on) { runOnUiThread(() -> { if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }); }
    @JavascriptInterface public void timer(double at) { Reminders.timer(Main.this, (long) at); }
    /* The PDF editor, see Pdf.java */
    @JavascriptInterface public void pdfImport() { runOnUiThread(() -> Pdf.pick(Main.this)); }
    @JavascriptInterface public void pdfImage(String id) { runOnUiThread(() -> Pdf.pickImage(Main.this, id)); }
    @JavascriptInterface public void pdfKeep(String id, String edit, String head) { Pdf.keep(Main.this, id, edit, head); }
    @JavascriptInterface public void pdfDelete(String id) { Pdf.delete(Main.this, id); }
    @JavascriptInterface public void pdfExport(String id, String job, boolean share) { Pdf.export(Main.this, id, job, share); }
    @JavascriptInterface public void pdfView(String address) { runOnUiThread(() -> Pdf.view(Main.this, address)); }
    @JavascriptInterface public void pdfSqueeze(String id, String job, int level, int limitKb) { Pdf.squeeze(Main.this, id, job, level, limitKb); }
    @JavascriptInterface public void pdfKeepSmall(String id, String name, boolean share) { Pdf.keepSmall(Main.this, id, name, share); }
    @JavascriptInterface public String pdfCut(String id, String base64, boolean photo, boolean keep) { return Pdf.cut(Main.this, id, base64, photo, keep); }
    @JavascriptInterface public boolean pdfUseCut(String id, String name) { return Pdf.useCut(Main.this, id, name); }
    @JavascriptInterface public void pdfDropCut(String name) { Pdf.dropCut(Main.this, name); }
    @JavascriptInterface public void pdfSubject(String id, String src) { runOnUiThread(() -> Pdf.subject(Main.this, id, src)); }
    @JavascriptInterface public void pdfPicture(String id, String name, String title, boolean share) { Pdf.picture(Main.this, id, name, title, share); }
    @JavascriptInterface public void pdfClose() { Pdf.close(); }
    @JavascriptInterface public void focus(String live) { Focus.set(Main.this, live); }
    @JavascriptInterface public String focusNow() { return Focus.read(Main.this); }
    @JavascriptInterface public boolean canFloat() { return Settings.canDrawOverlays(Main.this); }
    @JavascriptInterface public void chat(String secret, String server, String key) { Chats.set(Main.this, secret, server, key); }
    @JavascriptInterface public void chatSeen(String person) { Chats.seen(Main.this, person); }
    @JavascriptInterface public void chatFile(String url, String name, String type, String what) { Chats.file(Main.this, url, name, type, what); }
    @JavascriptInterface public void copy(String text) { runOnUiThread(() -> getSystemService(android.content.ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Reckon", text))); }
    @JavascriptInterface public void send(String text) { runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))); }
    @JavascriptInterface public String repo() { return BuildConfig.REPO; }
    @JavascriptInterface public boolean phoneDark() { return (getApplicationContext().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }
    @JavascriptInterface public void sync(String plan, String backup) { Reminders.sync(Main.this, plan, backup); }
    @JavascriptInterface public String takeSnoozes() { return Reminders.takeSnoozes(Main.this); }
    @JavascriptInterface public String health() {
      boolean battery = getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
      return "{\"notify\":" + Reminders.allowed(Main.this) + ",\"exact\":" + Reminders.exact(Main.this) + ",\"battery\":" + battery + "}";
    }
    @JavascriptInterface public void fix(String what) {
      runOnUiThread(() -> {
        boolean asked = getSharedPreferences("shell", MODE_PRIVATE).getBoolean("asked", false);
        if ("exact".equals(what) && Build.VERSION.SDK_INT >= 31) settings(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, true);
        else if ("float".equals(what)) settings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, true);
        else if ("battery".equals(what)) settings(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS, false);
        else if (Build.VERSION.SDK_INT >= 33 && (!asked || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
          getSharedPreferences("shell", MODE_PRIVATE).edit().putBoolean("asked", true).apply();
          requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 3);
        } else settings(Settings.ACTION_APP_NOTIFICATION_SETTINGS, false);
      });
    }
    @JavascriptInterface public void testReminder() { if (Reminders.allowed(Main.this)) Reminders.post(Main.this, true); else fix("notify"); }
    @JavascriptInterface public void save(String name, String type, String text) {
      runOnUiThread(() -> {
        pending = text;
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name), SAVE); }
        catch (ActivityNotFoundException e) { pending = null; web.evaluateJavascript("window.__file&&window.__file(false)", null); }
      });
    }
    @JavascriptInterface public void share(String name, String type, String text) {
      runOnUiThread(() -> {
        try {
          File dir = new File(getCacheDir(), "share"), f = new File(dir, new File(name).getName());
          dir.mkdirs();
          Files.write(f.toPath(), text.getBytes(StandardCharsets.UTF_8));
          Uri u = Uri.parse("content://" + getPackageName() + ".share/" + Uri.encode(f.getName()));
          Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
          send.setClipData(ClipData.newRawUri(null, u));
          startActivity(Intent.createChooser(send, null));
        } catch (IOException | RuntimeException e) { web.evaluateJavascript("window.__file&&window.__file(false)", null); }
      });
    }
    @JavascriptInterface public String backups() {
      String[] all = Reminders.folder(Main.this).list((d, n) -> n.endsWith(".json") && !n.equals("latest.json"));
      if (all == null) return "[]";
      Arrays.sort(all, java.util.Collections.reverseOrder());
      return new org.json.JSONArray(Arrays.asList(all)).toString();
    }
    @JavascriptInterface public String readBackup(String name) {
      try { return new String(Files.readAllBytes(new File(Reminders.folder(Main.this), new File(name).getName()).toPath()), StandardCharsets.UTF_8); } catch (IOException e) { return ""; }
    }
    @JavascriptInterface public void safety(String text) throws IOException { Reminders.write(new File(Reminders.folder(Main.this), "safety.json"), text); }
    @JavascriptInterface public void look(boolean dark) { runOnUiThread(() -> Main.this.look(dark)); }
    @JavascriptInterface public void update(String address) { runOnUiThread(() -> Updates.start(Main.this, address)); }
  }
}
