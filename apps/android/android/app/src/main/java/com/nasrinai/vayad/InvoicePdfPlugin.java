package com.nasrinai.vayad;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

/** A single, system-selected destination. No file paths or persistent URI grants cross the bridge. */
@CapacitorPlugin(name = "VayadPDF")
public final class InvoicePdfPlugin extends Plugin {
    private Uri destination;
    private String ticket;
    private long expires;
    private boolean choosing;

    @PluginMethod
    public synchronized void choose(PluginCall call) {
        if (choosing) {
            call.reject("A file picker is already open.");
            return;
        }
        clear();
        choosing = true;
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_TITLE, "vayad-draft.pdf");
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
        clear();
        try {
            byte[] bytes = InvoicePdf.decode(call.getString("base64"));
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (stream == null) throw new IOException("No writable stream");
                stream.write(bytes);
            }
            call.resolve();
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            call.reject("The draft PDF could not be saved.");
        }
    }

    private void clear() {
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
