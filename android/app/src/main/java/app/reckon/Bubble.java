package app.reckon;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
import android.view.animation.PathInterpolator;
import java.util.Collections;

/**
 * The focus session over other apps: the character himself, burning, with the minutes on a tag. He can be dragged to
 * either side. Left alone he hides behind the edge and only peeks out. Tapped, a card unfolds from him with the time,
 * the way to the goal, a pause button and a close button. A tap anywhere else on the card opens the app.
 */
final class Bubble extends View {
  // All in dp. Places on the card are counted from the side he sits on.
  private static final int W = 78, H = 96, WIDE = 284, REST = 3200, STAY = 7000;
  private static final float HEAD_X = 39, HEAD_Y = 52, HEAD = 60 / 160f, PAUSE = 100, TEXT_FROM = 131, TEXT_TO = 235, CLOSE = 259;
  private static final int[][] FIRE = { { 0xFF3A10B8, 0xFFA62BFF, 0xFFFF5CE1, 0xFFFFE6FB }, { 0xFF8F1500, 0xFFFF4A0F, 0xFFFFB01F, 0xFFFFF4CC } };

  private final Focus owner;
  private final WindowManager wm;
  private final WindowManager.LayoutParams at;
  private final float d;
  private final int slop;
  private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), text = new Paint(Paint.ANTI_ALIAS_FLAG), small = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final RectF box = new RectF();
  private final Path path = new Path(), head = Hero.head();
  private final Path[] hair = Hero.hair();
  private final Shader[] cards = new Shader[2], glows = new Shader[2], buttons = new Shader[2];
  private Focus.Now now;
  /** 0 is only him, 1 the open card. */
  private float open;
  /** 1 while he hides behind the edge. */
  private float tucked;
  /** 0 to 1, how much of the fire is up. Follows starting and pausing. */
  private float flame;
  private boolean right, wide, moving, gone;
  private float downX, downY; private int startX, startY; private long last;
  private ValueAnimator morph, slide, tuck;

  Bubble(Focus owner) {
    super(owner);
    this.owner = owner;
    wm = owner.getSystemService(WindowManager.class);
    d = getResources().getDisplayMetrics().density;
    slop = ViewConfiguration.get(owner).getScaledTouchSlop();
    SharedPreferences p = Focus.prefs(owner);
    right = p.getBoolean("right", true);
    at = new WindowManager.LayoutParams(px(W), px(H), WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH, PixelFormat.TRANSLUCENT);
    at.gravity = Gravity.TOP | (right ? Gravity.RIGHT : Gravity.LEFT);
    at.y = Math.round(p.getFloat("y", 0.32f) * screen().y);
    at.setTitle("Reckon focus");
    text.setTypeface(owner.getResources().getFont(R.font.digits));
    small.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
    line.setStyle(Paint.Style.STROKE); line.setStrokeCap(Paint.Cap.ROUND); line.setStrokeJoin(Paint.Join.ROUND);
    for (int i = 0; i < 2; i++) {
      int[] f = FIRE[i];
      cards[i] = new LinearGradient(0, 24 * d, 0, 92 * d, i == 0 ? 0xFF2A1547 : 0xFF45180A, i == 0 ? 0xFF0F0B17 : 0xFF140B08, Shader.TileMode.CLAMP);
      glows[i] = new RadialGradient(0, 0, 38 * d, new int[] { f[1] & 0xFFFFFF | 0x8C000000, f[1] & 0xFFFFFF | 0x38000000, f[1] & 0xFFFFFF }, new float[] { 0.3f, 0.62f, 1 }, Shader.TileMode.CLAMP);
      buttons[i] = new LinearGradient(0, -21 * d, 0, 21 * d, i == 0 ? 0xFFD07BFF : 0xFFFF8A3D, i == 0 ? 0xFF7A17D6 : 0xFFC23400, Shader.TileMode.CLAMP);
    }
    setContentDescription("Reckon focus timer");
    wm.addView(this, at);
    setScaleX(0.3f); setScaleY(0.3f); setAlpha(0);
    animate().scaleX(1).scaleY(1).alpha(1).setDuration(420).setInterpolator(new OvershootInterpolator(1.8f)).start();
    rest(REST);
  }
  private int px(float dp) { return Math.round(dp * d); }
  private Point screen() { Point p = new Point(); wm.getDefaultDisplay().getSize(p); return p; }

  void changed() { now = Focus.now(owner); last = 0; removeCallbacks(beat); beat.run(); }
  /** Fire needs many pictures a second. Peeking needs fewer, paused or with the screen off hardly any. */
  private final Runnable beat = new Runnable() {
    @Override public void run() {
      if (gone) return;
      long t = SystemClock.uptimeMillis();
      now = Focus.now(owner);
      if (now != null) {
        float to = now.on ? 1 : 0, dt = last == 0 ? 0.03f : Math.min(0.1f, (t - last) / 1000f);
        flame += (to - flame) * (1 - (float) Math.exp(-dt * 5));
      }
      last = t;
      invalidate();
      boolean seen = owner.getSystemService(PowerManager.class).isInteractive(), quiet = now != null && !now.on && flame < 0.02f;
      postDelayed(this, !seen ? 3000 : quiet ? 1000 : tucked > 0.9f ? 70 : 33);
    }
  };
  void gone() {
    if (gone) return;
    gone = true;
    removeCallbacks(beat); removeCallbacks(tuckIn); removeCallbacks(shut);
    for (ValueAnimator a : new ValueAnimator[] { morph, slide, tuck }) if (a != null) a.cancel();
    try { wm.removeViewImmediate(this); } catch (RuntimeException e) { /* already away */ }
  }
  private void place() { if (!gone) try { wm.updateViewLayout(this, at); } catch (RuntimeException e) { /* already away */ } }

  /* ---- Rest: behind the edge, one eye out ---- */
  private final Runnable tuckIn = () -> tuckTo(1), shut = () -> widen(false);
  private void rest(int after) { removeCallbacks(tuckIn); postDelayed(tuckIn, after); }
  private void tuckTo(float to) {
    if (tuck != null) tuck.cancel();
    if (tucked == to) return;
    tuck = ValueAnimator.ofFloat(tucked, to).setDuration(420);
    tuck.setInterpolator(new PathInterpolator(0.4f, 0, 0.1f, 1));
    tuck.addUpdateListener(a -> { tucked = (float) a.getAnimatedValue(); at.x = Math.round(-tucked * W * 0.46f * d); invalidate(); place(); });
    tuck.start();
  }

  /* ---- Open and shut. The window takes its big size before growing and its small one after shrinking. ---- */
  private void widen(boolean on) {
    if (gone || wide == on) return;
    wide = on;
    removeCallbacks(shut); removeCallbacks(tuckIn);
    if (on) { tuckTo(0); at.width = px(WIDE); place(); postDelayed(shut, STAY); }
    if (morph != null) morph.cancel();
    morph = ValueAnimator.ofFloat(open, on ? 1 : 0).setDuration(on ? 420 : 260);
    morph.setInterpolator(on ? new PathInterpolator(0.2f, 1.15f, 0.3f, 1) : new PathInterpolator(0.4f, 0, 0.2f, 1));
    morph.addUpdateListener(a -> { open = (float) a.getAnimatedValue(); invalidate(); });
    morph.addListener(new AnimatorListenerAdapter() {
      boolean stopped;
      @Override public void onAnimationCancel(Animator a) { stopped = true; }
      @Override public void onAnimationEnd(Animator a) { if (!stopped && !wide) { at.width = px(W); place(); rest(REST); } }
    });
    morph.start();
  }
  /** Dragging him away from the edge must not count as Android's swipe back. */
  @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
    super.onLayout(changed, l, t, r, b);
    if (Build.VERSION.SDK_INT >= 29) setSystemGestureExclusionRects(Collections.singletonList(new Rect(0, 0, r - l, b - t)));
  }

  /* ---- Drawing ---- */
  /** From a distance to his side of the screen to a place in the window. */
  private float side(float u) { return right ? getWidth() - u * d : u * d; }
  @Override protected void onDraw(Canvas c) {
    Focus.Now n = now;
    if (n == null) return;
    int k = n.study ? 0 : 1;
    float o = Math.max(0, Math.min(1.04f, open)), t = SystemClock.uptimeMillis() % 1_000_000 / 1000f;
    if (o > 0.01f) card(c, n, k, o);

    float hx = side(HEAD_X), hy = HEAD_Y * d, heat = 0.42f + 0.58f * (1 - (float) Math.exp(-n.ms / 60000f / 38));
    // light around him
    c.save(); c.translate(hx, hy - 4 * d); fill.setShader(glows[k]); fill.setAlpha(Math.round(255 * (0.25f + 0.75f * flame) * (1 - 0.35f * o))); c.drawCircle(0, 0, 38 * d, fill); fill.setShader(null); fill.setAlpha(255); c.restore();
    c.save();
    c.translate(hx, hy + (n.on ? (float) Math.sin(t * 1.9f) * 1.1f * d : 0));
    // Behind the edge he leans out to look.
    c.rotate((right ? -15 : 15) * tucked);
    fire(c, k, t, flame * heat);
    hero(c, k, t, n.on);
    c.restore();
    float tag = (1 - o) * (1 - tucked);
    if (tag > 0.02f) tag(c, n, hx, tag);
  }
  /** Licks of fire behind the hair, three colours deep. */
  private void fire(Canvas c, int k, float t, float heat) {
    if (heat < 0.02f) return;
    float[][] licks = { { -17, 0.62f, 9 }, { 16, 0.58f, 9 }, { -8, 0.9f, 10.5f }, { 8, 0.84f, 10 }, { 0, 1.06f, 11 } };
    for (int layer = 0; layer < 3; layer++) {
      fill.setColor(FIRE[k][layer]);
      float shrink = layer == 0 ? 1.12f : layer == 1 ? 0.95f : 0.72f;
      for (int i = 0; i < licks.length; i++) {
        float x = licks[i][0] * d, w = licks[i][2] * d * (layer == 2 ? 0.55f : layer == 1 ? 0.86f : 1.1f);
        float wave = (float) (Math.sin(t * 7.3f + i * 2.1f) * 0.12f + Math.sin(t * 11.9f + i * 3.7f) * 0.08f), tall = (17 + 31 * heat) * d * licks[i][1] * shrink * (1 + wave), bend = (float) Math.sin(t * 4.1f + i * 1.9f) * 4.6f * d * heat;
        path.reset(); path.moveTo(x - w, -4 * d);
        path.cubicTo(x - w * 1.25f, -tall * 0.55f, x + bend * 0.2f - w * 0.1f, -tall * 0.62f, x * 0.86f + bend, -4 * d - tall);
        path.cubicTo(x + bend * 0.7f + w * 0.5f, -tall * 0.66f, x + w * 1.3f, -tall * 0.5f, x + w, -4 * d);
        path.close();
        c.drawPath(path, fill);
      }
    }
  }
  private void hero(Canvas c, int k, float t, boolean on) {
    c.save();
    c.scale(HEAD * d, HEAD * d); c.translate(-80, -76);
    int rim = mix(0xFF6A6A75, FIRE[k][1], 0.25f + 0.75f * flame);
    line.setColor(rim); line.setStrokeWidth(8);
    for (int pass = 0; pass < 2; pass++) {
      fill.setColor(pass == 0 ? rim : 0xFF000000);
      for (int i = 0; i < hair.length; i++) {
        c.save(); c.rotate(on ? (float) Math.sin(t * 3.1f + i * 0.8f) * 2.4f : 0, Hero.ROOTS[i][0], Hero.ROOTS[i][1]);
        if (pass == 0) c.drawPath(hair[i], line);
        c.drawPath(hair[i], fill); c.restore();
      }
      if (pass == 0) c.drawPath(head, line);
      c.drawPath(head, fill);
    }
    // eyes: open and blinking, or asleep
    float look = tucked * (right ? -7 : 7), blink = t % 4.3f > 4.12f ? 0.08f : 1;
    for (float[] e : Hero.EYES) {
      if (on) {
        fill.setColor(0xFFFFFFFF);
        c.save(); c.rotate(e[4], e[0], e[1]); box.set(e[0] - e[2] + look, e[1] - e[3] * blink, e[0] + e[2] + look, e[1] + e[3] * blink); c.drawOval(box, fill); c.restore();
      } else {
        line.setColor(0xFFFFFFFF); line.setStrokeWidth(6.5f);
        float w = e[2] * 1.35f, y = e[1] + 4;
        path.reset(); path.moveTo(e[0] - w + look, y - 3); path.quadTo(e[0] + look, y + 8, e[0] + w + look, y - 3);
        c.drawPath(path, line);
      }
    }
    c.restore();
  }
  private void tag(Canvas c, Focus.Now n, float x, float a) {
    long min = n.ms / 60000;
    String s = min < 60 ? min + "m" : min / 60 + "h " + (min % 60 < 10 ? "0" : "") + min % 60 + "m";
    text.setTextSize(12 * d); text.setTextAlign(Paint.Align.CENTER);
    float w = text.measureText(s) / 2 + 8 * d, y = 84 * d;
    x = Math.max(w + d, Math.min(getWidth() - w - d, x));
    box.set(x - w, y - 9.5f * d, x + w, y + 9.5f * d);
    fill.setColor(0xFF17131D); fill.setAlpha(Math.round(245 * a)); c.drawRoundRect(box, 7 * d, 7 * d, fill);
    text.setColor(0xFFFFFFFF); text.setAlpha(Math.round(255 * a)); c.drawText(s, x, y + 4.3f * d, text);
  }
  private void card(Canvas c, Focus.Now n, int k, float o) {
    float near = side(8), far = side(8 + (WIDE - 14) * o), top = 20 * d, bottom = 92 * d, cy = (top + bottom) / 2;
    box.set(Math.min(near, far), top, Math.max(near, far), bottom);
    fill.setColor(0xFF000000); fill.setShader(cards[k]); fill.setAlpha(Math.round(255 * Math.min(1, o * 3)));
    c.drawRoundRect(box, 22 * d, 22 * d, fill);
    fill.setShader(null);
    line.setStrokeWidth(1.1f * d); line.setColor(FIRE[k][1]); line.setAlpha(Math.round(120 * Math.min(1, o * 2)));
    c.drawRoundRect(box, 22 * d, 22 * d, line);
    float show = Math.max(0, Math.min(1, (o - 0.45f) / 0.5f));
    if (show <= 0) return;
    int a = Math.round(255 * show);
    float bx = side(PAUSE), x = right ? side(TEXT_TO) : side(TEXT_FROM);
    // the round button
    c.save(); c.translate(bx, cy); c.scale(0.7f + 0.3f * show, 0.7f + 0.3f * show);
    if (n.on) { fill.setColor(0xFFFFFFFF); } else { fill.setColor(0xFF000000); fill.setShader(buttons[k]); }
    fill.setAlpha(a); c.drawCircle(0, 0, 21 * d, fill); fill.setShader(null);
    fill.setColor(n.on ? 0xFF0B0A0E : 0xFFFFFFFF); fill.setAlpha(a);
    if (n.on) { c.drawRoundRect(-6.4f * d, -7.5f * d, -1.9f * d, 7.5f * d, 1.6f * d, 1.6f * d, fill); c.drawRoundRect(1.9f * d, -7.5f * d, 6.4f * d, 7.5f * d, 1.6f * d, 1.6f * d, fill); }
    else { path.reset(); path.moveTo(-5 * d, -7.8f * d); path.lineTo(8 * d, 0); path.lineTo(-5 * d, 7.8f * d); path.close(); c.drawPath(path, fill); }
    c.restore();
    // what, how long, how far
    small.setTextSize(11.5f * d); small.setColor(n.on ? mix(FIRE[k][2], 0xFFFFFFFF, 0.35f) : 0xFFC9C5D2); small.setAlpha(a);
    c.drawText(n.on ? n.name() : n.name() + (n.over() ? ": time\u2019s up" : ", paused"), x, cy - 16 * d, small);
    text.setTextAlign(Paint.Align.LEFT); text.setTextSize(24 * d); text.setColor(0xFFFFFFFF); text.setAlpha(a);
    figures(c, Focus.time(n.face()), x, cy + 7.5f * d);
    int marks = 21, lit = Math.max(1, Math.round(n.share() * marks));
    line.setStrokeWidth(2.2f * d);
    for (int i = 0; i < marks; i++) {
      line.setColor(i < lit ? mix(FIRE[k][1], FIRE[k][2], i / (float) marks) : 0x38FFFFFF);
      if (i < lit) line.setAlpha(a);
      float mx = x + d + i * 5 * d; c.drawLine(mx, cy + 16.5f * d, mx, cy + 23.5f * d, line);
    }
    float qx = side(CLOSE), q = 4.8f * d;
    line.setStrokeWidth(2 * d); line.setColor(0xFFFFFFFF); line.setAlpha(Math.round(180 * show));
    c.drawLine(qx - q, cy - q, qx + q, cy + q, line); c.drawLine(qx + q, cy - q, qx - q, cy + q, line);
  }
  /** Every digit in its own place, so the time does not wobble. */
  private void figures(Canvas c, String s, float x, float y) {
    float cell = text.measureText("0"), size = text.getTextSize();
    text.setTextAlign(Paint.Align.CENTER);
    for (char ch : s.toCharArray()) { float w = ch == ':' ? size * 0.3f : cell; c.drawText(String.valueOf(ch), x + w / 2, ch == ':' ? y - size * 0.05f : y, text); x += w; }
  }
  private static int mix(int a, int b, float t) {
    int r = 0xFF000000;
    for (int s = 0; s <= 16; s += 8) { int x = a >> s & 255, y = b >> s & 255; r |= Math.round(x + (y - x) * t) << s; }
    return r;
  }

  /* ---- Touch ---- */
  @Override public boolean onTouchEvent(MotionEvent e) {
    switch (e.getActionMasked()) {
      case MotionEvent.ACTION_OUTSIDE: widen(false); return false;
      case MotionEvent.ACTION_DOWN:
        downX = e.getRawX(); downY = e.getRawY(); moving = false;
        removeCallbacks(tuckIn); removeCallbacks(shut);
        if (slide != null) slide.cancel();
        if (tuck != null) tuck.cancel();
        startX = at.x; startY = at.y;
        return true;
      case MotionEvent.ACTION_MOVE: {
        float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
        if (!moving && Math.hypot(dx, dy) > slop) { moving = true; animate().scaleX(1.08f).scaleY(1.08f).setDuration(140).start(); performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK); }
        if (moving) { tucked *= 0.8f; at.x = startX + Math.round(right ? -dx : dx); at.y = startY + Math.round(dy); place(); }
        return true;
      }
      case MotionEvent.ACTION_CANCEL: case MotionEvent.ACTION_UP:
        if (moving) { drop(); return true; }
        if (e.getActionMasked() == MotionEvent.ACTION_CANCEL) { if (wide) postDelayed(shut, STAY); else rest(REST); return true; }
        performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        performClick();
        if (!wide) { widen(true); return true; }
        float u = (right ? getWidth() - e.getX() : e.getX()) / d;
        if (u > (TEXT_TO + CLOSE) / 2) { owner.hidden = true; owner.show(); }
        else if (u > PAUSE - 27 && u < PAUSE + 27) { owner.flip(); postDelayed(shut, STAY); }
        else owner.open();
        return true;
      default: return super.onTouchEvent(e);
    }
  }
  @Override public boolean performClick() { return super.performClick(); }

  /** Let go: he glides to the nearer side and lives there from now on. */
  private void drop() {
    Point s = screen();
    animate().scaleX(1).scaleY(1).setDuration(260).setInterpolator(new OvershootInterpolator(2)).start();
    int fromLeft = right ? s.x - at.width - at.x : at.x;
    boolean toRight = fromLeft + at.width / 2 > s.x / 2;
    if (toRight != right) { right = toRight; at.x = s.x - at.width - at.x; at.gravity = Gravity.TOP | (right ? Gravity.RIGHT : Gravity.LEFT); place(); invalidate(); }
    int x0 = at.x, y0 = at.y, y1 = Math.max(px(30), Math.min(at.y, s.y - at.height - px(40)));
    tucked = 0;
    slide = ValueAnimator.ofFloat(0, 1).setDuration(420);
    slide.setInterpolator(new PathInterpolator(0.2f, 1.1f, 0.3f, 1));
    slide.addUpdateListener(a -> { float t = (float) a.getAnimatedValue(); at.x = Math.round(x0 * (1 - t)); at.y = Math.round(y0 + (y1 - y0) * Math.min(1, t)); place(); });
    slide.start();
    Focus.prefs(owner).edit().putBoolean("right", right).putFloat("y", y1 / (float) Math.max(1, s.y)).apply();
    if (wide) postDelayed(shut, STAY); else rest(REST);
  }
}
