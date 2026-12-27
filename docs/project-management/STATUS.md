# Build Analyzer — current status

**Verified snapshot: 2026-12-27.** Verify live links before resuming; see
[roadmap](ROADMAP.md) and [decisions](DECISIONS.md). This snapshot distinguishes released work from remaining open work.

## Baselines

- Stable: [v1.1.11](https://github.com/niwciu/stm32-build-analyzer/releases/tag/v1.1.11), released 2026-12-27; `master` at `5945b733`. See [changelog](../../CHANGELOG.md).
- Stable development: documentation [PR #28](https://github.com/niwciu/stm32-build-analyzer/pull/28) merged; `develop` synchronized through [PR #29](https://github.com/niwciu/stm32-build-analyzer/pull/29) at `a38c5456` ([push CI #52099807864](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52099807864), success).
- Multi-toolchain development: `feature/multi_toolchain` at `2979937`;
  [PR #22](https://github.com/niwciu/stm32-build-analyzer/pull/22) integrated stable history. Version 1.2.0 is a
  development/pre-release candidate, not an already published version.

## Active work and gates

| Item / branch | Observed state | Evidence / next action |
| --- | --- | --- |
| [#26 community discussion](https://github.com/niwciu/stm32-build-analyzer/discussions/26), [PR #27](https://github.com/niwciu/stm32-build-analyzer/pull/27) | Released v1.1.11; merged to stable master, synchronized into develop. One-time accessible banner inside the analyzer, not at startup. | [Final PR CI #52097605739](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52097605739): Linux 159 tests, Windows 158 tests + one earlier platform skip, runtime audit zero; real packaged desktop smoke and independent review passed. [Master push CI #52099003573](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52099003573) succeeded; [release workflow #52100130808](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52100130808) published exact validated VSIX. |
| [#24 ST Arm Clang](https://github.com/niwciu/stm32-build-analyzer/issues/24), [PR #25](https://github.com/niwciu/stm32-build-analyzer/pull/25), `feature/24-st-arm-clang-support` → `feature/multi_toolchain` | Draft; implementation and CI passed; reporter test pending. | At `c35ff24`, [CI #52090756019](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52090756019): 347 passing + 3 optional live-ST skips on each OS, all 3 live-ST cases passed locally, runtime audit clean; reviewed development audit baseline still applies (#18). [CI test VSIX](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52090756019/artifacts/17968448166) provided in [issue comment](https://github.com/niwciu/stm32-build-analyzer/issues/24#issuecomment-8117411090). Await real-project feedback and review; no merge or release. |
| [#17 per-file RAM/Flash](https://github.com/niwciu/stm32-build-analyzer/issues/17), [#18 dev dependency maintenance](https://github.com/niwciu/stm32-build-analyzer/issues/18), [PR #23](https://github.com/niwciu/stm32-build-analyzer/pull/23), `feature/17-group-memory-by-file` → `develop` | Open, individually verified but not integrated. | [CI #51585312136](https://github.com/niwciu/stm32-build-analyzer/actions/runs/51585312136): 157 Linux tests, 156 Windows tests + 1 platform skip; both audits zero, GNU normal/LTO, minimum host, UI and VSIX passed. [Test VSIX](https://github.com/niwciu/stm32-build-analyzer/actions/runs/51585312136/artifacts/17767567467) shared in [#17 comment](https://github.com/niwciu/stm32-build-analyzer/issues/17#issuecomment-8033036782); feedback pending. Review/approval before merge; integrate into 1.2.0 without losing adapters and retest. |
| [#13 IAR MAP-only](https://github.com/niwciu/stm32-build-analyzer/issues/13) | Closed as not planned standalone; moved to the universal-analyzer discussion. IAR support is not released. | [Maintainer closure comment](https://github.com/niwciu/stm32-build-analyzer/issues/13#issuecomment-8119073563) refers to [#26](https://github.com/niwciu/stm32-build-analyzer/discussions/26). Complete MAP-only discovery, validation and UI remain unverified. |

All other issues are closed at the snapshot. See live [open issues](https://github.com/niwciu/stm32-build-analyzer/issues)
and [open pull requests](https://github.com/niwciu/stm32-build-analyzer/pulls); do not infer scope from a static snapshot.

**#27 review history:** the startup-notification proposal was superseded by the
in-view banner (BA-007 → BA-010). Cross-window storage, explicit Join during a
storage error and stale render acknowledgements were corrected. Historical
[CI #52096293142](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52096293142) at `9ecee784` and
[CI #52096984068](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52096984068) at `67647aae` had green
Windows checks but failed Linux visual smoke. The final native `vscode-userdata`
compatibility correction preserves fail-closed behavior on unsupported storage
and passed the full run at `baff61a2`. See [decisions](DECISIONS.md) for profile
scope and storage-failure limits. These older results are not release evidence.

## Distribution verification

The approved stable release v1.1.11 is public/latest on [GitHub Releases](https://github.com/niwciu/stm32-build-analyzer/releases/tag/v1.1.11), [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=niwciu.stm32-build-analyzer-enhanced) and [Open VSX](https://open-vsx.org/extension/niwciu/stm32-build-analyzer-enhanced). The exact master push [validated VSIX artifact](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52099003573/artifacts/17971758968) was distributed, and the public packages were downloaded and independently verified:

- 1,002,600 bytes; SHA-256 `344f61e75bdef4826c516b3d2a064690ad7f02e0ef39ca644127da8a6af1d4a2` on all three channels.
- The Marketplace HTTP response uses gzip transport; its decoded VSIX, not the compressed transport body, matches exactly.
- [Real master CI screenshots](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52099003573/artifacts/17972221281).
- No pending #23 or #25 changes merged or released.

## Immediate handoff

1. Monitor feedback on the [community discussion](https://github.com/niwciu/stm32-build-analyzer/discussions/26); retain verified v1.1.11 as stable.
2. Await #24 and #17 tester feedback. Preserve the existing branches until
   review; address observed defects on the respective branch.
3. Resolve branch-specific dependency/integration gates and schedule separate
   integration work for 1.2.0 as outlined in [ROADMAP.md](ROADMAP.md).
4. Continue recording exact CI runs and any real toolchain limitations.

Synthetic fixtures, build-output replay, local native tests, CI extension-host
results and real user validation are separate evidence classes. Never imply
a broader toolchain/version or runtime support claim from a minimal fixture.
