# Apple device unlock and developer access

Owner direction, 28 December 2026. Require ordinary sign-in for every invoice. The dedicated owner console uses an existing account, email code sign-in and a fresh enrolled authenticator challenge. A prior session never replaces the authenticator challenge. Only the server can authorize an owner.

App Lock and the saved sign-in screen use Apple authentication. Provide a visible **Use device passcode** choice plus Face ID or Touch ID where available. The iPhone and iPad system prompt alone accepts the passcode. Keep the lock above the current screen on return, preserve work, discard outdated callbacks and pass a recent success once to the existing Keychain gate. Do not offer an app PIN.
