package com.nasrinai.vayad;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.UUID;

/** PDFs on loan to another app. Each has a folder of its own, so an older permission never opens a newer invoice. */
final class SharedFiles {
    /** Long enough for an email app to attach the file, short enough that invoices don't collect on the phone. */
    static final long KEPT_MILLIS = 60 * 60 * 1000;

    private SharedFiles() {}

    static File write(File cache, String name, byte[] data, long now) throws IOException {
        clean(cache, now);
        File folder = new File(folder(cache), UUID.randomUUID().toString());
        if (!folder.mkdirs()) throw new IOException("No folder for the file");
        File file = new File(folder, name);
        if (!folder.equals(file.getParentFile())) throw new IOException("Not a plain name");
        Files.write(file.toPath(), data);
        return file;
    }

    static void clean(File cache, long now) {
        File[] folders = folder(cache).listFiles();
        if (folders == null) return;
        for (File old : folders) {
            if (Math.abs(now - old.lastModified()) < KEPT_MILLIS) continue;
            File[] files = old.listFiles();
            if (files != null) for (File file : files) file.delete();
            old.delete();
        }
    }

    private static File folder(File cache) {
        return new File(cache, "shared");
    }
}
