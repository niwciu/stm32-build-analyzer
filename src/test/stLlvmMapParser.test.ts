import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getStMapReportedUsed, LlvmLldMapParser } from '../toolchains/llvm/LlvmLldMapParser';

const ST_TITLE = 'STMicroelectronics Memory Configuration';
const ST_HEADER = 'Name     Origin   Length   Bytes-Used %age-Used Attributes';
const LLD_HEADER = '     VMA      LMA     Size Align Out     In      Symbol';
const FLASH_ROW = 'FLASH 0x8000000 0x080000 0x0000b8        0%  rx';
const RAM_ROW = 'RAM 0x20000000 0x018000 0x000024        0%  rwx';

suite('ST LLD memory configuration', () => {
  let temporaryDirectory: string;
  let mapPath: string;
  let linkerPath: string;
  const parser = new LlvmLldMapParser();

  setup(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'st-llvm-map-'));
    mapPath = path.join(temporaryDirectory, 'firmware.map');
    linkerPath = path.join(temporaryDirectory, 'firmware.ld');
  });

  teardown(() => fs.rmSync(temporaryDirectory, { recursive: true, force: true }));

  function writeMap(rows: string[], header = ST_HEADER): void {
    fs.writeFileSync(mapPath, [ST_TITLE, '', header, ...rows, '', LLD_HEADER,
      ' 8000000 8000000 8 4 .isr_vector', ''].join('\r\n'), 'utf8');
  }

  function writeLinker(rows: string[]): void {
    fs.writeFileSync(linkerPath, ['MEMORY {', ...rows, '}', ''].join('\n'), 'utf8');
  }

  test('uses the ST table without a linker script and keeps linker usage separate from ELF usage', () => {
    writeMap([FLASH_ROW, RAM_ROW]);
    const regions = parser.parseFile(mapPath);
    assert.deepStrictEqual(regions, [
      { name: 'FLASH', startAddress: 0x08000000, size: 512 * 1024, used: 0, sections: [] },
      { name: 'RAM', startAddress: 0x20000000, size: 96 * 1024, used: 0, sections: [] },
    ]);
    assert.deepStrictEqual(regions.map(getStMapReportedUsed), [184, 36]);
    regions[0].used = 180;
    assert.strictEqual(getStMapReportedUsed(regions[0]), 184);
  });

  test('accepts a matching literal script and ignores unused unrelated declarations', () => {
    writeMap([FLASH_ROW, RAM_ROW]);
    writeLinker([
      '  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 512K',
      '  RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 96K',
      '  EXTERNAL : ORIGIN = EXTERNAL_BASE, LENGTH = EXTERNAL_SIZE',
    ]);
    assert.strictEqual(parser.parseFile(mapPath, [linkerPath]).length, 2);
  });

  test('accepts computed script declarations when the concrete ST table is present', () => {
    writeMap([FLASH_ROW, RAM_ROW]);
    writeLinker([
      '  FLASH : ORIGIN = FLASH_BASE + OFFSET, LENGTH = TOTAL_SIZE - OFFSET',
      '  RAM : ORIGIN = 0x20000000, LENGTH = RAM_SIZE',
    ]);
    assert.strictEqual(parser.parseFile(mapPath, [linkerPath])[0].size, 0x80000);
  });

  test('rejects a conflicting literal script capacity or origin even with a computed counterpart', () => {
    writeMap([FLASH_ROW, RAM_ROW]);
    writeLinker(['  RAM : ORIGIN = RAM_BASE, LENGTH = 64K']);
    assert.throws(() => parser.parseFile(mapPath, [linkerPath]), /RAM.*conflicts with literal MEMORY/);
    writeLinker(['  FLASH : ORIGIN = 0x08004000, LENGTH = FLASH_SIZE']);
    assert.throws(() => parser.parseFile(mapPath, [linkerPath]), /FLASH.*conflicts with literal MEMORY/);
  });

  test('skips the default catch-all memory region', () => {
    writeMap([FLASH_ROW, '*default* 0x0 0xffffffffffffffff 0x0 0%', RAM_ROW]);
    assert.deepStrictEqual(parser.parseFile(mapPath).map(region => region.name), ['FLASH', 'RAM']);
  });

  test('allows adjacent ranges and zero-length unused regions without creating an overlap', () => {
    writeMap(['RAM 0x2000 0x100 0x20 13% rw', 'RAM2 0x2100 0x100 0 0% rw',
      'EMPTY 0x2050 0x0 0x0 0%']);
    assert.deepStrictEqual(parser.parseFile(mapPath).map(region => region.name), ['RAM', 'RAM2', 'EMPTY']);
  });

  test('rejects invalid rows rather than falling back to an otherwise valid script', () => {
    writeLinker(['  FLASH : ORIGIN = 0x08000000, LENGTH = 512K']);
    for (const row of [
      'FLASH 0xNOPE 0x080000 0 0% rx',
      'FLASH 0x8000000 0x080000 -1 0% rx',
      'FLASH 0x8000000 0x080000 0 0% rx extra',
    ]) {
      writeMap([row]);
      assert.throws(() => parser.parseFile(mapPath, [linkerPath]), /malformed region row/);
    }
    writeMap([FLASH_ROW], 'Name Origin Length Attributes');
    assert.throws(() => parser.parseFile(mapPath, [linkerPath]), /unsupported memory table columns/);
  });

  test('rejects missing native LLD header even with an ST table', () => {
    fs.writeFileSync(mapPath, [ST_TITLE, ST_HEADER, FLASH_ROW].join('\n'));
    assert.throws(() => parser.parseFile(mapPath), /native LLD VMA/);
  });

  test('rejects duplicate names and table markers', () => {
    writeMap([FLASH_ROW, FLASH_ROW]);
    assert.throws(() => parser.parseFile(mapPath), /duplicate region "FLASH"/);
    writeMap([FLASH_ROW, ST_TITLE, RAM_ROW]);
    assert.throws(() => parser.parseFile(mapPath), /duplicate STMicroelectronics/);
  });

  test('rejects overlap, unsafe numbers or address ranges, and reported usage above capacity', () => {
    writeMap(['A 0x100 0x100 0 0% rx', 'B 0x180 0x100 0 0% rw']);
    assert.throws(() => parser.parseFile(mapPath), /overlapping regions/);
    writeMap(['A 0x20000000000000 0x100 0 0% rx']);
    assert.throws(() => parser.parseFile(mapPath), /invalid origin literal/);
    writeMap(['A 0x1ffffffffffff0 0x100 0 0% rx']);
    assert.throws(() => parser.parseFile(mapPath), /safe integer precision/);
    writeMap(['A 0x100 0x100 0x101 100% rx']);
    assert.throws(() => parser.parseFile(mapPath), /reported usage exceeds capacity/);
    writeMap(['A 0x100 0x100 0x100 101% rx']);
    assert.throws(() => parser.parseFile(mapPath), /reported usage exceeds capacity/);
  });

  test('rejects a zero-capacity table or a table with no explicit regions', () => {
    writeMap(['EMPTY 0x1000 0 0 0% rx']);
    assert.throws(() => parser.parseFile(mapPath), /no usable memory regions/);
    writeMap([]);
    assert.throws(() => parser.parseFile(mapPath), /no usable memory regions/);
  });

  test('retains the plain LLVM path, requiring a materialized linker script', () => {
    fs.writeFileSync(mapPath, `${LLD_HEADER}\n`, 'utf8');
    assert.throws(() => parser.parseFile(mapPath), /requires a linker script/);
    writeLinker(['  FLASH : ORIGIN = 0x8000000, LENGTH = 512K']);
    const [region] = parser.parseFile(mapPath, [linkerPath]);
    assert.strictEqual(region.size, 512 * 1024);
    assert.strictEqual(getStMapReportedUsed(region), undefined);
  });
});
