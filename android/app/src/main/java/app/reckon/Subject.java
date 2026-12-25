package app.reckon;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.google.android.gms.common.moduleinstall.InstallStatusListener;
import com.google.android.gms.common.moduleinstall.ModuleInstall;
import com.google.android.gms.common.moduleinstall.ModuleInstallClient;
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest;
import com.google.android.gms.common.moduleinstall.ModuleInstallStatusUpdate.InstallState;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.segmentation.Segmentation;
import com.google.mlkit.vision.segmentation.SegmentationMask;
import com.google.mlkit.vision.segmentation.Segmenter;
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions;
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation;
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenter;
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions;
import java.io.File;
import java.io.IOException;
import java.nio.FloatBuffer;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Finds the person or thing in a photo, on the phone itself. Two models of Google's ML Kit share the work: a large one that
 * knows people, animals and things, which Play services downloads once, and a small one inside this app that knows people.
 * The small one steps in whenever the large one is not there yet. The answer is a file: width and height as two bytes each, then one byte per pixel, 255 for "surely the subject".
 */
final class Subject {
  interface Done { void done(String problem); }
  static final String OFFLINE = "No person was found. For animals and things, the phone needs a one-time download: turn on the internet and try again in a minute.", NONE = "Nothing was found in this photo. Logo mode and the brushes still work.";

  static void find(Context c, File image, File mask, Runnable loading, Done done) {
    AtomicBoolean over = new AtomicBoolean();
    Handler main = new Handler(Looper.getMainLooper());
    Done once = (p) -> { if (over.compareAndSet(false, true)) done.done(p); };
    try {
      SubjectSegmenter s = SubjectSegmentation.getClient(new SubjectSegmenterOptions.Builder().enableForegroundConfidenceMask().build());
      ModuleInstallClient modules = ModuleInstall.getClient(c);
      InstallStatusListener[] ear = new InstallStatusListener[1];
      ear[0] = (u) -> {
        int now = u.getInstallState();
        if (now == InstallState.STATE_COMPLETED || now == InstallState.STATE_FAILED || now == InstallState.STATE_CANCELED) { modules.unregisterListener(ear[0]); if (now == InstallState.STATE_COMPLETED) look(s, image, mask, once); else once.done(OFFLINE); }
      };
      modules.installModules(ModuleInstallRequest.newBuilder().addApi(s).setListener(ear[0]).build())
        .addOnSuccessListener((r) -> { if (r.areModulesAlreadyInstalled()) look(s, image, mask, once); else person(image, mask, once, loading); })
        .addOnFailureListener((e) -> { Log.w("Reckon", "module", e); person(image, mask, once, () -> once.done(OFFLINE)); });
      // Some phones never answer. Then the small model has to do.
      main.postDelayed(() -> { if (!over.get()) person(image, mask, once, () -> { }); }, 6_000);
      main.postDelayed(() -> once.done(OFFLINE), 75_000);
    } catch (RuntimeException | LinkageError e) { Log.w("Reckon", "subject", e); person(image, mask, once, () -> once.done(NONE)); }
  }
  /** The model inside the app. `nobody` runs when it sees no person. */
  private static void person(File image, File mask, Done done, Runnable nobody) {
    new Thread(() -> {
      try {
        Bitmap b = read(image);
        Segmenter s = Segmentation.getClient(new SelfieSegmenterOptions.Builder().setDetectorMode(SelfieSegmenterOptions.SINGLE_IMAGE_MODE).build());
        s.process(InputImage.fromBitmap(b, 0)).addOnSuccessListener((SegmentationMask r) -> new Thread(() -> {
          try {
            int w = r.getWidth(), h = r.getHeight(), sure = 0;
            FloatBuffer f = r.getBuffer().order(java.nio.ByteOrder.nativeOrder()).asFloatBuffer();
            for (int i = 0; i < w * h; i++) if (f.get(i) > 0.85f) sure++;
            if (sure < w * h * 0.03) { nobody.run(); return; }
            write(f, w, h, mask);
            done.done("");
          } catch (IOException | RuntimeException e) { Log.w("Reckon", "person", e); nobody.run(); } finally { s.close(); }
        }).start()).addOnFailureListener((e) -> { Log.w("Reckon", "person", e); nobody.run(); });
      } catch (IOException | RuntimeException | OutOfMemoryError | LinkageError e) { Log.w("Reckon", "person", e); nobody.run(); }
    }).start();
  }
  private static void write(FloatBuffer f, int w, int h, File mask) throws IOException {
    byte[] out = new byte[4 + w * h];
    out[0] = (byte) (w >> 8); out[1] = (byte) w; out[2] = (byte) (h >> 8); out[3] = (byte) h;
    for (int i = 0; i < w * h; i++) out[4 + i] = (byte) Math.round(Math.max(0, Math.min(1, f.get(i))) * 255);
    Files.write(mask.toPath(), out);
  }
  private static Bitmap read(File image) throws IOException {
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inJustDecodeBounds = true; BitmapFactory.decodeFile(image.getPath(), o);
    o.inJustDecodeBounds = false; o.inSampleSize = Math.max(o.outWidth, o.outHeight) > 2400 ? 2 : 1;
    Bitmap b = BitmapFactory.decodeFile(image.getPath(), o);
    if (b == null) throw new IOException("picture");
    float k = Math.min(1, 1280f / Math.max(b.getWidth(), b.getHeight()));
    if (k < 1) b = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * k)), Math.max(1, Math.round(b.getHeight() * k)), true);
    return b;
  }
  private static void look(SubjectSegmenter s, File image, File mask, Done done) {
    new Thread(() -> {
      try {
        Bitmap b = read(image);
        int w = b.getWidth(), h = b.getHeight();
        s.process(InputImage.fromBitmap(b, 0)).addOnSuccessListener((r) -> new Thread(() -> {
          try {
            FloatBuffer f = r.getForegroundConfidenceMask();
            if (f == null || f.capacity() < w * h) throw new IOException("mask");
            write(f, w, h, mask);
            done.done("");
          } catch (IOException | RuntimeException e) { Log.w("Reckon", "mask", e); person(image, mask, done, () -> done.done(NONE)); }
          s.close();
        }).start()).addOnFailureListener((e) -> { Log.w("Reckon", "segment", e); person(image, mask, done, () -> done.done(OFFLINE)); });
      } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.w("Reckon", "segment", e); person(image, mask, done, () -> done.done(NONE)); }
    }).start();
  }
  private Subject() { }
}
