package com.nasrinai.vayad;

import java.util.Date;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import okhttp3.CookieJar;
import okhttp3.Headers;
import okhttp3.OkHttpClient;
import okhttp3.Request;

/** One session's rounded forecast request and reduced time/symbol series. Never written to disk. */
record WeatherForecast(Request source, String series, long expires, String modified) {
    private static final long INTERVAL = TimeUnit.HOURS.toMillis(3);
    private static final String HOST = "api.met.no";
    static final OkHttpClient HTTP = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .callTimeout(9, TimeUnit.SECONDS)
        .build();

    static Request request(double latitude, double longitude) {
        if (!Double.isFinite(latitude) || !Double.isFinite(longitude)
                || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new IllegalArgumentException();
        String query = String.format(Locale.ROOT, "?lat=%.1f&lon=%.1f", latitude, longitude);
        return new Request.Builder()
            .url("https://" + HOST + "/weatherapi/locationforecast/2.0/compact" + query)
            .header("User-Agent", "Vayad Android support@nasrinai.com")
            .header("Accept", "application/json")
            .build();
    }

    static Request redirect(Request from, String location) {
        if (location == null || location.trim().isEmpty()) throw new IllegalArgumentException();
        var url = from.url().resolve(location);
        if (url == null || !url.isHttps() || !HOST.equals(url.host()) || url.port() != 443
                || !url.username().isEmpty() || !url.password().isEmpty()) throw new IllegalArgumentException();
        return from.newBuilder().url(url).build();
    }

    static WeatherForecast received(Request source, String series, Headers headers, long now) {
        Date expiry = headers.getDate("Expires");
        Date last = headers.getDate("Last-Modified");
        // Use the longer worldwide Locationforecast interval, even in Nordic countries.
        long expires = Math.max(now + INTERVAL, expiry == null ? 0 : expiry.getTime());
        String modified = last != null && last.getTime() <= now ? headers.get("Last-Modified") : null;
        return new WeatherForecast(source, series, expires, modified);
    }

    long delay(long now) {
        return Math.max(0, expires - now);
    }

    Request revalidate() {
        return modified == null ? source : source.newBuilder().header("If-Modified-Since", modified).build();
    }
}
