/**
 * Google OAuth：
 * - 未配置 Client Secret → 隐式授权（response_type=token），token 约 1 小时过期需重新授权
 * - 配置了 Client Secret → 授权码 + PKCE + offline（access_type=offline），获得 refresh_token 自动续期
 */
import { getSettings } from './settings.js';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

function base64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function pkcePair() {
  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64url(verifierBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(digest) };
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  if (!res.ok) {
    throw new Error(`token 端点 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}

function authError(e, settings) {
  return new Error(
    `授权失败：${e.message}（发送的 redirect_uri=${chrome.identity.getRedirectURL()}，client_id=${settings.clientId}）`,
  );
}

export async function clearToken() {
  await chrome.storage.local.remove('auth');
}

/**
 * 获取可用 access_token；必要时静默续期或发起授权流程。
 * @param {boolean} interactive 是否允许弹出交互授权
 * @returns {Promise<string|null>} token；不可用（未配置/非交互失败）返回 null
 */
export async function getToken(interactive) {
  const settings = await getSettings();
  const { auth } = await chrome.storage.local.get('auth');

  if (auth?.accessToken && auth.expiresAt > Date.now() + 60_000) {
    return auth.accessToken;
  }

  // 有 refresh_token 且配置了 secret → 静默续期
  if (auth?.refreshToken && settings.clientSecret) {
    try {
      const data = await tokenRequest({
        grant_type: 'refresh_token',
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        refresh_token: auth.refreshToken,
      });
      if (data.access_token) {
        const next = {
          ...auth,
          accessToken: data.access_token,
          refreshToken: data.refresh_token || auth.refreshToken,
          expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
        };
        await chrome.storage.local.set({ auth: next });
        return next.accessToken;
      }
    } catch {
      // 续期失败走完整授权
    }
  }

  if (!settings.clientId) return null;

  const useCodeFlow = Boolean(settings.clientSecret);
  const redirectUri = chrome.identity.getRedirectURL();

  if (useCodeFlow) {
    const { verifier, challenge } = await pkcePair();
    const url =
      `${AUTH_ENDPOINT}?client_id=${encodeURIComponent(settings.clientId)}` +
      `&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&scope=${encodeURIComponent(GMAIL_SCOPE)}&access_type=offline&prompt=consent` +
      `&code_challenge=${challenge}&code_challenge_method=S256`;
    try {
      const redirect = await chrome.identity.launchWebAuthFlow({ url, interactive });
      const code = new URL(redirect).searchParams.get('code');
      if (!code) throw new Error('授权失败：未获取到 authorization code');
      const data = await tokenRequest({
        code,
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      });
      if (!data.access_token) throw new Error('授权失败：token 交换未返回 access_token');
      await chrome.storage.local.set({
        auth: {
          accessToken: data.access_token,
          refreshToken: data.refresh_token || '',
          expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
        },
      });
      return data.access_token;
    } catch (e) {
      if (interactive) throw authError(e, settings);
      return null;
    }
  }

  // 隐式授权（无 secret）
  const url =
    `${AUTH_ENDPOINT}?client_id=${encodeURIComponent(settings.clientId)}` +
    `&response_type=token&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(GMAIL_SCOPE)}`;
  try {
    const redirect = await chrome.identity.launchWebAuthFlow({ url, interactive });
    const hash = new URL(redirect).hash;
    const token = hash.match(/access_token=([^&]+)/)?.[1];
    const expiresIn = Number(hash.match(/expires_in=(\d+)/)?.[1] || 3600);
    if (!token) throw new Error('授权失败：未获取到 access_token');
    await chrome.storage.local.set({
      auth: {
        accessToken: token,
        refreshToken: '',
        expiresAt: Date.now() + expiresIn * 1000 - 5 * 60 * 1000,
      },
    });
    return token;
  } catch (e) {
    if (interactive) throw authError(e, settings);
    return null;
  }
}
