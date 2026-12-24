# Development dependencies

CI uses Node.js 24 LTS, the committed npm lockfile, and strict runtime and full
development audits. The extension API remains pinned to VS Code 1.96.0 typings
and targets Node 20-compatible ES2022 output. The minimum-host smoke test does
not load Mocha, since the latest development toolchain requires a newer Node
runtime than the oldest supported VS Code.

Temporary scoped security overrides in `package.json` apply only to the exact
parent versions requiring them:
- `@vscode/vsce@4.1.1`: minimatch 11.0.22, since its 10.x dependency has no
  patched version for GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4.
- `mocha@12.0.3`: minimatch 11.0.22 and glob 14.0.9, addressing the same
  minimatch advisories and GHSA-qxr8-q827-836c. The overrides are restricted to
  the callers whose glob/minimatch public APIs are exercised by CLI/package
  tests; they are not blanket replacements.

Review/remove these exact-parent overrides once upstream dependencies are
updated. TypeScript 6.0 and ts-loader 9 are the newest mutually compatible
versions with typescript-eslint 8.77 (TypeScript <6.1). Do not use
`npm audit fix --force` to bypass peer compatibility or restore a vulnerability
allowlist. Re-run the clean install, full audits and CI after dependency updates.
