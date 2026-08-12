/**
 * 冒烟测试：通过 CDP 驱动已加载本扩展的浏览器实例。
 * 前置：浏览器需以 --remote-debugging-port=<port> --load-extension=<项目目录> 启动。
 * 用法：node scripts/smoke-test.mjs <port>
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { CDP, jget, sleep } from './cdp.mjs';
import { DEFAULTS } from '../lib/settings.js';

const PORT = process.argv[2] || '9333';
const BASE = `http://127.0.0.1:${PORT}`;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ART = path.join(__dirname, 'artifacts');
fs.mkdirSync(ART, { recursive: true });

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
  const targets = await jget(BASE, '/json/list');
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
    const targets0 = await jget(BASE, '/json/list');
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

  const ver = await jget(BASE, '/json/version');
  const browser = await CDP.connect(ver.webSocketDebuggerUrl, 'browser');
  sockets.push(browser.ws);
  // 授权剪贴板（隐藏窗口无用户手势时 navigator.clipboard 需要此权限）
  try {
    await browser.send('Browser.grantPermissions', {
      origin: `chrome-extension://${extId}`,
      permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
    });
  } catch {
    // 部分浏览器不支持该调用，复制测试按结果判定
  }

  // 1. 未配置默认态：demoMode 默认关闭 → 显示「还未配置」
  const popup = await openTab(browser, `chrome-extension://${extId}/popup.html`);
  const manifestName = await popup.eval('chrome.runtime.getManifest().name');
  record('manifest 名称', manifestName === 'Gmail 验证码助手', manifestName);
  await waitFor(popup, `!!document.querySelector('.banner')`);
  const firstBanner = await popup.eval(`document.querySelector('.banner .title')?.textContent || ''`);
  record('未配置默认显示「还未配置」', firstBanner.includes('还未配置'), firstBanner);

  // 2. 设置页默认值（在改动存储之前检查）
  const options = await openTab(browser, `chrome-extension://${extId}/options.html`);
  const extIdShown = await options.eval(`document.getElementById('extId').textContent`);
  record('设置页扩展 ID 一致', extIdShown === extId, extIdShown);

  const vals = await options.eval(
    `({
      d: document.getElementById('searchWindow').value,
      m: document.getElementById('maxItems').value,
      r: document.getElementById('refreshMinutes').value,
      demo: document.getElementById('demoMode').checked,
      secret: document.getElementById('clientSecret') !== null,
    })`,
  );
  record(
    '设置默认值 (3天/15封/5分钟/演示关/有Secret栏)',
    JSON.stringify(vals) === JSON.stringify({ d: '72', m: '15', r: '5', demo: false, secret: true }),
    JSON.stringify(vals),
  );
  await options.shot('options', ART);

  // 3. 开启演示模式 → 弹窗展示 4 条演示数据
  await popup.eval(`chrome.storage.local.set({ settings: { ...${JSON.stringify(DEFAULTS)}, demoMode: true } })`);
  // 模拟设置页保存流程：通知后台刷新（后台会生成演示数据）
  await popup.eval(`chrome.runtime.sendMessage({ type: 'settingsChanged' })`);
  await sleep(1200);
  await popup.send('Page.reload');
  await waitFor(popup, `document.querySelectorAll('.item').length === 4`);
  const itemCount = await popup.eval(`document.querySelectorAll('.item').length`);
  record('演示数据 4 条', itemCount === 4, `items=${itemCount}`);

  const badge = await popup.eval(`document.getElementById('countBadge').textContent`);
  record('弹窗角标显示 4', badge === '4', `badge=${badge}`);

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

  await popup.shot('popup-demo', ART);

  // 4. 复制按钮
  // 隐藏窗口下剪贴板需要页面获得焦点，先把弹窗标签页激活
  await browser.send('Target.activateTarget', { targetId: popup.targetId });
  await sleep(500);
  await popup.eval(`document.querySelector('.copy-btn').click()`);
  await sleep(400);
  const copyText = await popup.eval(`document.querySelector('.copy-btn').textContent`);
  record('复制按钮反馈', copyText === '已复制', copyText);

  // 5. 刷新按钮
  await popup.eval(`document.getElementById('refreshBtn').click()`);
  await sleep(800);
  const errBanner = await popup.eval(`!!document.querySelector('.error-banner')`);
  record('刷新无报错', !errBanner);

  // 6. 未登录提示态：写入假的 Client ID 后重载弹窗
  await popup.eval(
    `chrome.storage.local.set({ settings: { ...${JSON.stringify(DEFAULTS)}, clientId: 'fake.apps.googleusercontent.com' } })`,
  );
  await popup.send('Page.reload');
  await sleep(1500);
  const bannerTitle = await popup.eval(`document.querySelector('.banner .title')?.textContent || ''`);
  record('未登录显示「需要登录 Gmail」', bannerTitle.includes('需要登录'), bannerTitle);
  await popup.shot('popup-signin', ART);

  // 恢复默认设置
  await popup.eval(`chrome.storage.local.set({ settings: ${JSON.stringify(DEFAULTS)} })`);

  // 7. 运行时错误收集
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
