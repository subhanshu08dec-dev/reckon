package app.reckon;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.RecordingCanvas;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.RuntimeShader;
import android.graphics.Typeface;
import android.provider.Settings;
import android.view.Choreographer;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

/**
 * The tab bar and its lens, drawn by the graphics chip (Android 13 and later). Three pictures build on each other:
 * the page, the strip with the bar (the page, bent), and the lens (the strip, bent again). Each is kept and only
 * redrawn when it changes, so a moving lens costs one small picture and never waits for the page's own code.
 * Older versions use the same bar made with web code: src/ui/lens.ts and src/ui/glass.ts.
 */
@TargetApi(33)
final class GlassBar extends FrameLayout implements Choreographer.FrameCallback {
  interface Host { void chosen(int tab); void passed(); }

  /** Shared by both programs. `thrown` is how far light is sent inwards near a round rim: 0 inside, 1 at the edge. */
  static final String OPTICS = """
      uniform shader content;
      uniform float d;
      float box(float2 p, float4 b) { float r = min(b.z, b.w); float2 q = abs(p - b.xy) - (b.zw - r); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      float2 side(float2 p, float4 b) {
        float r = min(b.z, b.w);
        float2 c = p - b.xy;
        float2 q = max(abs(c) - (b.zw - r), 0.0);
        float l = length(q);
        return l < 0.001 ? float2(0.0) : sign(c) * q / l;
      }
      float thrown(float deep, float depth) { float t = clamp(1.0 - deep / depth, 0.0, 1.0); return 1.0 - sqrt(1.0 - t * t); }
      """;
  /** The bar: the page behind it, stretched towards its edges and mirrored along them. */
  private static final String PAGE = OPTICS + """
      uniform float4 bar;
      uniform float show;
      uniform float dark;
      half3 tone(half3 c, float s) { return mix(half3(dot(c, half3(0.2126, 0.7152, 0.0722))), c, half(s)); }
      half3 scene(float2 p, float soft) {
        float s = box(p, bar);
        float shade = 1.0 - smoothstep(-8.0 * d, 24.0 * d, box(p - float2(0.0, 8.0 * d), bar));
        float cover = clamp(0.5 - s, 0.0, 1.0) * show;
        half3 c = half3(0.0);
        if (cover < 1.0) c = content.eval(p).rgb * half(1.0 - shade * mix(0.09, 0.4, dark) * show);
        if (cover <= 0.0) return c;
        float2 q = p - side(p, bar) * (40.0 * d * thrown(-s, 20.0 * d));
        half3 g = content.eval(q).rgb;
        if (soft > 0.0) g = g * 0.28 + (content.eval(q + float2(soft, soft)).rgb + content.eval(q + float2(-soft, soft)).rgb + content.eval(q + float2(soft, -soft)).rgb + content.eval(q - float2(soft, soft)).rgb) * 0.18;
        g = clamp(tone(g, 1.3), 0.0, 1.0);
        g = mix(g, half3(mix(float3(1.0), float3(0.125, 0.125, 0.141), dark)), half(mix(0.65, 0.5, dark)));
        float line = clamp(1.0 - abs(-s / d - 0.4) / 0.5, 0.0, 1.0);
        g = mix(g, half3(1.0), half(line * mix(0.85, 0.13, dark)));
        return mix(c, g, half(cover));
      }
      half4 main(float2 p) { return half4(scene(p, 0.8 * d), 1.0); }
      """;
  /** The lens over the finished bar. At rest it is a frosted patch, held it is clear and bends at its rim. */
  private static final String LENS = OPTICS + """
      uniform float up;
      uniform float4 lens;
      uniform float show;
      uniform float dark;
      half3 tone(half3 c, float s) { return mix(half3(dot(c, half3(0.2126, 0.7152, 0.0722))), c, half(s)); }
      half4 main(float2 p) {
        float s = box(p, lens);
        if (s > 1.5 * d) return half4(0.0);
        float ring = 0.1 * (1.0 - dark) * up * show * (1.0 - clamp(s / d, 0.0, 1.0));
        float cover = clamp(0.5 - s, 0.0, 1.0) * show;
        if (cover <= 0.0) return half4(0.0, 0.0, 0.0, half(ring));
        float2 rel = (p - lens.xy) / lens.zw;
        float2 by = side(p, lens) * (-9.4 * d * thrown(-s, 9.0 * d) * up);
        float k = 2.0 * rel.x * rel.y;
        half3 g = half3(0.0);
        float clear = smoothstep(0.45, 1.0, up);
        if (clear > 0.0) {
          half3 a = content.eval(p + by * (1.0 + k)).rgb, b = content.eval(p + by * (1.0 + k * 0.667)).rgb, e = content.eval(p + by * (1.0 + k * 0.333)).rgb, m = content.eval(p + by).rgb;
          half3 f = content.eval(p + by * (1.0 - k * 0.333)).rgb, h = content.eval(p + by * (1.0 - k * 0.667)).rgb, v = content.eval(p + by * (1.0 - k)).rgb;
          g = half3((2.0 * (a.r + b.r + e.r) + v.r) / 7.0, (b.g + 2.0 * (e.g + m.g + f.g)) / 7.0, (f.b + h.b + v.b) / 3.0);
        }
        if (clear < 1.0) {
          half3 sum = half3(0.0);
          float total = 0.0;
          for (int i = 0; i < 32; i++) {
            float f = (float(i) + 0.5) / 32.0;
            float a = float(i) * 2.39996;
            float w = exp(-2.0 * f);
            sum += content.eval(p + by + float2(cos(a), sin(a)) * sqrt(f) * 13.0 * d * (1.0 - up)).rgb * half(w);
            total += w;
          }
          g = mix(sum / half(total), g, half(clear));
        }
        g = clamp(tone(g, 1.0 + 0.35 * up) * half(mix(1.0, mix(0.97, 0.86, dark), up)), 0.0, 1.0);
        g = mix(g, half3(mix(float3(0.47, 0.47, 0.5), float3(1.0), dark)), half(mix(0.18, 0.11, dark) * (1.0 - up)));
        g *= half(1.0 - 0.07 * (1.0 - dark) * up * (1.0 - smoothstep(0.0, 7.0 * d, -s)));
        float hair = clamp(1.0 - abs(-s / d - 0.45) / 0.55, 0.0, 1.0) * up;
        float lit = smoothstep(0.25, 0.95, abs(rel.x + rel.y) * 0.707);
        half3 rim = half3(mix(mix(float3(0.51, 0.525, 0.57), float3(1.0), lit), float3(1.0), dark));
        g = mix(g, rim, half(hair * mix(mix(0.5, 1.0, lit), mix(0.2, 0.6, lit), dark)));
        return half4(g * half(cover), half(cover));
      }
      """;
  /** Melts the page away under the clock and the battery: more and more blur, then the colour of the room. */
  private static final String CLOCK = """
      uniform shader content;
      uniform float d;
      uniform float dark;
      uniform float edge;
      uniform float scrolled;
      uniform float haze;
      half4 main(float2 p) {
        float u = clamp(p.y / edge, 0.0, 1.0);
        float r = 15.0 * d * pow(1.0 - u, 1.7) * scrolled;
        half3 sum = half3(0.0);
        float total = 0.0;
        for (int i = 0; i < 20; i++) {
          float f = (float(i) + 0.5) / 20.0;
          float a = float(i) * 2.39996;
          float w = exp(-2.2 * f);
          float2 q = p + float2(cos(a), sin(a)) * sqrt(f) * r;
          sum += content.eval(float2(q.x, clamp(q.y, 0.5, edge - 0.5))).rgb * half(w);
          total += w;
        }
        half3 far = half3(mix(float3(0.949, 0.949, 0.969), float3(0.0), dark));
        return half4(mix(sum / half(total), far, half(0.96 * (1.0 - smoothstep(0.2, 1.0, u)) * scrolled * haze)), 1.0);
      }
      """;
  /** The symbols and words inside the lens, bent and split into colours by the same rim. */
  private static final String INSIDE = OPTICS + """
      uniform float up;
      uniform float4 lens;
      half4 main(float2 p) {
        float s = box(p, lens);
        float cover = clamp(0.5 - s, 0.0, 1.0);
        if (cover <= 0.0) return half4(0.0);
        float2 by = side(p, lens) * (-9.4 * d * thrown(-s, 9.0 * d) * up);
        float2 rel = (p - lens.xy) / lens.zw;
        float k = 1.3 * rel.x * rel.y;
        half4 a = content.eval(p + by * (1.0 + k)), b = content.eval(p + by * (1.0 + k * 0.667)), e = content.eval(p + by * (1.0 + k * 0.333)), m = content.eval(p + by);
        half4 f = content.eval(p + by * (1.0 - k * 0.333)), h = content.eval(p + by * (1.0 - k * 0.667)), v = content.eval(p + by * (1.0 - k));
        half3 c = half3((2.0 * (a.r + b.r + e.r) + v.r) / 7.0, (b.g + 2.0 * (e.g + m.g + f.g)) / 7.0, (f.b + h.b + v.b) / 3.0);
        half alpha = max((a.a + b.a + e.a + m.a + f.a + h.a + v.a) / 7.0, max(c.r, max(c.g, c.b)));
        return half4(c, alpha) * half(cover);
      }
      """;

