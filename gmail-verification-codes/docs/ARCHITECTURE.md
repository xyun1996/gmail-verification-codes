# 架构说明

## 组件总览

```
┌────────────────────────────────────────────────────────────┐
│                       浏览器（Chrome/Edge）                   │
│                                                            │
│  ┌─────────┐   ┌──────────┐   ┌────────────────────────┐  │
│  │ popup   │   │ options  │   │ background (SW)        │  │
│  │ 列表 UI │   │ 设置页    │   │ 状态聚合/缓存/定时/路由   │  │
│  └────┬────┘   └────┬─────┘   └────┬───────┬───────┬───┘  │
│       │  runtime msg │              │       │       │      │
│       └──────────────┴──────────────┘       │       │      │
│                    lib/                     │       │      │
│        settings.js ── messaging.js          │       │      │
│        code-extractor.js  ◄── gmail.js      │       │      │
│                              oauth.js       │       │      │
└─────────────────────────────────────────────┼───────┼──────┘
                                              │       │
                       chrome.identity + fetch│       │fetch
                                              ▼       ▼
                              ┌────────────────┐  ┌──────────┐
                              │ accounts.google │  │ Gmail API │
                              │ (OAuth)         │  │ (readonly)│
                              └────────────────┘  └──────────┘
```

- `background.js`（Service Worker）：唯一主动逻辑入口，负责定时刷新、状态聚合、消息路由
- `popup.js`：展示缓存数据，只读状态，不直接访问 Gmail
- `options.js`：读写设置，触发 `settingsChanged` 让后台立即刷新
- `lib/`：纯逻辑模块，与页面解耦，可独立测试

## 数据流（一次刷新）

1. 触发：安装 / 浏览器启动 / alarm 到点 / popup 请求 / 设置变更
2. `refresh()` 读设置 → 取 token（`lib/oauth.js`：缓存有效→直接返回；过期且配了 Secret→静默续期；否则发起授权）
3. `gmailFetch()` 查询 `messages?q=newer_than:<window>h -in:spam -in:trash`
4. 逐封拉取 `format=full` → `messageToItem()` 提取正文 → `extractCodes()` 识别验证码
5. 全局去重（同一验证码只保留最新一封）→ 按日期降序 → 写入 `chrome.storage.local` 的 `cache`
6. `updateBadge()` 更新工具栏角标；popup 打开时从 `state()` 读取展示

## 存储结构（chrome.storage.local）

| key | 结构 | 说明 |
|---|---|---|
| `settings` | `{clientId, clientSecret, searchWindow, maxItems, refreshMinutes, demoMode}` | 用户设置 |
| `auth` | `{accessToken, refreshToken, expiresAt}` | OAuth 凭据（含可选 refresh_token） |
| `cache` | `{items, lastRefresh, error}` | 最近一次拉取结果与错误 |

## 消息协议（lib/settings.js 的 MSG 常量）

| type | 发送方 | 行为 |
|---|---|---|
| `getState` | popup/options | 返回当前状态（设置、登录态、缓存、codeCount） |
| `refresh` | popup | 立即刷新一次 |
| `signIn` | popup/options | 交互式授权后刷新 |
| `signOut` | options | 清除 token 与缓存 |
| `settingsChanged` | options | 重设定时器并立即刷新 |

哨兵值 `NOT_SIGNED_IN` 表示「已配置但未登录」，popup 据此显示登录按钮而非报错。

## OAuth 流程

### 隐式授权（未填 Client Secret）

`response_type=token` → access_token（约 1 小时）→ 过期后需交互式重新授权。

### 授权码 + PKCE（填了 Client Secret）

`response_type=code&access_type=offline&prompt=consent` + `code_challenge` → 换 token 时拿到 `refresh_token` → 过期后静默调用 token 端点续期，无需用户介入。

两种流程的重定向地址都是 `chrome.identity.getRedirectURL()` = `https://<扩展ID>.chromiumapp.org/`。

## 验证码提取规则（lib/code-extractor.js）

1. **关键词定位**：强关键词（verification/OTP/验证码/动态密码 等，strength=3）与弱关键词（code/pin/密码 等，strength=2），在 ±100 字符窗口内找候选
2. **候选类型**：纯数字 4-8 位、空格分隔数字（`7 2 9 4 1 8`）、单字母前缀（`G-847210`）、字母数字混合 6-8 位
3. **评分**：`strength×2 + 长度加成(4位=1/6位=2/8位=1) + 类型加成 − 距离×0.02`
   - `≥6` → high；`≥3.5` → medium；`<3.5` → low
4. **过滤**：低置信度候选不进入展示（弱关键词远距离命中易误报）；年份数字（19xx/20xx）在弱关键词下排除
5. **去重**：单封邮件内按验证码去重（主题/正文优先高分）；跨邮件全局去重只保留最新一封
6. 字母数字码兼容大小写；纯字母单词排除

## 测试架构

| 层 | 入口 | 覆盖 |
|---|---|---|
| 单元 | `node scripts/test-extractor.mjs` | 提取规则 12 用例（中英文、G- 前缀、空格分隔、大小写、防误报） |
| 冒烟 | `pwsh scripts/run-smoke-test.ps1` | CDP 驱动真实浏览器，13 项 UI 行为断言 + 截图 |
| 调试 | probe-ext / debug-popup / debug-extensions | 人工排查辅助 |

冒烟测试原理：启动临时 Edge（独立 profile）→ `--load-extension` 加载 → CDP 连接 → 打开扩展页面断言 DOM → 截图 → 清理。共享 CDP 客户端在 `scripts/cdp.mjs`。

> 注意：Chrome 151+ 已忽略 `--load-extension`，故自动化测试用 Edge 驱动。