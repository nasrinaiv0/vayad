package com.nasrinai.vayad;

import java.net.URI;
import java.util.regex.Pattern;

final class ApiOrigin {
    private static final String HOST = "vayad.nasrinai.com";
    private static final Pattern API_PATH = Pattern.compile("/api/v1/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*");

    private static final Pattern DRAFT_PDF = Pattern.compile("/api/v1/templates/VAY-[0-9]{3}/draft\\.pdf");

    private ApiOrigin() {}

    // Public documents and external pages must not invoke location or checkout.
    static boolean appPage(String url) {
        if (url == null || !url.startsWith("https://" + HOST + "/")) return false;
        try {
            String path = URI.create(url).getRawPath();
            return "/".equals(path) || "/index.html".equals(path);
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    // Capacitor normally resolves extensionless routes to the SPA. Use only
    // these fixed asset names, never user-provided file paths, for the reader.
    private static final Pattern DOCUMENT = Pattern.compile("/(terms|privacy|retention|support|delete-account)/?");

    static String document(String url) {
        try {
            URI uri = URI.create(url);
            if (!trusted(uri) || uri.getRawPath() == null) return null;
            java.util.regex.Matcher match = DOCUMENT.matcher(uri.getRawPath());
            return match.matches() ? "public/" + match.group(1) + "/index.html" : null;
        } catch (IllegalArgumentException error) {
            return null;
        }
    }

    private static boolean trusted(URI uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && HOST.equalsIgnoreCase(uri.getHost())
            && uri.getRawUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    static boolean isApiRequest(String url) {
        try {
            URI uri = URI.create(url);
            return trusted(uri)
                && uri.getRawPath() != null
                && (API_PATH.matcher(uri.getRawPath()).matches() || DRAFT_PDF.matcher(uri.getRawPath()).matches());
        } catch (IllegalArgumentException error) {
            return false;
        }
    }
}
