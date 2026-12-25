package app.reckon;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import com.tom_roush.pdfbox.contentstream.PDFStreamEngine;
import com.tom_roush.pdfbox.contentstream.operator.Operator;
import com.tom_roush.pdfbox.contentstream.operator.state.Concatenate;
import com.tom_roush.pdfbox.contentstream.operator.state.Restore;
import com.tom_roush.pdfbox.contentstream.operator.state.Save;
import com.tom_roush.pdfbox.contentstream.operator.state.SetGraphicsStateParameters;
import com.tom_roush.pdfbox.contentstream.operator.state.SetMatrix;
import com.tom_roush.pdfbox.cos.COSArray;
import com.tom_roush.pdfbox.cos.COSBase;
import com.tom_roush.pdfbox.cos.COSDictionary;
import com.tom_roush.pdfbox.cos.COSName;
import com.tom_roush.pdfbox.cos.COSObject;
import com.tom_roush.pdfbox.cos.COSStream;
import com.tom_roush.pdfbox.cos.COSString;
import com.tom_roush.pdfbox.io.IOUtils;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream;
import com.tom_roush.pdfbox.pdmodel.PDResources;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.common.PDStream;
import com.tom_roush.pdfbox.pdmodel.graphics.PDXObject;
import com.tom_roush.pdfbox.pdmodel.graphics.form.PDFormXObject;
import com.tom_roush.pdfbox.pdmodel.graphics.form.PDTransparencyGroup;
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory;
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject;
import com.tom_roush.pdfbox.util.Matrix;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.IntConsumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.Deflater;
import java.util.zip.DeflaterOutputStream;

/**
 * Makes a whole PDF smaller. Text stays text. What goes: pixels nobody can see at the size a picture is printed, second
 * copies of the same picture or font, loosely packed data, hidden extras, and the wordy way in which older PDFs list
 * their parts. In the strongest settings, a page whose drawing is heavier than a photo of it becomes that photo.
 */
final class Squeeze {
  /** dpi for pictures, their JPEG quality, and whether heavy pages may become pictures (0 no, 1 when it clearly pays, 2 whenever it is smaller). */
  private static final int[][] STEPS = { { 150, 76, 0 }, { 115, 58, 0 }, { 90, 42, 1 }, { 96, 18, 2 }, { 84, 10, 2 }, { 66, 8, 2 } };
  private static final COSName PIECE = COSName.getPDFName("PieceInfo"), THUMB = COSName.getPDFName("Thumb"), META = COSName.getPDFName("Metadata"), INTENTS = COSName.getPDFName("OutputIntents"), TREE = COSName.getPDFName("StructTreeRoot"), MARKS = COSName.getPDFName("MarkInfo"), MATTE = COSName.getPDFName("Matte");

  private static final List<COSName> KNOWN = java.util.Arrays.asList(COSName.FLATE_DECODE, COSName.LZW_DECODE, COSName.ASCII85_DECODE, COSName.ASCII_HEX_DECODE, COSName.RUN_LENGTH_DECODE);

  /** `level` 0 to 2, or the first of all steps that comes in under `limit` bytes. Returns whether the limit was met. */
  static boolean run(File in, File out, int level, long limit, IntConsumer done) throws IOException {
    if (limit <= 0) { step(in, out, STEPS[level], done, 0, 100); return true; }
    long had = Long.MAX_VALUE;
    File best = new File(out.getPath() + ".best");
    try {
      for (int i = 0; i < STEPS.length; i++) {
        step(in, out, STEPS[i], done, i * 100 / STEPS.length, (i + 1) * 100 / STEPS.length);
        if (out.length() < had) { had = out.length(); if (!out.renameTo(best)) throw new IOException("rename"); }
        if (had <= limit) break;
      }
      if (!best.renameTo(out)) throw new IOException("rename");
      return had <= limit;
    } finally { best.delete(); }
  }

