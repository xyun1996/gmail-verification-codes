/**
 * 冒烟测试：通过 CDP 驱动已加载本扩展的 Chrome 实例。
 * 前置：Chrome 需以 --remote-debugging-port=<port> --load-extension=<项目目录> 启动。
 * 用法：node scripts/smoke-test.mjs <port>
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PORT = process.argv[2] || '9333';
const BASE = `http://127.0.0.1:${PORT}`;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ART = path.join(__dirname, 'artifacts');
fs.mkdirSync(ART, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jget = async (p) => {
  const r = await fetch(BASE + p);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${p}`);
  return r.json();
};

class CDP {
  constructor(ws, label) {
    this.label = label;
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }

  static async connect(url, label) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error(`WebSocket 连接失败: ${label}`));
    });
    const c = new CDP(ws, label);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) {
        const p = c.pending.get(m.id);
        if (p) {
          c.pending.delete(m.id);
          m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
        }
      } else if (
        m.method === 'Runtime.exceptionThrown' ||
        (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      ) {
        c.events.push(`${m.method}: ${JSON.stringify(m.params).slice(0, 300)}`);
      }
    };
    return c;
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }

  async eval(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error(`eval 异常: ${JSON.stringify(r.exceptionDetails).slice(0, 300)}`);
    }
    return r.result?.value;
  }

  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    const p = path.join(ART, `${name}.png`);
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    return p;
  }
}

async function waitFor(cdp, expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await cdp.eval(expression)) return;
    await sleep(400);
  }
  throw new Error(`等待超时: ${expression}`);
}

const results = [];
function record(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  —  ${detail}` : ''}`);
}

const sockets = [];

async function openTab(browser, url) {
  const { targetId } = await browser.send('Target.createTarget', { url });
  await sleep(1200);
  const targets = await jget('/json/list');
  const t = targets.find((x) => x.id === targetId);
  if (!t) throw new Error(`无法找到新标签页: ${url}`);
  const cdp = await CDP.connect(t.webSocketDebuggerUrl, url);
  sockets.push(cdp.ws);
  cdp.targetId = targetId;
  await cdp.send('Runtime.enable');
  return cdp;
}

async function findExtId() {
  // 探测 chrome-extension:// 的 service worker，按 manifest 名称匹配。
  // SW 刚启动时 chrome.runtime 可能尚未就绪，需要重试。
  for (let attempt = 0; attempt < 5; attempt++) {
    const targets0 = await jget('/json/list');
    for (const t of targets0.filter((x) => x.type === 'service_worker' && x.url.includes('chrome-extension://'))) {
      try {
        const cdp = await CDP.connect(t.webSocketDebuggerUrl, 'probe');
        sockets.push(cdp.ws);
        const name = await cdp.eval(
          `(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest)
             ? chrome.runtime.getManifest().name : ''`,
        );
        cdp.ws.close();
        if (name === 'Gmail 验证码助手') return new URL(t.url).host;
      } catch {
        // 跳过无法探测的 target
      }
    }
    await sleep(500);
  }
  return null;
}

async function main() {
  const extId = await findExtId();
  if (!extId) throw new Error('未找到「Gmail 验证码助手」扩展 ID，插件可能加载失败');
  record('扩展 ID 识别', true, extId);

  const ver = await jget('/json/version');
  const browser = await CDP.connect(ver.webSocketDebuggerUrl, 'browser');
  sockets.push(browser.ws);

  // 1. 弹窗：演示数据
  const popup = await openTab(browser, `chrome-extension://${extId}/popup.html`);
  const manifestName = await popup.eval('chrome.runtime.getManifest().name');
  record('manifest 名称', manifestName === 'Gmail 验证码助手', manifestName);
  await waitFor(popup, `document.querySelectorAll('.item').length === 4`);
  const itemCount = await popup.eval(`document.querySelectorAll('.item').length`);
  record('弹窗演示数据 4 条', itemCount === 4, `items=${itemCount}`);

  const badge = await popup.eval(`document.getElementById('countBadge').textContent`);
  record('角标显示 4', badge === '4', `badge=${badge}`);

  const codes = await popup.eval(`[...document.querySelectorAll('.code')].map((e) => e.textContent)`);
  record(
    '验证码内容正确',
    JSON.stringify(codes) === JSON.stringify(['482913', '336771', '847210', '731926']),
    JSON.stringify(codes),
  );

  const meta = await popup.eval(
    `[...document.querySelectorAll('.item')].map((it) => ({
      from: it.querySelector('.from').textContent.slice(0, 20),
      time: it.querySelector('.time').textContent,
    }))`,
  );
  record('发件人/相对时间渲染', meta.length === 4 && meta.every((m) => m.time.includes('前')), JSON.stringify(meta));

  await popup.shot('popup-demo');

  // 2. 复制按钮
  await popup.eval(`document.querySelector('.copy-btn').click()`);
  await sleep(400);
  const copyText = await popup.eval(`document.querySelector('.copy-btn').textContent`);
  record('复制按钮反馈', copyText === '已复制', copyText);

  // 3. 刷新按钮
  await popup.eval(`document.getElementById('refreshBtn').click()`);
  await sleep(800);
  const errBanner = await popup.eval(`!!document.querySelector('.error-banner')`);
  record('刷新无报错', !errBanner);

  // 4. 设置页
  const options = await openTab(browser, `chrome-extension://${extId}/options.html`);
  const extIdShown = await options.eval(`document.getElementById('extId').textContent`);
  record('设置页扩展 ID 一致', extIdShown === extId, extIdShown);

  const vals = await options.eval(
    `({
      d: document.getElementById('searchDays').value,
      m: document.getElementById('maxItems').value,
      r: document.getElementById('refreshMinutes').value,
      demo: document.getElementById('demoMode').checked,
    })`,
  );
  record(
    '设置默认值 (7天/15封/5分钟/演示开)',
    JSON.stringify(vals) === JSON.stringify({ d: '7', m: '15', r: '5', demo: true }),
    JSON.stringify(vals),
  );
  await options.shot('options');

  // 5. 未登录提示态：写入假的 Client ID 后重载弹窗
  await popup.eval(
    `chrome.storage.local.set({ settings: {
       clientId: 'fake.apps.googleusercontent.com', searchDays: 7, maxItems: 15,
       refreshMinutes: 5, demoMode: false } })`,
  );
  await popup.send('Page.reload');
  await sleep(1500);
  const bannerTitle = await popup.eval(`document.querySelector('.banner .title')?.textContent || ''`);
  record('未登录显示「需要登录 Gmail」', bannerTitle.includes('需要登录'), bannerTitle);
  await popup.shot('popup-signin');

  // 恢复默认设置
  await popup.eval(
    `chrome.storage.local.set({ settings: {
       clientId: '', searchDays: 7, maxItems: 15, refreshMinutes: 5, demoMode: true } })`,
  );

  // 6. 运行时错误收集
  const errors = [...popup.events, ...options.events];
  record('无未捕获异常/console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));

  // ---------- 汇总 ----------

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length) {
    console.log('失败项:');
    for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
    return 1;
  }
  return 0;
}

try {
  process.exitCode = await main();
} catch (e) {
  console.error(`冒烟测试异常: ${e.message}`);
  process.exitCode = 1;
}

// 关闭所有 WebSocket 连接，确保 node 进程退出
for (const ws of sockets) {
  try {
    ws.close();
  } catch {
    // 忽略关闭异常
  }
}
