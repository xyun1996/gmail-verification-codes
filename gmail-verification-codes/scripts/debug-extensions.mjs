/**
 * 调试辅助：读取 chrome://extensions 页面文本，检查扩展加载状态与错误。
 * 用法：node scripts/debug-extensions.mjs <port>
 */
import { CDP, jget, sleep } from './cdp.mjs';

const PORT = process.argv[2] || '9335';
const BASE = `http://127.0.0.1:${PORT}`;

const ver = await jget(BASE, '/json/version');
const browser = await CDP.connect(ver.webSocketDebuggerUrl, 'browser');
const { targetId } = await browser.send('Target.createTarget', { url: 'chrome://extensions/' });
await sleep(2000);

const targets = await jget(BASE, '/json/list');
const t = targets.find((x) => x.id === targetId);
if (!t) {
  console.error('未找到 chrome://extensions target');
  process.exitCode = 1;
} else {
  const page = await CDP.connect(t.webSocketDebuggerUrl, 'extensions');
  const r = await page.send('Runtime.evaluate', {
    expression: 'document.body.innerText',
    returnByValue: true,
  });
  console.log(r.result?.value || '(空)');
  page.ws.close();
}
browser.ws.close();
await sleep(200);
