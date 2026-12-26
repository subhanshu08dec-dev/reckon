package app.reckon;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.graphics.pdf.PdfRenderer;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.WebResourceResponse;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.multipdf.LayerUtility;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.graphics.blend.BlendMode;
import com.tom_roush.pdfbox.pdmodel.graphics.color.PDColor;
import com.tom_roush.pdfbox.pdmodel.graphics.color.PDDeviceRGB;
import com.tom_roush.pdfbox.pdmodel.graphics.form.PDFormXObject;
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory;
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory;
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject;
import com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The PDF editor's hands. Every document has a folder: the imported file, which is never changed, the added pictures, and
 * the page's own record of the edits (src/core/pdf.ts). Pages are drawn by Android's PDF engine and handed to the page as
 * pictures. Saving writes the edits into a copy of the original file, so its text stays text.
 *
 * All places on a page are in points from the top left of the page as it is seen.
 */
final class Pdf {
  static final int IMPORT = 4, IMAGE = 5, PLACE = 6;
  private static final Object DRAW = new Object(), READ = new Object();
  private static String drawn = "", readId = "";
  private static PdfRenderer renderer;
  private static PDDocument reading;
  private static volatile boolean ready, saving;

  static File root(Context c) { return new File(c.getFilesDir(), "pdf"); }
  static File dir(Context c, String id) { return new File(root(c), id.replaceAll("[^a-z0-9]", "")); }
  private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("pdf", Context.MODE_PRIVATE); }
  private static void tell(String what, String a, String b) { Main m = Focus.main; if (m != null) m.runOnUiThread(() -> { if (m.web != null) m.web.evaluateJavascript("window.__pdf&&window.__pdf(" + JSONObject.quote(what) + "," + JSONObject.quote(a) + "," + JSONObject.quote(b) + ")", null); }); }
  private static void box(Context c) { if (!ready) { PDFBoxResourceLoader.init(c.getApplicationContext()); ready = true; } }
  private static String text(File f) { try { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); } catch (IOException e) { return ""; } }

  /* ---- What the page can load: /pdf/... ---- */
  static WebResourceResponse serve(Context c, Uri u) {
    List<String> p = u.getPathSegments();
    try {
      if (p.size() == 2) return json(p.get(1).equals("cuts") ? cuts(c) : list(c));
      File d = dir(c, p.get(1));
      switch (p.get(2)) {
        case "edit": return json(text(new File(d, "edit.json")));
        case "meta": return json(text(new File(d, "meta.json")));
        case "size": return json("{\"size\":" + new File(d, "source.pdf").length() + "}");
        case "head": return json(text(new File(d, "head.json")));
        case "words": return json(words(c, p.get(1), Integer.parseInt(p.get(3))));
        case "mask": return new WebResourceResponse("application/octet-stream", null, 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), new FileInputStream(new File(d, "mask")));
        case "img": { File f = new File(d, new File(p.get(3)).getName()); return keep(f.getName().endsWith(".png") ? "image/png" : "image/jpeg", new FileInputStream(f)); }
        case "p": return keep("image/jpeg", picture(c, p.get(1), Integer.parseInt(p.get(3)), num(u, "s"), num(u, "x"), num(u, "y"), num(u, "w"), num(u, "h")));
        default: throw new IOException("path");
      }
    } catch (IOException | RuntimeException | OutOfMemoryError e) {
      Log.w("Reckon", "pdf " + u.getPath(), e);
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", Collections.emptyMap(), null);
    }
  }
  private static float num(Uri u, String k) { String v = u.getQueryParameter(k); return v == null ? 0 : Float.parseFloat(v); }
  private static WebResourceResponse json(String s) { return new WebResourceResponse("application/json", "utf-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8))); }
  private static WebResourceResponse keep(String type, InputStream in) { return new WebResourceResponse(type, null, 200, "OK", Collections.singletonMap("Cache-Control", "max-age=31536000"), in); }
  private static String list(Context c) {
    JSONArray out = new JSONArray();
    File[] all = root(c).listFiles();
    if (all != null) for (File f : all) try { out.put(new JSONObject(text(new File(f, "head.json")))); } catch (JSONException e) { /* half imported */ }
    return out.toString();
  }

  /** A page, or a part of it, `s` pixels to the point. */
  private static InputStream picture(Context c, String id, int page, float s, float x, float y, float w, float h) throws IOException {
    synchronized (DRAW) {
      if (!drawn.equals(id)) { closeRenderer(); renderer = new PdfRenderer(ParcelFileDescriptor.open(new File(dir(c, id), "source.pdf"), ParcelFileDescriptor.MODE_READ_ONLY)); drawn = id; }
      try (PdfRenderer.Page p = renderer.openPage(page)) {
        if (w <= 0) { w = p.getWidth(); h = p.getHeight(); }
        int bw = Math.max(1, Math.min(3000, Math.round(w * s))), bh = Math.max(1, Math.min(4000, Math.round(h * s)));
        Bitmap b = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888);
        b.eraseColor(Color.WHITE);
        Matrix m = new Matrix();
        m.setTranslate(-x, -y); m.postScale(bw / w, bh / h);
        p.render(b, null, m, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
        ByteArrayOutputStream out = new ByteArrayOutputStream(bw * bh / 6 + 1024);
        b.compress(Bitmap.CompressFormat.JPEG, bw < 300 ? 80 : 92, out);
        b.recycle();
        return new ByteArrayInputStream(out.toByteArray());
      }
    }
  }
  private static void closeRenderer() { if (renderer != null) try { renderer.close(); } catch (RuntimeException e) { /* a page was still open */ } renderer = null; drawn = ""; }
  /** The editor was left. */
  static void close() {
    new Thread(() -> {
      synchronized (DRAW) { closeRenderer(); }
      synchronized (READ) { if (reading != null) try { reading.close(); } catch (IOException e) { /* gone anyway */ } reading = null; readId = ""; }
    }).start();
  }

  /** Where the words of a page stand: [[x, y, width, height], ...]. The highlighter follows them. Empty for scans. */
  private static String words(Context c, String id, int page) {
    JSONArray out = new JSONArray();
    synchronized (READ) {
      try {
        box(c);
        if (!readId.equals(id)) { if (reading != null) reading.close(); reading = PDDocument.load(new File(dir(c, id), "source.pdf"), MemoryUsageSetting.setupTempFileOnly()); readId = id; }
        int turn = reading.getPage(page).getRotation();
        PDFTextStripper strip = new PDFTextStripper() {
          @Override protected void writeString(String s, List<TextPosition> all) {
            float x0 = 0, x1 = 0, top = 0, bottom = 0;
            boolean on = false;
            for (int i = 0; i <= all.size(); i++) {
              TextPosition t = i < all.size() ? all.get(i) : null;
              boolean gap = t == null || t.getUnicode().trim().isEmpty() || Math.round(t.getDir()) % 360 != turn;
              if (gap) { if (on) add(out, x0, top, x1 - x0, bottom - top); on = false; continue; }
              float size = Math.max(t.getFontSizeInPt(), t.getHeight()), a = t.getY() - size * 0.8f, b = t.getY() + size * 0.22f;
              if (!on) { x0 = t.getX(); x1 = x0 + t.getWidth(); top = a; bottom = b; on = true; }
              else { x0 = Math.min(x0, t.getX()); x1 = Math.max(x1, t.getX() + t.getWidth()); top = Math.min(top, a); bottom = Math.max(bottom, b); }
            }
          }
        };
        strip.setSortByPosition(true); strip.setStartPage(page + 1); strip.setEndPage(page + 1);
        strip.writeText(reading, new StringWriter());
      } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "words", e); }
    }
    return out.toString();
  }
  private static void add(JSONArray out, float... v) { try { JSONArray a = new JSONArray(); for (float f : v) a.put(Math.round(f * 10) / 10.0); out.put(a); } catch (JSONException e) { /* not a number */ } }

  /* ---- Bringing things in ---- */
  static void pick(Main m) {
    try { m.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf"), IMPORT); } catch (ActivityNotFoundException e) { tell("error", "This phone has no file picker.", ""); }
  }
  static void pickImage(Main m, String id) {
    prefs(m).edit().putString("for", id).apply();
    Intent in = Build.VERSION.SDK_INT >= 33 ? new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*") : new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
    try { m.startActivityForResult(in, IMAGE); } catch (ActivityNotFoundException e) { try { m.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), IMAGE); } catch (ActivityNotFoundException x) { tell("error", "This phone has no picture picker.", ""); } }
  }
  static void result(Main m, int what, Uri u) {
    if (what == PLACE) { String made = prefs(m).getString("made", ""); if (u != null) new Thread(() -> { try (OutputStream o = m.getContentResolver().openOutputStream(u, "wt")) { Files.copy(new File(made).toPath(), o); tell("saved", u.toString(), ""); } catch (IOException | RuntimeException e) { tell("error", "The file couldn\u2019t be saved.", ""); } }).start(); else tell("idle", "", ""); return; }
    if (u == null) { tell("idle", "", ""); return; }
    tell("busy", what == IMPORT ? "Opening the PDF" : "Adding the picture", "");
    new Thread(() -> { if (what == IMPORT) bring(m, u); else picture(m, u); }).start();
  }
  /** A PDF that came from a chat. */
  static void bringFile(Context c, File f) { tell("busy", "Opening the PDF", ""); bring(c, Uri.fromFile(f)); }
  private static void bring(Context c, Uri u) {
    String id = Long.toString(System.currentTimeMillis(), 36);
    File d = dir(c, id), f = new File(d, "source.pdf");
    d.mkdirs();
    try {
      try (InputStream in = c.getContentResolver().openInputStream(u)) { if (in == null) throw new IOException("open"); Files.copy(in, f.toPath()); }
      JSONArray sizes = new JSONArray();
      try (PdfRenderer r = new PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY))) {
        for (int i = 0; i < r.getPageCount(); i++) try (PdfRenderer.Page p = r.openPage(i)) { sizes.put(new JSONArray().put(p.getWidth()).put(p.getHeight())); }
      }
      // Checked now and not after an hour of work: can the finished file be written later?
      box(c);
      try (PDDocument doc = PDDocument.load(f, MemoryUsageSetting.setupTempFileOnly())) {
        if (doc.isEncrypted() && !doc.getCurrentAccessPermission().canModify() && !doc.getCurrentAccessPermission().canModifyAnnotations()) { drop(d); tell("error", "The author of this PDF doesn\u2019t allow changes to it.", ""); return; }
        if (doc.getNumberOfPages() != sizes.length()) throw new IOException("pages");
      }
      String name = name(c, u).replaceAll("(?i)\\.pdf$", "").trim();
      if (name.isEmpty()) name = "Document";
      write(new File(d, "meta.json"), new JSONObject().put("name", name).put("sizes", sizes).toString());
      write(new File(d, "head.json"), new JSONObject().put("id", id).put("name", name).put("count", sizes.length()).put("page", 0).put("at", System.currentTimeMillis()).toString());
      tell("imported", id, "");
    } catch (SecurityException | com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException e) { drop(d); tell("error", "This PDF is locked with a password, so it can\u2019t be opened here.", ""); }
    catch (IOException | JSONException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "import", e); drop(d); tell("error", "This PDF couldn\u2019t be opened. It may be damaged.", ""); }
  }
  private static String name(Context c, Uri u) {
    if ("file".equals(u.getScheme())) return new File(String.valueOf(u.getPath())).getName();
    try (Cursor q = c.getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (q != null && q.moveToFirst() && q.getString(0) != null) return q.getString(0); } catch (RuntimeException e) { /* some apps give no name */ }
    return "Document";
  }
  /** Pictures are turned upright and kept at a size that is sharp on paper but light on the phone. */
  private static void picture(Context c, Uri u) {
    String id = prefs(c).getString("for", "");
    File d = dir(c, id), raw = new File(d, "raw");
    d.mkdirs(); // a picture on its own, without a PDF, has a folder too
    try {
      try (InputStream in = c.getContentResolver().openInputStream(u)) { if (in == null) throw new IOException("open"); Files.deleteIfExists(raw.toPath()); Files.copy(in, raw.toPath()); }
      BitmapFactory.Options o = new BitmapFactory.Options();
      o.inJustDecodeBounds = true; BitmapFactory.decodeFile(raw.getPath(), o);
      int most = Math.max(o.outWidth, o.outHeight);
      o.inJustDecodeBounds = false; o.inSampleSize = 1;
      while (most / (o.inSampleSize * 2) >= 2200) o.inSampleSize *= 2;
      Bitmap b = BitmapFactory.decodeFile(raw.getPath(), o);
      if (b == null) throw new IOException("picture");
      int turn = 0;
      try { int e = new ExifInterface(raw.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1); turn = e == 6 ? 90 : e == 3 ? 180 : e == 8 ? 270 : 0; } catch (IOException e) { /* no such note in the file */ }
      float k = Math.min(1, 2200f / Math.max(b.getWidth(), b.getHeight()));
      if (turn != 0 || k < 1) { Matrix m = new Matrix(); m.postScale(k, k); m.postRotate(turn); b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true); }
      boolean clear = b.hasAlpha() && !"image/jpeg".equals(o.outMimeType);
      String name = "i" + Long.toString(System.currentTimeMillis(), 36) + (clear ? ".png" : ".jpg");
      try (OutputStream out = new FileOutputStream(new File(d, name))) { b.compress(clear ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 90, out); }
      raw.delete();
      tell("image", name, b.getWidth() + "x" + b.getHeight());
    } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "image", e); tell("error", "This picture couldn\u2019t be added.", ""); }
  }
  /* ---- Cut-outs: pictures whose background was taken away (src/core/cutout.ts) ---- */
  /** Stores a finished cut-out and returns its name. Photos are marked, because they are packed differently. `keep` also puts it with the ones to use again. */
  static String cut(Context c, String id, String base64, boolean photo, boolean keep) {
    String name = (photo ? "cp" : "ca") + Long.toString(System.currentTimeMillis(), 36) + ".png";
    try {
      File d = dir(c, id), f = new File(d, name);
      d.mkdirs();
      Files.write(f.toPath(), android.util.Base64.decode(base64, android.util.Base64.DEFAULT));
      if (keep) {
        File all = dir(c, "cuts");
        all.mkdirs();
        Files.copy(f.toPath(), new File(all, name).toPath());
        File[] had = all.listFiles();
        if (had != null && had.length > 12) { java.util.Arrays.sort(had, (a, b) -> Long.compare(b.lastModified(), a.lastModified())); for (int i = 12; i < had.length; i++) had[i].delete(); }
      }
      return name;
    } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "cut", e); return ""; }
  }
  private static String cuts(Context c) {
    JSONArray out = new JSONArray();
    File[] all = dir(c, "cuts").listFiles();
    if (all != null) { java.util.Arrays.sort(all, (a, b) -> Long.compare(b.lastModified(), a.lastModified())); for (File f : all) { BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeFile(f.getPath(), o); if (o.outWidth > 0) out.put(new JSONArray().put(f.getName()).put(o.outWidth).put(o.outHeight)); } }
    return out.toString();
  }
  static boolean useCut(Context c, String id, String name) { try { String n = new File(name).getName(); File d = dir(c, id); d.mkdirs(); Files.copy(new File(dir(c, "cuts"), n).toPath(), new File(d, n).toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); return true; } catch (IOException | RuntimeException e) { return false; } }
  static void dropCut(Context c, String name) { new File(dir(c, "cuts"), new File(name).getName()).delete(); }
  static void subject(Main m, String id, String src) {
    File d = dir(m, id), mask = new File(d, "mask");
    mask.delete();
    Subject.find(m, new File(d, new File(src).getName()), mask, () -> tell("subject", "loading", ""), (problem) -> tell("subject", problem.isEmpty() ? "ready" : "failed", problem));
  }
  /** A cut-out as a picture of its own, in the phone's gallery or another app. */
  static void picture(Main m, String id, String name, String title, boolean share) {
    new Thread(() -> {
      try {
        File out = new File(m.getCacheDir(), "share"), made = new File(out, clean(title) + ".png");
        out.mkdirs();
        Files.copy(new File(dir(m, id), new File(name).getName()).toPath(), made.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        if (share) { m.runOnUiThread(() -> share(m, made)); tell("shared", "", ""); return; }
        if (Build.VERSION.SDK_INT < 29) { ask(m, made); return; }
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, made.getName()); v.put(MediaStore.MediaColumns.MIME_TYPE, "image/png"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Reckon");
        Uri u = m.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
        if (u == null) throw new IOException("gallery");
        try (OutputStream o = m.getContentResolver().openOutputStream(u)) { if (o == null) throw new IOException("gallery"); Files.copy(made.toPath(), o); }
        tell("saved", u.toString(), "gallery");
      } catch (IOException | RuntimeException e) { Log.w("Reckon", "picture", e); tell("error", "The picture couldn\u2019t be saved.", ""); }
    }).start();
  }
  private static String typeOf(String name) { return name.endsWith(".png") ? "image/png" : "application/pdf"; }
  private static void ask(Main m, File made) {
    prefs(m).edit().putString("made", made.getPath()).apply();
    m.runOnUiThread(() -> { try { m.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(typeOf(made.getName())).putExtra(Intent.EXTRA_TITLE, made.getName()), PLACE); } catch (ActivityNotFoundException e) { tell("error", "This phone has no file picker.", ""); } });
  }
  /**
   * A cut-out photo for the PDF: colours as JPEG, the see-through part beside it. Under the see-through part the colours of the
   * edge are carried on, because a hard change to black there would show as a dark rim.
   */
  private static PDImageXObject photo(PDDocument doc, Bitmap b) throws IOException {
    int w = b.getWidth(), h = b.getHeight(), last = 0xffffffff;
    int[] row = new int[w];
    byte[] clear = new byte[w * h];
    Bitmap solid = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
    for (int y = 0; y < h; y++) {
      b.getPixels(row, 0, w, 0, y, w, 1);
      for (int x = 0; x < w; x++) if (row[x] >>> 24 > 40) { last = row[x] | 0xff000000; break; }
      for (int x = 0; x < w; x++) { int a = row[x] >>> 24; clear[y * w + x] = (byte) a; if (a > 8) row[x] |= 0xff000000; else row[x] = last; if (a > 40) last = row[x]; }
      solid.setPixels(row, 0, w, 0, y, w, 1);
    }
    ByteArrayOutputStream jpg = new ByteArrayOutputStream();
    solid.compress(Bitmap.CompressFormat.JPEG, 90, jpg);
    solid.recycle();
    PDImageXObject x = JPEGFactory.createFromByteArray(doc, jpg.toByteArray());
    x.getCOSObject().setItem(com.tom_roush.pdfbox.cos.COSName.SMASK, new PDImageXObject(doc, new ByteArrayInputStream(Squeeze.deflate(clear, clear.length)), com.tom_roush.pdfbox.cos.COSName.FLATE_DECODE, w, h, 8, com.tom_roush.pdfbox.pdmodel.graphics.color.PDDeviceGray.INSTANCE));
    return x;
  }

  private static void drop(File d) { File[] all = d.listFiles(); if (all != null) for (File f : all) f.delete(); d.delete(); }
  static void delete(Context c, String id) { new Thread(() -> { synchronized (DRAW) { if (drawn.equals(id)) closeRenderer(); } drop(dir(c, id)); prefs(c).edit().remove("saved-" + id).apply(); tell("list", "", ""); }).start(); }
  static void write(File f, String s) throws IOException { Reminders.write(f, s); }
  static void keep(Context c, String id, String edit, String head) { try { File d = dir(c, id); if (!d.isDirectory()) return; if (!edit.isEmpty()) write(new File(d, "edit.json"), edit); write(new File(d, "head.json"), head); } catch (IOException e) { Log.w("Reckon", "keep", e); tell("error", "Your changes couldn\u2019t be stored. Is the phone full?", ""); } }

  /* ---- The finished file ---- */
  static void export(Main m, String id, String job, boolean share) {
    if (saving) return;
    saving = true;
    new Thread(() -> {
      File made = null;
      try {
        JSONObject o = new JSONObject(job);
        String name = clean(o.getString("name"));
        File out = new File(m.getCacheDir(), "share");
        out.mkdirs();
        made = new File(out, name + ".pdf");
        build(m, id, o, made);
        if (share) { File f = made; m.runOnUiThread(() -> share(m, f)); tell("shared", "", ""); }
        else place(m, id, made, name + ".pdf");
      } catch (IOException | JSONException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "export", e); tell("error", e instanceof OutOfMemoryError ? "There isn\u2019t enough memory for this PDF. Close other apps and try again." : "The PDF couldn\u2019t be saved. Your changes are still here.", ""); }
      finally { saving = false; }
    }).start();
  }
  private static String clean(String name) { String n = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").trim(); return n.isEmpty() ? "Document" : n; }

  /** Makes the whole document smaller, edits included. The result waits in the cache until it is saved or shared. */
  static void squeeze(Main m, String id, String job, int level, int limitKb) {
    if (saving) return;
    saving = true;
    new Thread(() -> {
      try {
        JSONObject o = new JSONObject(job);
        File work = new File(m.getCacheDir(), "squeeze"), source = new File(dir(m, id), "source.pdf"), full = source, small = new File(work, id + ".pdf");
        work.mkdirs();
        if (o.optBoolean("touched")) { o.put("quiet", true); full = new File(work, "full.pdf"); build(m, id, o, full); } else box(m);
        int[] told = { -1 };
        boolean met = Squeeze.run(full, small, level, limitKb * 1000L, (p) -> { if (p != told[0]) { told[0] = p; tell("squeezing", Integer.toString(p), ""); } });
        long was = full.length();
        // Never hand out something larger than what came in.
        if (small.length() >= was) { Files.copy(full.toPath(), small.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); met = limitKb <= 0 || was <= limitKb * 1000L; }
        if (full != source) full.delete();
        tell("squeezed", new JSONObject().put("was", was).put("now", small.length()).put("met", met).toString(), "");
      } catch (IOException | JSONException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "squeeze", e); tell("error", e instanceof OutOfMemoryError ? "There isn\u2019t enough memory for this PDF. Close other apps and try again." : "This PDF couldn\u2019t be compressed.", ""); }
      finally { saving = false; }
    }).start();
  }
  static void keepSmall(Main m, String id, String name, boolean share) {
    new Thread(() -> {
      try {
        File out = new File(m.getCacheDir(), "share"), made = new File(out, clean(name) + ".pdf");
        out.mkdirs();
        Files.copy(new File(new File(m.getCacheDir(), "squeeze"), id.replaceAll("[^a-z0-9]", "") + ".pdf").toPath(), made.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        if (share) { m.runOnUiThread(() -> share(m, made)); tell("shared", "", ""); } else place(m, id + "-small", made, made.getName());
      } catch (IOException | RuntimeException e) { Log.w("Reckon", "keepSmall", e); tell("error", "The file couldn\u2019t be saved.", ""); }
    }).start();
  }
  static void build(Context c, String id, JSONObject job, File to) throws IOException, JSONException {
    box(c);
    File d = dir(c, id);
    JSONArray pages = job.getJSONArray("pages");
    // Android writes all text into a PDF of its own first, one piece to a page. That way every script and letter comes out as on the screen.
    PdfDocument words = new PdfDocument();
    Map<String, float[]> places = new HashMap<>();
    for (int i = 0; i < pages.length(); i++) {
      JSONArray items = pages.getJSONObject(i).getJSONArray("items");
      for (int j = 0; j < items.length(); j++) if ("text".equals(items.getJSONObject(j).getString("t"))) places.put(i + "/" + j, letter(words, places.size(), items.getJSONObject(j)));
    }
    File extra = new File(c.getCacheDir(), "words.pdf");
    if (!places.isEmpty()) try (OutputStream out = new FileOutputStream(extra)) { words.writeTo(out); }
    words.close();
    try (PDDocument doc = PDDocument.load(new File(d, "source.pdf"), MemoryUsageSetting.setupTempFileOnly()); PDDocument letters = places.isEmpty() ? null : PDDocument.load(extra)) {
      if (doc.isEncrypted()) doc.setAllSecurityToBeRemoved(true);
      LayerUtility layers = new LayerUtility(doc);
      Map<String, PDImageXObject> pictures = new HashMap<>();
      List<PDPage> old = new ArrayList<>();
      for (PDPage p : doc.getPages()) old.add(p);
      Set<Integer> used = new HashSet<>();
      PDPage before = null;
      // Pages that were moved: what a page takes over from its place in the tree is written onto the page itself, then the tree is laid out anew.
      List<PDPage> order = new ArrayList<>();
      boolean moved = false;
      for (int i = 0, last = -1; i < pages.length(); i++) { int src = pages.getJSONObject(i).getInt("src"); if (src >= 0) { moved |= src < last; last = src; } }
      if (moved) for (PDPage p : old) { if (p.getResources() != null) p.setResources(p.getResources()); PDRectangle m = p.getMediaBox(), crop = p.getCropBox(); int turn = p.getRotation(); p.setMediaBox(m); p.setCropBox(crop); p.setRotation(turn); }
      for (int i = 0; i < pages.length(); i++) {
        JSONObject o = pages.getJSONObject(i);
        int src = o.getInt("src");
        PDPage page;
        if (src >= 0) { page = old.get(src); used.add(src); }
        else {
          page = new PDPage(new PDRectangle((float) o.getDouble("w"), (float) o.getDouble("h")));
          if (!moved) if (before != null) doc.getPages().insertAfter(page, before); else doc.getPages().insertBefore(page, doc.getPage(0));
        }
        before = page;
        order.add(page);
        JSONArray items = o.getJSONArray("items");
        if (items.length() > 0) draw(doc, page, o, items, i, places, letters, layers, pictures, d);
        if (i % 10 == 9 && !job.optBoolean("quiet")) tell("busy", "Saving", (i + 1) * 100 / pages.length() + "%");
      }
      if (moved) { com.tom_roush.pdfbox.cos.COSDictionary root = doc.getPages().getCOSObject(); root.setItem(com.tom_roush.pdfbox.cos.COSName.KIDS, new com.tom_roush.pdfbox.cos.COSArray()); root.setInt(com.tom_roush.pdfbox.cos.COSName.COUNT, 0); }
      else for (int i = 0; i < old.size(); i++) if (!used.contains(i)) doc.getPages().remove(old.get(i));
      if (moved) for (PDPage p : order) doc.getPages().add(p);
      File part = new File(to.getPath() + ".part");
      doc.save(part);
      if (!part.renameTo(to)) throw new IOException("rename");
    } finally { extra.delete(); }
  }
  private static com.tom_roush.pdfbox.util.Matrix turn(double degrees) { double a = Math.toRadians(degrees); float s = (float) Math.sin(a), k = (float) Math.cos(a); return new com.tom_roush.pdfbox.util.Matrix(k, s, -s, k, 0, 0); }
  private static com.tom_roush.pdfbox.util.Matrix shift(double x, double y) { return new com.tom_roush.pdfbox.util.Matrix(1, 0, 0, 1, (float) x, (float) y); }
  private static void draw(PDDocument doc, PDPage page, JSONObject o, JSONArray items, int n, Map<String, float[]> places, PDDocument letters, LayerUtility layers, Map<String, PDImageXObject> pictures, File d) throws IOException, JSONException {
    PDRectangle crop = page.getCropBox();
    int turn = ((page.getRotation() % 360) + 360) % 360;
    float x0 = crop.getLowerLeftX(), y0 = crop.getLowerLeftY(), W = crop.getWidth(), H = crop.getHeight(), w = (float) o.getDouble("w"), h = (float) o.getDouble("h");
    try (PDPageContentStream s = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true)) {
      // From the page as it is seen to the page as it is written down: some pages are stored lying on their side.
      s.transform(turn == 90 ? new com.tom_roush.pdfbox.util.Matrix(0, 1, -1, 0, x0 + W, y0) : turn == 180 ? new com.tom_roush.pdfbox.util.Matrix(-1, 0, 0, -1, x0 + W, y0 + H) : turn == 270 ? new com.tom_roush.pdfbox.util.Matrix(0, -1, 1, 0, x0, y0 + H) : shift(x0, y0));
      float sw = turn % 180 == 0 ? W : H, sh = turn % 180 == 0 ? H : W;
      s.transform(new com.tom_roush.pdfbox.util.Matrix(sw / w, 0, 0, sh / h, 0, 0));
      for (int j = 0; j < items.length(); j++) {
        JSONObject it = items.getJSONObject(j);
        float iw = (float) it.getDouble("w"), ih = (float) it.getDouble("h");
        s.saveGraphicsState();
        s.transform(shift(it.getDouble("x"), h - it.getDouble("y")));
        if (it.optDouble("r", 0) != 0) s.transform(turn(-it.getDouble("r")));
        switch (it.getString("t")) {
          case "mark": {
            boolean band = "hl".equals(it.getString("k"));
            if (band) { PDExtendedGraphicsState g = new PDExtendedGraphicsState(); g.setBlendMode(BlendMode.MULTIPLY); s.setGraphicsStateParameters(g); }
            int col = Color.parseColor(it.getString("color"));
            s.setNonStrokingColor(new PDColor(new float[] { Color.red(col) / 255f, Color.green(col) / 255f, Color.blue(col) / 255f }, PDDeviceRGB.INSTANCE));
            JSONArray rs = it.getJSONArray("rects");
            for (int i = 0; i < rs.length(); i++) { JSONArray r = rs.getJSONArray(i); s.addRect((float) r.getDouble(0) - iw / 2, ih / 2 - (float) r.getDouble(1) - (float) r.getDouble(3), (float) r.getDouble(2), (float) r.getDouble(3)); }
            s.fill();
            break;
          }
          case "img": {
            String src = new File(it.getString("src")).getName();
            PDImageXObject x = pictures.get(src);
            if (x == null) {
              File f = new File(d, src);
              if (src.endsWith(".jpg")) try (InputStream in = new FileInputStream(f)) { x = JPEGFactory.createFromStream(doc, in); }
              else { Bitmap b = BitmapFactory.decodeFile(f.getPath()); if (b == null) break; x = src.startsWith("cp") ? photo(doc, b) : LosslessFactory.createFromImage(doc, b); b.recycle(); }
              pictures.put(src, x);
            }
            float clear = (float) it.optDouble("o", 1);
            if (clear < 1) { PDExtendedGraphicsState g = new PDExtendedGraphicsState(); g.setNonStrokingAlphaConstant(clear); s.setGraphicsStateParameters(g); }
            s.drawImage(x, -iw / 2, -ih / 2, iw, ih);
            break;
          }
          default: {
            float[] at = places.get(n + "/" + j); // page number, height of that page, margin
            if (at == null || letters == null) break;
            PDFormXObject f = layers.importPageAsForm(letters, (int) at[0]);
            s.transform(shift(-at[2] - iw / 2, -(at[1] - at[2] - ih / 2)));
            s.drawForm(f);
          }
        }
        s.restoreGraphicsState();
      }
    }
  }
  /** One text box on a page of its own, line by line where the screen had it. */
  private static float[] letter(PdfDocument out, int n, JSONObject it) throws JSONException {
    float size = (float) it.getDouble("size"), w = (float) it.getDouble("w"), h = (float) it.getDouble("h"), rim = (float) Math.ceil(size * 0.5f) + 2;
    int pw = (int) Math.ceil(w + rim * 2), ph = (int) Math.ceil(h + rim * 2);
    PdfDocument.Page page = out.startPage(new PdfDocument.PageInfo.Builder(pw, ph, n + 1).create());
    Canvas c = page.getCanvas();
    c.translate(rim, rim);
    boolean bold = it.optBoolean("b"), italic = it.optBoolean("i");
    Typeface face = Typeface.create(it.optString("font", "sans-serif"), (bold ? Typeface.BOLD : 0) | (italic ? Typeface.ITALIC : 0));
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
    p.setTypeface(face); p.setTextSize(size); p.setColor(Color.parseColor(it.getString("color")));
    if (bold && !face.isBold()) p.setFakeBoldText(true);
    if (italic && !face.isItalic()) p.setTextSkewX(-0.25f);
    JSONArray lines = it.getJSONArray("lines");
    if (it.has("bg") && !it.isNull("bg")) {
      Paint f = new Paint(Paint.ANTI_ALIAS_FLAG);
      f.setColor(Color.parseColor(it.getString("bg")));
      for (int i = 0; i < lines.length(); i++) { JSONArray r = lines.getJSONObject(i).optJSONArray("bg"); if (r != null) { RectF b = new RectF((float) r.getDouble(0), (float) r.getDouble(1), (float) (r.getDouble(0) + r.getDouble(2)), (float) (r.getDouble(1) + r.getDouble(3))); c.drawRoundRect(b, size * 0.12f, size * 0.12f, f); } }
    }
    for (int i = 0; i < lines.length(); i++) {
      JSONObject l = lines.getJSONObject(i);
      String s = l.getString("s");
      float x = (float) l.getDouble("x"), y = (float) l.getDouble("y"), wide = (float) l.getDouble("w");
      p.setTextScaleX(1);
      float mine = p.measureText(s);
      if (mine > 0 && wide > 0 && Math.abs(wide / mine - 1) < 0.2f) p.setTextScaleX(wide / mine);
      c.drawText(s, x, y, p);
      if (it.optBoolean("u")) c.drawRect(x, y + size * 0.11f, x + wide, y + size * 0.175f, p);
    }
    out.finishPage(page);
    return new float[] { n, ph, rim };
  }

  /** Into the phone's Downloads. Saving the same document again replaces the file it made before. */
  private static void place(Main m, String id, File made, String name) throws IOException {
    if (Build.VERSION.SDK_INT < 29) {
      ask(m, made);
      return;
    }
    String was = prefs(m).getString("saved-" + id, "");
    if (was.startsWith(name + "\n")) try (OutputStream out = m.getContentResolver().openOutputStream(Uri.parse(was.substring(name.length() + 1)), "wt")) {
      if (out != null) { Files.copy(made.toPath(), out); tell("saved", was.substring(name.length() + 1), "Downloads"); return; }
    } catch (IOException | RuntimeException e) { /* it was moved or deleted, so a new one is made */ }
    ContentValues v = new ContentValues();
    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
    Uri u = m.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
    if (u == null) throw new IOException("downloads");
    try (OutputStream out = m.getContentResolver().openOutputStream(u)) { if (out == null) throw new IOException("downloads"); Files.copy(made.toPath(), out); } catch (IOException e) { m.getContentResolver().delete(u, null, null); throw e; }
    v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0);
    m.getContentResolver().update(u, v, null, null);
    prefs(m).edit().putString("saved-" + id, name + "\n" + u).apply();
    tell("saved", u.toString(), "Downloads");
  }
  static void share(Main m, File f) {
    Uri u = Uri.parse("content://" + m.getPackageName() + ".share/" + Uri.encode(f.getName()));
    Intent send = new Intent(Intent.ACTION_SEND).setType(typeOf(f.getName())).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    send.setClipData(ClipData.newRawUri(null, u));
    m.startActivity(Intent.createChooser(send, null));
  }
  static void view(Main m, String address) {
    try { m.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(address), address.contains("/images/") ? "image/*" : "application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (RuntimeException e) { tell("error", "No app on this phone opens this file. It is saved all the same.", ""); }
  }
  private Pdf() { }
}
