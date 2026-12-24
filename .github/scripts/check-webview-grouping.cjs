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
                    symbols: [{name:'main',startAddress:0x08000000,size:10,path:'/src/main.c',row:1}] },
                { object: 'uart.o', source: '/src/uart.c', startAddress: 0x0800000a, size: 20, symbols: [] },
            ] }]
    }, {
        name: 'RAM', startAddress: 0x20000000, size: 512, used: 8,
        sections: [{ name: '.bss', startAddress: 0x20000000, loadAddress: 0x20000000, size: 8, symbols: [],
            fileContributions: [
                { object: 'main.o', source: '/src/main.c', startAddress: 0x20000000, size: 6, symbols: [] },
                { object: 'uart.o', source: '/src/uart.c', startAddress: 0x20000006, size: 2, symbols: [] }
            ] }]
    }];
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
        check(getComputedStyle(document.getElementById('fileSummary')).display === 'none', 'file summary hidden in region view');
        select('viewSelect','table');
        check(active().id === 'regionsTableModern' && roots()[0].textContent.includes('FLASH'), 'Table grouped by region');
        select('groupSelect','file');
        check(roots().length === 2 && roots()[0].textContent.includes('main.c'), 'Table grouped by file');
        check(roots()[0].cells[4].textContent === '10 B' && roots()[0].cells[5].textContent === '6 B', 'file totals');
        check(document.getElementById('fileSummary').textContent.includes('Flash: 30 B | RAM: 8 B'), 'summary totals');
        active().querySelector('[data-sort="size"]').click();
        active().querySelector('[data-sort="size"]').click();
        check(roots()[0].textContent.includes('uart.c'), 'Flash descending sort');
        active().querySelector('[data-sort="ram"]').click();
        active().querySelector('[data-sort="ram"]').click();
        check(roots()[0].textContent.includes('main.c'), 'RAM descending sort');
        roots()[0].querySelector('.toggle').click();
        check(Array.from(active().querySelectorAll('tr[data-level="2"]')).some(r=>r.style.display !== 'none'), 'expand file sections');
        const search = document.getElementById('searchInput');
        search.value = 'uart.c';
        search.dispatchEvent(new Event('input'));
        await new Promise(resolve => setTimeout(resolve,300));
        check(roots().filter(r=>r.style.display !== 'none').length === 1, 'file search');
        search.value='';
        search.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
        select('viewSelect','classic');
        check(active().id === 'regionsTable' && roots()[0].textContent.includes('main.c'), 'Classic grouped by file');
        check(savedState.group === 'file' && savedState.view === 'classic', 'persist independent choices');
        select('groupSelect','region');
        check(roots()[0].textContent.includes('FLASH'), 'switch back to region');
        check(getComputedStyle(document.getElementById('fileSummary')).display === 'none', 'summary hidden after returning to region');
        select('groupSelect','file');
        msg({command:'showAnalysisError',message:'fixture error'});
        check(roots().length === 0 && document.getElementById('fileSummary').classList.contains('is-hidden'), 'error clears data');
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
    console.log('Bundled webview: all four view/group combinations, sort, search, expand, persistence, error clearing passed');
} finally { fs.rmSync(folder, { recursive: true, force: true }); }
