# Apple device unlock and developer console

[Owner choices](../specs/2026-12-28-device-unlock-and-console.md) · Codex · PR #68 · Base `7faf1e19`.

- [ ] **Apple device lock**. Add failing coverage in `tests/test_apple_settings.py`, `VayadTests` and `VayadPublicTests/ReaderTests.swift`. Update `Core/DeviceAppLock.swift`, `Features/LockPage.swift` and `Features/UnlockView.swift`. Assert that cancellation and backgrounding close access and only Apple checks the passcode. Run Python checks, Swift parse and hosted simulator tests.
- [ ] **Release**. Refresh instructions and handoff records with each change. Verify contract generation, server and UI suites, repository checks, builds, audits and exact PR checks. Inspect available native and mobile captures. Keep credentials out of git. Record remaining physical-device and approval steps.

## Developer console correction

The owner requested the dedicated site path /owner for app-wide management. Codex will separate it from the invoicing shell, protect each opening with a fresh Supabase authenticator challenge, keep authorization in the existing owner-only RPCs, and move the old embedded entry behind the same boundary. Verify denial, stale sessions, challenge failure, reload, role loss, lock, mobile layouts, real provider status and the existing management actions using isolated test accounts. No account provisioning, deployment or live changes.

## Passwordless developer sign-in

Owner direction, 28 December 2026. Codex starts from PR #68 at `5ff9b0082bc8719835cf3fc7d0b7071ff5a01c57`, against main `7faf1e19f7245a97e7151cc32aea807b4fe1bcfa`. First reject password entry in the owner browser tests, then restrict OwnerPortal to an email code for existing accounts and a fresh enrolled authenticator challenge. Preserve session reuse, account binding, AAL2 and owner checks. Check failed codes, address changes, unauthorized access and relocking with simulated Auth and RPCs. Run the web build and all three browser engines, then update the developer and reviewer instructions. No live email, account, database or deployment changes.

## Withdrawal of guest and reviewer access

Owner correction, 28 December 2026. Remove every guest and invitation change from PR #68 across clients, API, contracts, migrations, CI and documentation. Restore the checked pre-guest tree at `ba36a97b` for those files, preserve Apple unlock and the dedicated console, and explicitly test the absence of guest endpoints and reviewer controls. Coordinate the base app sign-in changes separately. No production database changes are planned. Only unreleased changes on this branch are in scope.
