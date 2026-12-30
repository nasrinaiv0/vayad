# Local weather on iPhone, iPad and Mac

Both Free and Premium accounts can turn on **Settings → Appearance → Local weather**. The switch starts off. Before the system asks for location, the page explains what goes to MET Norway and links to the forecast source, licence and provider terms.

The five main pages take their color from the forecast. Rain, snow and storms can move while the app is visible. The app and system Reduce Motion settings stop the animation. Reduced transparency removes precipitation and increased contrast restores the plain page. Invoice papers, previews, exports and widgets keep their own colors.

## Location and network behavior

- [Core Location](../../apps/apple/Vayad/Core/AppleWeatherLocation.swift) requests one reduced-accuracy fix after opt-in. It uses foreground permission on iPhone and iPad and the location sandbox entitlement on Mac. There is no background location mode or request for temporary full accuracy. The app observes permission changes after the first fix and does not follow travel.
- [The forecast client](../../apps/apple/Vayad/Core/WeatherForecast.swift) rounds both coordinates to one decimal place on the device. It requests the [compact forecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation) directly over HTTPS, identifies Vayad with its support address and limits redirects to MET Norway’s forecast service. The ephemeral session has no credential storage, cookies or disk cache. It sends no account identifier, client data, invoice or Vayad authorization header.
- MET Norway receives the rounded coordinates and the connection’s IP address and logs them. Vayad’s servers do not receive those coordinates. See [MET Norway’s terms](https://api.met.no/doc/TermsOfService), the [public wording](../../contracts/policies/documents.json) and [provisional store answers](../../store/README.md#apple-app-privacy). Vayad converts forecast symbols into colors and motion under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [The session](../../apps/apple/Vayad/Core/LocalWeather.swift) keeps the rounded area and forecast periods in memory. It updates the display from those periods and waits at least three hours and until the provider’s expiry before another fetch. It sends a valid Last-Modified value back on refresh. A missing period, denied permission or a failed request restores the regular background.
- Inactivity pauses location requests, timers and network work. Revoking permission, turning weather off, resetting Appearance, switching accounts, ending the session or restarting discards the in-memory state. The app does not save a weather preference or location history. Ending a Vayad session cannot erase MET Norway’s logs.

## Before distribution

Run the Apple simulator workflow and inspect the Appearance and Home captures in light, dark and reduced-motion states. Verify actual permission prompts, approximate accuracy, denial, one-time permission, revocation, offline fallback, return from the background, device lock, logout, switching accounts and restarting on signed devices. Check VoiceOver, larger text, contrast, reduced transparency and that typing, navigation and export are unaffected. Check the Mac sandbox entitlement separately.

Inspect a redacted network trace and the archive privacy report. Check the provider’s terms, attribution, retention, traffic limits and privacy disclosures with the owner before filing App Privacy. The provisional manifest declares linked Coarse Location for app functionality and product personalization with no tracking. Synthetic tests cannot verify provider behavior, native prompts or the appearance of an installed build.
