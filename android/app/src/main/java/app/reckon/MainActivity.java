package app.reckon;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;

/** Shows the bundled app from a private https address, so saved progress belongs to one stable origin. */
public class MainActivity extends Activity {
  static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/index.html";
  static final String INSTALL = "app.reckon.INSTALL", FROM = "https://github.com/" + BuildConfig.REPO + "/releases/download/";
  WebView web;
  FrameLayout root;
  int top, bottom;
  volatile boolean loading;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    look(false);
    if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
    root = new FrameLayout(this);
    setContentView(root);
    root.setOnApplyWindowInsetsListener((v, in) -> {
      if (Build.VERSION.SDK_INT >= 30) {
        android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
        top = b.top; bottom = b.bottom;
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
    open();
  }

  void open() {
    web = new WebView(this);
    web.setBackgroundColor(Color.TRANSPARENT);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setVerticalScrollBarEnabled(false);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    web.addJavascriptInterface(new Shell(), "Shell");
    web.setWebViewClient(new Client());
    root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    web.loadUrl(HOME);
  }
  void insets() {
    if (web == null) return;
    float d = getResources().getDisplayMetrics().density;
    web.evaluateJavascript("document.documentElement.style.setProperty('--safe-top','" + Math.round(top / d) + "px');document.documentElement.style.setProperty('--safe-bottom','" + Math.round(bottom / d) + "px')", null);
  }
  /** Dark or light status bar icons, to suit the screen behind them. */
  void look(boolean dark) {
    int f = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
    if (!dark) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
    getWindow().getDecorView().setSystemUiVisibility(f);
  }
  void back() { if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
  @Override public void onBackPressed() { back(); }
  @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
  @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
  @Override protected void onDestroy() { if (web != null) { root.removeView(web); web.destroy(); web = null; } super.onDestroy(); }

  class Client extends WebViewClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl();
      if (!HOST.equals(u.getHost())) return null;
      String p = u.getPath() == null || "/".equals(u.getPath()) ? "/index.html" : u.getPath();
      try { return new WebResourceResponse(type(p), p.endsWith(".woff2") || p.endsWith(".png") ? null : "utf-8", getAssets().open("www" + p)); }
      catch (IOException e) { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", Collections.emptyMap(), null); }
    }
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
    @Override public void onPageFinished(WebView v, String url) { insets(); }
    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
      if (v != web) return true;
      root.removeView(web); web.destroy(); open();
      return true;
    }
  }
  static String type(String p) {
    return p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".woff2") ? "font/woff2"
      : p.endsWith(".png") ? "image/png" : p.endsWith(".webmanifest") ? "application/manifest+json" : "text/plain";
  }

  /* ---- Updates from this project's GitHub releases ---- */
  void tell(String what, String detail) {
    runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.__update&&window.__update(" + org.json.JSONObject.quote(what) + "," + org.json.JSONObject.quote(detail) + ")", null); });
  }
  void fetchUpdate(String address) {
    PackageInstaller pi = getPackageManager().getPackageInstaller();
    int id = -1;
    try {
      HttpURLConnection c = null;
      URL url = new URL(address);
      for (int hop = 0; hop < 6; hop++) { // GitHub forwards downloads to its file server
        if (!"https".equals(url.getProtocol())) throw new IOException("address");
        c = (HttpURLConnection) url.openConnection();
        c.setInstanceFollowRedirects(false); c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setRequestProperty("User-Agent", "Reckon");
        int code = c.getResponseCode();
        if (code < 300 || code > 399) break;
        url = new URL(url, c.getHeaderField("Location"));
        c.disconnect();
      }
      if (c.getResponseCode() != 200) throw new IOException("status");
      long size = c.getContentLengthLong(), done = 0;
      PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
      p.setAppPackageName(getPackageName()); // Android accepts only this app, signed with the same key
      id = pi.createSession(p);
      try (PackageInstaller.Session s = pi.openSession(id)) {
        try (InputStream in = c.getInputStream(); OutputStream out = s.openWrite("app", 0, size)) {
          byte[] b = new byte[65536];
          for (int n; (n = in.read(b)) > 0; ) { out.write(b, 0, n); done += n; }
          if (size > 0 && done != size) throw new IOException("incomplete");
          s.fsync(out);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        s.commit(PendingIntent.getActivity(this, id, new Intent(this, MainActivity.class).setAction(INSTALL), flags).getIntentSender());
      }
    } catch (IOException | RuntimeException e) {
      if (id >= 0) try { pi.abandonSession(id); } catch (RuntimeException x) { /* already gone */ }
      tell("error", "The download failed. Check your connection and try again.");
    } finally { loading = false; }
  }
  @Override protected void onNewIntent(Intent in) {
    super.onNewIntent(in);
    if (!INSTALL.equals(in.getAction())) return;
    int status = in.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent ask = in.getParcelableExtra(Intent.EXTRA_INTENT);
      try { if (ask != null) startActivity(ask); } catch (ActivityNotFoundException e) { tell("error", "Android could not open the installer."); }
    } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) tell("error", "The update was cancelled.");
    else if (status != PackageInstaller.STATUS_SUCCESS) tell("error", "Android could not install the update.");
  }

  /** window.Shell in the web code. Only bundled pages are ever loaded, so no other site can reach it. */
  class Shell {
    @JavascriptInterface public int build() { return BuildConfig.VERSION_CODE; }
    @JavascriptInterface public String repo() { return BuildConfig.REPO; }
    @JavascriptInterface public void look(boolean dark) { runOnUiThread(() -> MainActivity.this.look(dark)); }
    @JavascriptInterface public void update(String address) {
      if (loading || !address.startsWith(FROM)) return;
      loading = true;
      new Thread(() -> fetchUpdate(address)).start();
    }
  }
}
