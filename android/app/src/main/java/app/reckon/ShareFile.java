package app.reckon;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Lets the app picked in the share sheet read the one file handed to it, and nothing else. */
public class ShareFile extends ContentProvider {
  private File file(Uri u) { return new File(new File(getContext().getCacheDir(), "share"), new File(String.valueOf(u.getLastPathSegment())).getName()); }
  @Override public boolean onCreate() { return true; }
  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException { return ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.MODE_READ_ONLY); }
  @Override public String getType(Uri u) { String n = String.valueOf(u.getLastPathSegment()); return n.endsWith(".pdf") ? "application/pdf" : n.endsWith(".png") ? "image/png" : n.endsWith(".jpg") ? "image/jpeg" : n.endsWith(".webp") ? "image/webp" : n.endsWith(".gif") ? "image/gif" : "application/json"; }
  @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
    MatrixCursor c = new MatrixCursor(new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE });
    c.addRow(new Object[] { file(u).getName(), file(u).length() });
    return c;
  }
  @Override public Uri insert(Uri u, ContentValues v) { return null; }
  @Override public int delete(Uri u, String s, String[] a) { return 0; }
  @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
