/**
 * 调试辅助：打开扩展弹窗页并打印其状态。
 * 用法：node scripts/debug-popup.mjs <port> <extId>
 */
const PORT = process.argv[2] || '9360';
const EXT_ID = process.argv[3];
const BASE = `http://127.0.0.1:${PORT}`;

const jget = async (p) => (await fetch(BASE + p)).json();

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error(`ws 连接失败: ${url}`));
  });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      events.push(`exception: ${JSON.stringify(m.params).slice(0, 400)}`);
    } else if (m.method === 'Runtime.consoleAPICalled') {
      events.push(`console.${m.params.type}: ${JSON.stringify(m.params.args).slice(0, 300)}`);
    }
  };
  const send = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((res, rej) => pending.set(i, { res, rej }));
  };
  return { ws, send, events };
}

const ver = await jget('/json/version');
const browser = await connect(ver.webSocketDebuggerUrl);
const { targetId } = await browser.send('Target.createTarget', {
  url: `chrome-extension://${EXT_ID}/popup.html`,
});
await new Promise((r) => setTimeout(r, 2500));

const targets = await jget('/json/list');
const t = targets.find((x) => x.id === targetId);
if (!t) {
  console.error('未找到弹窗 target');
} else {
  const page = await connect(t.webSocketDebuggerUrl);
  await page.send('Runtime.enable');
  const r = await page.send('Runtime.evaluate', {
    expression: `({
      href: location.href,
      readyState: document.readyState,
      title: document.title,
      bodyLen: document.body ? document.body.innerText.length : -1,
      bodyText: document.body ? document.body.innerText.slice(0, 500) : '',
      hasItems: document.querySelectorAll('.item').length,
      hasBanner: !!document.querySelector('.banner'),
      chromeRuntime: typeof chrome?.runtime,
    })`,
    returnByValue: true,
  });
  console.log(JSON.stringify(r.result?.value, null, 2));
  console.log('--- 页面事件 ---');
  for (const e of page.events) console.log(e);
  page.ws.close();
}
browser.ws.close();
await new Promise((r) => setTimeout(r, 200));
