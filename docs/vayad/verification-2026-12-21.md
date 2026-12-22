# Verification and release handoff

[Start here](continue.md) · [Transfer and next checks](next-agent.md) · [Change map](change-map.md) · [Native acceptance](native-acceptance.md)

**21 December 2026 · Implementation and test execution by Codex.** Results below are pinned to the source revisions. Review subsequent changes against those revisions. Check the current PR status before relying on CI. Preserve the distinction between individual branches, an isolated combined tree and a deployed release.

See the [22 December results and open work](next-agent.md#what-changed-and-what-passed-on-22-december) for the subsequent Android correction, draft calculations and newer combined source. Use the latest head of each PR for CI.

## Source and branch evidence on 21 December

| Revision | Verified scope | Still open |
| --- | --- | --- |
| #43 at `93922e9`, before the header follow-up | [Foundation](https://github.com/nasrinaiv0/vayad/actions/runs/50879855844) passed 501 Chromium tests, 478 API tests and 40 repository checks. [Mobile](https://github.com/nasrinaiv0/vayad/actions/runs/50879855760) passed 62 checks per WebKit and Firefox, 38 unit and 2 UI tests per iPhone and iPad simulator, Mac compilation with signing off and the Android offline flow. [Brand](https://github.com/nasrinaiv0/vayad/actions/runs/50879855774) and [migration](https://github.com/nasrinaiv0/vayad/actions/runs/50879855975) passed. | These CI counts precede the local setup change. Use [#43 checks](https://github.com/nasrinaiv0/vayad/pull/43/checks) for the current PR revision. |
| #44 at `6710c1a` | [Foundation](https://github.com/nasrinaiv0/vayad/actions/runs/50882570152) passed 454 Chromium tests, 476 API tests and 22 repository checks. [Apple](https://github.com/nasrinaiv0/vayad/actions/runs/50882570115) type-checked iOS Simulator and macOS and completed 2,307 scheduler comparisons. [Brand](https://github.com/nasrinaiv0/vayad/actions/runs/50882570113) passed. | This run does not cover an integrated UI or establish which currencies the app can select. |
| #43 source `f9a135b` | Two new walkthrough tests and the existing code-confirmation test passed in Chromium, WebKit and Firefox. Strict TypeScript and 40 repository checks passed. The independent reviewer checked the exit fix and scoped assertions. | The phone layout was verified with synthetic identities. Test the actual provider and assistive technology on devices. |
| Isolated #43 `f9a135b` and #44 `6710c1a` | The pinned combined source below passed 478 API tests with two warnings, 40 repository checks, 38 portable Swift tests, 2,307 Swift/Python comparisons, generated-file comparisons, all 40 migration hashes, Ruff, mypy and the web production build. All 176 selected Chromium checks passed. Five browser capture checks exercised both setup layouts, templates, file import, plans, the group map and rule editing. | The Linux portability harness excludes Apple-only slot operations and UI. It is separate from native tests. The combined candidate has no deployment or physical-device approval. |

## Earlier recorded checks

| Revision and job | Evidence | Limits |
| --- | --- | --- |
| [#42 at 595d685](https://github.com/nasrinaiv0/vayad/pull/42) | [Foundation](https://github.com/nasrinaiv0/vayad/actions/runs/50703719635), [migration](https://github.com/nasrinaiv0/vayad/actions/runs/50703719561) and [branding](https://github.com/nasrinaiv0/vayad/actions/runs/50703719707) passed. Main incorporated this at `e333bc4`. | Hosted database rollout requires a separate decision. |
| #43 at `a96e526` | [Foundation](https://github.com/nasrinaiv0/vayad/actions/runs/50808741225) passed 40 repository checks, 478 API tests with two warnings and 492 Chromium tests. Generated contracts and styles, the production build, type checks, Ruff, dependency checks and the isolated upgrade succeeded. | Browser and service tests use synthetic accounts and data. Distinct browser suites overlap. Do not sum them as unique cases. |
| #43 branding and migration | [Original assets](https://github.com/nasrinaiv0/vayad/actions/runs/50808741244) and [CX13](https://github.com/nasrinaiv0/vayad/actions/runs/50808741228) passed. The SQL checks include the clean path, upgrades, approval replay, concurrent workers and changed folder scope. | Only disposable databases. No production backup, restore or migration is implied. |
| #43 [Mobile verification](https://github.com/nasrinaiv0/vayad/actions/runs/50808741239) | 53 WebKit and 53 Firefox checks passed. Xcode 27.2 (27B52) and iOS SDK 27.2 passed 35 unit and 2 public UI tests on each of iPhone and iPad simulators. The Mac target compiled with signing off. | This run excludes #44. Mac interaction, provider consent, accessibility with assistive technology and physical hardware still need verification. |
| #43 [Android](https://github.com/nasrinaiv0/vayad/actions/runs/50808741239/job/156801103512) | JDK 21, Capacitor 9.2.0, API 37.2. The debug APK installed and navigated offline from welcome to the read-only gallery to email sign-in. Host loopback only, no external route. An unsigned release bundle was built. | The unsigned bundle was not installed. No real login, recipient or invoice was used. |
| #44 at `0aa2a47` | [Apple contract](https://github.com/nasrinaiv0/vayad/actions/runs/50864609024) checked the app against iOS Simulator and macOS SDKs on Xcode 27.2. Swift encoded and decoded 2,307 successful Python service comparisons. 26 portable Swift tests passed locally. | Type checking and calling the preview function directly do not exercise the UI, HTTP middleware, active subscription or provider callback. See the branch synchronization note below. |
| Isolated #43 `a96e526` and #44 `0aa2a47` | Tree `78611d6e7daa4d053951c22a3174c7bc45f7a18e` passed 40 repository checks, 37 portable Swift tests and 2,307 comparisons. An earlier rehearsal with #44 at `ac3442b` passed 165 targeted Chromium tests, 478 API tests and a web production build. | Linux portable tests exercise the compatible model and account tests, excluding Apple-only slot primitives and SwiftUI rendering. The later #44 changes affect the Apple feature, verification and documentation. |

## Earlier mobile evidence at a96e526

The [Android evidence](https://github.com/nasrinaiv0/vayad/actions/runs/50808741239/artifacts/17441705689) and [simulator evidence](https://github.com/nasrinaiv0/vayad/actions/runs/50808741239/artifacts/17443532319) are time-limited GitHub artifacts. The downloaded evidence ZIP hashes matched GitHub. The build hashes below come from the jobs' manifests. The evidence ZIPs contain receipts and screenshots, not installable distribution builds.

| Artifact at `a96e526fd38c02ae93d9e19c8033f62f66ad276b` | SHA-256 |
| --- | --- |
| Android evidence ZIP | `3b946e3d50fdcb26c66075083fb4c6d7054d7f72d6ee70e5c5dac0cafec9a2df` |
| Apple evidence ZIP | `5f6edc14892f4e1c8206d8e2e3d27af2c21001f85419c090c62e791c3f08a92f` |
| Debug APK | `6ed37d150b0404da9a4423d959bd35e1fe7213a19a4736b495d78daa040ded39` |
| Unsigned Android bundle | `a1d1220568e20e4fb3bc32b6b3c9a624e89713ea4480e3237b488498eba28461` |
| iPhone simulator app ZIP | `aece4c78dc38d42c842903e970d2036502f796ddbfbd357fe700bafaac221798` |
| iPad simulator app ZIP | `5b5746d5e49b99e333032f38f99cf9df511939bd2f5c5ab791f73605fdb166a4` |

For new captures, keep the runtime welcome and sign-in pages in both themes, all Android navigation stages, iPhone and iPad welcome, Help and privacy, plus the paper-plane lap and a reduced-motion frame. Match hashes and screen content to the candidate. Use only synthetic, account-free material in shareable evidence.

## Reproduce from a clean checkout

Use Node 24.23.0, uv 0.13.12 and Python 3.14.4 for the recorded baseline. Use an isolated checkout without provider credentials, customer files or a hosted database. Install the pinned dependencies before restricting test traffic. Recheck the lockfiles and the exact branch workflow for newer requirements.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm --prefix apps/android ci --ignore-scripts --no-audit --no-fund
npm audit --audit-level=low
npm --prefix apps/android audit --audit-level=low
uv sync --locked --python 3.14.4
uv run --locked python -m services.api.export_openapi
npm run generate:types
uv run --locked python -m services.api.export_template_tokens
git diff --exit-code -- contracts/openapi.json apps/web/src/schema.ts apps/web/src/template-tokens.css
npm run build
python3 -m unittest discover -s tests -q
uv run --locked pytest -q
uv run --locked mypy
uv run --locked ruff check services/api
uv run --locked python tools/verify_cx13_migrations.py
if command -v sha256sum >/dev/null; then
  sha256sum -c supabase/operations/migrations.sha256
else
  shasum -a 256 -c supabase/operations/migrations.sha256
fi
```

For web work, prepare the pinned Chromium browser with `npx --no-install playwright install chromium` on a system with the required libraries. Run the suites on loopback using the [foundation workflow](../../.github/workflows/invoice-foundation.yml). The selected development check below is shorter than the full `npm run test:browser` run. For WebKit and Firefox use the exact engine options in [Mobile verification](../../.github/workflows/mobile-verification.yml).

```sh
npm run test:browser -- automation-flight.spec.ts automation-map.spec.ts branding.spec.ts \
  custom-rule.spec.ts device-records.spec.ts dispatch-motion.spec.ts group-collection.spec.ts \
  local-entry.spec.ts session-validity.spec.ts settings-ux.spec.ts plans-and-device.spec.ts \
  public-policies.spec.ts line-import.spec.ts header-navigation.spec.ts return-weather.spec.ts \
  template-automation.spec.ts --workers=2 --timeout=90000
```

To rehearse both drafts, first fetch and verify the [reviewed commits](continue.md). Start at a clean repo root with no project secrets. In Bash, run the following in a subshell so the current branch and directory stay untouched. The output is a disposable copy without Git metadata. Run Git-based comparisons in the source checkout. Use the combined copy for tests that need both sets of files.

```bash
(
  set -euo pipefail
  mobile=f9a135b669ebe70996924eb1aff799e9cb7476bf
  apple=6710c1a6597f9d770f162840dbbbd8a5e452a601
  tree=$(git merge-tree --write-tree "$mobile" "$apple")
  target=$(mktemp -d)
  printf 'Tree %s in %s\n' "$tree" "$target"
  git archive "$tree" | tar -x -C "$target"
  cd "$target"
  uv run --locked --python 3.14.4 python -m tools.verify_apple_reminders
)
```

The historical source tree is `0fea64f9a57c9d67994439c35ca44bfa62e0fc3b`. This command reproduces the scheduler check. For current integration and Android testing replace both variables with the latest reviewed PR commits. The historical Android lockfile predates the patch below. Compare the exact files before using the earlier evidence. This command needs Swift and the locked Python dependencies. Use the [Apple guide](../../apps/apple/README.md) and [Android guide](../../apps/android/README.md) for native builds. Rehearse clean SQL installation and 009 and 019 upgrades in disposable PostgreSQL environments using the [CX13](../../.github/workflows/cx13-forward-migration.yml) and foundation workflows. The final approval-reader migration SHA-256 is `eae85ae024bade6c03391aadd1e9de2b20b9fc50d1c6953008496919584ec6a8`.

## Failures and review findings worth retaining

At `96a77a7`, [Invoice foundation](https://github.com/nasrinaiv0/vayad/actions/runs/50929232095/job/157217064165) stopped at the strict Android npm audit. A fresh check on both drafts reported five high findings from one transitive build dependency, `plist` 3.1.1. This makes #44’s earlier green dependency check stale. Keep the Android change on #43 when combining the drafts. The [Android guide](../../apps/android/README.md) covers the compatibility test and when to remove the pin. Recheck both the dependency graph and the PR checks before accepting a combined build.

- **Setup.** At 390 × 844 the success card obscured progress and part of Skip. Both setup variants reproduced the overlap. Moving the confirmation into the progress row exposed a second case on immediate Skip. Detaching the row now retires the confirmation. Tests measure the actual header, single visible fox and progress opacity, with a paused clock and large text at 320 pixels.
- **Firefox.** The older read-only property assertion crashed the local Firefox test page, including on the unmodified baseline before the setup changes. The replacement assertion verifies the HTML attribute, enabled state and inability to edit while the provider response is held. The three-engine rerun passed. This was a test change. No provider validation was relaxed.

- **Branch synchronization.** The 009 rehearsal on #44 at `0aa2a47` and `44d61d9` used an updated PR workflow with a pre-#42 checkout. It could not open `supabase/tests/collection-approval.sql`. The draft picked up the approved main baseline at `6ff6f90`. No database test was skipped or weakened. [The new rehearsal passed](https://github.com/nasrinaiv0/vayad/actions/runs/50865821466/job/156999474877). The [Apple check](https://github.com/nasrinaiv0/vayad/actions/runs/50865821455) runs separately.
- **Android network evidence.** Disabling virtual radios left a route to the service. Earlier captures demonstrate navigation only. Use the host network namespace check and the packaged blank gallery from `a96e526` as the offline baseline. Test both loaded previews and the locked draft action.
- **Sessions and output.** An independent source reviewer flagged rejected authentication, retry identity, delayed export and session lifetime risks. Keep regressions for deletion retries, cross-tab clearing, session expiry during MFA or output, storage exhaustion and the PDF handoff. A local cookie alone does not establish identity.
- **Apple reminders.** Independent source review found a record-only action lighting the email path, stale forecasts, ignored in-app Reduce Motion and decimal entry failures. The follow-up caught reason loss on edits and a missed-run test that counted a held email. Re-review found no further source blocker. Device interaction and release approval are separate.
- **Public identity setup.** The public fallback request returned HTTP 404 on 21 December. Check the build inputs, asset emission, approved origin, redirect allowlist, Apple service and application identifiers, relay email and revocation in an authorized test configuration. Check only status or schema in shared logs. Never publish tokens, keys, raw callbacks or account records.

The source review was independent of implementation tests. No production deployment, live provider exchange, signing, legal approval, invoice delivery or payment was used as evidence here. Keep [release safeguards](security-release-gates.md) in force.
