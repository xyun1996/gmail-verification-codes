import { extractCodes } from '../lib/code-extractor.js';
import assert from 'node:assert/strict';

const cases = [
  {
    name: '英文 6 位验证码',
    input: {
      subject: 'Your Acme verification code',
      text: 'Hello,\n\nYour verification code is 123456. It expires in 10 minutes.\n\nThanks',
    },
    expect: ['123456'],
  },
  {
    name: '中文验证码',
    input: {
      subject: '微信支付',
      text: '您的验证码是 884521，5 分钟内有效。请勿泄露。',
    },
    expect: ['884521'],
  },
  {
    name: '主题中包含验证码',
    input: {
      subject: '[Acme] 445566 is your security code',
      text: 'Please use the code above.',
    },
    expect: ['445566'],
  },
  {
    name: '数字带空格分隔',
    input: {
      subject: 'Acme OTP',
      text: 'Your one-time password: 7 2 9 4 1 8',
    },
    expect: ['729418'],
  },
  {
    name: 'G- 前缀验证码',
    input: {
      subject: 'G-847210 is your Google verification code',
      text: 'Use it to sign in.',
    },
    expect: ['847210'],
  },
  {
    name: '字母数字混合验证码',
    input: {
      subject: 'Acme login',
      text: 'Your verification code is 8G2F7K.',
    },
    expect: ['8G2F7K'],
  },
  {
    name: '无关键词不提取（避免账号数字误报）',
    input: {
      subject: 'Welcome to Acme',
      text: 'Your account number is 12345678. Thanks for joining!',
    },
    expect: [],
  },
  {
    name: '排除年份数字',
    input: {
      subject: 'Acme code',
      text: 'Since 2026 we offer new plans. Code: 556677',
    },
    expect: ['556677'],
  },
  {
    name: '正文与主题重复时只保留一条',
    input: {
      subject: 'Your verification code 123456',
      text: 'Your verification code is 123456.',
    },
    expect: ['123456'],
    expectSources: ['subject'],
  },
];

let failed = 0;
for (const c of cases) {
  const got = extractCodes(c.input);
  const codes = got.map((r) => r.code);
  try {
    assert.deepEqual(codes, c.expect, `codes mismatch`);
    if (c.expectSources) {
      assert.deepEqual(
        got.map((r) => r.source),
        c.expectSources,
        `source mismatch`,
      );
    }
    // 置信度检查：第一候选不应是 low
    if (got.length && c.expectConfidenceHigh) {
      assert.equal(got[0].confidence, 'high');
    }
    console.log(`✓ ${c.name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${c.name}: ${e.message}`);
    console.error(`  got: ${JSON.stringify(got)}`);
  }
}

console.log(`\n${cases.length - failed}/${cases.length} 通过`);
process.exit(failed ? 1 : 0);