  /** Everything below is in dp. */
  private static final float TALL = 68, FULL_W = 87, FULL_H = 85, REST_H = 60, ZOOM = 1.16f, PAD = 4, LOUPE_W = 132, LOUPE_H = 112;
  private static final int COUNT = 5;
  private static final String[] NAMES = { "Home", "Explore", "Streak", "Stats", "Settings" };
  private static final long[] LASTS = { 960, 1010, 1310, 1140, 1160 };

  /** Holds the page and the bar, and draws the glass strips right after the page. */
  static final class Stage extends FrameLayout {
    GlassBar bar;
    Stage(Context c) { super(c); }
    @Override protected boolean drawChild(Canvas c, View child, long time) {
      return bar != null && child == bar.web && c.isHardwareAccelerated() ? bar.drawPage(c, () -> super.drawChild(bar.recorder, child, time)) : super.drawChild(c, child, time);
    }
  }
  /** The web page. Each time it shows something new, the glass over it is told to look again. */
  static final class Page extends WebView {
    GlassBar bar;
    Page(Context c) { super(c); }
    @Override protected void onDraw(Canvas c) { super.onDraw(c); if (bar != null) bar.look(); }
  }
  private RecordingCanvas recorder;
  private boolean drawPage(Canvas c, java.util.function.BooleanSupplier draw) {
    int w = web.getWidth(), h = web.getHeight();
    whole.setPosition(0, 0, w, h);
    // Kept as a picture while there is glass over it, so a moving lens never makes the page draw itself again.
    whole.setUseCompositingLayer(stripOn || headOn || crown.on, null);
    recorder = whole.beginRecording(w, h);
    boolean more = draw.getAsBoolean();
    whole.endRecording();
    recorder = null;
    RecordingCanvas to = (RecordingCanvas) c;
    to.drawRenderNode(whole);
    if (stripOn) {
      slice(bent, stripTop, w, h);
      strip.setPosition(0, stripTop, w, h);
      strip.setUseCompositingLayer(true, null);
      RecordingCanvas r = strip.beginRecording(w, h - stripTop);
      r.translate(0, -stripTop);
      r.drawRenderNode(bent);
      strip.endRecording();
      to.drawRenderNode(strip);
      fillDrop();
      to.drawRenderNode(drop);
    }
    if (headOn) { slice(head, 0, w, Math.round(topInset + 76 * d)); to.drawRenderNode(head); }
    if (crown.on) { slice(crown.node, 0, w, Math.min(h, crown.reach(topInset))); to.drawRenderNode(crown.node); }
    return more;
  }
  private void slice(RenderNode n, int from, int w, int to) {
    n.setPosition(0, from, w, to);
    RecordingCanvas r = n.beginRecording(w, to - from);
    r.translate(0, -from);
    r.drawRenderNode(whole);
    n.endRecording();
  }

