package com.nasrinai.vayad;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

/** One destination the person chose: a place to save, or an app to share with. No file path or lasting permission crosses the bridge. */
@CapacitorPlugin(name = "VayadPDF")
public final class InvoicePdfPlugin extends Plugin {
    private static final int LONGEST_SUBJECT = 300;
    private static final int LONGEST_MESSAGE = 10_000;
    private Uri destination;
    private String ticket;
    private long expires;
    private boolean choosing;
    private boolean json;

    @Override
    public void load() {
        SharedFiles.clean(getContext().getCacheDir(), System.currentTimeMillis());
    }

    @PluginMethod
    public synchronized void choose(PluginCall call) {
        if (choosing) {
            call.reject("A file picker is already open.");
            return;
        }
        clear();
        String filename = call.getString("filename");
        json = filename != null;
        if (json && !("vayad-device-export.json".equals(filename) || "vayad-draft-backup.json".equals(filename)
                || "vayad-personal-records.json".equals(filename))) {
            call.reject("Unsupported backup.");
            return;
        }
        choosing = true;
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(json ? "application/json" : "application/pdf")
            .putExtra(Intent.EXTRA_TITLE, json ? filename : InvoicePdf.fileName(call.getString("title")));
        try {
            startActivityForResult(call, picker, "chosen");
        } catch (RuntimeException error) {
            choosing = false;
            call.reject("A file picker is unavailable.");
        }
    }

    @ActivityCallback
    private synchronized void chosen(PluginCall call, ActivityResult result) {
        choosing = false;
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Uri uri = data.getData();
        if (uri == null || !"content".equals(uri.getScheme())) {
            call.reject("Choose a document destination.");
            return;
        }
        destination = uri;
        ticket = UUID.randomUUID().toString();
        expires = SystemClock.elapsedRealtime() + 30_000;
        call.resolve(new JSObject().put("ticket", ticket));
    }

    @PluginMethod
    public synchronized void save(PluginCall call) {
        if (destination == null || ticket == null || !ticket.equals(call.getString("ticket"))
                || SystemClock.elapsedRealtime() >= expires) {
            call.reject("Choose the destination again.");
            return;
        }
        Uri uri = destination;
        boolean asJson = json;
        clear();
        try {
            byte[] bytes;
            if (asJson) {
                String content = call.getString("content");
                if (content == null || content.length() > 12 * 1024 * 1024 || !content.startsWith("{")
                        || !content.endsWith("}")) throw new IllegalArgumentException();
                bytes = content.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                if (bytes.length > 12 * 1024 * 1024) throw new IllegalArgumentException();
            } else {
                bytes = InvoicePdf.decode(call.getString("base64"));
            }
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (stream == null) throw new IOException("No writable stream");
                stream.write(bytes);
            }
            call.resolve();
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            call.reject("The file could not be saved.");
        }
    }

    /** Android's own share window. Android doesn't tell which app was chosen, so the page asks the person whether it was sent. */
    @PluginMethod
    public synchronized void share(PluginCall call) {
        if (choosing) {
            call.reject("Another window is already open.");
            return;
        }
        try {
            Intent window = Intent.createChooser(message(call), null);
            choosing = true;
            startActivityForResult(call, window, "shared");
        } catch (IOException | RuntimeException error) {
            choosing = false;
            call.reject("Sharing is unavailable.");
        }
    }

    private Intent message(PluginCall call) throws IOException {
        Intent message = new Intent(Intent.ACTION_SEND);
        String subject = InvoicePdf.words(call.getString("title"), LONGEST_SUBJECT);
        String text = InvoicePdf.words(call.getString("text"), LONGEST_MESSAGE);
        String encoded = call.getString("base64");
        if (subject != null) message.putExtra(Intent.EXTRA_SUBJECT, subject);
        if (text != null) message.putExtra(Intent.EXTRA_TEXT, text);
        if (encoded == null) {
            if (text == null) throw new IllegalArgumentException();
            return message.setType("text/plain");
        }
        File file = SharedFiles.write(getContext().getCacheDir(), InvoicePdf.fileName(call.getString("name")),
            InvoicePdf.decode(encoded), System.currentTimeMillis());
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".shared", file);
        message.setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            .setClipData(ClipData.newRawUri(null, uri));
        return message;
    }

    @ActivityCallback
    private synchronized void shared(PluginCall call, ActivityResult result) {
        choosing = false;
        if (call != null) call.resolve();
    }

    private void clear() {
        json = false;
        ticket = null;
        destination = null;
        expires = 0;
    }

    @Override
    protected synchronized void handleOnDestroy() {
        clear();
        super.handleOnDestroy();
    }
}
