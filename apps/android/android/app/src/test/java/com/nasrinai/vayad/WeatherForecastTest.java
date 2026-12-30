package com.nasrinai.vayad;

import static org.junit.Assert.*;
import java.time.Instant;
import java.util.Locale;
import okhttp3.CookieJar;
import okhttp3.Headers;
import org.junit.Test;

public class WeatherForecastTest {
    @Test public void onlyOneDecimalLeavesThePhoneAndTheAppIdentifiesItself() {
        Locale prior = Locale.getDefault();
        try {
            Locale.setDefault(Locale.FRANCE);
            var request = WeatherForecast.request(14.60342, 120.98239);
            assertEquals("https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=14.6&lon=121.0",
                request.url().toString());
            assertEquals("GET", request.method());
            assertTrue(request.header("User-Agent").contains("Vayad"));
            assertTrue(request.header("User-Agent").contains("support@nasrinai.com"));
            assertNull(request.header("Cookie"));
            assertNull(request.header("Authorization"));
            assertNull(request.header("X-Vayad-Workspace"));
            assertNull(request.header("Referer"));
            assertSame(CookieJar.NO_COOKIES, WeatherForecast.HTTP.cookieJar());
            assertFalse(WeatherForecast.HTTP.followRedirects());
            assertNull(WeatherForecast.HTTP.cache());
            assertTrue(WeatherForecast.HTTP.callTimeoutMillis() > 0 && WeatherForecast.HTTP.callTimeoutMillis() <= 10000);
            assertEquals("lat=-33.9&lon=151.2", WeatherForecast.request(-33.87653, 151.224).url().query());
        } finally {
            Locale.setDefault(prior);
        }
    }

    @Test public void malformedCoordinatesNeverBecomeARequest() {
        for (double bad : new double[]{Double.NaN, Double.NEGATIVE_INFINITY, 90.01, -90.01}) {
            assertThrows(IllegalArgumentException.class, () -> WeatherForecast.request(bad, 0));
        }
        for (double bad : new double[]{Double.NaN, Double.POSITIVE_INFINITY, 180.01, -180.01}) {
            assertThrows(IllegalArgumentException.class, () -> WeatherForecast.request(0, bad));
        }
    }

    @Test public void redirectsStayWithinTheIdentifiedProvider() {
        var request = WeatherForecast.request(14.6, 121);
        assertEquals("https://api.met.no/next?lat=14.6&lon=121.0",
            WeatherForecast.redirect(request, "/next?lat=14.6&lon=121.0").url().toString());
        for (String value : new String[]{null, "", "http://api.met.no", "//wrong.test", "https://api.met.no:1234/",
                "https://bad@api.met.no/", "https://api.met.no.wrong.test/", "https://api.met.no@wrong.test/"}) {
            assertThrows(IllegalArgumentException.class, () -> WeatherForecast.redirect(request, value));
        }
    }

    @Test public void respectExpiryAndRevalidateOnlyWithTheProvidersLastModified() {
        var request = WeatherForecast.request(14.6, 121);
        long now = Instant.parse("2026-12-30T12:00:00Z").toEpochMilli();
        String modified = "Wed, 30 Dec 2026 11:00:00 GMT";
        var headers = Headers.of("Expires", "Wed, 30 Dec 2026 16:00:00 GMT", "Last-Modified", modified);
        var cached = WeatherForecast.received(request, "rain", headers, now);
        assertEquals(14400000L, cached.delay(now));
        assertEquals(10800000L, cached.delay(now + 3600000L));
        assertEquals(modified, cached.revalidate().header("If-Modified-Since"));
        var invalid = WeatherForecast.received(request, "snow", Headers.of("Last-Modified", "bad"), now);
        assertNull(invalid.revalidate().header("If-Modified-Since"));
        assertEquals(10800000L, invalid.delay(now));
    }
}