  static final class Spring {
    double value, target, speed, stiff, damp;
    Spring(double value, double stiff, double damp) { this.value = target = value; this.stiff = stiff; this.damp = damp; }
    void step(double dt) {
      for (double left = dt; left > 0; left -= 0.002) {
        double s = Math.min(left, 0.002);
        speed += (-stiff * (value - target) - damp * speed) * s;
        value += speed * s;
      }
    }
    boolean still(double near) { return Math.abs(value - target) < near && Math.abs(speed) < near * 20; }
    void jump(double to) { value = target = to; speed = 0; }
  }

  private final float d;
  private final Host host;
  private final RuntimeShader page = new RuntimeShader(PAGE), glass = new RuntimeShader(LENS), inside = new RuntimeShader(INSIDE), clock = new RuntimeShader(CLOCK);
  private final RenderNode whole = new RenderNode("page"), strip = new RenderNode("strip"), bent = new RenderNode("bent"), drop = new RenderNode("lens"), head = new RenderNode("clock");
  private int stripTop;
  /** The buttons and the title at the top of a page. A view of its own, next to this one. */
  final Crown crown;
  private final Spring x = new Spring(0, 620, 40), lift = new Spring(0, 520, 27), shown = new Spring(0, 420, 36), dark = new Spring(0, 260, 32), under = new Spring(0, 700, 53);
  private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), words = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
  private final Path roof = new Path(), chimney = TabShapes.read(TabShapes.CHIMNEY), house = TabShapes.read(TabShapes.HOUSE), flame = TabShapes.read(TabShapes.FLAME), gear = TabShapes.read(TabShapes.GEAR), hole = new Path();
  private final Typeface medium, semibold;
  private final View loupe;
  private View web;
  private int index, over, finger = -1, playing = -1, safe;
  private float barX = -1, barY, barDark, barShow, wide = 319, left, high, downX, grab, haze = 1;
  private boolean dragged, running, placed, stripOn, headOn;
  private long last, holdUntil, playedAt, chosenAt = -1_000_000_000L, now;

  @SuppressLint("ResourceType") GlassBar(Context c, Host host) {
    super(c);
    this.host = host;
    crown = new Crown(c);
    d = getResources().getDisplayMetrics().density;
    medium = getResources().getFont(R.font.tab_medium);
    semibold = getResources().getFont(R.font.tab_semibold);
    words.setTextSize(11); words.setTextAlign(Paint.Align.CENTER); words.setLetterSpacing(0.012f);
    line.setStyle(Paint.Style.STROKE); line.setStrokeWidth(2.3f); line.setStrokeCap(Paint.Cap.ROUND); line.setStrokeJoin(Paint.Join.ROUND);
    roof.moveTo(2.3f, 11.7f); roof.lineTo(12, 3.2f); roof.lineTo(21.7f, 11.7f);
    setWillNotDraw(false);
    setClipChildren(false);
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS); // Screen readers use the tabs in the page.
    loupe = new View(c) {
      @Override protected void onDraw(Canvas canvas) {
        float z = 1 + (ZOOM - 1) * (float) Math.min(1, Math.max(0, lift.value));
        canvas.translate(getWidth() / 2f, getHeight() / 2f);
        canvas.scale(d * z, d * z);
        canvas.translate(-(float) x.value, -TALL / 2);
        int blue = mix(0xff0077ed, 0xff0a91ff);
        for (int i = 0; i < COUNT; i++) if (Math.abs(centre(i) - x.value) < LOUPE_W / 2 + 34) tab(canvas, i, blue, true);
      }
    };
    addView(loupe, new LayoutParams(Math.round(LOUPE_W * d), Math.round(LOUPE_H * d)));
  }

  /* ---- What the page tells us ---- */
  void over(View web) { this.web = web; paint(); }
  void state(int tab, boolean night, boolean covered) {
    crown.look(night, covered);
    dark.target = night ? 1 : 0;
    shown.target = tab >= 0 && !covered ? 1 : 0;
    // Right after a tap the page may still report the tab before it.
    if (tab >= 0 && finger == -1 && tab != index && System.nanoTime() - chosenAt > 700_000_000L) { index = tab; x.target = centre(tab); }
    if (!placed) { placed = true; dark.jump(dark.target); shown.jump(shown.target); if (tab >= 0) x.jump(centre(tab)); }
    if (shown.target == 0 && finger != -1) { finger = -1; lift.target = 0; }
    start();
  }
  void edge(float amount, boolean tinted) { under.target = amount; haze = tinted ? 1 : 0; start(); }
  void insets(int bottom) { if (safe != bottom) { safe = bottom; arrange(); } }

  @Override protected void onSizeChanged(int w, int h, int ow, int oh) { super.onSizeChanged(w, h, ow, oh); arrange(); }
  private void arrange() {
    if (getWidth() == 0) return;
    float w = getWidth() / d;
    wide = Math.min(370, w - 41);
    left = (w - wide) / 2;
    high = getHeight() / d - safe / d - 12 - TALL;
    x.jump(centre(index));
    paint();
  }
  private float centre(int i) { return PAD + (wide - 2 * PAD) / COUNT * (i + 0.5f); }
  private int nearest(double at) { return Math.max(0, Math.min(COUNT - 1, (int) Math.floor((at - PAD) / ((wide - 2 * PAD) / COUNT)))); }
  private boolean calm() { return Settings.Global.getFloat(getContext().getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1) == 0; }

  /* ---- Fingers ---- */
  @SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent e) {
    float px = e.getX() / d - left, py = e.getY() / d - high;
    switch (e.getActionMasked()) {
      case MotionEvent.ACTION_DOWN:
        if (shown.target == 0 || px < 0 || px > wide || py < -4 || py > TALL + 4) return false;
        finger = e.getPointerId(0); downX = px; dragged = false; over = index;
        if (!calm()) lift.target = 1;
        start();
        return true;
      case MotionEvent.ACTION_MOVE: {
        int at = finger == -1 ? -1 : e.findPointerIndex(finger);
        if (at < 0) return true;
        px = e.getX(at) / d - left;
        if (!dragged && Math.abs(px - downX) > 5) {
          dragged = true;
          // Held on the lens it keeps its grip. Held elsewhere it comes to the finger.
          grab = Math.abs(downX - x.value) < 46 ? (float) x.value - downX : 0;
          x.stiff = 1500; x.damp = 68;
        }
        if (!dragged) return true;
        float want = px + grab, lo = centre(0), hi = centre(COUNT - 1), past = Math.max(Math.max(lo - want, want - hi), 0);
        x.target = Math.max(lo, Math.min(hi, want)) + (want < lo ? -1 : 1) * 24 * (1 - Math.exp(-past / 60));
        int near = nearest(x.target);
        if (near != over) { over = near; host.passed(); }
        start();
        return true;
      }
      case MotionEvent.ACTION_UP: case MotionEvent.ACTION_CANCEL: {
        if (finger == -1) return true;
        finger = -1;
        x.stiff = 620; x.damp = 40;
        boolean cancelled = e.getActionMasked() == MotionEvent.ACTION_CANCEL;
        // It lands where the finger let go, not where the lens has got to.
        int to = cancelled ? index : nearest(dragged ? e.getX() / d - left + grab : e.getX() / d - left);
        holdUntil = System.nanoTime() + (cancelled ? 0 : dragged ? 40_000_000L : 230_000_000L);
        if (to != index) { playing = to; playedAt = System.nanoTime(); }
        index = to;
        x.target = centre(to);
        if (!cancelled) { chosenAt = System.nanoTime(); host.chosen(to); }
        start();
        return true;
      }
      default: return finger != -1;
    }
  }

  /* ---- Motion ---- */
  /** While the app is opening nothing moves or fades: everything is simply in its place. All three programs run once behind the opening picture, so none of them has to be prepared during the first touch or scroll. */
  private boolean asleep = true;
  void awake() { asleep = false; crown.asleep = false; paint(); }
  private void start() {
    if (asleep || calm()) { x.jump(x.target); lift.jump(0); shown.jump(shown.target); dark.jump(dark.target); under.jump(under.target); playing = -1; paint(); return; }
    if (running) return;
    running = true; last = 0;
    Choreographer.getInstance().postFrameCallback(this);
  }
  @Override public void doFrame(long time) {
    if (!isAttachedToWindow()) { running = false; return; }
    double dt = last == 0 ? 1 / 120.0 : Math.min(0.05, (time - last) / 1e9);
    last = time; now = System.nanoTime();
    if (finger == -1 && lift.target == 1 && now > holdUntil && Math.abs(x.value - x.target) < 3) lift.target = 0;
    x.step(dt); lift.step(dt); shown.step(dt); dark.step(dt); under.step(dt);
    if (playing >= 0 && now - playedAt > LASTS[playing] * 1_000_000L) playing = -1;
    boolean rest = finger == -1 && lift.target == 0 && playing < 0 && x.still(0.05) && lift.still(0.001) && shown.still(0.001) && dark.still(0.002) && under.still(0.002);
    if (rest) { x.jump(x.target); lift.jump(0); shown.jump(shown.target); dark.jump(dark.target); under.jump(under.target); }
    paint();
    if (rest) running = false; else Choreographer.getInstance().postFrameCallback(this);
  }

  /** Hands this moment's numbers to both programs. */
  private void paint() {
    if (web == null || getWidth() == 0 || getParent() == null) return;
    float show = clamp(shown.value), up = clamp(lift.value), raw = (float) Math.max(0, Math.min(1.12, lift.value));
    boolean strips = show > 0.001f, heads = asleep || under.value > 0.004;
    int from = Math.max(0, Math.round((high - 36) * d));
    if (strips != stripOn || heads != headOn || from != stripTop) { stripOn = strips; headOn = heads; stripTop = from; ((View) getParent()).invalidate(); }
    if (heads) {
      clock.setFloatUniform("d", d); clock.setFloatUniform("dark", clamp(dark.value)); clock.setFloatUniform("edge", Math.round(topInset + 76 * d)); clock.setFloatUniform("scrolled", clamp(under.value)); clock.setFloatUniform("haze", haze);
    }
    setVisibility(strips ? VISIBLE : INVISIBLE);
    if (!strips) { barX = -1; look(); ((View) getParent()).postInvalidateOnAnimation(); return; }
    float fast = (float) Math.min(0.12, Math.abs(x.speed) / 5200) * up, cell = (wide - 2 * PAD) / COUNT;
    float w = (Math.min(cell, 63) * (1 - raw) + FULL_W * raw) * (1 + fast), h = (REST_H * (1 - raw) + FULL_H * raw) * (1 - fast * 0.7f);
    // The bar gives a little towards the finger, and slides away on screens without tabs.
    float push = Math.round((x.value - wide / 2) / wide * 9 * up * d) / d, drop = (1 - show) * 130, c = (float) x.value;
    setTranslationX(push * d); setTranslationY(drop * d); setAlpha(show);
    // The bar is redrawn only if something about it changed.
    float night = clamp(dark.value), at = (left + wide / 2 + push) * d, middle = (high + TALL / 2 + drop) * d - from;
    boolean same = at == barX && middle == barY && night == barDark && show == barShow;
    if (!same) {
      barX = at; barY = middle; barDark = night; barShow = show;
      page.setFloatUniform("d", d); page.setFloatUniform("show", show); page.setFloatUniform("dark", night);
      page.setFloatUniform("bar", at, middle, wide / 2 * d, TALL / 2 * d);
      bend();
    }
    float cx = (left + c + push) * d, cy = (high + TALL / 2 + drop) * d;
    int lx = Math.round(cx - LOUPE_W / 2 * d), ly = Math.round(cy - LOUPE_H / 2 * d), rw = Math.round(LOUPE_W * d), rh = Math.round(LOUPE_H * d);
    this.drop.setPosition(lx, ly, lx + rw, ly + rh);
    fillDrop();
    glass.setFloatUniform("d", d); glass.setFloatUniform("up", up); glass.setFloatUniform("show", show); glass.setFloatUniform("dark", night);
    glass.setFloatUniform("lens", cx - lx, cy - ly, w / 2 * d, h / 2 * d);
    this.drop.setRenderEffect(RenderEffect.createRuntimeShaderEffect(glass, "content"));
    float lw = loupe.getWidth(), lh = loupe.getHeight();
    inside.setFloatUniform("d", d); inside.setFloatUniform("up", up);
    inside.setFloatUniform("lens", lw / 2, lh / 2, w / 2 * d, h / 2 * d);
    loupe.setTranslationX((left + c) * d - lw / 2); loupe.setTranslationY((high + TALL / 2) * d - lh / 2);
    loupe.setRenderEffect(RenderEffect.createRuntimeShaderEffect(inside, "content"));
    hole.rewind();
    hole.addRoundRect(new RectF(c - w / 2, TALL / 2 - h / 2, c + w / 2, TALL / 2 + h / 2), Math.min(w, h) / 2, Math.min(w, h) / 2, Path.Direction.CW);
    invalidate(); loupe.invalidate();
  }
  /** What the lens looks at. Android may throw this away while the app is in the background, so each new picture of the page renews it. */
  private void fillDrop() {
    int w = drop.getWidth(), h = drop.getHeight();
    if (w <= 0 || h <= 0) return;
    RecordingCanvas r = drop.beginRecording(w, h);
    r.translate(-drop.getLeft(), -drop.getTop());
    r.drawRenderNode(strip);
    drop.endRecording();
  }
  /** The app is on screen again: everything the graphics chip kept is made anew. */
  void again() { barX = -1; paint(); crown.again(); if (getParent() != null) ((View) getParent()).invalidate(); if (web != null) web.invalidate(); }
  private void bend() { bent.setRenderEffect(RenderEffect.createRuntimeShaderEffect(page, "content")); }
  /** The page changed. New effects make the pictures built on it draw themselves again. */
  void look() {
    if (stripOn) { bend(); this.drop.setRenderEffect(RenderEffect.createRuntimeShaderEffect(glass, "content")); }
    crown.look();
    if (headOn) head.setRenderEffect(RenderEffect.createRuntimeShaderEffect(clock, "content"));
  }
  int topInset;
  private static float clamp(double v) { return (float) Math.max(0, Math.min(1, v)); }
  private int mix(int light, int night) {
    float t = clamp(dark.value);
    return Color.rgb(Math.round(Color.red(light) * (1 - t) + Color.red(night) * t), Math.round(Color.green(light) * (1 - t) + Color.green(night) * t), Math.round(Color.blue(light) * (1 - t) + Color.blue(night) * t));
  }

  /* ---- Symbols ---- */
  /** The row. What the lens covers is cut out, because the lens shows its own copy. */
  @Override protected void onDraw(Canvas canvas) {
    canvas.save();
    canvas.scale(d, d);
    canvas.translate(left, high);
    canvas.clipOutPath(hole);
    int ink = mix(0xff1f1f22, 0xffdededf), blue = mix(0xff0077ed, 0xff0a91ff);
    for (int i = 0; i < COUNT; i++) tab(canvas, i, i == index ? blue : ink, i == index);
    canvas.restore();
  }
  private void tab(Canvas c, int i, int colour, boolean bold) {
    fill.setColor(colour); line.setColor(colour); words.setColor(colour);
    words.setTypeface(bold ? semibold : medium);
    c.drawText(NAMES[i], centre(i), 54, words);
    float ms = playing == i ? (now - playedAt) / 1e6f - 60 : 1e6f; // The lens sets off first.
    c.save();
    c.translate(centre(i) - 14, 11.5f);
    c.scale(28 / 24f, 28 / 24f);
    switch (i) {
      case 0: { // The roof lifts and lands.
        float p = part(ms, 900);
        c.save(); c.scale(1, key(p, 0, 1, 0.36f, 0.93f, 0.74f, 1.02f, 1, 1), 12, 21.7f); c.drawPath(house, fill); c.restore();
        c.translate(0, key(p, 0, 0, 0.36f, -2.6f, 0.74f, 0.4f, 1, 0));
        c.drawPath(roof, line); c.drawPath(chimney, fill); break;
      }
      case 1: // The tiles breathe in, one after another.
        for (int n = 0; n < 4; n++) {
          float z = 4.4f * key(part(ms - n * 90, 680), 0, 1, 0.4f, 0.7f, 0.78f, 1.05f, 1, 1), px = n % 2 == 0 ? 6.8f : 17.2f, py = n < 2 ? 6.8f : 17.2f;
          c.drawRoundRect(px - z, py - z, px + z, py + z, z * 0.59f, z * 0.59f, fill);
        }
        break;
      case 2: { // The flame sways and grows, like a real one.
        float p = part(ms, 1250);
        c.rotate(key(p, 0, 0, 0.2f, -5, 0.46f, 5, 0.72f, -2.5f, 0.88f, 1, 1, 0), 12, 21);
        c.scale(key(p, 0, 1, 0.2f, 1.03f, 0.46f, 0.96f, 0.72f, 1.01f, 1, 1), key(p, 0, 1, 0.2f, 0.95f, 0.46f, 1.1f, 0.72f, 0.98f, 1, 1), 12, 21);
        c.drawPath(flame, fill); break;
      }
      case 3: // The bars dip and rise in turn.
        for (int n = 0; n < 3; n++) {
          float tall = (n == 0 ? 9.6f : n == 1 ? 19.6f : 14.4f) * key(part(ms - n * 130, 820), 0, 1, 0.4f, 0.5f, 0.78f, 1.05f, 1, 1), at = 2.4f + n * 7;
          c.drawRoundRect(at, 21.8f - tall, at + 5.2f, 21.8f, 1.8f, 1.8f, fill);
        }
        break;
      default: // The gear turns on by a quarter.
        c.rotate(key(part(ms, 1100), 0, 0, 1, 90), 12, 12);
        c.drawPath(gear, fill);
    }
    c.restore();
  }
  private static float part(float ms, float length) { return Math.max(0, Math.min(1, ms / length)); }
  /** A value at `p` that swings between (time, value) pairs and eases in and out of each one. */
  private static float key(float p, float... k) {
    for (int i = 2; i < k.length; i += 2) if (p <= k[i]) { float t = (p - k[i - 2]) / (k[i] - k[i - 2]); return k[i - 1] + (k[i + 1] - k[i - 1]) * t * t * (3 - 2 * t); }
    return k[k.length - 1];
  }
}
