package com.nasrinai.vayad;

import android.util.JsonReader;
import android.util.JsonToken;
import java.io.IOException;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.concurrent.TimeUnit;
import okhttp3.CookieJar;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;

/** The page cannot enable checkout. Check the private catalog independently with the current session. */
final class PlayCatalog {
    private static final int LIMIT = 2048;
    static final OkHttpClient HTTP = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .callTimeout(10, TimeUnit.SECONDS)
        .build();

    private PlayCatalog() {}

    static Request request(String access) {
        if (access == null || access.length() > 8192
                || !access.matches("[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+")) {
            throw new IllegalArgumentException();
        }
        return new Request.Builder()
            .url(PlayCheckout.ORIGIN + "/api/v1/store/catalog")
            .header("Authorization", "Bearer " + access)
            .header("X-Vayad-Workspace", "personal")
            .header("Cache-Control", "no-store")
            .header("Accept", "application/json")
            .post(RequestBody.create("{\"store\":\"play\"}", MediaType.get("application/json")))
            .build();
    }

    static boolean approved(PlayCheckout checkout, String access) throws IOException {
        try (var response = HTTP.newCall(request(access)).execute()) {
            MediaType type = response.body().contentType();
            if (response.code() != 200 || type == null || !"application".equals(type.type())
                    || !"json".equals(type.subtype())) return false;
            byte[] data = response.peekBody(LIMIT + 1).bytes();
            if (data.length > LIMIT) return false;
            var values = new HashMap<String, String>();
            Boolean purchasable = null;
            try (var json = new JsonReader(new StringReader(new String(data, StandardCharsets.UTF_8)))) {
                json.beginObject();
                while (json.hasNext()) {
                    String name = json.nextName();
                    if ("purchasable".equals(name)) {
                        if (purchasable != null || json.peek() != JsonToken.BOOLEAN) return false;
                        purchasable = json.nextBoolean();
                        continue;
                    }
                    if (json.peek() != JsonToken.STRING || values.put(name, json.nextString()) != null) return false;
                }
                json.endObject();
                if (json.peek() != JsonToken.END_DOCUMENT || values.size() != 6) return false;
            }
            return checkout.matches(values.get("mode"), purchasable, values.get("store"), values.get("product"),
                values.get("monthly"), values.get("annual"), values.get("account"));
        }
    }
}
