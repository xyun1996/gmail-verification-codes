/**
 * 调试辅助：打开扩展弹窗页并打印其状态。
 * 用法：node scripts/debug-popup.mjs <port> <extId>
 */
import { CDP, jget, sleep } from './cdp.mjs';

const PORT = process.argv[2] || '9360';
const EXT_ID = process.argv[3];
const BASE = `http://127.0.0.1:${PORT}`;

const ver = await jget(BASE, '/json/version');
const browser = await CDP.connect(ver.webSocketDebuggerUrl, 'browser');
const { targetId } = await browser.send('Target.createTarget', {
  url: `chrome-extension://${EXT_ID}/popup.html`,
});
await sleep(2500);

const targets = await jget(BASE, '/json/list');
const t = targets.find((x) => x.id === targetId);
if (!t) {
  console.error('未找到弹窗 target');
} else {
  const page = await CDP.connect(t.webSocketDebuggerUrl, 'popup');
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
await sleep(200);
