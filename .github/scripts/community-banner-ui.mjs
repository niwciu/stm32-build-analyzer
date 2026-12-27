// Drive the locally installed VS Code webview through its real DOM.
// Only the isolated CI editor on loopback is connected; no external URLs.
import assert from 'node:assert/strict';

const action = process.argv[2] ?? 'status';
const port = process.env.SMOKE_DEBUG_PORT ?? '9222';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeout = 40_000;

class Cdp {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.nextId = 0;
    this.pending = new Map();
    this.contexts = new Set();
    this.socket.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (msg.id !== undefined) {
        const pending = this.pending.get(msg.id);
        if (!pending) return;
        this.pending.delete(msg.id);
        if (msg.error) pending.reject(new Error(msg.error.message));
        else pending.resolve(msg.result);
      } else if (msg.method === 'Runtime.executionContextCreated') {
        this.contexts.add(msg.params.context.id);
      } else if (msg.method === 'Runtime.executionContextDestroyed') {
        this.contexts.delete(msg.params.executionContextId);
      }
    });
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connection timed out')), 2000);
      this.socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP connection error')); }, { once: true });
    });
    await this.call('Runtime.enable');
  }

  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error('CDP command timed out: ' + method));
      }, 2000).unref();
    });
  }

  async eval(expression, contextId) {
    const params = { expression, returnByValue: true };
    if (contextId !== undefined) params.contextId = contextId;
    const r = await this.call('Runtime.evaluate', params);
    return r.exceptionDetails ? undefined : r.result?.value;
  }
  close() {
    this.socket.close();
  }
}

const locate = `
function locate(doc) {
  if (doc.getElementById('communityInvitationBanner')) return doc;
  for (const frame of doc.querySelectorAll('iframe')) {
    try {
      if (frame.contentDocument) {
        const found = locate(frame.contentDocument);
        if (found) return found;
      }
    } catch { }
  }
  return null;
}
`;

const expression = op => `(() => {
  ${locate}
  const doc = locate(document);
  if (!doc) return null;
  const banner = doc.getElementById('communityInvitationBanner');
  const select = doc.getElementById('viewSelect');
  if (${JSON.stringify(op)} === 'table' || ${JSON.stringify(op)} === 'classic') {
    select.value = ${JSON.stringify(op)};
    select.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
  }
  if (${JSON.stringify(op)} === 'dismiss') {
    doc.getElementById('communityInvitationDismiss').click();
  }
  const table = select.value === 'classic'
    ? doc.getElementById('regionsBody') : doc.getElementById('regionsBodyModern');
  const rect = banner.getBoundingClientRect();
  const toolbar = doc.querySelector('.toolbar').getBoundingClientRect();
  const computed = doc.defaultView.getComputedStyle(banner);
  return {
    visible: !banner.hidden && rect.height > 0 && computed.display !== 'none',
    view: select.value,
    hasData: (table?.textContent ?? '').includes('FLASH') && (table?.textContent ?? '').includes('RAM'),
    names: [...(table?.querySelectorAll('tr') ?? [])].slice(0, 6).map(row => row.textContent),
    beforeToolbar: rect.bottom <= toolbar.top,
    theme: doc.body.className,
    viewportHeight: doc.defaultView.innerHeight,
    viewVisible: !doc.hidden && doc.defaultView.innerHeight >= 90,
    background: computed.backgroundColor,
    title: doc.getElementById('communityInvitationTitle')?.textContent,
    description: doc.getElementById('communityInvitationDescription')?.textContent,
    once: doc.getElementById('communityInvitationOnce')?.textContent,
    button: doc.getElementById('communityInvitationJoin')?.textContent,
    dismissLabel: doc.getElementById('communityInvitationDismiss')?.getAttribute('aria-label')
  };
})()`;

async function query(op) {
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  for (const target of targets) {
    if (!target.webSocketDebuggerUrl || !['page', 'iframe'].includes(target.type)) continue;
    const cdp = new Cdp(target.webSocketDebuggerUrl);
    try {
      await cdp.connect();
      for (const contextId of [undefined, ...cdp.contexts]) {
        const result = await cdp.eval(expression(op), contextId).catch(() => undefined);
        if (result?.view) return result;
      }
    } catch { /* a target may be recreated while changing the view */ }
    finally { cdp.close(); }
  }
  return null;
}

function condition(s) {
  if (!s || !s.hasData || !s.viewVisible) return false;
  switch (action) {
    case 'classic-dark': return s.visible && s.view === 'classic' && /vscode-dark/.test(s.theme);
    case 'table-dark': return s.visible && s.view === 'table' && /vscode-dark/.test(s.theme);
    case 'table-light': return s.visible && s.view === 'table' && /vscode-light/.test(s.theme);
    case 'hidden': return !s.visible;
    case 'classic-hidden': return !s.visible && s.view === 'classic';
    case 'table-hidden': return !s.visible && s.view === 'table';
    case 'table': return s.view === 'table';
    case 'classic': return s.view === 'classic';
    case 'dismiss': return !s.visible;
    default: return true;
  }
}

let last;
const start = Date.now();
const operation = ['table', 'classic', 'dismiss'].includes(action) ? action : 'status';
while (Date.now() - start < timeout) {
  last = await query(operation).catch(() => null);
  if (condition(last)) {
    if (last.visible) {
      assert.equal(last.title, 'Help shape the universal Build Analyzer');
      assert.equal(last.description, "We're extending support beyond STM32 and GNU. Share a non-confidential build output from your toolchain.");
      assert.equal(last.once, 'This invitation will only appear once.');
      assert.equal(last.button, 'Join the discussion');
      assert.equal(last.dismissLabel, 'Dismiss invitation');
      assert.equal(last.beforeToolbar, true);
    }
    console.log(JSON.stringify(last));
    process.exit(0);
  }
  await sleep(350);
}
console.error('Unable to verify UI action', action, last);
process.exit(1);
