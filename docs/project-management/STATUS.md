# Build Analyzer — current status

**Verified snapshot: 2026-12-27.** Verify live links before resuming; see
[roadmap](ROADMAP.md) and [decisions](DECISIONS.md). No open PR listed below
has been merged or published as part of this snapshot.

## Baselines

- Stable: [v1.1.10](https://github.com/niwciu/stm32-build-analyzer/releases/tag/v1.1.10), released 2026-12-24;
  `master` at `c52623c`. See [changelog](../../CHANGELOG.md).
- Stable development: `develop` at `5f3120a`, synchronized after v1.1.10.
- Multi-toolchain development: `feature/multi_toolchain` at `2979937`;
  [PR #22](https://github.com/niwciu/stm32-build-analyzer/pull/22) integrated stable history. Version 1.2.0 is a
  development/pre-release candidate, not an already published version.

## Active work and gates

| Item / branch | Observed state | Evidence / next action |
| --- | --- | --- |
| [#26 community discussion](https://github.com/niwciu/stm32-build-analyzer/discussions/26), [PR #27](https://github.com/niwciu/stm32-build-analyzer/pull/27), `release/v1.1.11-community-invite` → `master` | Draft stable patch, not released. | [CI #52092668128](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52092668128) succeeded on Linux and Windows, including actual packaged VS Code notification smoke check. Review the one-time message, verify its artifact/screenshots, and obtain release approval. Keep separate from 1.2.0 and feature PRs. |
| [#24 ST Arm Clang](https://github.com/niwciu/stm32-build-analyzer/issues/24), [PR #25](https://github.com/niwciu/stm32-build-analyzer/pull/25), `feature/24-st-arm-clang-support` → `feature/multi_toolchain` | Draft; implementation and CI passed; reporter test pending. | At `c35ff24`, [CI #52090756019](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52090756019): 347 passing + 3 optional live-ST skips on each OS, all 3 live-ST cases passed locally, runtime audit clean; reviewed development audit baseline still applies (#18). [CI test VSIX](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52090756019/artifacts/17968448166) provided in [issue comment](https://github.com/niwciu/stm32-build-analyzer/issues/24#issuecomment-8117411090). Await real-project feedback and review; no merge or release. |
| [#17 per-file RAM/Flash](https://github.com/niwciu/stm32-build-analyzer/issues/17), [#18 dev dependency maintenance](https://github.com/niwciu/stm32-build-analyzer/issues/18), [PR #23](https://github.com/niwciu/stm32-build-analyzer/pull/23), `feature/17-group-memory-by-file` → `develop` | Open, individually verified but not integrated. | [CI #51585312136](https://github.com/niwciu/stm32-build-analyzer/actions/runs/51585312136): 157 Linux tests, 156 Windows tests + 1 platform skip; both audits zero, GNU normal/LTO, minimum host, UI and VSIX passed. [Test VSIX](https://github.com/niwciu/stm32-build-analyzer/actions/runs/51585312136/artifacts/17767567467) shared in [#17 comment](https://github.com/niwciu/stm32-build-analyzer/issues/17#issuecomment-8033036782); feedback pending. Review/approval before merge; integrate into 1.2.0 without losing adapters and retest. |
| [#13 IAR MAP-only](https://github.com/niwciu/stm32-build-analyzer/issues/13) | Open, deferred pending scope and sample confirmation. | [Request for examples](https://github.com/niwciu/stm32-build-analyzer/issues/13#issuecomment-4807354145) has no follow-up at snapshot. Adapter work alone does not establish a working MAP-only discovery/validation/UI flow. Do not claim fixed support. |

All other issues are closed at the snapshot. See live [open issues](https://github.com/niwciu/stm32-build-analyzer/issues)
and [open pull requests](https://github.com/niwciu/stm32-build-analyzer/pulls); do not infer scope from a static snapshot.

## Immediate handoff

1. Review the 1.1.11 community invitation and its one-time, non-blocking
   behavior; only publish stable package after approval and verified CI.
2. Await #24 and #17 tester feedback. Preserve the existing branches until
   review; address observed defects on the respective branch.
3. Resolve branch-specific dependency/integration gates and schedule separate
   integration work for 1.2.0 as outlined in [ROADMAP.md](ROADMAP.md).
4. Continue recording exact CI runs and any real toolchain limitations.

Synthetic fixtures, build-output replay, local native tests, CI extension-host
results and real user validation are separate evidence classes. Never imply
a broader toolchain/version or runtime support claim from a minimal fixture.
