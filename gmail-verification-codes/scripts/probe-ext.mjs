/**
 * 调试辅助：列出所有 chrome-extension:// target 并探测其身份。
 * 用法：node scripts/probe-ext.mjs <port>
 */
const PORT = process.argv[2] || '9359';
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

const targets = await jget('/json/list');
for (const t of targets.filter((x) => String(x.url).startsWith('chrome-extension://'))) {
  let info = '?';
  try {
    const c = await connect(t.webSocketDebuggerUrl);
    const r = await c.send('Runtime.evaluate', {
      expression: `({
        href: location.href,
        chrome: typeof chrome,
        runtime: typeof chrome?.runtime,
        name: chrome?.runtime?.getManifest ? chrome.runtime.getManifest().name : null,
      })`,
      returnByValue: true,
    });
    info = JSON.stringify(r.result?.value || r);
    c.ws.close();
  } catch (e) {
    info = `ERR ${e.message}`;
  }
  console.log(`${t.type}\t${t.url}\t=> ${info}`);
}
