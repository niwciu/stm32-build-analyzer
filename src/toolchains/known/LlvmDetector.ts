import {
  DetectorDependencies,
  EvidenceBasedDetector,
} from '../detection/EvidenceBasedDetector';

export class LlvmDetector extends EvidenceBasedDetector {
  readonly toolchainId = 'llvm' as const;

  constructor(dependencies: DetectorDependencies = {}) {
    super({
      contentRules: [
        {
          pattern: /^STMicroelectronics Memory Configuration[ \t]*\r?$/mi,
          description: 'STMicroelectronics LLVM linker MAP memory configuration.',
          weight: 0.9,
        },
        {
          pattern: /(?:\bLinker\s*:\s*LLD\b|\bLLD\s+\d+(?:\.\d+)+)/i,
          description: 'LLVM LLD producer marker.',
          weight: 0.7,
        },
        {
          pattern: /^\s*VMA\s+LMA\s+Size\s+Align\s+Out\s+In\s+Symbol\s*$/mi,
          description: 'LLVM LLD native MAP column header.',
          weight: 0.65,
        },
        {
          // A GNU MAP from STARM_HYBRID can mention Clang (the compiler).
          // Do not mistake such paths for evidence about its actual linker.
          pattern: /^(?![\s\S]*(?:^|\n)Memory Configuration[ \t]*\r?\n[\s\S]*(?:^|\n)Linker script and memory map[ \t]*(?:\r?\n|$))[\s\S]*\b(?:clang|ld\.lld)(?:\.exe)?\b/i,
          description: 'LLVM compiler or linker marker.',
          weight: 0.55,
        },
      ],
      fileNameRules: [{
        pattern: /(?:^|[-_.])(?:clang|llvm|lld)(?:[-_.]|$)/i,
        description: 'Artifact filename contains an LLVM toolchain hint.',
        weight: 0.1,
      }],
      toolNames: ['ld.lld', 'clang', 'llvm-objdump', 'llvm-nm', 'starm-lld', 'starm-clang', 'starm-objdump', 'starm-nm'],
    }, dependencies);
  }
}
