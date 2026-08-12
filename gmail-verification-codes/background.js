/**
 * 后台 Service Worker（MV3, ES Module）
 * 职责：状态聚合、定时刷新、角标、消息路由（OAuth 见 lib/oauth.js，Gmail 见 lib/gmail.js）
 */
import { MSG, NOT_SIGNED_IN, emptyCache, getSettings } from './lib/settings.js';
import { ApiAuthError, gmailFetch, messageToItem } from './lib/gmail.js';
import { clearToken, getToken } from './lib/oauth.js';

const REFRESH_ALARM = 'gmail-code-refresh';

// ---------- 角标 ----------

function updateBadge(items) {
  const codes = items.reduce((n, it) => n + it.codes.length, 0);
  chrome.action.setBadgeText({ text: codes ? String(codes) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#EA4335' });
}

// ---------- 状态 ----------

async function state() {
  const settings = await getSettings();
  const { auth } = await chrome.storage.local.get('auth');
  const { cache } = await chrome.storage.local.get('cache');
  const configured = Boolean(settings.clientId);
  const items = cache?.items || [];
  return {
    configured,
    signedIn: configured && Boolean(auth?.accessToken && auth.expiresAt > Date.now()),
    demo: !configured && settings.demoMode,
    items,
    codeCount: items.reduce((n, it) => n + it.codes.length, 0),
    lastRefresh: cache?.lastRefresh || null,
    error: cache?.error || null,
    settings,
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

/** 跨邮件全局去重：同一验证码只保留最新一封（items 需已按日期降序） */
function dedupeCodesAcrossItems(items) {
  const seenCodes = new Set();
  const unique = [];
  for (const it of items) {
    const codes = it.codes.filter((c) => !seenCodes.has(c.code));
    for (const c of codes) seenCodes.add(c.code);
    if (codes.length) unique.push({ ...it, codes });
  }
  return unique;
}

async function refresh() {
  const settings = await getSettings();

  if (!settings.clientId) {
    if (settings.demoMode) {
      // 演示数据只进弹窗，不写工具栏角标（避免误当真实验证码）
      await chrome.storage.local.set({ cache: { items: makeDemoItems(), lastRefresh: Date.now(), error: null } });
      updateBadge([]);
    } else {
      await chrome.storage.local.set({ cache: emptyCache() });
      updateBadge([]);
    }
    return state();
  }

  const token = await getToken(false);
  if (!token) {
    await chrome.storage.local.set({ cache: emptyCache(NOT_SIGNED_IN) });
    updateBadge([]);
    return state();
  }

  try {
    const query = `newer_than:${settings.searchWindow}h -in:spam -in:trash`;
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
      if (items.length >= settings.maxItems * 2) break;
    }
    items.sort((a, b) => b.date - a.date);
    const uniqueItems = dedupeCodesAcrossItems(items).slice(0, settings.maxItems);

    await chrome.storage.local.set({ cache: { items: uniqueItems, lastRefresh: Date.now(), error: null } });
    updateBadge(uniqueItems);
  } catch (e) {
    if (e instanceof ApiAuthError) await clearToken();
    const { cache } = await chrome.storage.local.get('cache');
    await chrome.storage.local.set({
      cache: { ...(cache || emptyCache()), error: e.message },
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

// ---------- 消息路由 ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case MSG.GET_STATE:
        return state();
      case MSG.REFRESH:
        return refresh();
      case MSG.SIGN_IN: {
        await getToken(true);
        return refresh();
      }
      case MSG.SIGN_OUT: {
        await clearToken();
        await chrome.storage.local.set({ cache: emptyCache() });
        updateBadge([]);
        return state();
      }
      case MSG.SETTINGS_CHANGED:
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
