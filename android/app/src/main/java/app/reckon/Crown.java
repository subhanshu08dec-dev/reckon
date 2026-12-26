package app.reckon;

import android.annotation.TargetApi;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.RectF;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.RuntimeShader;
import android.util.Base64;
import android.view.Choreographer;
import android.view.View;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The glass at the top: the buttons that float over a page and its small title. It is the same material as the tab bar, made
 * by the same light (GlassBar.OPTICS), so the page bends at its rims while it scrolls by. The page keeps the real buttons, which
 * are invisible there, and tells this class where they are and what is drawn on them (src/ui/nav.ts).
 */
@TargetApi(33)
final class Crown extends View implements Choreographer.FrameCallback {
  private static final int MOST = 4;
  private static final String GLASS = GlassBar.OPTICS + """
      uniform float4 pads[4];
      uniform float touch[4];
      uniform float show;
      uniform float dark;
      uniform float clear;
      half3 tone(half3 c, float s) { return mix(half3(dot(c, half3(0.2126, 0.7152, 0.0722))), c, half(s)); }
      half4 main(float2 p) {
        float s = 100000.0;
        float4 b = float4(0.0, 0.0, 1.0, 1.0);
        float lit = 0.0;
        for (int i = 0; i < 4; i++) {
          if (pads[i].z > 0.5) { float one = box(p, pads[i]); if (one < s) { s = one; b = pads[i]; lit = touch[i]; } }
        }
        if (s > 34.0 * d) return half4(0.0);
        float shade = (1.0 - smoothstep(-6.0 * d, 20.0 * d, box(p - float2(0.0, 6.0 * d), b))) * mix(mix(0.09, 0.4, dark), 0.1, clear) * show;
        float cover = clamp(0.5 - s, 0.0, 1.0) * show;
        if (cover <= 0.0) return half4(0.0, 0.0, 0.0, half(shade));
        float r = min(b.z, b.w);
        float2 q = p - side(p, b) * (min(40.0 * d, r * 1.45) * thrown(-s, min(20.0 * d, r * 0.85)));
        float o = 0.8 * d;
        half3 g = content.eval(q).rgb * 0.28 + (content.eval(q + float2(o, o)).rgb + content.eval(q + float2(-o, o)).rgb + content.eval(q + float2(o, -o)).rgb + content.eval(q - float2(o, o)).rgb) * 0.18;
        g = clamp(tone(g, 1.3), 0.0, 1.0);
        half3 body = half3(mix(mix(float3(1.0), float3(0.125, 0.125, 0.141), dark), float3(1.0), clear));
        g = mix(g, body, half(mix(mix(0.65, 0.5, dark), 0.2, clear)));
        g = mix(g, half3(1.0), half(lit * mix(mix(0.5, 0.14, dark), 0.16, clear)));
        float2 rel = (p - b.xy) / b.zw;
        float edge = smoothstep(0.2, 0.95, abs(rel.x + rel.y) * 0.707);
        float line = clamp(1.0 - abs(-s / d - 0.4) / 0.5, 0.0, 1.0);
        g = mix(g, half3(1.0), half(line * mix(mix(0.85, mix(0.1, 0.4, edge), dark), mix(0.25, 0.8, edge), clear)));
        return half4(g * half(cover), half(cover + shade * (1.0 - cover)));
      }
      """;

  private static final class Mark { Bitmap picture; float x, y, w, h; int colour; }
  private static final class Pad {
    String id;
    final GlassBar.Spring x = new GlassBar.Spring(0, 380, 34), w = new GlassBar.Spring(0, 380, 34), size = new GlassBar.Spring(0, 420, 30), touch = new GlassBar.Spring(0, 560, 24), ink = new GlassBar.Spring(0, 300, 32);
    float y, h;
    List<Mark> marks = new ArrayList<>();
    String key = "";
  }
  private final float d;
  private final RuntimeShader glass = new RuntimeShader(GLASS);
  final RenderNode node = new RenderNode("crown");
  private final List<Pad> pads = new ArrayList<>();
  private final GlassBar.Spring shown = new GlassBar.Spring(0, 420, 38), dark = new GlassBar.Spring(0, 260, 32), clear = new GlassBar.Spring(0, 260, 32), title = new GlassBar.Spring(0, 420, 38), leaving = new GlassBar.Spring(0, 420, 40);
  private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
  private final RectF box = new RectF();
  private final Map<String, Bitmap> pictures = new HashMap<>();
  private Mark name, gone;
  private boolean covered, away, running;
  private long last;
  boolean on, asleep = true;

