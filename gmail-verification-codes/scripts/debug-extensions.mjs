/**
 * 调试辅助：读取 chrome://extensions 页面文本，检查扩展加载状态与错误。
 * 用法：node scripts/debug-extensions.mjs <port>
 */
const PORT = process.argv[2] || '9335';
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
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    }
  };
  const send = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((res, rej) => pending.set(i, { res, rej }));
  };
  return { ws, send };
}

const ver = await jget('/json/version');
const browser = await connect(ver.webSocketDebuggerUrl);
const { targetId } = await browser.send('Target.createTarget', { url: 'chrome://extensions/' });
await new Promise((r) => setTimeout(r, 2000));

const targets = await jget('/json/list');
const t = targets.find((x) => x.id === targetId);
if (!t) {
  console.error('未找到 chrome://extensions target');
  process.exitCode = 1;
} else {
  const page = await connect(t.webSocketDebuggerUrl);
  const r = await page.send('Runtime.evaluate', {
    expression: 'document.body.innerText',
    returnByValue: true,
  });
  console.log(r.result?.value || '(空)');
  page.ws.close();
}
browser.ws.close();
await new Promise((r) => setTimeout(r, 200));
