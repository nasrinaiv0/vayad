package com.nasrinai.vayad;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.regex.Pattern;

final class InvoicePdf {
    /** Letters, digits, spaces, dots, dashes and underscores. No folders, control or direction characters. */
    private static final Pattern NAME = Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} ._-]{0,115}\\.pdf");

    private InvoicePdf() {}

    /** The name the save window suggests. The person can still change it there. */
    static String fileName(String title) {
        return title != null && NAME.matcher(title).matches() ? title : "invoice.pdf";
    }

    /** A subject or a message for another app: plain text of a sensible length, or nothing. */
    static String words(String text, int longest) {
        if (text == null || text.trim().isEmpty()) return null;
        if (text.length() > longest || text.indexOf('\0') >= 0) throw new IllegalArgumentException();
        return text;
    }

    static byte[] decode(String encoded) {
        if (encoded == null || encoded.length() > 16 * 1024 * 1024) throw new IllegalArgumentException();
        byte[] data = Base64.getDecoder().decode(encoded);
        if (data.length < 10 || !new String(data, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-")
                || !new String(data, Math.max(data.length - 64, 0), Math.min(data.length, 64),
                        StandardCharsets.US_ASCII).trim().endsWith("%%EOF")) {
            throw new IllegalArgumentException();
        }
        return data;
    }
}
