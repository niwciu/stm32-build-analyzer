import * as assert from 'assert';
import { Region } from '../models';
import { attachFileContributions, groupByFile, parseMapContributions } from '../utils/fileMemory';

const MAP = `Discarded input sections
 .text.dead 0x08000000 0x100 dead.o
Memory Configuration
FLASH 0x08000000 0x10000
RAM 0x20000000 0x2000
Linker script and memory map
.text 0x08000000 0x20
 .text.main
                0x08000000 0x10 build/main.c.o
 .text.uart     0x08000010 0xc build/drivers/uart.o
 *fill*         0x0800001c 0x4
.data
                0x20000000 0x8 load address 0x08000020
 .data.count    0x20000000 0x4 build/main.c.o
 .data.uart     0x20000004 0x4 build/drivers/uart.o
.bss 0x20000008 0xc
 .bss.buf       0x20000008 0x8 build/drivers/uart.o
 COMMON         0x20000010 0x4 build/main.c.o
.external 0x90000000 0x4
 .external      0x90000000 0x4 lib/a.a(member.o)
Cross Reference Table
.text 0x08000000 0x20
 .text.fake 0x08000000 0x20 fake.o
`;

function fixture(): Region[] {
    return [
        { name: 'FLASH', startAddress: 0x08000000, size: 0x10000, used: 40, sections: [
            { name: '.text', startAddress: 0x08000000, loadAddress: 0x08000000, size: 32, symbols: [
                { name: 'main', startAddress: 0x08000000, size: 16, path: '/src/main.c', row: 10 },
                { name: 'main_alias', startAddress: 0x08000000, size: 16, path: '/src/main.c', row: 10 },
                { name: 'uart', startAddress: 0x08000010, size: 12, path: '/src/uart.c', row: 4 },
            ] },
            { name: '.data', startAddress: 0x08000020, loadAddress: 0x08000020, size: 8, symbols: [] },
        ] },
        { name: 'RAM', startAddress: 0x20000000, size: 0x2000, used: 20, sections: [
            { name: '.data', startAddress: 0x20000000, loadAddress: 0x08000020, size: 8, symbols: [] },
            { name: '.bss', startAddress: 0x20000008, loadAddress: 0x20000008, size: 12, symbols: [] },
        ] },
        { name: 'CUSTOM', startAddress: 0x90000000, size: 0x100, used: 4, sections: [
            { name: '.external', startAddress: 0x90000000, loadAddress: 0x90000000, size: 4, symbols: [] },
        ] },
    ];
}

suite('File memory grouping', () => {
    test('parses wrapped output/input names, archive members and COMMON; excludes discarded and cross reference', () => {
        const outputs = parseMapContributions(MAP);
        assert.strictEqual(outputs.length, 4);
        assert.deepStrictEqual(outputs[0].inputs.map(i => i.object), ['build/main.c.o', 'build/drivers/uart.o']);
        assert.strictEqual(outputs[1].load, 0x08000020);
        assert.strictEqual(outputs[2].inputs.length, 2);
        assert.strictEqual(outputs[3].inputs[0].object, 'lib/a.a(member.o)');
    });

    test('counts initialized data in both load and runtime, excludes BSS from Flash, and reconciles totals', () => {
        const regions = fixture();
        attachFileContributions(regions, MAP);
        const files = groupByFile(regions);
        const main = files.find(f => f.name === '/src/main.c');
        const uart = files.find(f => f.name === '/src/uart.c');
        assert.deepStrictEqual([main?.flash, main?.ram], [20, 8]);
        assert.deepStrictEqual([uart?.flash, uart?.ram], [16, 12]);
        assert.strictEqual(files.find(f => f.key === 'unattributed')?.flash, 4);
        assert.strictEqual(files.find(f => f.name === 'lib/a.a(member.o)')?.other, 4);
        assert.deepStrictEqual(files.reduce((a, f) => [a[0] + f.flash, a[1] + f.ram, a[2] + f.other], [0, 0, 0]), [40, 20, 4]);
        assert.strictEqual(main?.parts[0].symbols.length, 2); // aliases displayed, but bytes counted once
    });

    test('preserves ownership without debug info; does not guess source paths', () => {
        const regions = fixture();
        regions.forEach(r => r.sections.forEach(s => { s.symbols = []; }));
        attachFileContributions(regions, MAP);
        const files = groupByFile(regions);
        assert.strictEqual(files.find(f => f.name === 'build/main.c.o')?.flash, 20);
        assert.strictEqual(files.find(f => f.name === 'build/drivers/uart.o')?.ram, 12);
    });

    test('ambiguous overlapping contributions become unattributed rather than double-counted', () => {
        const regions = fixture();
        const overlap = MAP.replace(' *fill*', ' .text.overlap  0x08000008 0x10 other.o\n *fill*');
        attachFileContributions(regions, overlap);
        const files = groupByFile(regions);
        assert.strictEqual(files.find(f => f.key === 'unattributed')?.flash, 20);
        assert.strictEqual(files.reduce((a, f) => a + f.flash, 0), 40);
    });

    test('a mismatching MAP section remains unattributed; Windows object path keeps identity', () => {
        const regions = fixture();
        const changed = MAP.replace('.text 0x08000000 0x20', '.text 0x08000000 0x24')
            .replaceAll('build/main.c.o', 'C:\\build dir\\main.c.o');
        attachFileContributions(regions, changed);
        const files = groupByFile(regions);
        assert.strictEqual(files.find(f => f.key === 'unattributed')?.flash, 32);
        assert.strictEqual(files.find(f => f.name === 'C:/build dir/main.c.o')?.ram, 8);
    });

    test('missing MAP contributions still accounts for every byte in each region', () => {
        const files = groupByFile(fixture());
        assert.strictEqual(files.length, 1);
        assert.deepStrictEqual([files[0].flash, files[0].ram, files[0].other], [40, 20, 4]);
    });
});
