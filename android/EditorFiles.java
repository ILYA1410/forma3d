package com.foxrend.forma3d;

import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class EditorFiles {
    private static final long MAX_BYTES = 256L * 1024L * 1024L;
    private static final int MAX_PART = 128 * 1024;
    private final MainActivity owner;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private Export pending;
    private boolean disposed;

    private static final class Export {
        final int id;
        final long expected;
        final File file;
        OutputStream output;
        long written;

        Export(int id, long expected, File file) throws IOException {
            this.id = id;
            this.expected = expected;
            this.file = file;
            output = new FileOutputStream(file);
        }

        void closeOutput() throws IOException {
            if (output == null) return;
            OutputStream stream = output;
            output = null;
            stream.close();
        }

        void remove() {
            try { closeOutput(); }
            catch (IOException ignored) {}
            if (!file.delete() && file.exists()) Log.w("FormaEditor", "Could not delete temporary export");
        }
    }

    EditorFiles(MainActivity owner) {
        this.owner = owner;
    }

    synchronized boolean begin(int id, long size) {
        if (disposed || pending != null || size < 1 || size > MAX_BYTES) return false;
        try {
            pending = new Export(id, size, File.createTempFile("forma-export-", ".tmp", owner.getCacheDir()));
            return true;
        } catch (IOException unavailable) {
            return false;
        }
    }

    synchronized boolean append(int id, String part) {
        if (pending == null || pending.id != id || pending.output == null
                || part == null || part.length() > MAX_PART) return false;
        try {
            byte[] bytes = Base64.decode(part, Base64.NO_WRAP);
            if (pending.written + bytes.length > pending.expected) return false;
            pending.output.write(bytes);
            pending.written += bytes.length;
            return true;
        } catch (IllegalArgumentException | IOException error) {
            return false;
        }
    }

    synchronized void choose(int id, String name, String mime) {
        if (disposed || pending == null || pending.id != id || pending.written != pending.expected
                || name == null || name.length() > 160 || name.contains("/") || name.contains("\\")
                || mime == null || !mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) {
            cancel(id);
            owner.exportFinished(id, "error");
            return;
        }
        try {
            pending.closeOutput();
            owner.chooseDestination(name, mime);
        } catch (IOException | ActivityNotFoundException error) {
            cancel(id);
            owner.exportFinished(id, "error");
        }
    }

    synchronized void writeChosenFile(Uri uri) {
        if (disposed || pending == null) return;
        Export export = pending;
        pending = null;
        if (uri == null || !"content".equals(uri.getScheme())) {
            export.remove();
            owner.exportFinished(export.id, "cancelled");
            return;
        }
        writer.execute(() -> {
            String result = "error";
            try (FileInputStream input = new FileInputStream(export.file);
                    OutputStream output = owner.getContentResolver().openOutputStream(uri, "wt")) {
                if (output == null) throw new IOException("No writable document");
                byte[] buffer = new byte[64 * 1024];
                for (int length; (length = input.read(buffer)) != -1;) output.write(buffer, 0, length);
                output.flush();
                result = "saved";
            } catch (IOException | SecurityException error) {
                result = "error";
                Log.w("FormaEditor", "File output failed", error);
            } finally {
                export.remove();
                owner.exportFinished(export.id, result);
            }
        });
    }

    synchronized void cancel(int id) {
        if (pending == null || pending.id != id) return;
        pending.remove();
        pending = null;
    }

    synchronized void close() {
        disposed = true;
        if (pending != null) cancel(pending.id);
        writer.shutdown();
    }
}
