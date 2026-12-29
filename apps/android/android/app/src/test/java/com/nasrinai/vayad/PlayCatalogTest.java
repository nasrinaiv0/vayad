package com.nasrinai.vayad;

import static org.junit.Assert.*;
import okhttp3.CookieJar;
import okio.Buffer;
import org.junit.Test;

public class PlayCatalogTest {
    @Test public void nativeCheckUsesOneFixedPersonalEndpointWithoutCookiesOrRedirects() throws Exception {
        var request = PlayCatalog.request("test.session.only");
        assertEquals("https://vayad.nasrinai.com/api/v1/store/catalog", request.url().toString());
        assertEquals("POST", request.method());
        assertEquals("personal", request.header("X-Vayad-Workspace"));
        assertEquals("Bearer test.session.only", request.header("Authorization"));
        assertNull(request.header("Cookie"));
        Buffer body = new Buffer();
        request.body().writeTo(body);
        assertEquals("{\"store\":\"play\"}", body.readUtf8());
        assertSame(CookieJar.NO_COOKIES, PlayCatalog.HTTP.cookieJar());
        assertFalse(PlayCatalog.HTTP.followRedirects());
        assertFalse(PlayCatalog.HTTP.followSslRedirects());
        assertFalse(PlayCatalog.HTTP.retryOnConnectionFailure());
        assertTrue(PlayCatalog.HTTP.callTimeoutMillis() > 0 && PlayCatalog.HTTP.callTimeoutMillis() <= 10000);
        assertNull(PlayCatalog.HTTP.cache());
    }

    @Test public void invalidAccessTokensNeverEnterARequest() {
        for (String value : new String[]{null, "", "test", "test.fake", "test.fake.", "a.b.c.d",
                "test.fake.value\r\nCookie: leaked", "test fake.value.here", "a.b." + "f".repeat(8192)}) {
            assertThrows(IllegalArgumentException.class, () -> PlayCatalog.request(value));
        }
    }
}
