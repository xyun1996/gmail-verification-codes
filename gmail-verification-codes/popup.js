import { MSG, NOT_SIGNED_IN } from './lib/settings.js';
import { send } from './lib/messaging.js';

const listEl = document.getElementById('list');
const footerEl = document.getElementById('footer');
const countBadge = document.getElementById('countBadge');
const refreshBtn = document.getElementById('refreshBtn');
const optionsBtn = document.getElementById('optionsBtn');

function relativeTime(ts) {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

function windowLabel(hours) {
  const h = Number(hours) || 72;
  if (h >= 24 && h % 24 === 0) return `${h / 24} 天`;
  return `${h} 小时`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

function banner(html) {
  listEl.innerHTML = `<div class="banner">${html}</div>`;
}

function errorBanner(msg) {
  listEl.innerHTML = `<div class="banner error-banner">
    <div class="title">出错了</div>
    <p>${esc(msg)}</p>
    <button class="btn secondary" id="retryBtn">重试</button>
  </div>`;
  document.getElementById('retryBtn')?.addEventListener('click', doRefresh);
}

function render(state) {
  countBadge.classList.toggle('hidden', !state.codeCount);
  countBadge.textContent = state.codeCount;

  if (!state.configured && !state.demo) {
    banner(`
      <div class="title">还未配置</div>
      <p>需要配置 Google OAuth 客户端才能读取 Gmail，<br/>具体步骤见设置页。</p>
      <button class="btn" id="goOptionsBtn">前往设置</button>
      <a class="btn secondary" id="cloudLink" href="https://console.cloud.google.com/apis/credentials" target="_blank">打开凭据页</a>
    `);
    document.getElementById('goOptionsBtn')?.addEventListener('click', () =>
      chrome.runtime.openOptionsPage(),
    );
  } else if (!state.signedIn && !state.demo) {
    banner(`
      <div class="title">需要登录 Gmail</div>
      <p>点击下方按钮，授权插件读取你的 Gmail<br/>（仅只读权限）。</p>
      <button class="btn" id="signInBtn">登录并授权</button>
    `);
    document.getElementById('signInBtn')?.addEventListener('click', async () => {
      refreshBtn.classList.add('spinning');
      const s = await send(MSG.SIGN_IN);
      if (s?.error) errorBanner(s.error);
      else render(s);
      refreshBtn.classList.remove('spinning');
    });
  } else if (state.error && state.error !== NOT_SIGNED_IN) {
    errorBanner(state.error);
  } else if (!state.items.length) {
    banner(`
      <div class="title">最近没有找到验证码</div>
      <p>近 ${windowLabel(state.settings.searchWindow)}内没有识别到<br/>包含验证码的邮件。</p>
    `);
  } else {
    const demoTag = state.demo ? '<div class="demo-tag">演示数据（未配置 Client ID）</div>' : '';
    const html = demoTag + state.items
      .map(
        (it) => `
        <div class="item">
          <div class="codes">${it.codes
            .map(
              (c) => `
            <div class="code-row">
              <span class="code" title="${esc(c.context)}">${esc(c.code)}</span>
              <button class="copy-btn" data-code="${esc(c.code)}">复制</button>
            </div>`,
            )
            .join('')}
          </div>
          <div class="meta">
            <span class="from" title="${esc(it.from)}">${esc(it.from)}</span>
            <span class="time">${relativeTime(it.date)}</span>
          </div>
          <div class="subject" title="${esc(it.subject)}">${esc(it.subject)}</div>
        </div>`,
      )
      .join('');
    listEl.innerHTML = html;

    listEl.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.code);
          btn.textContent = '已复制';
          btn.classList.add('copied');
          setTimeout(() => {
            btn.textContent = '复制';
            btn.classList.remove('copied');
          }, 1200);
        } catch {
          btn.textContent = '失败';
        }
      });
    });
  }

  const refreshText = state.lastRefresh
    ? `更新于 ${new Date(state.lastRefresh).toLocaleTimeString('zh-CN', { hour12: false })}`
    : '尚未刷新';
  footerEl.innerHTML = `
    <span>${refreshText}</span>
    <a href="https://mail.google.com" target="_blank">打开 Gmail</a>
  `;
}

async function doRefresh() {
  refreshBtn.classList.add('spinning');
  const state = await send(MSG.REFRESH);
  refreshBtn.classList.remove('spinning');
  if (state?.error) errorBanner(state.error);
  else render(state);
}

refreshBtn.addEventListener('click', doRefresh);
optionsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());

// 打开弹窗：先取状态；若已登录且缓存过期，则自动刷新（refreshMinutes=0 表示关闭自动刷新）
(async () => {
  const state = await send(MSG.GET_STATE);
  const intervalMin = state.settings.refreshMinutes ?? 5;
  const stale =
    intervalMin > 0 &&
    (!state.lastRefresh || Date.now() - state.lastRefresh > intervalMin * 60_000);
  if (state.configured && state.signedIn && stale) {
    refreshBtn.classList.add('spinning');
    const s = await send(MSG.REFRESH);
    refreshBtn.classList.remove('spinning');
    if (s?.error) errorBanner(s.error);
    else render(s);
  } else {
    render(state);
  }
})();
