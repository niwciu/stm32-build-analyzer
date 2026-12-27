import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createDefaultAnalysisOrchestrator } from '../analysis/AnalysisOrchestrator';
import type { BuildAnalysisResult, KnownToolchainId } from '../analysis/contracts';
import type { ToolRunner } from '../process/ToolRunner';
import { getToolFilename } from '../process/ToolResolver';
import { loadToolchainFixtures, ToolchainFixture } from './fixtures/fixtureLoader';

const fixtures = loadToolchainFixtures().filter(fixture =>
  fixture.manifest.id.startsWith('starm-clang-'));
assert.strictEqual(fixtures.length, 3, 'Expected authentic ST hybrid, Newlib and Picolibc fixtures');

interface Expected {
  regions: Array<{ name: string; startAddress: number; size: number; used: number }>;
  symbols: Record<string, number>;
  warnings: unknown[];
}

function artifacts(fixture: ToolchainFixture, useScript: boolean) {
  return {
    mapPath: fixture.inputPaths.map,
    executablePath: fixture.inputPaths.executable,
    linkerScriptPaths: useScript ? [fixture.inputPaths.linkerScript] : [],
    workspaceFolder: fixture.caseDirectory,
  };
}

function assertAnalysis(result: BuildAnalysisResult, fixture: ToolchainFixture) {
  if (result.status !== 'success') {
    assert.fail(`${fixture.manifest.id}: ${JSON.stringify(result)}`);
  }
  const expected = fixture.expected as Expected;
  assert.strictEqual(result.detection.toolchainId, fixture.manifest.toolchain as KnownToolchainId);
  assert.deepStrictEqual(result.analysis.regions.map(({ name, startAddress, size, used }) =>
    ({ name, startAddress, size, used })), expected.regions);
  const symbols = result.analysis.regions.flatMap(region => region.sections)
    .flatMap(section => section.symbols);
  for (const [name, size] of Object.entries(expected.symbols)) {
    assert.strictEqual(symbols.find(symbol => symbol.name === name)?.size, size, name);
  }
  assert.deepStrictEqual(result.analysis.warnings, expected.warnings);
  const prefix = fixture.manifest.toolchain === 'llvm' ? 'starm-' : 'arm-none-eabi-';
  assert.deepStrictEqual(result.analysis.provenance.toolInvocations.map(invocation =>
    path.basename(invocation.executablePath).replace(/\.exe$/i, '')),
  [`${prefix}objdump`, `${prefix}nm`]);
}

suite('Genuine ST Arm Clang integration', () => {
  let toolsDirectory: string;
  setup(() => {
    toolsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'starm-fixture-tools-'));
  });
  teardown(() => fs.rmSync(toolsDirectory, { recursive: true, force: true }));

  for (const fixture of fixtures) {
    for (const useScript of [false, true]) {
      test(`${fixture.manifest.id}, ${useScript ? 'with' : 'without'} linker script`, async () => {
        // Replayed real vendor stdout, never execute a checked-in fixture binary.
        const prefix = fixture.manifest.toolchain === 'llvm' ? 'starm-' : 'arm-none-eabi-';
        for (const tool of ['objdump', 'nm']) {
          fs.writeFileSync(path.join(toolsDirectory, getToolFilename(prefix + tool)), '', { mode: 0o755 });
        }
        const runner: ToolRunner = async (command, args) => {
          const basename = path.basename(command).replace(/\.exe$/i, '');
          assert.ok([`${prefix}objdump`, `${prefix}nm`].includes(basename), command);
          const output = args[0] === '--version' ? 'ST toolchain test fixture output' :
            fs.readFileSync(fixture.inputPaths[basename.endsWith('objdump') ? 'objdumpStdout' : 'nmStdout'], 'utf8');
          return { stdout: Buffer.from(output), stderr: Buffer.alloc(0), status: 0, signal: null };
        };
        const result = await createDefaultAnalysisOrchestrator({
          toolchainPath: toolsDirectory,
          adapterDependencies: { llvm: { toolRunner: runner }, gnuArm: { toolRunner: runner } },
        }).analyze(artifacts(fixture, useScript));
        assertAnalysis(result, fixture);
      });
    }

    test(`live native tools: ${fixture.manifest.id}`, async function () {
      const root = fixture.manifest.toolchain === 'llvm' ?
        process.env.STARM_CLANG_ROOT : process.env.STARM_GNU_ROOT;
      if (!root) { this.skip(); return; }
      const result = await createDefaultAnalysisOrchestrator({
        toolchainPath: path.join(root, 'bin'),
      }).analyze(artifacts(fixture, false));
      assertAnalysis(result, fixture);
    });
  }
});
