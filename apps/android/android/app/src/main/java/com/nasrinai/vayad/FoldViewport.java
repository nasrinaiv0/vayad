package com.nasrinai.vayad;

import android.app.Activity;
import android.graphics.Rect;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.util.Consumer;
import androidx.window.java.layout.WindowInfoTrackerCallbackAdapter;
import androidx.window.layout.DisplayFeature;
import androidx.window.layout.FoldingFeature;
import androidx.window.layout.WindowInfoTracker;
import androidx.window.layout.WindowLayoutInfo;

/** Keep the single editor, dock and system-sized HTML dialogs on the same usable pane. */
final class FoldViewport {
    private final Activity activity;
    private final WebView web;
    private final View parent;
    private final WindowInfoTrackerCallbackAdapter tracker;
    private final View.OnLayoutChangeListener resize = (v, l, t, r, b, ol, ot, or, ob) -> fit();
    private final Consumer<WindowLayoutInfo> update = this::onLayoutInfo;
    private FoldingFeature hinge;

    FoldViewport(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        parent = (View) web.getParent();
        tracker = new WindowInfoTrackerCallbackAdapter(WindowInfoTracker.getOrCreate(activity));
    }

    void start() {
        parent.addOnLayoutChangeListener(resize);
        tracker.addWindowLayoutInfoListener(activity, ContextCompat.getMainExecutor(activity), update);
    }

    void stop() {
        tracker.removeWindowLayoutInfoListener(update);
        parent.removeOnLayoutChangeListener(resize);
    }

    private void onLayoutInfo(WindowLayoutInfo info) {
        hinge = null;
        for (DisplayFeature feature : info.getDisplayFeatures()) {
            if (feature instanceof FoldingFeature fold && fold.isSeparating()) {
                hinge = fold;
                break;
            }
        }
        fit();
    }

    private void fit() {
        // Capacitor already accounts for the IME, status bar and cutout. Measure the
        // parent in window coordinates so that shrinking the WebView never feeds back.
        FoldPane x = FoldPane.FULL;
        FoldPane y = FoldPane.FULL;
        if (hinge != null) {
            int[] origin = new int[2];
            parent.getLocationInWindow(origin);
            Rect bounds = hinge.getBounds();
            if (hinge.getOrientation() == FoldingFeature.Orientation.VERTICAL) {
                x = FoldPane.fit(origin[0], parent.getWidth(), bounds.left, bounds.right,
                    parent.getLayoutDirection() == View.LAYOUT_DIRECTION_RTL);
            } else {
                y = FoldPane.fit(origin[1], parent.getHeight(), bounds.top, bounds.bottom, false);
            }
        }
        ViewGroup.MarginLayoutParams params = (ViewGroup.MarginLayoutParams) web.getLayoutParams();
        if (params.leftMargin == x.before() && params.topMargin == y.before()
                && params.rightMargin == x.after() && params.bottomMargin == y.after()) return;
        params.setMargins(x.before(), y.before(), x.after(), y.after());
        web.setLayoutParams(params);
    }
}
