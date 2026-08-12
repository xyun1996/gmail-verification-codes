/**
 * Gmail API 访问与邮件解析（纯浏览器扩展上下文）。
 */
import { extractCodes } from './code-extractor.js';

const API_BASE = 'https://www.googleapis.com/gmail/v1/users/me';

export async function gmailFetch(token, path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    throw new ApiAuthError();
  }
  if (!res.ok) {
    throw new Error(`Gmail API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}

export class ApiAuthError extends Error {
  constructor() {
    super('登录已过期，请重新授权');
    this.name = 'ApiAuthError';
  }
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

/** 把 Gmail API 消息转成弹窗展示项；无验证码时返回 null */
export function messageToItem(msg) {
  const payload = msg.payload || {};
  const subject = headerValue(payload.headers, 'Subject');
  const parts = { plain: [], html: [] };
  collectParts(payload, parts);
  const text = parts.plain.join('\n') || htmlToText(parts.html.join('\n')) || '';

  // 低置信度候选（弱关键词远距离命中）容易误报，不进入展示
  const codes = extractCodes({ subject, text }).filter((c) => c.confidence !== 'low');
  if (!codes.length) return null;

  return {
    id: msg.id,
    date: Number(msg.internalDate) || Date.now(),
    from: headerValue(payload.headers, 'From'),
    subject: subject || '(无主题)',
    codes: codes.slice(0, 2),
  };
}
