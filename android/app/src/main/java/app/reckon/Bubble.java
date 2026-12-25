package app.reckon;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Build;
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
 * The focus timer over other apps. A round bubble that can be dragged to either side. Left alone it slides half
 * into the edge. A tap opens it to the time, a pause button and a close button. A tap beside those opens the app.
 */
final class Bubble extends View {
  private static final int SMALL = 58, WIDE = 236, TALL = 66, REST = 3000, STAY = 6000;
  private final Focus owner;
  private final WindowManager wm;
  private final WindowManager.LayoutParams at;
  private final float d;
  private final int slop;
  private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), text = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final RectF box = new RectF();
  private final Path play = new Path();
  private Focus.Now now;
  /** 0 is the round bubble, 1 the open card. */
  private float open;
  /** 1 while it hides half way in the edge. */
  private float tucked;
  private boolean right, wide, moving, gone;
  private float downX, downY; private int startX, startY; private long downAt;
  private ValueAnimator morph, slide, tuck;

  Bubble(Focus owner) {
    super(owner);
    this.owner = owner;
    wm = owner.getSystemService(WindowManager.class);
    d = getResources().getDisplayMetrics().density;
    slop = ViewConfiguration.get(owner).getScaledTouchSlop();
    SharedPreferences p = Focus.prefs(owner);
    right = p.getBoolean("right", true);
    at = new WindowManager.LayoutParams(px(SMALL), px(SMALL), WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH, PixelFormat.TRANSLUCENT);
    at.gravity = Gravity.TOP | (right ? Gravity.RIGHT : Gravity.LEFT);
    at.y = Math.round(p.getFloat("y", 0.32f) * screen().y);
    at.setTitle("Reckon focus");
    text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL)); text.setFontFeatureSettings("tnum");
    line.setStyle(Paint.Style.STROKE); line.setStrokeCap(Paint.Cap.ROUND);
    setContentDescription("Reckon focus timer");
    setLayerType(LAYER_TYPE_HARDWARE, null);
    wm.addView(this, at);
    setScaleX(0.4f); setScaleY(0.4f); setAlpha(0);
    animate().scaleX(1).scaleY(1).alpha(1).setDuration(260).setInterpolator(new OvershootInterpolator(1.3f)).start();
    rest(REST);
  }
  private int px(float dp) { return Math.round(dp * d); }
  private Point screen() { Point p = new Point(); wm.getDefaultDisplay().getSize(p); return p; }

  void changed() { now = Focus.now(owner); removeCallbacks(beat); beat.run(); }
  /** The time only needs drawing once a second, right after the second changes. */
  private final Runnable beat = new Runnable() {
    @Override public void run() {
      if (gone) return;
      now = Focus.now(owner);
      invalidate();
      if (now != null && now.on) postDelayed(this, 1000 - now.ms % 1000 + 15);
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

  /* ---- Rest: half hidden in the edge ---- */
  private final Runnable tuckIn = () -> tuckTo(1), shut = () -> widen(false);
  private void rest(int after) { removeCallbacks(tuckIn); postDelayed(tuckIn, after); }
  private void tuckTo(float to) {
    if (tuck != null) tuck.cancel();
    if (tucked == to) return;
    tuck = ValueAnimator.ofFloat(tucked, to).setDuration(320);
    tuck.setInterpolator(new PathInterpolator(0.3f, 0, 0.1f, 1));
    tuck.addUpdateListener(a -> { tucked = (float) a.getAnimatedValue(); at.x = Math.round(-tucked * px(SMALL) * 0.5f); setAlpha(1 - tucked * 0.2f); invalidate(); place(); });
    tuck.start();
  }

  /* ---- Open and shut. The window takes its big size before growing and its small one after shrinking. ---- */
  private void widen(boolean on) {
    if (gone || wide == on) return;
    wide = on;
    removeCallbacks(shut); removeCallbacks(tuckIn);
    if (on) { tuckTo(0); size(WIDE, TALL); postDelayed(shut, STAY); }
    if (morph != null) morph.cancel();
    morph = ValueAnimator.ofFloat(open, on ? 1 : 0).setDuration(on ? 360 : 240);
    morph.setInterpolator(on ? new PathInterpolator(0.2f, 1.1f, 0.3f, 1) : new PathInterpolator(0.3f, 0, 0.2f, 1));
    morph.addUpdateListener(a -> { open = (float) a.getAnimatedValue(); invalidate(); });
    morph.addListener(new AnimatorListenerAdapter() {
      boolean stopped;
      @Override public void onAnimationCancel(Animator a) { stopped = true; }
      @Override public void onAnimationEnd(Animator a) { if (!stopped && !wide) { size(SMALL, SMALL); rest(REST); } }
    });
    morph.start();
  }
  /** Keeps the middle of the bubble where it is while the window changes size. */
  private void size(int w, int h) {
    at.y += (at.height - px(h)) / 2; at.width = px(w); at.height = px(h);
    at.y = Math.max(px(30), Math.min(at.y, screen().y - at.height - px(40)));
    place();
  }

  /** Dragging the bubble away from the edge must not count as Android's swipe back. */
  @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
    super.onLayout(changed, l, t, r, b);
    if (Build.VERSION.SDK_INT >= 29) setSystemGestureExclusionRects(Collections.singletonList(new Rect(0, 0, r - l, b - t)));
  }

  /* ---- Drawing ---- */
  @Override protected void onDraw(Canvas c) {
    Focus.Now n = now;
    if (n == null) return;
    float w = getWidth(), hh = getHeight(), m = 5 * d, small = SMALL * d - 2 * m, o = Math.max(0, open);
    float bw = small + (w - 2 * m - small) * (w > SMALL * d + 1 ? o : 0), bh = Math.min(hh - 2 * m, small + (TALL * d - 2 * m - small) * o), left = right ? w - m - bw : m, top = (hh - bh) / 2;
    box.set(left, top, left + bw, top + bh);
    fill.setColor(0xF21A1D1C); fill.setShadowLayer(4 * d, 0, 1.5f * d, 0x55000000);
    c.drawRoundRect(box, bh / 2, bh / 2, fill);
    fill.clearShadowLayer();
    line.setStrokeWidth(0.8f * d); line.setColor(0x33FFFFFF);
    c.drawRoundRect(box, bh / 2, bh / 2, line);

    // The ring stays at the side of the screen edge's far end, so it does not move while the card opens.
    float r = small / 2 - 5.5f * d, cx = right ? left + bw - small / 2 : left + small / 2, cy = hh / 2;
    if (right && o > 0) cx = left + small / 2 + (bw - small) * (1 - Math.min(1, o));
    box.set(cx - r, cy - r, cx + r, cy + r);
    line.setStrokeWidth(3.6f * d); line.setColor(0x38FFFFFF); c.drawOval(box, line);
    line.setColor(n.study ? 0xFF4BDB8E : 0xFF5AB0FF);
    if (n.share() > 0) c.drawArc(box, -90, Math.max(4, 360 * n.share()), false, line);
    long min = n.ms / 60000;
    // Half hidden, the number moves into the half that can be seen.
    cx += (right ? -9 : 9) * d * tucked;
    text.setTextAlign(Paint.Align.CENTER); text.setColor(0xFFFFFFFF);
    if (n.on) {
      String s = min < 100 ? String.valueOf(min) : min / 60 + "h";
      text.setTextSize((15 - 2 * tucked) * d); c.drawText(s, cx, cy + (min < 100 ? 2.5f + 2 * tucked : 5) * d, text);
      if (min < 100) { text.setTextSize(8.5f * d); text.setAlpha(Math.round(210 * (1 - tucked))); c.drawText("min", cx, cy + 12 * d, text); text.setAlpha(255); }
    } else pause(c, cx, cy, 0.85f);
    if (o < 0.35f || w < SMALL * d + 1) return;

    float show = Math.min(1, (o - 0.35f) / 0.5f), x = left + small + 7 * d;
    text.setTextAlign(Paint.Align.LEFT); text.setAlpha(Math.round(255 * show)); text.setTextSize(19 * d);
    c.drawText(Focus.time(n.ms), x, cy + 1 * d, text);
    text.setTextSize(12 * d); text.setAlpha(Math.round(205 * show));
    c.drawText(n.on ? n.name() : n.name() + " paused", x, cy + 17 * d, text);
    float bx = pauseX();
    fill.setColor(n.color()); fill.setAlpha(Math.round(255 * show)); c.drawCircle(bx, cy, 19 * d * (0.7f + 0.3f * show), fill);
    fill.setColor(0xFFFFFFFF); fill.setAlpha(Math.round(255 * show));
    if (n.on) pause(c, bx, cy, show); else {
      play.reset(); play.moveTo(bx - 4.5f * d, cy - 7 * d); play.lineTo(bx + 7.5f * d, cy); play.lineTo(bx - 4.5f * d, cy + 7 * d); play.close();
      c.drawPath(play, fill);
    }
    float qx = closeX(), q = 5 * d;
    line.setStrokeWidth(2 * d); line.setColor(0xFFFFFFFF); line.setAlpha(Math.round(190 * show));
    c.drawLine(qx - q, cy - q, qx + q, cy + q, line); c.drawLine(qx + q, cy - q, qx - q, cy + q, line);
  }
  private void pause(Canvas c, float x, float y, float a) {
    fill.setColor(0xFFFFFFFF); fill.setAlpha(Math.round(255 * Math.min(1, a)));
    c.drawRoundRect(x - 6.2f * d, y - 7 * d, x - 1.8f * d, y + 7 * d, 1.6f * d, 1.6f * d, fill);
    c.drawRoundRect(x + 1.8f * d, y - 7 * d, x + 6.2f * d, y + 7 * d, 1.6f * d, 1.6f * d, fill);
  }
  private float closeX() { return getWidth() - 24 * d; }
  private float pauseX() { return getWidth() - 64 * d; }

  /* ---- Touch ---- */
  @Override public boolean onTouchEvent(MotionEvent e) {
    switch (e.getActionMasked()) {
      case MotionEvent.ACTION_OUTSIDE: widen(false); return false;
      case MotionEvent.ACTION_DOWN:
        downX = e.getRawX(); downY = e.getRawY(); startY = at.y; downAt = e.getEventTime(); moving = false;
        removeCallbacks(tuckIn); removeCallbacks(shut);
        if (slide != null) slide.cancel();
        if (tuck != null) tuck.cancel();
        startX = at.x;
        return true;
      case MotionEvent.ACTION_MOVE: {
        float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
        if (!moving && Math.hypot(dx, dy) > slop) { moving = true; tucked = 0; animate().alpha(1).scaleX(1.06f).scaleY(1.06f).setDuration(120).start(); }
        if (moving) { at.x = startX + Math.round(right ? -dx : dx); at.y = startY + Math.round(dy); place(); }
        return true;
      }
      case MotionEvent.ACTION_CANCEL: case MotionEvent.ACTION_UP:
        if (moving) { drop(); return true; }
        if (e.getActionMasked() == MotionEvent.ACTION_CANCEL) { if (wide) postDelayed(shut, STAY); else rest(REST); return true; }
        performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        performClick();
        if (!wide) { widen(true); return true; }
        float x = e.getX();
        if (x > (closeX() + pauseX()) / 2) { owner.hidden = true; owner.show(); }
        else if (x > pauseX() - 25 * d) { owner.flip(); postDelayed(shut, STAY); }
        else owner.open();
        return true;
      default: return super.onTouchEvent(e);
    }
  }
  @Override public boolean performClick() { return super.performClick(); }

  /** Let go: it glides to the nearer side and stays there from now on. */
  private void drop() {
    Point s = screen();
    animate().scaleX(1).scaleY(1).setDuration(160).start();
    int fromLeft = right ? s.x - at.width - at.x : at.x;
    boolean toRight = fromLeft + at.width / 2 > s.x / 2;
    if (toRight != right) { right = toRight; at.x = s.x - at.width - at.x; at.gravity = Gravity.TOP | (right ? Gravity.RIGHT : Gravity.LEFT); place(); invalidate(); }
    int x0 = at.x, y0 = at.y, y1 = Math.max(px(30), Math.min(at.y, s.y - at.height - px(40)));
    slide = ValueAnimator.ofFloat(0, 1).setDuration(340);
    slide.setInterpolator(new PathInterpolator(0.2f, 0.9f, 0.3f, 1));
    slide.addUpdateListener(a -> { float t = (float) a.getAnimatedValue(); at.x = Math.round(x0 * (1 - t)); at.y = Math.round(y0 + (y1 - y0) * t); place(); });
    slide.start();
    Focus.prefs(owner).edit().putBoolean("right", right).putFloat("y", y1 / (float) Math.max(1, s.y)).apply();
    if (wide) postDelayed(shut, STAY); else rest(REST);
  }
}
