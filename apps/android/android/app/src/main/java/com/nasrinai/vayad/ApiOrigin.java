package com.nasrinai.vayad;

import java.net.URI;
import java.util.regex.Pattern;

final class ApiOrigin {
    private static final String HOST = "vayad.nasrinai.com";
    private static final Pattern API_PATH = Pattern.compile("/api/v1/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*");

    private static final Pattern DRAFT_PDF = Pattern.compile("/api/v1/templates/VAY-[0-9]{3}/draft\\.pdf");

    private ApiOrigin() {}

    static boolean isApiRequest(String url) {
        try {
            URI uri = URI.create(url);
            return "https".equalsIgnoreCase(uri.getScheme())
                && HOST.equalsIgnoreCase(uri.getHost())
                && uri.getRawUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getRawPath() != null
                && (API_PATH.matcher(uri.getRawPath()).matches() || DRAFT_PDF.matcher(uri.getRawPath()).matches());
        } catch (IllegalArgumentException error) {
            return false;
        }
    }
}
