package com.nasrinai.vayad;

import android.os.Bundle;
import android.content.Intent;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    private String providerResult;
    private FoldViewport viewport;

    @Override
    public void onStart() {
        super.onStart();
        if (viewport != null) viewport.start();
    }

    @Override
    public void onStop() {
        if (viewport != null) viewport.stop();
        super.onStop();
    }

    synchronized String takeProviderResult() {
        String result = providerResult;
        providerResult = null;
        return result;
    }

    // Capture before Capacitor sees the intent. The WebView never navigates to the callback.
    private synchronized boolean captureProvider(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return false;
        String raw = intent.getDataString();
        intent.setData(null);
        if (!raw.startsWith(getPackageName() + "://signed-in?") && !raw.startsWith(getPackageName() + "://signed-in#")) return false;
        String code = ProviderFlow.code(getPackageName(), raw);
        providerResult = code == null ? "" : code;
        return true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        boolean returned = captureProvider(intent);
        super.onNewIntent(intent);
        if (returned && bridge != null) bridge.triggerWindowJSEvent("vayadProviderReturn");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        captureProvider(getIntent());
        registerPlugin(SecureSessionPlugin.class);
        registerPlugin(PlayCheckoutPlugin.class);
        registerPlugin(InvoicePdfPlugin.class);
        registerPlugin(WeatherPlugin.class);
        registerPlugin(BarStylePlugin.class);
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                goBack();
            }
        });
    }

    /** The page closes what is open or goes back one step. With nothing left to close, Vayad goes to the background. */
    private void goBack() {
        if (bridge == null) {
            moveTaskToBack(true);
            return;
        }
        WebView view = bridge.getWebView();
        view.evaluateJavascript("window.vayadBack ? window.vayadBack() : null", answer -> {
            if ("true".equals(answer)) return;
            // A policy or help document has no Vayad page around it, so it returns to the page that opened it.
            if ("null".equals(answer) && view.canGoBack()) view.goBack();
            else moveTaskToBack(true);
        });
    }

    @Override
    protected void load() {
        super.load();
        viewport = new FoldViewport(this, bridge.getWebView());
        // Android draws a dark contrast scrim over the application's own navigation surface.
        if (android.os.Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        // The outer WebView indicator is separate from the document's nested scrollers.
        bridge.getWebView().setVerticalScrollBarEnabled(false);
        WebSettings settings = bridge.getWebView().getSettings();
        // Printed pages scale to thumbnail size. WebView's 8px minimum otherwise
        // expands each invoice label independently. Preserve system text zoom.
        settings.setMinimumFontSize(1);
        settings.setMinimumLogicalFontSize(1);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // Capacitor's generic WebView prompt requests fine location too. Only the
        // dedicated, approximate-only forecast bridge can use location.
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame() && "GET".equals(request.getMethod())) {
                    String path = ApiOrigin.document(request.getUrl().toString());
                    if (path != null) {
                        try {
                            return new WebResourceResponse("text/html", "UTF-8", getAssets().open(path));
                        } catch (java.io.IOException error) {
                            return new WebResourceResponse("text/plain", "UTF-8", 503, "Unavailable", null,
                                new java.io.ByteArrayInputStream("Contact support@nasrinai.com for a copy."
                                    .getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                        }
                    }
                }
                if (!request.isForMainFrame() && ApiOrigin.isApiRequest(request.getUrl().toString())) {
                    // Use WebView's normal verified TLS for the existing relative API calls.
                    return null;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return ApiOrigin.isApiRequest(request.getUrl().toString())
                    || super.shouldOverrideUrlLoading(view, request);
            }
        });
    }
}
