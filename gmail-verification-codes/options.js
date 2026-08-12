import { DEFAULTS, MSG } from './lib/settings.js';
import { send } from './lib/messaging.js';

const els = {
  extId: document.getElementById('extId'),
  redirectUri: document.getElementById('redirectUri'),
  clientId: document.getElementById('clientId'),
  clientSecret: document.getElementById('clientSecret'),
  storedId: document.getElementById('storedId'),
  searchDays: document.getElementById('searchDays'),
  maxItems: document.getElementById('maxItems'),
  refreshMinutes: document.getElementById('refreshMinutes'),
  demoMode: document.getElementById('demoMode'),
  saveBtn: document.getElementById('saveBtn'),
  signInBtn: document.getElementById('signInBtn'),
  signOutBtn: document.getElementById('signOutBtn'),
  status: document.getElementById('status'),
};

function setStatus(text, ok) {
  els.status.textContent = text;
  els.status.className = 'status' + (ok ? ' ok' : text ? ' err' : '');
}

async function load() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = { ...DEFAULTS, ...(settings || {}) };
  els.extId.textContent = chrome.runtime.id;
  els.redirectUri.textContent = chrome.identity.getRedirectURL();
  els.clientId.value = s.clientId;
  els.clientSecret.value = s.clientSecret;
  els.storedId.textContent = s.clientId
    ? `存储中已保存的 Client ID：${s.clientId}`
    : '存储中已保存的 Client ID：（未配置）';
  els.searchDays.value = String(s.searchDays);
  els.maxItems.value = String(s.maxItems);
  els.refreshMinutes.value = String(s.refreshMinutes);
  els.demoMode.checked = Boolean(s.demoMode);
}

async function save() {
  const patch = {
    clientId: els.clientId.value.trim(),
    clientSecret: els.clientSecret.value.trim(),
    searchDays: Number(els.searchDays.value),
    maxItems: Number(els.maxItems.value),
    refreshMinutes: Number(els.refreshMinutes.value),
    demoMode: els.demoMode.checked,
  };
  await chrome.storage.local.set({ settings: patch });
  const s = await send(MSG.SETTINGS_CHANGED);
  setStatus(s?.error ? `保存失败：${s.error}` : '设置已保存，正在刷新…', !s?.error);
}

els.saveBtn.addEventListener('click', save);

els.signInBtn.addEventListener('click', async () => {
  setStatus('正在打开 Google 授权页面…');
  try {
    const s = await send(MSG.SIGN_IN);
    setStatus(s?.error ? `登录失败：${s.error}` : '登录成功，已开始拉取验证码', !s?.error);
  } catch (e) {
    setStatus(`登录失败：${e.message}`);
  }
});

els.signOutBtn.addEventListener('click', async () => {
  await send(MSG.SIGN_OUT);
  setStatus('已退出登录');
});

load();
