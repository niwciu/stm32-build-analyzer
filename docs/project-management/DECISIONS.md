# Decisions and engineering constraints

**Recorded: 2026-12-27.** These decisions summarize existing repository
behavior and reviewed branch proposals. They are not new approvals.

| ID | Decision and rationale | Evidence / status |
| --- | --- | --- |
| BA-001 | Keep the stable extension identity, command/settings IDs, and verified GNU Arm workflows. Changes to analyzer formats must not silently break existing projects. | [README](../../README.md); [multi-toolchain plan](https://github.com/niwciu/stm32-build-analyzer/blob/feature/multi_toolchain/ToDo/embedded-build-analyzer-implementation-plan.md). Accepted design constraint. |
| BA-002 | Separate default stable development (`develop`, `master`) from `feature/multi_toolchain`; isolated feature PRs receive integration testing before release. | [Release procedure](../../.github/RELEASE.md); [#22](https://github.com/niwciu/stm32-build-analyzer/pull/22), [#25](https://github.com/niwciu/stm32-build-analyzer/pull/25), [#27](https://github.com/niwciu/stm32-build-analyzer/pull/27). Existing workflow. |
| BA-003 | Resolve native tool pairs consistently and treat ELF runtime/load section occupancy as usage evidence for supported ST Clang/GNU/LLVM workflows; use ST region capacities and compare reported usage, with diagnostics. Do not assume MAP, ELF, linker reports, or tool versions are interchangeable. | Draft [#25](https://github.com/niwciu/stm32-build-analyzer/pull/25), validated minimal Hybrid/Newlib/Picolibc fixtures. Pending integration and actual-project feedback. |
| BA-004 | Files View has dynamic real-region columns and is additional to Classic/Table. Avoid counting aliases/overlaps twice; distinguish selected subtotals from whole-image totals, and show unattributed data. | [#17](https://github.com/niwciu/stm32-build-analyzer/issues/17), [#23](https://github.com/niwciu/stm32-build-analyzer/pull/23). Pending review/integration; cross-adapter attribution needs proof. |
| BA-005 | Require capability-aware MAP-only support for IAR/Keil; parser existence does not prove complete MAP-only discovery or UI support. | [#13](https://github.com/niwciu/stm32-build-analyzer/issues/13), [revised roadmap](https://github.com/niwciu/stm32-build-analyzer/blob/feature/24-st-arm-clang-support/ToDo/embedded-build-analyzer-v1.2.0-roadmap.md). Open. |
| BA-006 | Restore strict audit after #18; until integrated, the recorded v1.1.9 development baseline is a temporary gate, not evidence of full security clearance. Runtime audit stays strict. Never hide new findings. | [Current CI](../../.github/workflows/ci.yml), [#18](https://github.com/niwciu/stm32-build-analyzer/issues/18), [#23](https://github.com/niwciu/stm32-build-analyzer/pull/23). |
| BA-007 | Community invite is proposed as an independent stable patch: standard dismissible notification, persistent campaign state, user click required to open discussion; no telemetry/upload, and startup must not start analyzer discovery/tool execution. | [Discussion #26](https://github.com/niwciu/stm32-build-analyzer/discussions/26), draft [#27](https://github.com/niwciu/stm32-build-analyzer/pull/27). Not released. |
| BA-008 | Native tools must respect trusted workspace rules, bounded execution, explicit path/pair selection, and actionable diagnostics. Failed or incomplete analysis must not look like valid zero usage. | [README](../../README.md), [changelog](../../CHANGELOG.md). Existing stable behavior. |
| BA-009 | Real fixtures need source, toolchain/version, generation and provenance/redistribution record; distribute no vendor tools. Test output is not an official release. | [#25](https://github.com/niwciu/stm32-build-analyzer/pull/25), [release procedure](../../.github/RELEASE.md). |

When changing a durable decision, append the new decision/date, reason,
trade-off, evidence and the superseded ID. Record unresolved product and
release decisions as pending; never convert a proposal into an approval by
changing this ledger alone.
