/**
 * 后台 Service Worker（MV3, ES Module）
 * - OAuth 登录（chrome.identity.launchWebAuthFlow，隐式授权）
 * - 通过 Gmail API 拉取最近邮件并提取验证码
 * - 结果缓存在 chrome.storage.local，支持定时自动刷新
 */
import { extractCodes } from './lib/code-extractor.js';

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API_BASE = 'https://www.googleapis.com/gmail/v1/users/me';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const REFRESH_ALARM = 'gmail-code-refresh';

const DEFAULTS = {
  clientId: '', // 在设置页填入 Google Cloud OAuth Client ID
  searchDays: 7, // 搜索最近 N 天的邮件
  maxItems: 15, // 最多展示多少封包含验证码的邮件
  refreshMinutes: 5, // 自动刷新间隔，0 表示关闭
  demoMode: true, // 未配置 Client ID 时展示演示数据
};

// ---------- 设置 ----------

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...(settings || {}) };
}

async function saveSettings(patch) {
  const cur = await getSettings();
  const next = { ...cur, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

// ---------- OAuth ----------

async function getToken(interactive) {
  const { auth } = await chrome.storage.local.get('auth');
  if (auth && auth.token && auth.expiresAt > Date.now()) return auth.token;

  const settings = await getSettings();
  if (!settings.clientId) return null;

  const url =
    `${AUTH_ENDPOINT}?client_id=${encodeURIComponent(settings.clientId)}` +
    `&response_type=token&redirect_uri=${encodeURIComponent(chrome.identity.getRedirectURL())}` +
    `&scope=${encodeURIComponent(GMAIL_SCOPE)}`;

  try {
    const redirect = await chrome.identity.launchWebAuthFlow({ url, interactive });
    const hash = new URL(redirect).hash;
    const token = hash.match(/access_token=([^&]+)/)?.[1];
    const expiresIn = Number(hash.match(/expires_in=(\d+)/)?.[1] || 3600);
    if (!token) throw new Error('授权失败：未获取到 access_token');
    await chrome.storage.local.set({
      auth: { token, expiresAt: Date.now() + expiresIn * 1000 - 5 * 60 * 1000 },
    });
    return token;
  } catch (e) {
    if (interactive) {
      // 附带诊断信息，方便排查 redirect_uri_mismatch 等问题
      throw new Error(
        `授权失败：${e.message}（发送的 redirect_uri=${chrome.identity.getRedirectURL()}，client_id=${settings.clientId}）`,
      );
    }
    return null; // 非交互式授权失败（如 token 过期），不打扰用户
  }
}

async function clearToken() {
  await chrome.storage.local.remove('auth');
}

// ---------- Gmail API ----------

async function gmailFetch(token, path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    await clearToken();
    throw new Error('登录已过期，请重新授权');
  }
  if (!res.ok) {
    throw new Error(`Gmail API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}

function decodeBase64Url(b64) {
  const base64 = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function headerValue(headers, name) {
  const h = (headers || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h ? h.value : '';
}

function collectParts(part, out) {
  if (!part) return;
  const mime = part.mimeType || '';
  if (part.body?.data) {
    if (mime === 'text/plain') out.plain.push(decodeBase64Url(part.body.data));
    else if (mime === 'text/html') out.html.push(decodeBase64Url(part.body.data));
  }
  for (const p of part.parts || []) collectParts(p, out);
}

function htmlToText(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function messageToItem(msg) {
  const payload = msg.payload || {};
  const subject = headerValue(payload.headers, 'Subject');
  const from = headerValue(payload.headers, 'From');
  const parts = { plain: [], html: [] };
  collectParts(payload, parts);
  const text = parts.plain.join('\n') || htmlToText(parts.html.join('\n')) || '';

  const codes = extractCodes({ subject, text, from });
  if (!codes.length) return null;

  return {
    id: msg.id,
    date: Number(msg.internalDate) || Date.now(),
    from,
    subject: subject || '(无主题)',
    codes: codes.slice(0, 2),
  };
}

// ---------- 刷新流程 ----------

function makeDemoItems() {
  const now = Date.now();
  const mk = (minsAgo, from, subject, codes) => ({
    id: `demo-${minsAgo}`,
    date: now - minsAgo * 60_000,
    from,
    subject,
    codes,
  });
  return [
    mk(3, 'GitHub <noreply@github.com>', '【GitHub】Your verification code', [
      { code: '482913', source: 'body', confidence: 'high', context: 'Your verification code is 482913.' },
    ]),
    mk(47, '微信支付 <service@wechat.com>', '微信支付验证码', [
      { code: '336771', source: 'body', confidence: 'high', context: '您的验证码是 336771，5 分钟内有效。' },
    ]),
    mk(132, 'Google <no-reply@accounts.google.com>', 'G-847210 is your Google verification code', [
      { code: '847210', source: 'subject', confidence: 'high', context: 'G-847210 is your Google verification code' },
    ]),
    mk(360, 'Amazon <auto-confirm@amazon.com>', 'Your Amazon OTP', [
      { code: '731926', source: 'body', confidence: 'high', context: 'Your one-time password: 731926' },
    ]),
  ];
}

function updateBadge(items) {
  const codes = items.reduce((n, it) => n + it.codes.length, 0);
  chrome.action.setBadgeText({ text: codes ? String(codes) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#EA4335' });
}

async function state() {
  const settings = await getSettings();
  const { auth } = await chrome.storage.local.get('auth');
  const { cache } = await chrome.storage.local.get('cache');
  const configured = Boolean(settings.clientId);
  return {
    configured,
    signedIn: configured && Boolean(auth?.token && auth.expiresAt > Date.now()),
    demo: !configured && settings.demoMode,
    items: cache?.items || [],
    lastRefresh: cache?.lastRefresh || null,
    error: cache?.error || null,
    settings,
  };
}

async function refresh() {
  const settings = await getSettings();

  if (!settings.clientId) {
    if (settings.demoMode) {
      const items = makeDemoItems();
      await chrome.storage.local.set({ cache: { items, lastRefresh: Date.now(), error: null } });
      updateBadge(items);
    } else {
      await chrome.storage.local.set({ cache: { items: [], lastRefresh: null, error: null } });
      updateBadge([]);
    }
    return state();
  }

  const token = await getToken(false);
  if (!token) {
    await chrome.storage.local.set({ cache: { items: [], lastRefresh: null, error: 'not_signed_in' } });
    updateBadge([]);
    return state();
  }

  try {
    const query = `newer_than:${settings.searchDays}d -in:spam -in:trash`;
    const list = await gmailFetch(
      token,
      `/messages?q=${encodeURIComponent(query)}&maxResults=${settings.maxItems * 2}`,
    );
    const ids = (list.messages || []).slice(0, settings.maxItems * 2).map((m) => m.id);

    const items = [];
    for (const id of ids) {
      const msg = await gmailFetch(token, `/messages/${id}?format=full`);
      const item = messageToItem(msg);
      if (item) items.push(item);
      if (items.length >= settings.maxItems) break;
    }
    items.sort((a, b) => b.date - a.date);

    await chrome.storage.local.set({ cache: { items, lastRefresh: Date.now(), error: null } });
    updateBadge(items);
  } catch (e) {
    const { cache } = await chrome.storage.local.get('cache');
    await chrome.storage.local.set({
      cache: { ...(cache || { items: [], lastRefresh: null }), error: e.message },
    });
    updateBadge(cache?.items || []);
  }
  return state();
}

// ---------- 定时刷新 ----------

async function setupAlarm() {
  await chrome.alarms.clear(REFRESH_ALARM);
  const s = await getSettings();
  if (s.refreshMinutes > 0) {
    chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: s.refreshMinutes });
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await setupAlarm();
  refresh();
});

chrome.runtime.onStartup.addListener(() => {
  refresh();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) refresh();
});

// ---------- 消息路由（popup / options 调用） ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case 'getState':
        return state();
      case 'refresh':
        return refresh();
      case 'signIn': {
        await getToken(true);
        return refresh();
      }
      case 'signOut': {
        await clearToken();
        await chrome.storage.local.set({ cache: { items: [], lastRefresh: null, error: null } });
        updateBadge([]);
        return state();
      }
      case 'settingsChanged':
        await setupAlarm();
        return refresh();
      default:
        throw new Error(`未知消息类型: ${msg?.type}`);
    }
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ error: e.message }));
  return true; // 异步响应
});
