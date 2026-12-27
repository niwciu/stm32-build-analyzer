import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createDefaultDetectionRegistry } from '../analysis/DetectionRegistry';
import { LlvmToolPairResolver } from '../process/ToolResolver';
import { LlvmAdapter } from '../toolchains/llvm/LlvmAdapter';
import type { ToolRunResult } from '../process/ToolRunner';

const configured = path.posix.join('/', 'configured-toolchain');
const firstPath = path.posix.join('/', 'first-path');
const secondPath = path.posix.join('/', 'second-path');
const exes = (directory: string, names: string[], extension = '') =>
  names.map(name => path.posix.join(directory, name + extension));

suite('ST LLVM tool pair resolution', () => {
  function resolver(
    files: string[], directory = configured, search = [firstPath, secondPath].join(':')
  ): LlvmToolPairResolver {
    return new LlvmToolPairResolver(directory, 'linux', search, value => files.includes(value));
  }

  test('uses the configured ST native pair instead of generic tools on PATH', () => {
    const tools = resolver([
      ...exes(configured, ['starm-objdump', 'starm-nm']),
      ...exes(firstPath, ['llvm-objdump', 'llvm-nm']),
    ]);
    assert.deepStrictEqual(tools.resolve('llvm-objdump'), {
      command: path.posix.join(configured, 'starm-objdump'),
      toolName: 'starm-objdump',
      configuredCandidate: path.posix.join(configured, 'starm-objdump'),
      source: 'configured-directory',
    });
    assert.strictEqual(tools.resolve('llvm-nm').command, path.posix.join(configured, 'starm-nm'));
  });

  test('retains the configured generic pair when ST also exists on PATH', () => {
    const tools = resolver([
      ...exes(configured, ['llvm-objdump', 'llvm-nm']),
      ...exes(firstPath, ['starm-objdump', 'starm-nm']),
    ]);
    assert.strictEqual(tools.resolve('llvm-objdump').toolName, 'llvm-objdump');
    assert.strictEqual(tools.resolve('llvm-nm').command, path.posix.join(configured, 'llvm-nm'));
  });

  test('uses a complete PATH pair rather than mixing configured and PATH tools', () => {
    const tools = resolver([
      ...exes(configured, ['llvm-objdump']),
      ...exes(firstPath, ['llvm-nm']),
      ...exes(secondPath, ['starm-objdump', 'starm-nm']),
    ]);
    assert.strictEqual(tools.resolve('llvm-objdump').command, path.posix.join(secondPath, 'starm-objdump'));
    assert.strictEqual(tools.resolve('llvm-nm').command, path.posix.join(secondPath, 'starm-nm'));
    assert.strictEqual(tools.resolve('llvm-nm').source, 'path');
  });

  test('keeps a partial pair confined to one directory and tool family', () => {
    const tools = resolver([
      ...exes(configured, ['starm-objdump', 'llvm-nm']),
      ...exes(firstPath, ['starm-nm']),
    ]);
    assert.strictEqual(tools.resolve('llvm-objdump').command, path.posix.join(configured, 'starm-objdump'));
    // Absolute command will fail with ENOENT, not use another installation's nm.
    assert.strictEqual(tools.resolve('llvm-nm').command, path.posix.join(configured, 'starm-nm'));
    assert.strictEqual(tools.resolve('llvm-nm').toolName, 'starm-nm');
  });

  test('honors PATH ordering and selects an ST pair in one entry', () => {
    const tools = resolver([
      ...exes(firstPath, ['starm-objdump', 'starm-nm']),
      ...exes(secondPath, ['llvm-objdump', 'llvm-nm']),
    ], '');
    assert.strictEqual(tools.resolve('llvm-objdump').command, path.posix.join(firstPath, 'starm-objdump'));
    assert.strictEqual(tools.resolve('llvm-nm').command, path.posix.join(firstPath, 'starm-nm'));
  });

  test('prefers the configured Windows directory even when another pair is on PATH', () => {
    const winConfigured = path.win32.join('D:\\', 'ST tools', 'bin');
    const winPath = path.win32.join('C:\\', 'LLVM tools', 'bin');
    const nativeFiles = ['starm-objdump.exe', 'starm-nm.exe']
      .map(name => path.win32.join(winConfigured, name));
    const genericFiles = ['llvm-objdump.exe', 'llvm-nm.exe']
      .map(name => path.win32.join(winPath, name));
    const tools = new LlvmToolPairResolver(
      winConfigured, 'win32', winPath,
      value => [...nativeFiles, ...genericFiles].includes(value)
    );
    assert.strictEqual(tools.resolve('llvm-objdump').command, nativeFiles[0]);
    assert.strictEqual(tools.resolve('llvm-nm').configuredCandidate, nativeFiles[1]);
  });

  test('checks .exe names and semicolon PATH separation on Windows', () => {
    const winFirst = path.win32.join('C:\\', 'GNU tools', 'bin');
    const winSecond = path.win32.join('D:\\', 'ST tools', 'bin');
    const files = ['starm-objdump.exe', 'starm-nm.exe']
      .map(name => path.win32.join(winSecond, name));
    const tools = new LlvmToolPairResolver(
      '', 'win32', `${winFirst};"${winSecond}"`, value => files.includes(value)
    );
    assert.strictEqual(tools.resolve('llvm-objdump').command, files[0]);
    assert.strictEqual(tools.resolve('llvm-nm').command, files[1]);
  });
});

