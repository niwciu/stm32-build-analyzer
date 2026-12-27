# Embedded Build Analyzer — v1.2.0 roadmap and release gates

**Status snapshot: 2026-12-27.** This is a proposed execution order and status
review of [the original implementation plan](embedded-build-analyzer-implementation-plan.md),
[the support matrix](../README.md), and the [pre-release checklist](../docs/pre-release-checklist-v1.2.0.md).
The development base is `feature/multi_toolchain` at `2979937` (PR [#22](https://github.com/niwciu/stm32-build-analyzer/pull/22)).
The last stable release is `v1.1.10`. Version `1.2.0` is still an opt-in
pre-release candidate, not an already published release. Approval of this
roadmap is not approval to implement all subsequent phases, merge, or publish.

## 1. What is already implemented on the development base

| Original phase | Status on `feature/multi_toolchain` | Evidence / limits |
| --- | --- | --- |
| 0–1: baseline, fixture framework, adapter architecture and UI integration | Implemented | Shared analysis contracts, structured detection/diagnostics/provenance, process runner, registry and orchestrator, GNU Arm adapter, recursive fixtures, existing provider and view-model integration. GNU Arm behavior is regression-tested. |
| 2: shared GNU and RISC-V | Implemented for verified formats | Real RV32IMAC artifact (GNU Binutils 2.42); no general claim for all RISC-V compilers/linker formats. |
| 3: GNU Xtensa | Implemented for verified Espressif targets | Real ESP32, ESP32-S2 and ESP32-S3 artifacts (GCC 16.1.0 / Binutils 2.46); other Xtensa SDKs and configurations are not automatically supported. |
| 4: native LLVM/LLD | Implemented for verified formats; ST-specific work is in progress | Real Cortex-M4 LLVM 18.1.3. Plain native LLD needs a materialized linker script with literal region limits; the ST extension is described below. |
| 5: Keil/Arm Compiler | Adapter implemented; coverage limited | Real armlink 5.06 update 5 report, partial reporting where regions are missing; Arm Compiler 6.21 synthetic format remains experimental. |
| 6: IAR Arm | Adapter implemented; coverage and MAP-only workflow still incomplete | Real ILINK 7.80.1.28 report; synthetic 9.50.1 experimental. No broad XLINK or ILINK version support claim. |
| 7: versioned adapter API | Built-in API v1 implemented | [Adapter API v1](../docs/adapter-api-v1.md) is not an external plugin API; third-party runtime registration remains deferred. |
| 8: pre-release preparation | Drafted, not released | Existing identity and `1.2.0` metadata, release checklist, verified #16 layout fixes. PR #22 records green Linux/Windows CI (315 tests each), production/VSIX validation, clean runtime audit, and a reviewed temporary development audit baseline. |
| 9: rebranding | Deferred, not approved for this release | Separate product/marketing decision after architecture and support claims are verified. |

## 2. Approved current work — ST Arm Clang [#24](https://github.com/niwciu/stm32-build-analyzer/issues/24)

**Implementation and local verification completed; CI/review pending** on `feature/24-st-arm-clang-support`, based on `feature/multi_toolchain`.
The report says only that the extension cannot read the MAP file; it does not
establish whether an earlier version worked or which ST linker mode is in use.

Real STM32G474RE firmware has been built using ST Arm Clang 23.1.0 in all three modes:

| Mode | Actual artifacts / analysis path | Independently checked reference |
| --- | --- | --- |
| `STARM_HYBRID` | GNU linker MAP/ELF; GNU Arm adapter with matching GNU tools | FLASH 176 B; RAM 36 B |
| `STARM_NEWLIB` | ST LLD MAP/ELF; LLVM adapter with native `starm-objdump` / `starm-nm` | FLASH 184 B; RAM 36 B |
| `STARM_PICOLIBC` | ST LLD MAP/ELF; LLVM adapter with native `starm-objdump` / `starm-nm` | FLASH 184 B; RAM 36 B |

All have FLASH capacity 524288 B and RAM capacity 98304 B. The freestanding
fixture does not link libc and does not prove all CubeMX projects, real libc-heavy
applications, LTO/debug options or older/newer ST versions work. The initial
native ST object-tool check needed temporary name aliases; the implementation
removes that requirement through normal tool resolution. ST's concrete
`STMicroelectronics Memory Configuration` supplies region bounds directly;
plain LLVM still requires its existing materialized linker script. Keep ELF
runtime/load section calculations as the usage source, cross-check ST-reported
usage with diagnostics, and validate optional literal linker declarations.

- [x] Generate lawful minimal real Hybrid/Newlib/Picolibc fixtures and capture
  compiler/linker commands, ELF, MAP, object-tool output and independent expectations.
- [x] Implement and exercise ST region-table parsing with/without a linker script,
  including malformed/duplicate/overflow/overlap and ordinary LLVM regression cases.
- [x] Complete native tool resolution/detection, production-orchestrator and
  real-fixture integration checks for all three modes; retain GNU/LLVM behavior.
  Local verification: 326 regression tests (including three native live ST
  cases), compile/lint/production build and VSIX validation passed. Runtime audit
  zero; 30 existing dev-only findings remain within the reviewed #18 baseline.
- [ ] Complete Linux/Windows CI, build/lint/audit policy and VSIX validation;
  review the PR against `feature/multi_toolchain` (no auto-merge).
- [ ] After CI is green and the maintainer authorizes distribution/contact,
  provide the exact test VSIX and ask the #24 reporter to confirm their actual
  linker version/mode and dimensions against their project, without requiring
  proprietary MAP/ELF content.

Later ST versions and realistic libc/LTO cases may be added as separate test
fixtures if requested or if reporter results expose a missing case. Never
redistribute the ST toolchain; record provenance and license for each artifact.

## 3. Proposed integration backlog — separate approval per stage

| Priority | Stage | Current state / proposed acceptance criterion |
| --- | --- | --- |
| A | Review and integrate #24 | Finish the approved work above. Maintainer approval is required for merge. Keep issue open until the release containing the verified fix. |
| B | [#17](https://github.com/niwciu/stm32-build-analyzer/issues/17) and [#18](https://github.com/niwciu/stm32-build-analyzer/issues/18) | [PR #23](https://github.com/niwciu/stm32-build-analyzer/pull/23), `feature/17-group-memory-by-file` → `develop`, is open and not merged. It has a green final CI run ([51585312136](https://github.com/niwciu/stm32-build-analyzer/actions/runs/51585312136)): 157 Linux tests, 156 Windows tests + one platform skip, both audits clean, minimum VS Code 1.96 smoke and GNU normal/LTO/UI/VSIX checks. Reporter received a test VSIX on 2026-12-24; no new reply was recorded at review time. Do not duplicate its feature or dependency work. After approval, integrate its changes into the multi-toolchain history, resolve provider/view-model/fixture/API interactions without discarding adapters, and re-run all tests/audits together. Do not merge either PR merely because its individual CI passed. |
| C | Files View across adapters | Preserve Classic/Table, source links, layout and refresh; dynamic columns for actual regions. Show unknown/unattributed quantities explicitly; do not silently reuse GNU MAP-only file attribution for formats that lack equivalent records. Test actual totals, expanded symbols, sort/search/selection/subtotals, RAM runtime and FLASH load image, overlaps/aliases, multi-region builds and incomplete results. Document the exact support level per adapter; if attribution cannot be proven, disable/limit Files View for that adapter rather than infer data. |
| D | IAR MAP-only [#13](https://github.com/niwciu/stm32-build-analyzer/issues/13) | Open; reporter offered examples, maintainer requested them in June, no subsequent reply recorded. **Known implementation gap:** MAP-only IAR/Keil adapters do not need native proprietary tools, but current global artifact validation and provider/discovery require an executable pair before detection. A real stand-alone MAP must reach the right adapter, while GNU/LLVM still require ELF and the user never runs an artifact. This needs an explicit capability-aware discovery/validation/UI stage and regression tests; not part of approved #24. Do not promise this issue is fixed before a genuine `.map`-only workflow is tested. |
| E | Expand real fixture coverage | Prioritize real, legally redistributable Arm Compiler 6.21 (or observed current version) and ILINK 9.50/other actual IAR user formats; retain experimental status until representative real artifacts pass. Supplement GNU Arm normal/LTO and complex region tests with real cross-toolchain fixtures where missing. Additional RISC-V/Xtensa/LLVM target or custom linker variants only when documented and covered. Do not assume different linkers, versions, or XLINK are compatible. No new toolchain implementation/installation/licensing authorized here. |
| F | Integrated release docs, UI and test gate | Update README support matrix, limitations, diagnostics, usage instructions, CHANGELOG/release notes and adapter docs. Verify supported tools, MAP-only cases if implemented, no stale refresh results, untrusted workspace protection, and supported Windows/Linux host behavior. Follow the [pre-release checklist](../docs/pre-release-checklist-v1.2.0.md) in full. |

Stages B–F are proposed, not approved to start automatically. The maintainer
can choose a smaller pre-release scope by explicitly documenting deferred
features/formats and open issues (not by labeling them as verified support).

## 4. Review, pre-release and stable release decisions

1. Each stage has its own focused branch, test evidence, review and maintainer
   approval. Preserve existing `niwciu.stm32-build-analyzer-enhanced`,
   command/settings IDs, supported GNU Arm behavior and backward compatibility.
2. Before any merge, require a clean reviewable diff, regression coverage,
   reproducible fixture manifests, no unsupported format claims, and green CI
   for relevant changes. Integration CI is required when independently green
   branches are combined. Do not hide audit failures: #18 must restore strict
   full and runtime audit gates on the integrated branch, or explicitly document
   any unavoidable blockers and obtain a release decision.
3. For the release candidate, require clean Linux/Windows tests, strict TypeScript,
   lint, webpack production package, VSIX content verification (no sources,
   source maps, tools or fixtures), a minimum-supported VS Code host smoke test,
   and representative real artifacts per claimed supported format.
4. Provide a uniquely identifiable, CI-produced test VSIX to approved external
   reporters after CI. Collect their real-world feedback and document versions
   and results. Neither a test artifact nor a green CI result is a stable release.
5. The existing policy reserves Marketplace opt-in pre-release `1.2.0`
   (`--pre-release`) under the current identity; the intended stable successor
   is `1.2.1`, not another publication of the same version. Publication via
   Marketplace/Open VSX/GitHub, final release contents, and closing issues
   require separate decisions. Ensure distributed packages are identical and
   verified; preserve the released `1.1.10` as the current stable reference
   until a stable successor is approved and published.
6. Rebranding (Phase 9) is a later separately approved task: display labels,
   imagery and listing positioning only after the support matrix is accurate.
   Do not change extension/package identity, public command/settings IDs or
   introduce an external plugin API in the 1.2.0 work.
