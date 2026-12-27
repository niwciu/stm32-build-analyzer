# Decisions and engineering constraints

**Recorded: 2026-12-27.** These decisions summarize existing repository
behavior and reviewed branch proposals. They are not new approvals.

| ID | Decision and rationale | Evidence / status |
| --- | --- | --- |
| BA-001 | Keep the stable extension identity, command/settings IDs, and verified GNU Arm workflows. Changes to analyzer formats must not silently break existing projects. | [README](../../README.md); [multi-toolchain plan](https://github.com/niwciu/stm32-build-analyzer/blob/feature/multi_toolchain/ToDo/embedded-build-analyzer-implementation-plan.md). Accepted design constraint. |
| BA-002 | Separate default stable development (`develop`, `master`) from `feature/multi_toolchain`; isolated feature PRs receive integration testing before release. | [Release procedure](../../.github/RELEASE.md); [#22](https://github.com/niwciu/stm32-build-analyzer/pull/22), [#25](https://github.com/niwciu/stm32-build-analyzer/pull/25), [#27](https://github.com/niwciu/stm32-build-analyzer/pull/27). Existing workflow. |
| BA-003 | Resolve native tool pairs consistently and treat ELF runtime/load section occupancy as usage evidence for supported ST Clang/GNU/LLVM workflows; use ST region capacities and compare reported usage, with diagnostics. Do not assume MAP, ELF, linker reports, or tool versions are interchangeable. | Draft [#25](https://github.com/niwciu/stm32-build-analyzer/pull/25), validated minimal Hybrid/Newlib/Picolibc fixtures. Pending integration and actual-project feedback. |
| BA-004 | Files View has dynamic real-region columns and is additional to Classic/Table. Avoid counting aliases/overlaps twice; distinguish selected subtotals from whole-image totals, and show unattributed data. | [#17](https://github.com/niwciu/stm32-build-analyzer/issues/17), [#23](https://github.com/niwciu/stm32-build-analyzer/pull/23). Pending review/integration; cross-adapter attribution needs proof. |
| BA-005 | Require capability-aware MAP-only support for IAR/Keil; parser existence does not prove complete MAP-only discovery or UI support. | [#13](https://github.com/niwciu/stm32-build-analyzer/issues/13), [revised roadmap](https://github.com/niwciu/stm32-build-analyzer/blob/feature/24-st-arm-clang-support/ToDo/embedded-build-analyzer-v1.2.0-roadmap.md). #13 closed as not planned standalone; requirements moved to [#26](https://github.com/niwciu/stm32-build-analyzer/discussions/26); not released. |
| BA-006 | Restore strict audit after #18; until integrated, the recorded v1.1.9 development baseline is a temporary gate, not evidence of full security clearance. Runtime audit stays strict. Never hide new findings. | [Current CI](../../.github/workflows/ci.yml), [#18](https://github.com/niwciu/stm32-build-analyzer/issues/18), [#23](https://github.com/niwciu/stm32-build-analyzer/pull/23). |
| BA-007 | Historical proposal: independent stable patch with a standard dismissible startup notification, campaign persistence and explicit click for navigation. | Superseded by BA-010 after maintainer review; not released. Historical notification [CI #52092668128](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52092668128), [Discussion #26](https://github.com/niwciu/stm32-build-analyzer/discussions/26), [#27](https://github.com/niwciu/stm32-build-analyzer/pull/27). |
| BA-008 | Native tools must respect trusted workspace rules, bounded execution, explicit path/pair selection, and actionable diagnostics. Failed or incomplete analysis must not look like valid zero usage. | [README](../../README.md), [changelog](../../CHANGELOG.md). Existing stable behavior. |
| BA-009 | Real fixtures need source, toolchain/version, generation and provenance/redistribution record; distribute no vendor tools. Test output is not an official release. | [#25](https://github.com/niwciu/stm32-build-analyzer/pull/25), [release procedure](../../.github/RELEASE.md). |
| BA-010 | Keep the community invite as an independent stable patch, but place the one-time accessible banner inside the actual analyzer view (Classic and Table). Persist the campaign state after a valid first-render acknowledgement with a local, exclusive file claim and atomic seen marker plus extension global state. Coordinate concurrent windows that share the same profile storage, disregard stale acknowledgements and preserve explicit Join intent if persistence fails. Never activate on startup, open the panel automatically, open external links without an explicit click, collect telemetry or upload data automatically. This avoids disrupting unrelated VS Code work. | Supersedes BA-007. Merged [#27](https://github.com/niwciu/stm32-build-analyzer/pull/27), banner design approved; reviewed final head `baff61a2`, [CI #52097605739](https://github.com/niwciu/stm32-build-analyzer/actions/runs/52097605739) passed and independent review accepted with no blockers. Maintainer approved and [v1.1.11](https://github.com/niwciu/stm32-build-analyzer/releases/tag/v1.1.11) released on all three channels; exact stable CI and checksums recorded in [STATUS.md](STATUS.md). |

**BA-010 applicability:** single display is coordinated within a common file-backed VS Code
profile, not across different profiles, separate installations or devices. The
storage path must be absolute and file-backed; an authority-free native-desktop
`vscode-userdata` URI is accepted only when local (not remote). Skip the optional
banner if atomic coordination is unavailable. An abandoned claim after a crash
or failed marker rename is intentionally not expired, preventing repeat offers
at the cost of a possible skipped invitation. The user can still follow an
explicitly clicked Join link after storage failure. Real smoke coverage is for
the tested desktop host; do not infer support for every remote or virtualized
environment.

When changing a durable decision, append the new decision/date, reason,
trade-off, evidence and the superseded ID. Record unresolved product and
release decisions as pending; never convert a proposal into an approval by
changing this ledger alone.