suite('ST LLVM detection and adapter identity', () => {
  let directory: string;
  setup(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), 'st-llvm-tools-')); });
  teardown(() => fs.rmSync(directory, { recursive: true, force: true }));

  function artifacts(mapContent: string) {
    const mapPath = path.join(directory, 'starm-clang-build.map');
    const executablePath = path.join(directory, 'firmware.elf');
    const header = Buffer.alloc(64);
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]).copy(header);
    header.writeUInt16LE(40, 18);
    fs.writeFileSync(mapPath, mapContent);
    fs.writeFileSync(executablePath, header);
    return { mapPath, executablePath, workspaceFolder: directory, linkerScriptPaths: [] };
  }

  const registry = () => createDefaultDetectionRegistry({
    configuredToolNames: ['arm-none-eabi-objdump', 'starm-objdump', 'starm-nm'],
    toolAvailability: { isAvailable: async () => true },
  });

  test('selects ST linker output as LLVM even with GNU tools installed', async () => {
    const report = await registry().detect(artifacts(
      'STMicroelectronics Memory Configuration\n\nName Origin Length Bytes-Used %age-Used Attributes\nFLASH 0x8000000 0x80000 0xb8 0% rx\n\n VMA LMA Size Align Out In Symbol\n'
    ));
    assert.strictEqual(report.status, 'detected');
    if (report.status !== 'detected') {
      return;
    }
    assert.strictEqual(report.detection.toolchainId, 'llvm');
    assert.ok(report.detection.evidence.some(item => item.description.includes('STMicroelectronics')));
  });

  test('selects GNU for Hybrid independent of compiler-path and tool availability', async () => {
    const report = await registry().detect(artifacts(
      'Memory Configuration\nFLASH 0x8000000 0x80000 xr\n\nLinker script and memory map\nLOAD /opt/st-arm-clang/firmware.o\n'
    ));
    assert.strictEqual(report.status, 'detected');
    if (report.status === 'detected') {
      assert.strictEqual(report.detection.toolchainId, 'gnu-arm-none-eabi');
    }
  });

  test('reports ST linker occupancy mismatch but retains the actual ELF-derived usage', async () => {
    const files = exes(configured, ['starm-objdump', 'starm-nm']);
    const adapter = new LlvmAdapter(configured, false, {
      toolResolver: new LlvmToolPairResolver(configured, 'linux', '', value => files.includes(value)),
      toolRunner: async (_command, args) => ({
        stdout: Buffer.from(args[0] === '-h'
          ? '  1 .text 00000010 08000000 08000000 TEXT\n'
          : ''),
        stderr: Buffer.alloc(0),
        status: 0,
        signal: null,
      }),
    });
    const set = artifacts(
      'STMicroelectronics Memory Configuration\n\n'
      + 'Name Origin Length Bytes-Used %age-Used Attributes\n'
      + 'FLASH 0x8000000 0x80000 0xb8 0% rx\n\n'
      + 'VMA LMA Size Align Out In Symbol\n'
    );
    const analysis = await adapter.analyze(set);
    assert.strictEqual(analysis.regions[0].used, 16);
    assert.strictEqual(analysis.warnings.length, 1);
    assert.strictEqual(analysis.warnings[0].code, 'ANALYSIS_PARTIAL');
    assert.match(analysis.warnings[0].message, /184 bytes.*16 bytes/);
  });

  test('uses native names consistently in validation, invocation and provenance', async () => {
    const files = exes(configured, ['starm-objdump', 'starm-nm']);
    const calls: string[] = [];
    const result = (stdout = ''): ToolRunResult => ({
      stdout: Buffer.from(stdout), stderr: Buffer.alloc(0), status: 0, signal: null,
    });
    const adapter = new LlvmAdapter(configured, false, {
      toolResolver: new LlvmToolPairResolver(configured, 'linux', '', value => files.includes(value)),
      toolRunner: async (command, args) => {
        calls.push(command);
        return result(args[0] === '--version' ? 'ST LLVM 23.1.0' : '');
      },
      mapParser: { parseFile: () => [] },
      binutilsParser: { parseSections: () => {}, parseSymbols: () => {} },
    });
    const set = artifacts('VMA LMA Size Align Out In Symbol');
    const environment = await adapter.validateEnvironment(set);
    assert.strictEqual(environment.status, 'valid');
    assert.deepStrictEqual(environment.tools.map(tool => tool.name), ['starm-objdump', 'starm-nm']);
    const analysis = await adapter.analyze(set);
    assert.deepStrictEqual(calls, [...files, ...files]);
    assert.deepStrictEqual(analysis.provenance.toolInvocations.map(item => item.tool),
      ['starm-objdump', 'starm-nm']);
    assert.deepStrictEqual(analysis.provenance.toolInvocations.map(item => item.executablePath), files);
  });
});
