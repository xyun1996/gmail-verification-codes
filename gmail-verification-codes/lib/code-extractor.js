/**
 * 从邮件主题/正文中提取验证码。
 * 纯逻辑模块，不依赖任何 Chrome API，便于用 Node 单元测试。
 */

// 强关键词：出现时，窗口内的数字大概率就是验证码
const STRONG_KEYWORDS = [
  /\b(?:verification|verifying|verify|one[\s-]?time|two[\s-]?factor|otp|passcode|security\s+code|confirmation|activation|authentication|authorization|sign[\s-]?in|login)\b/gi,
  /(?:验证码|校验码|确认码|安全码|动态密码|一次性密码|登录码|授权码|验证号码)/g,
];

// 弱关键词：单独出现时置信度较低
const WEAK_KEYWORDS = [
  /\b(?:code|pin|password|key|token)\b/gi,
  /(?:码|口令|密码)/g,
];

// 关键词前后扫描窗口（字符数）
const WINDOW = 100;

// 各类候选码的正则
const SPACED_DIGITS = /\b\d(?:[\s-]\d){3,7}\b/g; // "7 2 9 4 1 8" / "7-2-9-4"
const PREFIXED = /\b[A-Z]-\d{4,8}\b/g; // "G-847210"
const PLAIN_DIGITS = /\b\d{4,8}\b/g; // "123456"
const ALNUM = /\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{6,8}\b/g; // "8G2F7K"

function normalizeText(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 提取验证码。
 * @param {{subject?: string, text?: string, from?: string}} email
 * @returns {Array<{code: string, source: 'subject'|'body', context: string, confidence: 'high'|'medium'|'low', score: number}>}
 */
export function extractCodes({ subject = '', text = '', from = '' } = {}) {
  const results = [];
  const subjectNorm = normalizeText(subject);
  const bodyNorm = normalizeText(text);

  scanText(subjectNorm, 'subject', results);
  scanText(bodyNorm, 'body', results);

  // 按分数降序，同一验证码（无论来自主题还是正文）只保留分数最高的一条
  const seen = new Set();
  const uniq = [];
  for (const r of results.sort((a, b) => b.score - a.score)) {
    const key = r.code;
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(r);
    if (uniq.length >= 3) break;
  }

  return uniq.map(({ code, source, context, confidence, score }) => ({
    code,
    source,
    context,
    confidence,
    score,
  }));
}

function scanText(text, source, out) {
  if (!text) return;

  const matches = [];
  for (const re of STRONG_KEYWORDS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      matches.push({ index: m.index, length: m[0].length, strength: 3 });
    }
  }
  for (const re of WEAK_KEYWORDS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      matches.push({ index: m.index, length: m[0].length, strength: 1 });
    }
  }

  for (const m of matches) {
    const start = Math.max(0, m.index - WINDOW);
    const end = Math.min(text.length, m.index + m.length + WINDOW);
    const windowText = text.slice(start, end);
    collectFromWindow(windowText, m.index - start, m.strength, source, out);
  }
}

function collectFromWindow(windowText, kwPos, strength, source, out) {
  const seenLocal = new Set();

  const consider = (code, start, bonus) => {
    if (seenLocal.has(code)) return;
    seenLocal.add(code);

    // 排除疑似年份（如 "Since 2026..."），弱关键词下不采信
    if (strength < 3 && /^(19|20)\d{2}$/.test(code)) return;

    const distance = Math.abs(start - kwPos);
    const lenBonus = code.length === 6 ? 2 : code.length === 4 || code.length === 8 ? 1 : 0;
    const score = strength * 2 + lenBonus + bonus - Math.min(distance, WINDOW) * 0.02;
    const confidence = score >= 6 ? 'high' : score >= 3.5 ? 'medium' : 'low';

    const ctxStart = Math.max(0, start - 30);
    const ctxEnd = Math.min(windowText.length, start + code.length + 30);
    out.push({
      code,
      source,
      context: windowText.slice(ctxStart, ctxEnd).trim(),
      confidence,
      score,
    });
  };

  // 带分隔符的数字（1 2 3 4 5 6）
  let m;
  const spacedRe = new RegExp(SPACED_DIGITS.source, 'g');
  while ((m = spacedRe.exec(windowText))) {
    consider(m[0].replace(/[\s-]/g, ''), m.index, 1.5);
  }

  // 前缀型（G-847210）
  const prefixedRe = new RegExp(PREFIXED.source, 'g');
  while ((m = prefixedRe.exec(windowText))) {
    consider(m[0].replace(/^[A-Z]-/, ''), m.index, 1);
  }

  // 纯数字
  const plainRe = new RegExp(PLAIN_DIGITS.source, 'g');
  while ((m = plainRe.exec(windowText))) {
    if (strength < 3 && /^(19|20)\d{2}$/.test(m[0])) continue;
    consider(m[0], m.index, 0);
  }

  // 字母数字混合验证码（仅强关键词附近）
  if (strength >= 3) {
    const alnumRe = new RegExp(ALNUM.source, 'g');
    while ((m = alnumRe.exec(windowText))) {
      if (/^[A-Z]+$/.test(m[0])) continue; // 纯字母单词
      consider(m[0], m.index, 0.5);
    }
  }
}
