/* Integration test with real GNU compiler/linker outputs, including LTO. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MapElfParser, spawnTool } = require('../../out/services/MapElfParser');
const { groupByFile, buildFileRegionMatrix } = require('../../out/utils/fileMemory');

async function main() {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'build-analyzer-file-memory-'));
    const run = (tool, args) => execFileSync(tool, args, { cwd: folder, stdio: 'pipe' });
    try {
        fs.writeFileSync(path.join(folder, 'main.c'), 'int initialized_main=7; int zero_main[3]; extern int uart(void); int main(void){return initialized_main+uart()+zero_main[0];}\n');
        fs.writeFileSync(path.join(folder, 'uart.c'), 'int initialized_uart=2; int buffer[8] __attribute__((section(\".ram2\"))); int uart(void){return initialized_uart+buffer[0];}\n');
        fs.writeFileSync(path.join(folder, 'memory.ld'), `MEMORY {
 FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 64K
 RAM1 (rwx) : ORIGIN = 0x20000000, LENGTH = 8K
 RAM2 (rwx) : ORIGIN = 0x30000000, LENGTH = 8K
 EXTERNAL (rw) : ORIGIN = 0x90000000, LENGTH = 4K
}
SECTIONS {
 .text : { *(.text*) *(.rodata*) } > FLASH
 .data : { *(.data*) } > RAM1 AT> FLASH
 .bss (NOLOAD) : { *(.bss*) *(COMMON) } > RAM1
 .ram2 (NOLOAD) : { *(.ram2*) } > RAM2
 /DISCARD/ : { *(.eh_frame*) *(.note*) }
}
`);
        for (const lto of [false, true]) {
            const flags = lto ? ['-flto'] : [];
            run('gcc', ['-g', '-O0', '-ffunction-sections', '-fdata-sections', '-fno-pie', ...flags, '-c', 'main.c', 'uart.c']);
            run('gcc', ['-nostdlib', '-no-pie', ...flags, '-Wl,-T,memory.ld,-Map=firmware.map', 'main.o', 'uart.o', '-o', 'firmware.elf']);
            const parser = new MapElfParser('', false, (cmd, args, opts) => spawnTool(cmd.replace('arm-none-eabi-', ''), args, opts));
            const regions = await parser.parse(path.join(folder, 'firmware.map'), path.join(folder, 'firmware.elf'));
            const files = groupByFile(regions);
            const matrix = buildFileRegionMatrix(regions);
            assert.deepEqual(matrix.totals, regions.map(r => r.used));
            for (const row of matrix.rows) {
                assert.deepEqual(row.cells.map(c=>c.bytes), matrix.columns.map((_, i) => row.details.reduce((sum,d)=>sum+d.bytes[i],0)));
            }
            assert.equal(files.reduce((sum, f) => sum + f.flash, 0), regions.find(r => r.name === 'FLASH').used);
            assert.equal(files.reduce((sum, f) => sum + f.ram, 0), regions.filter(r => r.name.startsWith('RAM')).reduce((n,r)=>n+r.used,0));
            assert.ok(files.some(f => f.flash > 0 && f.ram > 0));
            if (!lto) {
                const main = files.find(f => f.name.endsWith('main.c'));
                const uart = files.find(f => f.name.endsWith('uart.c'));
                assert.ok(main && uart, 'source paths mapped from object and debug information');
                assert.equal(main.ram, 16);
                assert.equal(uart.ram, 36);
                assert.equal(buildFileRegionMatrix(regions).rows.find(f=>f.name.endsWith('uart.c')).cells[2].bytes, 32);
                const mainRow = matrix.rows.find(row => row.name.endsWith('main.c'));
                assert.deepEqual(mainRow.details.find(d=>d.name==='initialized_main').bytes.slice(0,3), [4,4,0]);
                assert.equal(main.parts.filter(p => p.section === '.data').length, 2);
            }
            console.log(`Real GNU MAP/ELF (${lto ? 'LTO' : 'normal'}): verified file and region totals`);
        }
    } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
