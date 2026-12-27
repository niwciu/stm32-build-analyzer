# Build Analyzer — roadmap

**Snapshot: 2026-12-27.** This index tracks direction and dependencies, not
estimated dates or authorization to implement all future items. Current
execution state is in [STATUS.md](STATUS.md).

## Stable lane (1.1.x)

1. Complete: [PR #27](https://github.com/niwciu/stm32-build-analyzer/pull/27) delivered the independent one-time community banner in [v1.1.11](https://github.com/niwciu/stm32-build-analyzer/releases/tag/v1.1.11). Public channels and exact SHA-256 verified; master synchronized to develop. Monitor [#26](https://github.com/niwciu/stm32-build-analyzer/discussions/26) for feedback. Follow the [release procedure](../../.github/RELEASE.md) for subsequent releases.
2. Review [#17 and #18 / PR #23](https://github.com/niwciu/stm32-build-analyzer/pull/23) after tester feedback.
   Preserve current Classic/Table behavior and verified accurate file/region
   reporting. Restore strict full audit on integrated branches; do not silently
   treat legacy audit-baseline findings as resolved.
3. Backport or synchronize stable changes via focused PRs where appropriate;
   do not destabilize the multi-toolchain branch or overwrite its version.

## Multi-toolchain lane (1.2.0)

The detailed original plan and pre-release workflow live in the
[`feature/multi_toolchain` plan](https://github.com/niwciu/stm32-build-analyzer/blob/feature/multi_toolchain/ToDo/embedded-build-analyzer-implementation-plan.md)
and [revised 1.2.0 roadmap on PR #25](https://github.com/niwciu/stm32-build-analyzer/blob/feature/24-st-arm-clang-support/ToDo/embedded-build-analyzer-v1.2.0-roadmap.md).
The revision's implementation-stage checkboxes are historical; current CI and
reporter state are in [STATUS.md](STATUS.md). Keep those technical plans in
their development branch rather than copying all their milestones here.

- Close the verified ST adaptation review/test gate ([#24](https://github.com/niwciu/stm32-build-analyzer/issues/24)).
- Integrate the reviewed per-file feature and dependency maintenance (#17/#18)
  with the adapter pipeline; run combined regression, build and audit gates.
- Evaluate file attribution per adapter. Unknown/unattributed quantities must
  remain explicit; do not reuse GNU-only attribution assumptions blindly.
- Assess capability-aware MAP-only discovery, validation and UI with representative linker artifacts as part of the universal analyzer. Standalone [#13](https://github.com/niwciu/stm32-build-analyzer/issues/13) was closed as not planned; collect IAR examples through [#26](https://github.com/niwciu/stm32-build-analyzer/discussions/26). IAR support remains unreleased.
- Expand lawful representative fixtures and accurate per-format support matrix.
  Do not advertise arbitrary architectures or version coverage.
- Apply the [1.2.0 pre-release checklist](https://github.com/niwciu/stm32-build-analyzer/blob/feature/multi_toolchain/docs/pre-release-checklist-v1.2.0.md);
  maintain extension identity and commands/settings. The documented proposed
  track is opt-in 1.2.0 and a distinct stable successor after approval.
  Rebranding or external adapter registration is not part of this release.

The [community discussion](https://github.com/niwciu/stm32-build-analyzer/discussions/26) collects sanitized examples,
test feedback and requirements for previously unsupported toolchains. Accept
new engineering tasks only when scope, reproducibility and license are clear.

## Stop/go criteria

No release date is promised. Individually green PRs do not establish that their
combination passes. Require integrated tests, review, verified package
contents, truthful support documentation and maintainer approval before
merging/releasing. Keep release-dependent issues open until published output
is verified on all required distribution channels.
