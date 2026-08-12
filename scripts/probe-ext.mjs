/**
 * 调试辅助：列出所有 chrome-extension:// target 并探测其身份。
 * 用法：node scripts/probe-ext.mjs <port>
 */
import { CDP, jget } from './cdp.mjs';

const PORT = process.argv[2] || '9359';
const BASE = `http://127.0.0.1:${PORT}`;

const targets = await jget(BASE, '/json/list');
for (const t of targets.filter((x) => String(x.url).startsWith('chrome-extension://'))) {
  let info = '?';
  try {
    const c = await CDP.connect(t.webSocketDebuggerUrl, 'probe');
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
