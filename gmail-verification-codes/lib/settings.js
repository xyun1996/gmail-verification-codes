/**
 * 设置默认值、消息协议常量与空缓存工厂。
 * 纯数据 + chrome.storage 读取，可被 background/popup/options 共用；
 * 常量部分可被 Node 测试脚本安全导入。
 */

export const DEFAULTS = {
  clientId: '', // Google Cloud OAuth Client ID
  clientSecret: '', // 可选：填入后支持 refresh_token 自动续期
  searchWindow: 72, // 搜索最近 N 小时内的邮件（72=3天 / 24=1天 / 5=5小时 / 1=1小时）
  maxItems: 15, // 最多展示多少封包含验证码的邮件
  refreshMinutes: 5, // 自动刷新间隔，0 表示关闭
  demoMode: false, // 未配置 Client ID 时展示演示数据
};

// 消息协议常量（background/popup/options 共享，避免字面量漂移）
export const MSG = {
  GET_STATE: 'getState',
  REFRESH: 'refresh',
  SIGN_IN: 'signIn',
  SIGN_OUT: 'signOut',
  SETTINGS_CHANGED: 'settingsChanged',
};

export const NOT_SIGNED_IN = 'not_signed_in';

export function emptyCache(error = null) {
  return { items: [], lastRefresh: null, error };
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const merged = { ...DEFAULTS, ...(settings || {}) };
  // 迁移旧版本（searchDays，单位天）→ searchWindow（单位小时）
  if (merged.searchWindow == null && merged.searchDays != null) {
    merged.searchWindow = merged.searchDays * 24;
  }
  return merged;
}
