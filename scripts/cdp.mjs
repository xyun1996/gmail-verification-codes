/**
 * 共享 CDP（Chrome DevTools Protocol）客户端，供 smoke-test / 调试脚本复用。
 */
import fs from 'node:fs';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function jget(base, p = '') {
  const r = await fetch(base + p);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${p}`);
  return r.json();
}

export class CDP {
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

  async shot(name, dir) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    const p = path.join(dir, `${name}.png`);
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    return p;
  }
}
