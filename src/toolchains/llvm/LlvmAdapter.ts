import {
  GnuBinutilsAdapter,
  GnuBinutilsAdapterDefinition,
  GnuBinutilsAdapterDependencies,
} from '../gnu/GnuBinutilsAdapter';
import { LlvmToolPairResolver } from '../../process/ToolResolver';
import {
  ANALYSIS_DIAGNOSTIC_CODES,
  AnalysisDiagnostic,
  createAnalysisDiagnostic,
} from '../../analysis/diagnostics';
import type { GnuRegion } from '../gnu/GnuBinutilsParser';
import { getStMapReportedUsed, LlvmLldMapParser } from './LlvmLldMapParser';
import { LlvmObjectParser } from './LlvmObjectParser';

export type LlvmAdapterDependencies = GnuBinutilsAdapterDependencies;

/** LLVM ELF adapter for native LLD MAP and LLVM object-tool output. */
export class LlvmAdapter extends GnuBinutilsAdapter {
  readonly toolchainId = 'llvm' as const;
  protected readonly definition: GnuBinutilsAdapterDefinition = {
    displayName: 'LLVM/Clang Embedded',
    targetArchitecture: 'LLVM ELF target',
    objdumpTool: 'llvm-objdump',
    nmTool: 'llvm-nm',
    logLabel: 'LLVM Adapter',
    temporaryDirectoryPrefix: 'embedded-build-analyzer-llvm-',
  };

  constructor(
    toolchainPath: string,
    debug: boolean = false,
    dependencies: LlvmAdapterDependencies = {}
  ) {
    super(toolchainPath, debug, {
      ...dependencies,
      toolResolver: dependencies.toolResolver ?? new LlvmToolPairResolver(toolchainPath),
      mapParser: dependencies.mapParser ?? new LlvmLldMapParser(),
      binutilsParser: dependencies.binutilsParser ?? new LlvmObjectParser(debug),
    });
  }

  protected validateSectionUsage(
    regions: readonly GnuRegion[],
    mapPath: string
  ): readonly AnalysisDiagnostic[] {
    return regions.flatMap(region => {
      const reportedUsed = getStMapReportedUsed(region);
      if (reportedUsed === undefined || reportedUsed === region.used) {
        return [];
      }
      return [createAnalysisDiagnostic({
        code: ANALYSIS_DIAGNOSTIC_CODES.ANALYSIS_PARTIAL,
        severity: 'warning',
        message: `ST MAP reports ${reportedUsed} bytes used in ${region.name}, `
          + `while ELF sections account for ${region.used} bytes. Alignment or gaps may explain the difference; ELF-derived usage is shown.`,
        toolchainId: this.toolchainId,
        artifactPath: mapPath,
        remediation: 'Verify the MAP and ELF are from the same build and check linker alignment or reserved ranges.',
      })];
    });
  }
}
