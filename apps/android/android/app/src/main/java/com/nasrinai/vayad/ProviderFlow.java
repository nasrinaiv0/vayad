package com.nasrinai.vayad;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;

/** Only a challenge leaves for the browser. No caller-supplied host, scopes or redirect. */
final class ProviderFlow {
    final String verifier;
    final String url;

    ProviderFlow(String app, String provider) throws NoSuchAlgorithmException {
        if (!"google".equals(provider) && !"apple".equals(provider)) throw new IllegalArgumentException();
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        verifier = encoder.encodeToString(random);
        String challenge = encoder.encodeToString(MessageDigest.getInstance("SHA-256")
            .digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        url = "https://zeuvupohuhhmlwhcomnb.supabase.co/auth/v1/authorize?provider=" + provider
            + "&redirect_to=" + app + "%3A%2F%2Fsigned-in&code_challenge=" + challenge
            + "&code_challenge_method=s256&" + ("apple".equals(provider) ? "scopes=name%20email" : "prompt=select_account");
    }

    static String code(String app, String raw) {
        String prefix = app + "://signed-in?code=";
        if (raw == null || !raw.startsWith(prefix) || raw.length() > 1024) return null;
        String code = raw.substring(prefix.length());
        return code.matches("[a-zA-Z0-9_-]+") ? code : null;
    }

    static String restore(String record, long now) {
        if (record == null || !record.matches("[0-9]{1,15}:[a-zA-Z0-9_-]{43}")) return null;
        int split = record.indexOf(':');
        long age = now - Long.parseLong(record.substring(0, split));
        return age >= 0 && age < 600_000 ? record.substring(split + 1) : null;
    }
}
