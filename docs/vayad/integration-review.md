# Production integration review packet

The integration starts from PR #6 at 2a5f87ed6b2b4d35f36dbcf861e6c5177db7fded, restores the original PR #5 archives and controller at d8f61ce96da9eff5d2c20924de006d6d67f5ecf0, and uses the template service, renderer and dependency locks from PR #7 at 63c22292d9154b039ac5967fca4520644aa04730. The importer validates the original digests before populating public assets. The PR #6 layout regression suite remains active.

## Independent reviewer handoff

Claude Opus 5.5 should review the exact commit identified by the GitHub Actions run. Inspect screenshots inside its evidence artifact. Exercise theme, compact and landscape navigation, focus, reduced motion, asset failure, tab changes during animation, sample PDF export, template permissions and rounding. Report each finding with file, reproduction, viewport and severity. Check the original archive digests independently.

The integration browser regression initially failed because the workspace did not render the original mark. It now loads the original icon and Aries image under reduced motion. The browser suite also exercises the draft calculator and sample download against the Python service.

## Open release decisions

Production identity, workspace membership, durable private storage, backup recovery, issuance and regional invoice approval remain outstanding. The service runs in draft-only mode. Accessible PDF and Unicode coverage, native devices, legal review and independent review are pending. A passing preview or CI run is insufficient for production approval.
