package com.nasrinai.vayad;

import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureSessionPlugin.class);
        registerPlugin(InvoicePdfPlugin.class);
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
        // The outer WebView indicator is separate from the document's nested scrollers.
        bridge.getWebView().setVerticalScrollBarEnabled(false);
        WebSettings settings = bridge.getWebView().getSettings();
        // Printed pages scale to thumbnail size. WebView's 8px minimum otherwise
        // expands each invoice label independently. Preserve system text zoom.
        settings.setMinimumFontSize(1);
        settings.setMinimumLogicalFontSize(1);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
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
