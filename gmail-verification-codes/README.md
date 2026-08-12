# Gmail 验证码助手（Chrome 扩展）

[![CI](https://github.com/xyun1996/gmail-verification-codes/actions/workflows/ci.yml/badge.svg)](https://github.com/xyun1996/gmail-verification-codes/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![English](https://img.shields.io/badge/readme-English-blue.svg)](README.en.md)
[![Chrome Web Store](https://img.shields.io/badge/Chrome-扩展-4285F4.svg)](https://chromewebstore.google.com)

点击工具栏插件图标，即可查看最近的 Gmail 验证码，一键复制。**只读**访问你的 Gmail，不会修改、删除任何邮件。

## 功能

- 通过 Gmail API（`gmail.readonly`）拉取最近 **3 天 / 1 天 / 5 小时 / 1 小时**内的邮件
- 自动识别验证码：6/4/8 位数字、`G-` 前缀（Google 格式）、空格分隔数字（`7 2 9 4 1 8`）、字母数字混合码（大小写）
- 中英文关键词识别（verification code / OTP / 验证码 / 动态密码 等），带置信度分级与误报过滤
- 弹窗展示发件人、时间、验证码上下文，一键复制
- 工具栏角标显示验证码总数，支持定时自动刷新（默认 5 分钟，可关闭）
- 可选 Client Secret 后自动续期 token（授权码 + PKCE），无需每小时重新授权
- 未配置 Client ID 时可开启演示数据预览界面（默认关闭）

## 快速开始

1. `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」→ 选择本目录
2. 配置 Google OAuth（见下文，约 5 分钟）
3. 设置页粘贴 Client ID → 保存 → 登录 Gmail → 点图标查看验证码

## 目录结构

```
gmail-verification-codes/
├── manifest.json            # MV3 清单
├── background.js            # Service Worker：状态聚合 + 缓存 + 定时刷新 + 消息路由
├── lib/
│   ├── code-extractor.js    # 验证码提取逻辑（纯 JS，可单测）
│   ├── gmail.js             # Gmail API 拉取与邮件解析
│   ├── oauth.js             # Google OAuth（隐式 / PKCE 授权码 + 自动续期）
│   ├── settings.js          # 设置默认值、消息常量、空缓存工厂
│   └── messaging.js         # popup/options 消息发送助手
├── popup.html / css / js    # 点击图标弹出的验证码列表
├── options.html / css / js  # 设置页
├── icons/                   # 插件图标（scripts/generate-icons.ps1 生成）
├── scripts/                 # 测试与调试脚本（见「开发与测试」）
└── docs/                    # 架构、排错等详细文档
```

## 配置 Google OAuth（一次性）

> 插件读取 Gmail 必须走 Google OAuth。全程免费，推荐使用 **Web 应用**类型的客户端（原因见下文）。

### 前置：项目、API、同意屏幕

1. 打开 [Google Cloud Console](https://console.cloud.google.com)，新建或选择一个项目，**后续所有配置都在同一个项目下完成**。
2. 「API 和服务 → 启用 API 和服务」→ 搜索并启用 **Gmail API**。
3. 「API 和服务 → OAuth 同意屏幕」：
   - 用户类型选 **External**（免费账号只能用 External）
   - 填写应用名称、支持邮箱、开发者联系邮箱 → 保存
   - 「测试用户」中添加你自己的 Gmail 账号

### 方式 A（推荐）：Web 应用客户端

「API 和服务 → 凭据 → 创建凭据 → OAuth 客户端 ID」：

1. 应用类型选 **Web 应用**
2. 名称随意
3. 「授权重定向 URI」→「+ 添加 URI」→ 粘贴（`扩展ID` 换成设置页显示的 32 位 ID）：
   ```
   https://<扩展ID>.chromiumapp.org/
   ```
4. 「已获授权的 JavaScript 来源」留空 → 创建 → 复制 **Client ID**

**为什么推荐这种方式**：重定向地址是你手动粘贴的完整 URL，所见即所得；而 Chrome 扩展程序类型的重定向地址由 Item ID 自动派生，页面上看不到最终结果，Item ID 抄错一个字符就报 `redirect_uri_mismatch`，排查成本高。

### 方式 B：Chrome 扩展程序客户端

同上位置创建，但应用类型选 **Chrome 扩展程序**，「商品 ID（Item ID）」填设置页显示的扩展 ID（32 位，必须逐字符一致，Google 会自动注册 `https://<扩展ID>.chromiumapp.org/`）。

### 收尾

1. 回到插件设置页（右键图标 → 选项），粘贴 Client ID → 保存
2. **可选**：填入 Client Secret（Web 应用客户端的凭据页可查看），获得 token 自动续期
3. 点「登录 Gmail」→ 授权 → 点击插件图标查看验证码

## 设置项说明

| 设置 | 默认 | 说明 |
|---|---|---|
| OAuth Client ID | 空 | 必填，用于登录 |
| OAuth Client Secret | 空 | 可选，填了才能自动续期（PKCE 授权码流程） |
| 搜索最近 | 3 天 | 3 天 / 1 天 / 5 小时 / 1 小时 |
| 最多展示 | 15 封 | 展示的邮件上限 |
| 自动刷新 | 每 5 分钟 | 可关闭（0 = 关闭） |
| 演示数据 | 关 | 未配置 Client ID 时展示演示数据（不会写工具栏角标） |

## 使用说明

- **刷新**：弹窗右上角 ⟳；或等待自动刷新
- **复制**：悬停验证码 → 点「复制」
- **重新授权**：未填 Secret 时约 1 小时过期，过期后点「登录 Gmail」；填了 Secret 自动续期
- **验证码时间窗口**：只展示所选时间范围内的邮件（默认 3 天）

## 已知限制

- 只识别邮件**文本**中的验证码；图片型验证码无法识别
- 银行等部分服务会在数字间插入不可见字符或拆成独立 HTML 元素，可能识别失败
- 免费账号 OAuth 测试用户有 7 天有效期，到期需在 Cloud Console 重新确认
- 未发布到商店时扩展 ID 由本地路径决定：**移动/重命名目录后扩展 ID 会变**，需同步修改 OAuth 客户端
- 仅申请 `gmail.readonly` 权限，无法修改、删除任何邮件

## 文档索引

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — 架构、数据流、消息协议、OAuth 与提取规则详解
- [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) — 登录错误、识别问题、测试环境问题完整排错手册
- [CHANGELOG.md](CHANGELOG.md) — 版本历史

## 开发与测试

```bash
# 单元测试（验证码提取逻辑，12 个用例）
node scripts/test-extractor.mjs

# 冒烟测试（一键）：临时 Edge 加载扩展，验证 13 项 UI 行为，截图输出到 scripts/artifacts/
pwsh -File scripts/run-smoke-test.ps1

# 重新生成图标（Windows + PowerShell）
pwsh -File scripts/generate-icons.ps1
```

冒烟测试覆盖：扩展加载、manifest 名称、未配置默认态、设置页默认值、演示数据、角标、验证码内容、相对时间、复制、刷新、未登录提示态、无运行时异常。

> 注意：新版 Chrome（实测 151）不再支持 `--load-extension` 命令行参数，冒烟测试默认用 Edge 驱动（同为 Chromium 内核，行为一致）；手动加载不受影响。

修改代码后，在 `chrome://extensions` 点插件卡片上的「重新加载」生效。