  private static void step(File in, File out, int[] how, IntConsumer done, int from, int to) throws IOException {
    File plain = new File(out.getPath() + ".plain");
    int count;
    try {
      try (PDDocument doc = PDDocument.load(in, MemoryUsageSetting.setupTempFileOnly())) {
        if (doc.isEncrypted()) doc.setAllSecurityToBeRemoved(true);
        count = doc.getNumberOfPages();
        COSDictionary root = doc.getDocumentCatalog().getCOSObject();
        root.removeItem(META); root.removeItem(PIECE); root.removeItem(INTENTS);
        if (how[1] < 76) { root.removeItem(TREE); root.removeItem(MARKS); }
        // Where each picture is shown the largest decides how many pixels it needs.
        Map<COSStream, float[]> shown = new IdentityHashMap<>();
        int n = 0;
        for (PDPage p : doc.getPages()) { try { new Where(shown).processPage(p); } catch (IOException | RuntimeException e) { Log.i("Reckon", "page " + n + " not read: " + e); } n++; }
        List<COSStream> all = new ArrayList<>(shown.keySet());
        for (int i = 0; i < all.size(); i++) { try { image(doc, all.get(i), shown.get(all.get(i)), how[0], how[1]); } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.i("Reckon", "picture left alone: " + e); } done.accept(from + (to - from) * 6 * (i + 1) / (all.size() * 10)); }
        if (how[2] > 0) pages(doc, in, how);
        done.accept(from + (to - from) * 7 / 10);
        for (COSObject o : doc.getDocument().getObjects()) if (o.getObject() instanceof COSDictionary) { COSDictionary d = (COSDictionary) o.getObject(); d.removeItem(PIECE); d.removeItem(THUMB); d.removeItem(META); if (d instanceof COSStream) try { tighten((COSStream) d); } catch (IOException | RuntimeException | OutOfMemoryError e) { /* stays as it was */ } }
        share(doc); share(doc);
        done.accept(from + (to - from) * 9 / 10);
        doc.getDocument().setIsXRefStream(false);
        doc.save(plain);
      }
      try { pack(plain, out); if (pagesOf(out) != count) throw new IOException("pages"); }
      catch (IOException | RuntimeException e) { Log.w("Reckon", "pack", e); out.delete(); }
      if (!out.exists() || out.length() > plain.length()) { out.delete(); if (!plain.renameTo(out)) throw new IOException("rename"); }
      done.accept(to);
    } finally { plain.delete(); }
  }
  private static int pagesOf(File f) throws IOException { try (PdfRenderer r = new PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY))) { int n = r.getPageCount(); r.openPage(n - 1).close(); return n; } }

  /** Walks through a page and notes how large every picture on it is, in points. */
  private static final class Where extends PDFStreamEngine {
    private final Map<COSStream, float[]> shown;
    private int deep;
    Where(Map<COSStream, float[]> shown) { this.shown = shown; addOperator(new Concatenate()); addOperator(new Save()); addOperator(new Restore()); addOperator(new SetGraphicsStateParameters()); addOperator(new SetMatrix()); }
    @Override protected void processOperator(Operator op, List<COSBase> args) throws IOException {
      if (!"Do".equals(op.getName())) { super.processOperator(op, args); return; }
      if (args.isEmpty() || !(args.get(0) instanceof COSName)) return;
      PDXObject x = getResources().getXObject((COSName) args.get(0));
      if (x instanceof PDImageXObject) {
        Matrix m = getGraphicsState().getCurrentTransformationMatrix();
        float w = (float) Math.hypot(m.getValue(0, 0), m.getValue(0, 1)), h = (float) Math.hypot(m.getValue(1, 0), m.getValue(1, 1));
        float[] had = shown.get(x.getCOSObject());
        if (had == null) shown.put(x.getCOSObject(), new float[] { w, h }); else { had[0] = Math.max(had[0], w); had[1] = Math.max(had[1], h); }
      } else if (x instanceof PDFormXObject && deep < 12) { deep++; try { if (x instanceof PDTransparencyGroup) showTransparencyGroup((PDTransparencyGroup) x); else showForm((PDFormXObject) x); } finally { deep--; } }
    }
    @Override protected void operatorException(Operator op, List<COSBase> args, IOException e) { /* one odd instruction does not matter here */ }
  }

  private static void image(PDDocument doc, COSStream s, float[] size, int dpi, int quality) throws IOException {
    int w = s.getInt(COSName.WIDTH), h = s.getInt(COSName.HEIGHT);
    long old = s.getLength();
    // Black and white scans and stencils are packed better already than any photo could be.
    if (w < 1 || h < 1 || old < 5000 || s.getBoolean(COSName.IMAGE_MASK, false) || s.getInt(COSName.BITS_PER_COMPONENT, 8) == 1 || s.getDictionaryObject(COSName.MASK) instanceof COSArray) return;
    COSBase soft = s.getDictionaryObject(COSName.SMASK);
    if (soft instanceof COSStream && ((COSStream) soft).containsKey(MATTE)) return;
    float k = Math.min(1, Math.max(size[0] * dpi / 72 / w, size[1] * dpi / 72 / h));
    if (k > 0.86f) k = 1;
    int half = 1;
    while (w / (half * 2) >= w * k && h / (half * 2) >= h * k && half < 16) half *= 2;
    Bitmap b = decode(s, w, h, half);
    if (b == null) return;
    b = smaller(b, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    byte[] jpg = jpeg(b, quality);
    int bw = b.getWidth(), bh = b.getHeight();
    b.recycle();
    if (jpg.length < old * 0.92) {
      try (OutputStream o = s.createRawOutputStream()) { o.write(jpg); }
      s.setItem(COSName.FILTER, COSName.DCT_DECODE); s.removeItem(COSName.DECODE_PARMS); s.removeItem(COSName.DECODE);
      s.setInt(COSName.WIDTH, bw); s.setInt(COSName.HEIGHT, bh); s.setInt(COSName.BITS_PER_COMPONENT, 8); s.setItem(COSName.COLORSPACE, COSName.DEVICERGB);
    }
    if (soft instanceof COSStream && k < 0.8f) shadow((COSStream) soft, k);
  }
  /**
   * The picture, `half` times smaller. Null for kinds that would come out in wrong colours: PDFBox on Android takes palettes and
   * ink colours for plain RGB, so palettes are read here, and pictures in printing inks or JPEG 2000 are left as they are.
   */
  private static Bitmap decode(COSStream s, int w, int h, int half) throws IOException {
    if (s.containsKey(COSName.DECODE)) return null;
    COSBase cs = s.getDictionaryObject(COSName.COLORSPACE);
    int parts = parts(cs), bits = s.getInt(COSName.BITS_PER_COMPONENT, 8);
    int[] colors = null;
    if (cs instanceof COSArray && COSName.INDEXED.equals(((COSArray) cs).getObject(0))) { colors = palette((COSArray) cs); if (colors == null) return null; parts = 1; }
    if (parts != 1 && parts != 3) return null;
    List<COSName> filters = new PDStream(s).getFilters();
    if (filters == null) filters = Collections.emptyList();
    if (filters.contains(COSName.DCT_DECODE)) {
      if (colors != null || filters.indexOf(COSName.DCT_DECODE) != filters.size() - 1) return null;
      BitmapFactory.Options o = new BitmapFactory.Options();
      o.inSampleSize = half;
      try (InputStream in = new PDStream(s).createInputStream(Collections.singletonList(COSName.DCT_DECODE.getName()))) { byte[] raw = IOUtils.toByteArray(in); return BitmapFactory.decodeByteArray(raw, 0, raw.length, o); }
    }
    for (COSName f : filters) if (!KNOWN.contains(f)) return null;
    if (bits != 8 && (colors == null || (bits != 1 && bits != 2 && bits != 4))) return null;
    // Read row by row and averaged on the way, so a huge scan never has to fit into memory.
    int bw = Math.max(1, w / half), bh = Math.max(1, h / half), wide = (w * parts * bits + 7) / 8, mask = (1 << bits) - 1;
    byte[] row = new byte[wide];
    int[] line = new int[bw], sum = new int[bw * 3];
    Bitmap b = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888);
    try (InputStream in = s.createInputStream()) {
      for (int y = 0; y < bh; y++) {
        java.util.Arrays.fill(sum, 0);
        for (int r = 0; r < half; r++) {
          for (int got = 0, n; got < wide; got += n) if ((n = in.read(row, got, wide - got)) <= 0) { if (y < bh - 1) { b.recycle(); return null; } break; }
          for (int x = 0; x < bw * half; x++) {
            int i = x / half * 3;
            if (colors != null) { int c = bits == 8 ? row[x] & 255 : (row[x * bits >> 3] >> (8 - bits - (x * bits & 7))) & mask, v = colors[Math.min(c, colors.length - 1)]; sum[i] += v >> 16 & 255; sum[i + 1] += v >> 8 & 255; sum[i + 2] += v & 255; }
            else if (parts == 1) { int v = row[x] & 255; sum[i] += v; sum[i + 1] += v; sum[i + 2] += v; }
            else { sum[i] += row[x * 3] & 255; sum[i + 1] += row[x * 3 + 1] & 255; sum[i + 2] += row[x * 3 + 2] & 255; }
          }
        }
        int all = half * half;
        for (int x = 0; x < bw; x++) line[x] = 0xff000000 | sum[x * 3] / all << 16 | sum[x * 3 + 1] / all << 8 | sum[x * 3 + 2] / all;
        b.setPixels(line, 0, bw, 0, y, bw, 1);
      }
    }
    return b;
  }
  /** 1 for grey, 3 for RGB, 0 for everything else. */
  private static int parts(COSBase cs) {
    if (cs instanceof COSArray && ((COSArray) cs).size() > 0) {
      COSBase kind = ((COSArray) cs).getObject(0);
      if (COSName.ICCBASED.equals(kind) && ((COSArray) cs).size() > 1 && ((COSArray) cs).getObject(1) instanceof COSStream) { int n = ((COSStream) ((COSArray) cs).getObject(1)).getInt(COSName.N); return n == 1 || n == 3 ? n : 0; }
      cs = kind;
    }
    return COSName.DEVICERGB.equals(cs) || COSName.CALRGB.equals(cs) ? 3 : COSName.DEVICEGRAY.equals(cs) || COSName.CALGRAY.equals(cs) ? 1 : 0;
  }
  private static int[] palette(COSArray cs) throws IOException {
    if (cs.size() < 4) return null;
    int parts = parts(cs.getObject(1)), n = cs.getInt(2) + 1;
    COSBase table = cs.getObject(3);
    byte[] all;
    if (table instanceof COSStream) { try (InputStream in = ((COSStream) table).createInputStream()) { all = IOUtils.toByteArray(in); } } else if (table instanceof COSString) all = ((COSString) table).getBytes(); else return null;
    if (parts == 0 || n < 1 || n > 256 || all.length < parts) return null;
    int[] out = new int[Math.min(n, all.length / parts)];
    for (int i = 0; i < out.length; i++) out[i] = parts == 1 ? (all[i] & 255) * 0x010101 : (all[i * 3] & 255) << 16 | (all[i * 3 + 1] & 255) << 8 | all[i * 3 + 2] & 255;
    return out;
  }
  /** The see-through part of a picture shrinks with it. */
  private static void shadow(COSStream s, float k) throws IOException {
    int w = s.getInt(COSName.WIDTH), h = s.getInt(COSName.HEIGHT);
    long old = s.getLength();
    if (old < 3000 || s.getInt(COSName.BITS_PER_COMPONENT, 8) != 8 || s.containsKey(COSName.DECODE)) return;
    Bitmap b = decode(s, w, h, 1);
    if (b == null) return;
    b = smaller(b, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    int bw = b.getWidth(), bh = b.getHeight();
    int[] px = new int[bw * bh];
    b.getPixels(px, 0, bw, 0, 0, bw, bh); b.recycle();
    byte[] grey = new byte[px.length];
    for (int i = 0; i < px.length; i++) grey[i] = (byte) (px[i] >> 8);
    byte[] small = deflate(grey, grey.length);
    if (small.length >= old) return;
    try (OutputStream o = s.createRawOutputStream()) { o.write(small); }
    s.setItem(COSName.FILTER, COSName.FLATE_DECODE); s.removeItem(COSName.DECODE_PARMS); s.setInt(COSName.WIDTH, bw); s.setInt(COSName.HEIGHT, bh); s.setItem(COSName.COLORSPACE, COSName.DEVICEGRAY);
  }
  /** Halved again and again, so fine lines in a scan are averaged and not skipped. */
  private static Bitmap smaller(Bitmap b, int w, int h) {
    while (b.getWidth() > w || b.getHeight() > h) {
      int nw = Math.max(w, b.getWidth() / 2), nh = Math.max(h, b.getHeight() / 2);
      Bitmap n = Bitmap.createScaledBitmap(b, nw, nh, true);
      if (n == b) break;
      b.recycle(); b = n;
    }
    return b;
  }
  private static byte[] jpeg(Bitmap b, int quality) { ByteArrayOutputStream o = new ByteArrayOutputStream(b.getWidth() * b.getHeight() / 8 + 1024); b.compress(Bitmap.CompressFormat.JPEG, quality, o); return o.toByteArray(); }
  private static byte[] deflate(byte[] all, int length) throws IOException {
    ByteArrayOutputStream o = new ByteArrayOutputStream(length / 2 + 64);
    Deflater d = new Deflater(9);
    try (DeflaterOutputStream z = new DeflaterOutputStream(o, d, 16384)) { z.write(all, 0, length); }
    d.end();
    return o.toByteArray();
  }

  /** Handwriting apps and maps draw some pages with so many lines that a picture of the page is lighter. */
  private static void pages(PDDocument doc, File in, int[] how) throws IOException {
    List<PDPage> all = new ArrayList<>();
    Map<COSStream, Integer> uses = new IdentityHashMap<>();
    List<Set<COSStream>> own = new ArrayList<>();
    for (PDPage p : doc.getPages()) {
      Set<COSStream> mine = Collections.newSetFromMap(new IdentityHashMap<>());
      reach(p.getCOSObject().getDictionaryObject(COSName.CONTENTS), mine); if (p.getResources() != null) reach(p.getResources().getCOSObject(), mine);
      for (COSStream s : mine) uses.merge(s, 1, Integer::sum);
      all.add(p); own.add(mine);
    }
    try (PdfRenderer r = new PdfRenderer(ParcelFileDescriptor.open(in, ParcelFileDescriptor.MODE_READ_ONLY))) {
      if (r.getPageCount() != all.size()) return;
      for (int i = 0; i < all.size(); i++) {
        long weight = 0;
        for (COSStream s : own.get(i)) if (uses.get(s) == 1) weight += s.getLength();
        if (weight < (how[2] == 1 ? 90_000 : 25_000)) continue;
        try (PdfRenderer.Page p = r.openPage(i)) {
          float s = Math.min(Math.max(how[0], 84) * 1.1f / 72, 2600f / Math.max(p.getWidth(), p.getHeight()));
          Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(p.getWidth() * s)), Math.max(1, Math.round(p.getHeight() * s)), Bitmap.Config.ARGB_8888);
          b.eraseColor(Color.WHITE);
          p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
          byte[] jpg = jpeg(b, how[1]);
          b.recycle();
          if (jpg.length > weight * (how[2] == 1 ? 0.6 : 0.9)) continue;
          PDPage page = all.get(i);
          PDRectangle box = new PDRectangle(p.getWidth(), p.getHeight());
          boolean moved = page.getRotation() % 360 != 0 || page.getCropBox().getLowerLeftX() != 0 || page.getCropBox().getLowerLeftY() != 0;
          for (COSName n : new COSName[] { COSName.CROP_BOX, COSName.getPDFName("BleedBox"), COSName.getPDFName("TrimBox"), COSName.getPDFName("ArtBox"), COSName.getPDFName("Group"), COSName.CONTENTS }) page.getCOSObject().removeItem(n);
          if (moved) page.getCOSObject().removeItem(COSName.ANNOTS);
          page.setRotation(0); page.setMediaBox(box); page.setCropBox(box); page.setResources(new PDResources());
          try (PDPageContentStream c = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.OVERWRITE, true)) { c.drawImage(JPEGFactory.createFromByteArray(doc, jpg), 0, 0, box.getWidth(), box.getHeight()); }
        } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.i("Reckon", "page stays drawn: " + e); }
      }
    }
  }
  private static void reach(COSBase from, Set<COSStream> into) {
    Deque<COSBase> open = new ArrayDeque<>();
    Set<COSBase> seen = Collections.newSetFromMap(new IdentityHashMap<>());
    if (from != null) open.add(from);
    while (!open.isEmpty()) {
      COSBase b = open.pop();
      if (b instanceof COSObject) b = ((COSObject) b).getObject();
      if (b == null || !seen.add(b)) continue;
      if (b instanceof COSArray) { for (COSBase x : (COSArray) b) if (x != null) open.push(x); }
      else if (b instanceof COSDictionary) {
        COSDictionary d = (COSDictionary) b;
        if (COSName.PAGE.equals(d.getDictionaryObject(COSName.TYPE)) || COSName.PAGES.equals(d.getDictionaryObject(COSName.TYPE))) continue;
        if (b instanceof COSStream) into.add((COSStream) b);
        for (Map.Entry<COSName, COSBase> e : d.entrySet()) if (e.getValue() != null && !COSName.PARENT.equals(e.getKey())) open.push(e.getValue());
      }
    }
  }

  /** Packs text and drawing data, fonts and the like as tightly as it goes. */
  private static void tighten(COSStream s) throws IOException {
    long old = s.getLength();
    if (old < 200 || old > 30_000_000) return;
    COSBase f = s.getFilters();
    if (COSName.IMAGE.equals(s.getDictionaryObject(COSName.SUBTYPE)) && f != null) return;
    if (f instanceof COSArray) { if (((COSArray) f).size() == 0) f = null; else if (((COSArray) f).size() == 1) f = ((COSArray) f).getObject(0); }
    if (f instanceof COSArray) { for (COSBase x : (COSArray) f) if (!KNOWN.contains(x instanceof COSObject ? ((COSObject) x).getObject() : x)) return; } else if (f != null && !KNOWN.contains(f)) return;
    byte[] all;
    try (InputStream in = s.createInputStream()) { all = IOUtils.toByteArray(in); }
    if (all.length == 0) return;
    byte[] small = deflate(all, all.length);
    if (small.length >= old * 0.985) return;
    try (OutputStream o = s.createRawOutputStream()) { o.write(small); }
    s.setItem(COSName.FILTER, COSName.FLATE_DECODE); s.removeItem(COSName.DECODE_PARMS);
  }
  /** Many files carry the same logo, background or font once for every page. One copy is enough. */
  private static void share(PDDocument doc) {
    Map<String, COSStream> first = new HashMap<>();
    for (COSObject o : doc.getDocument().getObjects()) if (o.getObject() instanceof COSStream) try {
      COSStream s = (COSStream) o.getObject();
      if (s.getLength() < 40) continue;
      MessageDigest md = MessageDigest.getInstance("SHA-256");
      try (InputStream in = s.createRawInputStream()) { byte[] part = new byte[16384]; for (int n; (n = in.read(part)) > 0; ) md.update(part, 0, n); }
      StringBuilder key = new StringBuilder(new String(md.digest(), StandardCharsets.ISO_8859_1));
      describe(s, key, 0);
      COSStream had = first.putIfAbsent(key.toString(), s);
      if (had != null && had != s) o.setObject(had);
    } catch (IOException | NoSuchAlgorithmException | RuntimeException e) { /* keeps its own copy */ }
  }
  private static void describe(COSBase b, StringBuilder to, int deep) {
    if (b instanceof COSObject) b = ((COSObject) b).getObject();
    if (b instanceof COSStream && deep > 0) to.append('#').append(System.identityHashCode(b));
    else if (b instanceof COSDictionary) { if (deep > 3) { to.append('#').append(System.identityHashCode(b)); return; } TreeMap<String, COSBase> all = new TreeMap<>(); for (Map.Entry<COSName, COSBase> e : ((COSDictionary) b).entrySet()) if (!COSName.LENGTH.equals(e.getKey())) all.put(e.getKey().getName(), e.getValue()); for (Map.Entry<String, COSBase> e : all.entrySet()) { to.append('/').append(e.getKey()).append(' '); describe(e.getValue(), to, deep + 1); } }
    else if (b instanceof COSArray) { if (deep > 3) { to.append('#').append(System.identityHashCode(b)); return; } to.append('['); for (COSBase x : (COSArray) b) describe(x, to, deep + 1); to.append(']'); }
    else to.append(b).append(' ');
  }

  /** Older PDFs list every small part in plain text. Since PDF 1.5 they may be bundled and compressed, which PDFBox does not do. */
  static void pack(File from, File to) throws IOException {
    try (RandomAccessFile in = new RandomAccessFile(from, "r"); Count out = new Count(new BufferedOutputStream(new FileOutputStream(to), 65536))) {
      long size = in.length();
      byte[] tail = read(in, Math.max(0, size - 64), (int) Math.min(64, size));
      Matcher m = Pattern.compile("startxref\\s+(\\d+)").matcher(latin(tail));
      if (!m.find()) throw new IOException("startxref");
      long table = Long.parseLong(m.group(1));
      String end = latin(read(in, table, (int) (size - table)));
      TreeMap<Long, Integer> at = new TreeMap<>();
      int top = 0, trailer = end.indexOf("trailer");
      if (!end.startsWith("xref") || trailer < 0) throw new IOException("xref");
      String[] row = end.substring(4, trailer).trim().split("[\\r\\n]+");
      for (int i = 0; i < row.length; ) {
        String[] head = row[i++].trim().split("\\s+");
        int first = Integer.parseInt(head[0]), n = Integer.parseInt(head[1]);
        for (int j = 0; j < n; j++) { String[] c = row[i++].trim().split("\\s+"); if (c[2].equals("n")) { if (!c[1].equals("00000")) throw new IOException("generation"); at.put(Long.parseLong(c[0]), first + j); top = Math.max(top, first + j); } }
      }
      Map<Integer, long[]> where = new HashMap<>(); // object -> { 1, place } or { 2, bundle, position }
      out.write("%PDF-1.5\n%\u00e2\u00e3\u00cf\u00d3\n".getBytes(StandardCharsets.ISO_8859_1));
      List<Long> starts = new ArrayList<>(at.keySet());
      ByteArrayOutputStream body = new ByteArrayOutputStream();
      StringBuilder index = new StringBuilder();
      int held = 0, next = top + 1;
      for (int i = 0; i < starts.size(); i++) {
        long a = starts.get(i), z = i + 1 < starts.size() ? starts.get(i + 1) : table;
        int id = at.get(a);
        byte[] raw = z - a < 60_000 ? read(in, a, (int) (z - a)) : null;
        String text = raw == null ? null : latin(raw);
        int open = text == null ? -1 : text.indexOf("obj"), shut = text == null ? -1 : text.lastIndexOf("endobj");
        if (text == null || text.contains("stream") || open < 0 || shut < open) {
          where.put(id, new long[] { 1, out.count, 0 });
          if (raw != null) out.write(raw); else { in.seek(a); byte[] part = new byte[65536]; for (long left = z - a; left > 0; ) { int n = in.read(part, 0, (int) Math.min(part.length, left)); if (n < 0) throw new IOException("short"); out.write(part, 0, n); left -= n; } }
          continue;
        }
        where.put(id, new long[] { 2, next, held });
        index.append(id).append(' ').append(body.size()).append(' ');
        body.write(raw, open + 3, shut - open - 3); body.write('\n');
        if (++held == 200) { bundle(out, next, index, body, held, where); next++; held = 0; }
      }
      if (held > 0) { bundle(out, next, index, body, held, where); next++; }
      long place = out.count;
      where.put(next, new long[] { 1, place, 0 });
      // The list of places, each line written as the difference to the one above, which packs to almost nothing.
      ByteArrayOutputStream list = new ByteArrayOutputStream();
      byte[] above = new byte[7];
      for (int i = 0; i <= next; i++) {
        long[] w = where.getOrDefault(i, new long[] { 0, 0, i == 0 ? 65535 : 0 });
        byte[] line = { (byte) w[0], (byte) (w[1] >> 24), (byte) (w[1] >> 16), (byte) (w[1] >> 8), (byte) w[1], (byte) (w[2] >> 8), (byte) w[2] };
        list.write(2);
        for (int j = 0; j < 7; j++) list.write(line[j] - above[j]);
        above = line;
      }
      byte[] z = deflate(list.toByteArray(), list.size());
      StringBuilder d = new StringBuilder().append(next).append(" 0 obj\n<</Type/XRef/Size ").append(next + 1).append("/W[1 4 2]/Filter/FlateDecode/DecodeParms<</Predictor 12/Columns 7>>/Length ").append(z.length);
      String t = end.substring(trailer);
      for (String key : new String[] { "/Root\\s+\\d+ \\d+ R", "/Info\\s+\\d+ \\d+ R", "/ID\\s*\\[\\s*<[0-9A-Fa-f]*>\\s*<[0-9A-Fa-f]*>\\s*\\]" }) { Matcher k = Pattern.compile(key).matcher(t); if (k.find()) d.append(k.group()); else if (key.startsWith("/Root")) throw new IOException("root"); }
      out.write(d.append(">>stream\n").toString().getBytes(StandardCharsets.ISO_8859_1)); out.write(z);
      out.write(("\nendstream\nendobj\nstartxref\n" + place + "\n%%EOF\n").getBytes(StandardCharsets.ISO_8859_1));
    }
  }
  private static void bundle(Count out, int id, StringBuilder index, ByteArrayOutputStream body, int held, Map<Integer, long[]> where) throws IOException {
    byte[] head = index.toString().getBytes(StandardCharsets.ISO_8859_1), rest = body.toByteArray(), all = new byte[head.length + rest.length];
    System.arraycopy(head, 0, all, 0, head.length); System.arraycopy(rest, 0, all, head.length, rest.length);
    byte[] z = deflate(all, all.length);
    where.put(id, new long[] { 1, out.count, 0 });
    out.write((id + " 0 obj\n<</Type/ObjStm/N " + held + "/First " + head.length + "/Filter/FlateDecode/Length " + z.length + ">>stream\n").getBytes(StandardCharsets.ISO_8859_1)); out.write(z); out.write("\nendstream\nendobj\n".getBytes(StandardCharsets.ISO_8859_1));
    index.setLength(0); body.reset();
  }
  private static byte[] read(RandomAccessFile in, long at, int n) throws IOException { byte[] b = new byte[n]; in.seek(at); in.readFully(b); return b; }
  private static String latin(byte[] b) { return new String(b, StandardCharsets.ISO_8859_1); }
  private static final class Count extends OutputStream {
    private final OutputStream to; long count;
    Count(OutputStream to) { this.to = to; }
    @Override public void write(int b) throws IOException { to.write(b); count++; }
    @Override public void write(byte[] b, int at, int n) throws IOException { to.write(b, at, n); count += n; }
    @Override public void close() throws IOException { to.close(); }
  }
  private Squeeze() { }
}
