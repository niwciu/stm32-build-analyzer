/* Executes the real bundled webview in a headless Chromium/Chrome. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'build-analyzer-webview-'));
try {
    const script = fs.readFileSync(path.resolve(__dirname, '../../dist/build-analyzer.bundle.js'), 'utf8');
    const template = fs.readFileSync(path.resolve(__dirname, '../../resources/build-analyzer.html'), 'utf8');
    const fixture = [{
        name: 'FLASH', startAddress: 0x08000000, size: 1024, used: 30,
        sections: [{ name: '.text', startAddress: 0x08000000, loadAddress: 0x08000000, size: 30, symbols: [],
            fileContributions: [
                { object: 'main.o', source: '/src/main.c', startAddress: 0x08000000, size: 10,
                    symbols: [{name:'entry_function',startAddress:0x08000000,size:10,path:'/src/main.c',row:1}] },
                { object: 'uart.o', source: '/src/uart.c', startAddress: 0x0800000a, size: 20, symbols: [] },
            ] }]
    }, {
        name: 'RAM1', startAddress: 0x20000000, size: 512, used: 8,
        sections: [{ name: '.bss', startAddress: 0x20000000, loadAddress: 0x20000000, size: 8, symbols: [],
            fileContributions: [
                { object: 'main.o', source: '/src/main.c', startAddress: 0x20000000, size: 6, symbols: [] },
                { object: 'uart.o', source: '/src/uart.c', startAddress: 0x20000006, size: 2, symbols: [] }
            ] }]
    }, {
        name: 'RAM2', startAddress: 0x30000000, size: 256, used: 16,
        sections: [{name:'.buffer', startAddress:0x30000000, loadAddress:0x30000000, size:16, symbols:[],
            fileContributions:[{object:'uart.o',source:'/src/uart.c',startAddress:0x30000000,size:16,symbols:[]}]}]
    }, { name: 'CUSTOM', startAddress:0x90000000, size:1024, used:0, sections:[] }];
    const harness = `
let savedState;
window.acquireVsCodeApi = () => ({postMessage() {}, getState() {return savedState;}, setState(s) {savedState = s;}});
`;
    const scenario = `
document.addEventListener('DOMContentLoaded', async () => {
    const check = (v, msg) => {if (!v) throw new Error(msg);};
    const select = (id, value) => {
        const element = document.getElementById(id);
        element.value = value;
        element.dispatchEvent(new Event('change'));
    };
    const active = () => document.querySelector('.view-pane:not(.is-hidden) table');
    const roots = () => Array.from(active().querySelectorAll('tr[data-level="1"]'));
    const msg = (data) => window.dispatchEvent(new MessageEvent('message', {data}));
    try {
        msg({command:'showMapData',data:${JSON.stringify(fixture)},configurationKey:'fixture'});
        check(roots()[0].textContent.includes('FLASH'), 'default Classic grouped by region');
        select('viewSelect','table');
        check(active().id === 'regionsTableModern' && roots()[0].textContent.includes('FLASH'), 'unchanged Table');
        select('viewSelect','files');
        check(active().id === 'filesTable', 'separate Files View');
        const rows = () => Array.from(active().querySelectorAll('tbody tr[data-file-key]'));
        const headers = () => Array.from(active().querySelectorAll('thead th')).map(x=>x.textContent.trim().split(' ')[0]);
        check(headers().join(',') === 'File,FLASH,RAM1,RAM2,CUSTOM', 'dynamic actual region columns');
        check(rows().length === 2 && rows()[0].cells[0].textContent.includes('main.c'), 'one row per file');
        check(Array.from(rows()[0].cells).slice(1).map(c=>c.textContent).join(',') === '10 B,6 B,0 B,0 B', 'file region totals');
        check(Array.from(active().querySelector('tfoot tr').cells).map(c=>c.textContent).join(',') === 'Total,30 B,8 B,16 B,0 B', 'whole-build total');
        check(rows()[0].cells[1].title.includes('.text: 10 B'), 'hover section details');
        check(active().querySelectorAll('tr[data-parent-file]').length === 0, 'collapsed by default');
        rows()[0].querySelector('.file-expand').click();
        const details = () => Array.from(active().querySelectorAll('tr[data-parent-file]'));
        check(details().some(r=>r.cells[0].textContent === 'entry_function' && r.cells[1].textContent === '10 B'), 'expand symbol and exact region bytes');
        check(details().some(r=>r.cells[0].textContent.includes('Other bytes') && r.cells[2].textContent === '6 B'), 'unattributed symbol remainder');
        rows()[0].querySelector('.file-expand').click();
        check(details().length === 0, 'collapse file');
        active().querySelector('thead th:nth-child(2) button').click();
        check(rows()[0].cells[0].textContent.includes('uart.c'), 'Flash descending sort');
        active().querySelector('thead th:nth-child(3) button').click();
        check(rows()[0].cells[0].textContent.includes('main.c'), 'RAM1 descending sort');
        check(getComputedStyle(document.getElementById('toggleSelectionButton')).display !== 'none', 'Show Selected available in Files');
        rows()[0].querySelector('.file-select').click();
        check(Array.from(active().querySelector('tfoot .file-selected-total').cells).map(c=>c.textContent).join(',') === 'Selected total (1),10 B,6 B,0 B,0 B', 'selected per-region subtotal');
        document.getElementById('toggleSelectionButton').click();
        check(rows().length === 1 && rows()[0].cells[0].textContent.includes('main.c'), 'Show Selected filters files');
        check(active().querySelector('tfoot tr:last-child').cells[0].textContent === 'Total (all files)', 'whole build total remains');
        document.getElementById('toggleSelectionButton').click();
        check(rows().length === 2, 'Show All restores all files');
        active().querySelector('.file-clear-selection').click();
        check(!active().querySelector('tfoot .file-selected-total'), 'clear selection removes subtotal');
        const search = document.getElementById('searchInput');
        search.value = 'entry_function';
        search.dispatchEvent(new Event('input'));
        await new Promise(resolve => setTimeout(resolve,300));
        check(rows().length === 1 && details().some(r=>r.cells[0].textContent === 'entry_function'), 'symbol-only search shows ancestor and matching detail');
        search.value = 'uart.c';
        search.dispatchEvent(new Event('input'));
        await new Promise(resolve => setTimeout(resolve,300));
        check(rows().length === 1 && rows()[0].cells[0].textContent.includes('uart.c'), 'file search');
        check(active().querySelector('tfoot tr').cells[0].textContent === 'Total (all files)', 'filter keeps whole build totals');
        search.value='main';
        search.dispatchEvent(new Event('input'));
        await new Promise(resolve => setTimeout(resolve,300));
        check(rows().length === 1 && rows()[0].cells[0].textContent.includes('main.c'), 'file and symbol search');
        search.value='';
        search.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
        check(rows().length === 2 && savedState.view === 'files', 'clear file search and persist view');
        select('viewSelect','classic');
        check(active().id === 'regionsTable' && roots()[0].textContent.includes('FLASH'), 'switch back to Classic');
        check(getComputedStyle(document.getElementById('toggleSelectionButton')).display !== 'none', 'restore region toolbar');
        select('viewSelect','files');
        msg({command:'showAnalysisError',message:'fixture error'});
        check(rows().length === 0 && active().querySelector('tfoot').children.length === 0, 'error clears matrix');
        document.body.dataset.testResult = 'pass';
    } catch (e) { document.body.dataset.testResult = 'fail'; document.body.dataset.testError = e.message; }
});
`;
    const html = template.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '')
        .replace('<script nonce="${nonce}" src="${scriptUri}"></script>',
            () => '<script>' + harness + '</script><script>' + script.replaceAll('</script>', '<\\/script>') + '</script><script>' + scenario + '</script>');
    const target = path.join(folder, 'test.html');
    fs.writeFileSync(target, html);
    const browser = process.env.CHROME_BIN || 'google-chrome';
    const result = spawnSync(browser, ['--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--user-data-dir=' + path.join(folder, 'profile'), '--virtual-time-budget=4000', '--dump-dom', 'file://' + target],
        { encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
    if (result.error) { throw result.error; }
    assert.equal(result.status, 0, result.stderr);
    const body = result.stdout.match(/<body[^>]*>/)?.[0] ?? '';
    assert.match(body, /data-test-result="pass"/, body + '\n' + result.stderr.slice(-1000));
    console.log('Bundled webview: Classic/Table preserved, Files matrix, dynamic region totals, expandable symbols, selected subtotal/filter, sort, search, persistence, error clearing passed');
} finally { fs.rmSync(folder, { recursive: true, force: true }); }
