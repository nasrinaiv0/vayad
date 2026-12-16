package com.nasrinai.vayad;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

final class InvoicePdf {
    private InvoicePdf() {}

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