  Crown(Context c) {
    super(c);
    d = getResources().getDisplayMetrics().density;
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO); // The page's own buttons are read out.
  }

  /** What the page wants to see here now. Buttons that were there before move and change instead of starting over. */
  void set(String wish) {
    try {
      JSONObject o = new JSONObject(wish);
      JSONArray list = o.getJSONArray("pads");
      List<Pad> next = new ArrayList<>();
      for (int i = 0; i < Math.min(MOST, list.length()); i++) {
        JSONObject j = list.getJSONObject(i);
        String id = j.getString("id"), key = j.getString("key");
        Pad p = null;
        for (Pad had : pads) if (had.id.equals(id)) p = had;
        float w = (float) j.getDouble("w"), h = (float) j.getDouble("h"), x = (float) j.getDouble("x") + w / 2;
        if (p == null) { p = new Pad(); p.id = id; p.x.jump(x); p.w.jump(w); p.size.value = 0.6; p.ink.jump(1); }
        p.x.target = x; p.w.target = w; p.size.target = 1; p.y = (float) j.getDouble("y") + h / 2; p.h = h;
        if (!key.equals(p.key)) {
          if (!p.key.isEmpty()) { p.ink.jump(0); p.ink.target = 1; }
          p.key = key;
          p.marks = new ArrayList<>();
          JSONArray marks = j.getJSONArray("marks");
          for (int m = 0; m < marks.length(); m++) p.marks.add(mark(marks.getJSONObject(m)));
        }
        next.add(p);
      }
      pads.clear(); pads.addAll(next);
      JSONObject t = o.optJSONObject("title");
      // The title of the page before fades out as itself, it doesn't turn into the new one.
      Mark now = t == null ? null : mark(t);
      if (name != null && (now == null || now.picture != name.picture)) { if (title.value > 0.05) { gone = name; leaving.jump(title.value); leaving.target = 0; } title.jump(0); }
      name = now;
      clear.target = o.optBoolean("clear") ? 1 : 0;
      away = o.optBoolean("away");
    } catch (JSONException | RuntimeException e) { android.util.Log.w("Reckon", "crown", e); pads.clear(); }
    start();
  }
  private Mark mark(JSONObject o) throws JSONException {
    Mark m = new Mark();
    String png = o.getString("png");
    m.picture = pictures.get(png);
    if (m.picture == null) { byte[] b = Base64.decode(png, Base64.DEFAULT); m.picture = BitmapFactory.decodeByteArray(b, 0, b.length); if (pictures.size() > 60) pictures.clear(); pictures.put(png, m.picture); }
    m.x = (float) o.getDouble("x"); m.y = (float) o.getDouble("y"); m.w = (float) o.getDouble("w"); m.h = (float) o.getDouble("h");
    m.colour = o.has("colour") ? Color.parseColor(o.getString("colour")) : 0;
    return m;
  }
  void look(boolean night, boolean under) { dark.target = night ? 1 : 0; covered = under; start(); }
  void title(boolean show) { title.target = show && name != null ? 1 : 0; start(); }
  void clear(boolean yes) { clear.target = yes ? 1 : 0; start(); }
  void touch(String id) { for (Pad p : pads) p.touch.target = p.id.equals(id) ? 1 : 0; start(); }

  /* ---- Motion ---- */
  private void start() {
    shown.target = covered || away || (pads.isEmpty() && name == null) ? 0 : 1;
    if (asleep) { for (GlassBar.Spring s : new GlassBar.Spring[] { shown, dark, clear, title, leaving }) s.jump(s.target); for (Pad p : pads) for (GlassBar.Spring s : new GlassBar.Spring[] { p.x, p.w, p.size, p.touch, p.ink }) s.jump(s.target); show(); return; }
    if (running) return;
    running = true; last = 0;
    Choreographer.getInstance().postFrameCallback(this);
  }
  @Override public void doFrame(long time) {
    if (!isAttachedToWindow()) { running = false; return; }
    double dt = last == 0 ? 1 / 120.0 : Math.min(0.05, (time - last) / 1e9);
    last = time;
    boolean rest = true;
    for (GlassBar.Spring s : new GlassBar.Spring[] { shown, dark, clear, title, leaving }) rest &= go(s, dt, 0.002);
    for (Pad p : pads) { rest &= go(p.x, dt, 0.05); rest &= go(p.w, dt, 0.05); rest &= go(p.size, dt, 0.002); rest &= go(p.touch, dt, 0.002); rest &= go(p.ink, dt, 0.004); }
    show();
    if (rest) running = false; else Choreographer.getInstance().postFrameCallback(this);
  }
  private static boolean go(GlassBar.Spring s, double dt, double near) { if (s.value == s.target && s.speed == 0) return true; s.step(dt); if (!s.still(near)) return false; s.jump(s.target); return true; }
  private static float unit(double v) { return (float) Math.max(0, Math.min(1, v)); }
  private float grown(Pad p) { return (float) (p.size.value * (1 + 0.12 * p.touch.value)); }

  private void show() {
    float show = unit(shown.value);
    boolean want = show > 0.003f && !pads.isEmpty();
    if (want != on) { on = want; if (getParent() != null) ((View) getParent()).invalidate(); }
    if (want) {
      float[] at = new float[MOST * 4], touch = new float[MOST];
      for (int i = 0; i < pads.size(); i++) {
        Pad p = pads.get(i);
        float k = grown(p);
        at[i * 4] = (float) p.x.value * d; at[i * 4 + 1] = p.y * d; at[i * 4 + 2] = (float) p.w.value / 2 * k * d; at[i * 4 + 3] = p.h / 2 * k * d;
        touch[i] = unit(p.touch.value);
      }
      glass.setFloatUniform("d", d); glass.setFloatUniform("pads", at); glass.setFloatUniform("touch", touch);
      glass.setFloatUniform("show", show); glass.setFloatUniform("dark", unit(dark.value)); glass.setFloatUniform("clear", unit(clear.value));
      look();
    }
    invalidate();
  }
  void again() { show(); }
  /** The page moved, so what shines through the glass is another picture. */
  void look() { if (on) node.setRenderEffect(RenderEffect.createRuntimeShaderEffect(glass, "content")); }
  /** How much of the page the glass needs to see, in pixels from the top. */
  int reach(int top) { return Math.round(top + 92 * d); }

  @Override protected void onDraw(Canvas c) {
    float show = unit(shown.value), night = unit(dark.value), light = unit(clear.value);
    if (show < 0.01f) return;
    int ink = tint(night, light);
    for (Pad p : pads) {
      float k = grown(p);
      c.save();
      c.scale(k * d, k * d, 0, 0);
      c.translate((float) p.x.value / k, p.y / k);
      for (Mark m : p.marks) draw(c, m, m.colour != 0 ? m.colour : ink, show * unit(p.ink.value));
      c.restore();
    }
    float t = unit(title.value) * show;
    float o = unit(leaving.value) * show;
    if (gone != null && o > 0.01f) { c.save(); c.scale(d, d); draw(c, gone, ink, o); c.restore(); }
    if (name != null && t > 0.01f) { c.save(); c.scale(d, d); c.translate(0, (1 - t) * 9); draw(c, name, ink, t); c.restore(); }
  }
  private static int tint(float night, float light) { int v = Math.round(255 * Math.max(night, light)); return Color.rgb(v, v, v); }
  private void draw(Canvas c, Mark m, int colour, float alpha) {
    if (m.picture == null) return;
    paint.setColorFilter(new PorterDuffColorFilter(colour, PorterDuff.Mode.SRC_IN));
    paint.setAlpha(Math.round(255 * alpha));
    box.set(m.x, m.y, m.x + m.w, m.y + m.h);
    c.drawBitmap(m.picture, null, box, paint);
  }
}
