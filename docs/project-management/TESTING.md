# Build Analyzer — validation runbook

Use the checked-out branch's `package.json`, lockfile,
[CI workflow](../../.github/workflows/ci.yml), and its own documentation
as authoritative. The commands below follow `develop`
(v1.1.10 baseline) on 2026-12-27. Branches with #18 dependency maintenance
currently use newer Node/tooling; follow their workflow, not an old local
global install. Target branch, commit and OS must accompany results.

## Standard checkout and test

On stable `develop`, CI uses Node.js 20. Install the pinned dependencies
from the repository root and use Node/npm consistent with the checkout.

```bash
npm ci
npm run compile-tests
npm run lint
npm run compile
# Linux extension-host: install system dependencies for VS Code and Xvfb
xvfb-run -a npm test
# Windows (or graphical Linux with a suitable display): npm test
```

`npm test` runs the existing extension-host runner after compilation
and lint. For a runtime issue, exercise actual VS Code commands/views
against reproducible MAP/ELF test output as well as regression tests.
On Linux/Windows verify path semantics separately.

## Dependency and package checks

```bash
npm audit --omit=dev
# Current stable CI development baseline, temporarily allowed under #18:
node --test .github/scripts/check-dev-audit.test.cjs
node .github/scripts/check-dev-audit.cjs
# Full strict npm audit is required on the dependency-maintenance branch
# and on integration once #18 has been resolved.
npm run package
npm run vsix -- --out stm32-build-analyzer-enhanced.vsix
unzip -Z1 stm32-build-analyzer-enhanced.vsix
```

Check production entrypoints `extension/dist/extension.js` and
`extension/dist/build-analyzer.bundle.js`, package manifest, version
and expected assets. No source, source map, development dependencies,
fixtures/vendor binaries or maintainer working records in VSIX.
Use the exact validated CI artifact with its recorded SHA-256 if providing
a test package after approval. Document skipped tests and why.

## Multi-toolchain and feature gates

The multi-toolchain branch's
[pre-release checklist](https://github.com/niwciu/stm32-build-analyzer/blob/feature/multi_toolchain/docs/pre-release-checklist-v1.2.0.md),
support matrix and workflow own the detailed commands. Require real lawful
fixtures for each claimed format, independent expected capacities/usage,
GNUs normal and load-image/LTO checks, malformed/incomplete artifacts and
diagnostics, actual UI behavior, Windows/Linux host tests, and workspace
trust. For file attribution reconcile dynamic region columns, selection
subtotals, overlaps and symbols with totals; unproven formats remain
unsupported/partial. For the one-time invite banner, verify the installed
VSIX in a real VS Code profile with an actual analyzer view (Classic and
Table), light/dark theme, explicit dismissal, ordinary panel closure and
restart, click-only external navigation, and no startup activation or
automatic panel opening. Check small-panel visibility before/after maximize,
exclusive claim/seen-marker behavior across windows sharing the same file-backed
profile, extension global-state persistence, stale acknowledgements and storage
failure behavior. An abandoned claim after a crash or unsupported/uncoordinated
storage must fail closed (skip the optional invite). A storage failure must not
suppress a deliberate Join action from an active offer. Do not equate distinct
profiles or devices with the tested shared-profile scope. See the [final smoke and CI evidence](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52097605739)
for the actual Linux desktop check, and Windows extension-host tests. These
gates do not authorize a release.

## Release gate

Follow [release procedure](../../.github/RELEASE.md), the existing release
PR template, and [publication workflow](../../.github/workflows/release.yml).
Use successful **push** CI at the exact approved master commit, the same
verified VSIX/checksum at GitHub/Marketplace/Open VSX, and verify each
destination before closing related issues. Synchronize branches as specified.
Never create a tag or publish without maintainer approval.

## Record the result

For every relevant task, add date, branch/SHA, exact tool versions and commands,
OS, results, skips and failures, CI run/artifact/checksum and external testing
limitations to [STATUS.md](STATUS.md) or the linked PR. Distinguish a local
verification from CI and real user feedback.
