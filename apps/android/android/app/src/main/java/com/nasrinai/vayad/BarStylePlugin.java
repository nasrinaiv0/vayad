package com.nasrinai.vayad;

import android.content.res.Configuration;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.annotation.Keep;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Paint the native insets behind the system controls, without requesting immersive mode. */
@Keep
@CapacitorPlugin(name = "VayadBars")
public final class BarStylePlugin extends Plugin {
    private Boolean dark;

    @PluginMethod
    public void setDark(PluginCall call) {
        Boolean requested = call.getBoolean("dark");
        if (requested == null) {
            call.reject("A dark or light background is required.");
            return;
        }
        getBridge().executeOnMainThread(() -> {
            dark = requested;
            applyStyle();
            call.resolve();
        });
    }

    private void applyStyle() {
        if (dark == null || getActivity().isDestroyed()) return;
        Window window = getActivity().getWindow();
        View decor = window.getDecorView();
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, decor);
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
        decor.setBackgroundColor(dark ? Color.BLACK : Color.rgb(244, 244, 244));
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        // Capacitor restores the OS theme on rotation. Reapply the page's
        // chosen surface on the next frame, including during an introduction.
        getActivity().getWindow().getDecorView().postOnAnimation(this::applyStyle);
    }
}
