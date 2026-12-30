package com.nasrinai.vayad;

import android.Manifest;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.Keep;
import androidx.core.location.LocationManagerCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Request;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Foreground only. The WebView receives weather symbols and times, never a location. */
@Keep
@CapacitorPlugin(name = "VayadWeather")
public final class WeatherPlugin extends Plugin {
    private static final String COARSE = Manifest.permission.ACCESS_COARSE_LOCATION;
    private static final long LIMIT = 256 * 1024;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> end("unavailable");
    private ActivityResultLauncher<String> permission;
    private boolean prompting;
    private PluginCall pending;
    private CancellationSignal locating;
    private Call fetching;
    private WeatherForecast cached;

    @Override public void load() {
        permission = bridge.registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            prompting = false;
            if (pending == null) return;
            if (granted && allowed()) locate();
            else end("denied");
        });
    }

    private boolean allowed() {
        return getContext().checkSelfPermission(COARSE) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean visible() {
        return getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)
            && bridge.getServerUrl() == null && ApiOrigin.appPage(bridge.getWebView().getUrl());
    }

    @PluginMethod public void forecast(PluginCall call) {
        main.post(() -> {
            if (pending != null || prompting || !visible()) {
                call.resolve(new JSObject().put("state", "unavailable"));
                return;
            }
            pending = call;
            if (Boolean.TRUE.equals(call.getBoolean("initial"))) {
                cached = null;
                if (allowed()) {
                    locate();
                    return;
                }
                try {
                    prompting = true;
                    permission.launch(COARSE);
                } catch (RuntimeException failed) {
                    prompting = false;
                    end("unavailable");
                }
            } else if (!allowed()) end("denied");
            else if (cached == null) end("unavailable");
            else if (cached.delay(System.currentTimeMillis()) > 0) deliver(cached);
            else fetch(cached.revalidate(), 0);
        });
    }

    private void locate() {
        if (!visible()) { end("unavailable"); return; }
        if (!allowed()) { end("denied"); return; }
        try {
            var manager = getContext().getSystemService(LocationManager.class);
            if (manager == null || !LocationManagerCompat.isLocationEnabled(manager)) {
                end("unavailable");
                return;
            }
            String provider = Build.VERSION.SDK_INT >= 31 && manager.isProviderEnabled(LocationManager.FUSED_PROVIDER)
                ? LocationManager.FUSED_PROVIDER : LocationManager.NETWORK_PROVIDER;
            if (!manager.isProviderEnabled(provider)) { end("unavailable"); return; }
            var reading = new CancellationSignal();
            locating = reading;
            main.postDelayed(timeout, 10000);
            LocationManagerCompat.getCurrentLocation(manager, provider, reading, main::post, location -> {
                if (locating != reading) return;
                locating = null;
                main.removeCallbacks(timeout);
                if (!allowed()) { end("denied"); return; }
                if (location == null || !visible()) { end("unavailable"); return; }
                try {
                    fetch(WeatherForecast.request(location.getLatitude(), location.getLongitude()), 0);
                } catch (IllegalArgumentException invalid) { end("unavailable"); }
            });
        } catch (SecurityException denied) { end("denied"); }
        catch (RuntimeException unavailable) { end("unavailable"); }
    }

    private void fetch(Request request, int redirects) {
        if (!visible()) { end("unavailable"); return; }
        if (!allowed()) { end("denied"); return; }
        if (redirects == 0) main.postDelayed(timeout, 10000);
        var previous = cached;
        fetching = WeatherForecast.HTTP.newCall(request);
        fetching.enqueue(new Callback() {
            @Override public void onFailure(Call call, IOException error) {
                main.post(() -> { if (fetching == call) end("unavailable"); });
            }

            @Override public void onResponse(Call call, Response response) {
                try (response) {
                    if (response.isRedirect() && redirects < 3) {
                        var next = WeatherForecast.redirect(request, response.header("Location"));
                        main.post(() -> { if (fetching == call) fetch(next, redirects + 1); });
                        return;
                    }
                    String series;
                    if (response.code() == 304 && previous != null) series = previous.series();
                    else {
                        if (response.code() != 200) throw new IOException();
                        var body = response.peekBody(LIMIT + 1);
                        if (body.contentLength() > LIMIT) throw new IOException();
                        series = symbols(body.string());
                    }
                    var source = previous == null ? request : previous.source();
                    var result = WeatherForecast.received(source, series, response.headers(), System.currentTimeMillis());
                    main.post(() -> { if (fetching == call) deliver(result); });
                } catch (IOException | JSONException | RuntimeException invalid) {
                    main.post(() -> { if (fetching == call) end("unavailable"); });
                }
            }
        });
    }

    private static String symbols(String body) throws JSONException {
        var times = new JSONObject(body).getJSONObject("properties").getJSONArray("timeseries");
        var result = new JSONArray();
        for (int i = 0; i < Math.min(times.length(), 24); i++) {
            var entry = times.getJSONObject(i);
            var data = entry.getJSONObject("data");
            var period = data.optJSONObject("next_1_hours");
            if (period == null) period = data.optJSONObject("next_6_hours");
            if (period == null) break;
            String symbol = period.getJSONObject("summary").getString("symbol_code");
            String time = entry.getString("time");
            if (!symbol.matches("[a-z_]{1,64}") || !time.matches("[0-9T:.+-]{19,32}Z")) throw new JSONException("Weather");
            result.put(new JSObject().put("time", time).put("symbol", symbol));
        }
        if (result.length() == 0) throw new JSONException("Weather");
        return result.toString();
    }

    private void deliver(WeatherForecast forecast) {
        if (!visible()) { end("unavailable"); return; }
        if (!allowed()) { end("denied"); return; }
        try {
            var answer = new JSObject().put("state", "ready").put("forecasts", new JSONArray(forecast.series()))
                .put("refreshAfter", forecast.delay(System.currentTimeMillis()));
            main.removeCallbacks(timeout);
            fetching = null;
            cached = forecast;
            pending.resolve(answer);
            pending = null;
        } catch (JSONException invalid) { end("unavailable"); }
    }

    private void end(String state) {
        main.removeCallbacks(timeout);
        cached = null;
        if (locating != null) locating.cancel();
        if (fetching != null) fetching.cancel();
        locating = null;
        fetching = null;
        if (pending != null) pending.resolve(new JSObject().put("state", state));
        pending = null;
    }

    @PluginMethod public void cancel(PluginCall call) {
        main.post(() -> {
            end("unavailable");
            call.resolve();
        });
    }

    @Override protected void handleOnResume() {
        if (cached != null && !allowed()) {
            end("denied");
            bridge.triggerWindowJSEvent("vayadWeatherRevoked");
        }
    }

    @Override protected void handleOnStop() {
        if (pending != null) end("unavailable");
    }

    @Override protected void handleOnDestroy() {
        end("unavailable");
    }
}
