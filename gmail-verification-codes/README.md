# Gmail 验证码助手（Chrome 扩展）

点击工具栏插件图标，即可查看最近的 Gmail 验证码，一键复制。

## 功能

- 通过 Gmail API（只读权限）拉取最近 N 天内的邮件
- 自动识别主题/正文中的验证码：6 位数字、4 位数字、`G-` 前缀、带空格分隔的数字、字母数字混合码
- 支持中英文关键词（verification code / OTP / 验证码 / 动态密码 等）
- 弹窗展示发件人、时间、验证码上下文，点击「复制」一键复制
- 工具栏角标显示当前验证码总数，支持定时自动刷新（默认 5 分钟）
- 未配置 Client ID 时可手动开启演示数据预览界面（默认关闭）
- 配置 Client Secret 后支持 token 自动续期（授权码 + PKCE），无需每小时重新授权

## 目录结构

```
gmail-verification-codes/
├── manifest.json            # MV3 清单
├── background.js            # Service Worker：状态聚合 + 缓存 + 定时刷新 + 消息路由
├── lib/code-extractor.js    # 验证码提取逻辑（纯 JS，可单测）
├── lib/gmail.js             # Gmail API 拉取与邮件解析
├── lib/oauth.js             # Google OAuth（隐式 / PKCE 授权码 + 自动续期）
├── lib/settings.js          # 设置默认值、消息常量、空缓存工厂
├── lib/messaging.js         # popup/options 消息发送助手
├── popup.html / css / js    # 点击图标弹出的验证码列表
├── options.html / css / js  # 设置页（Client ID、搜索范围、刷新间隔）
├── icons/                   # 插件图标（scripts/generate-icons.ps1 生成）
└── scripts/
    ├── generate-icons.ps1   # 图标生成脚本
    ├── test-extractor.mjs   # 提取逻辑单元测试
    ├── run-smoke-test.ps1   # 一键自动化冒烟测试（启动临时浏览器驱动扩展）
    ├── smoke-test.mjs       # CDP 冒烟测试（弹窗/复制/刷新/设置页/未登录态）
    ├── cdp.mjs              # 共享 CDP 客户端（调试/测试脚本复用）
    ├── probe-ext.mjs        # 调试辅助：探测已加载扩展
    ├── debug-popup.mjs      # 调试辅助：查看弹窗页面状态
    └── artifacts/           # 冒烟测试截图输出
```

## 安装（本地加载）

1. 打开 `chrome://extensions`，开启右上角「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择本目录 `gmail-verification-codes/`。
3. 记录插件卡片上显示的**扩展 ID**（后面配置 OAuth 要用）。

## 配置 Gmail API（一次性）

> 插件读取 Gmail 需要走 Google OAuth，需要在 Google Cloud 免费开通，全程不需要付费。

1. 打开 [Google Cloud Console](https://console.cloud.google.com)，新建或选择一个项目。
2. 左侧「API 和服务 → 启用 API 和服务」，搜索并启用 **Gmail API**。
3. 「API 和服务 → OAuth 同意屏幕」：
   - User Type 选 **External**（免费账号只能用 External）；
   - 填写应用名称等必填项后保存；
   - 在「测试用户」中添加你自己的 Gmail 账号。
4. 「API 和服务 → 凭据 → 创建凭据 → **OAuth 客户端 ID**」：
   - 应用类型选 **Chrome 扩展程序**；
   - 填入第 3 步记录的扩展 ID（授权重定向 URI 会自动生成为 `https://<扩展ID>.chromiumapp.org/`）；
   - 创建后复制形如 `xxxxxxxx.apps.googleusercontent.com` 的 **Client ID**。
5. 回到插件：右键插件图标 → 选项（或点击弹窗右上角 ⚙）→ 粘贴 Client ID → 保存 → 点击「登录 Gmail」完成授权。
6. 点击插件图标，即可看到最近的验证码；再次点击验证码旁的「复制」即可使用。

> 可选：在设置页填入 OAuth **Client Secret**（Web 应用类型客户端的凭据页可查看），插件会改用
> 授权码 + PKCE 流程并保存 refresh_token，token 过期后自动续期，无需每小时手动重新授权。

## 使用说明

- **刷新**：弹窗右上角 ⟳ 按钮；也可在设置页配置自动刷新间隔。
- **搜索范围**：默认最近 3 天，可在设置页调整为 3 天 / 1 天 / 5 小时 / 1 小时。
- **演示数据**：未配置 Client ID 时弹窗展示演示数据（可在设置页关闭）。
- **重新授权**：未填 Client Secret 时 access token 约 1 小时过期，过期后点击「登录 Gmail」重新授权即可；填了 Secret 则自动续期。

## 已知限制

- 只识别邮件**文本**中的验证码；图片型验证码无法识别。
- 部分服务（如银行）会在验证码数字之间插入不可见字符或把数字拆成独立元素，HTML 邮件下可能识别失败，后续版本可增强。
- 免费 Google 账号的 OAuth 测试用户有有效期（7 天），到期后需在 Cloud Console 重新确认。
- 未发布到商店的扩展 ID 由本地路径决定：**移动/重命名插件目录后，扩展 ID 会变化**，需要重新创建/修改 OAuth Client ID。
- 仅申请了 `gmail.readonly` 只读权限，插件无法修改、删除任何邮件。

## 常见问题

### 点击「登录 Gmail」报 `Error 400: redirect_uri_mismatch`

说明授权请求中的重定向地址和 Google Cloud 客户端注册的不一致。对照设置页显示的「扩展 ID / 授权重定向 URI」检查：

1. 客户端应用类型必须是 **Chrome 扩展程序**（不是 Web 应用）；
2. 「商品 ID（Item ID）」必须与设置页显示的扩展 ID 逐字符一致；
3. 若客户端已建成 Web 应用类型，可把 `https://<扩展ID>.chromiumapp.org/` 手动加入该客户端的授权重定向 URI，或直接删除重建为 Chrome 扩展程序类型；
4. 控制台修改后通常需要几分钟生效。

## 开发与测试

```bash
# 运行提取逻辑单元测试
node scripts/test-extractor.mjs

# 自动化冒烟测试（一键）：启动临时 Edge 加载扩展，验证弹窗/复制/刷新/设置页/未登录态，输出截图到 scripts/artifacts/
pwsh -File scripts/run-smoke-test.ps1

# 重新生成图标（需要 Windows + PowerShell）
pwsh -File scripts/generate-icons.ps1
```

冒烟测试覆盖：扩展加载、manifest 名称、演示数据 4 条、角标、验证码内容、相对时间、复制按钮、刷新无报错、设置页默认值、未登录提示态、无运行时异常。

> 注意：新版 Chrome（实测 151 版本）已不再支持 `--load-extension` 命令行参数，冒烟测试默认用 Edge 驱动（Edge 为 Chromium 内核，扩展行为一致）。手动加载扩展不受影响，仍走 `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序。

修改 `background.js` 或 `popup.js` 后，在 `chrome://extensions` 点击插件卡片上的「重新加载」即可生效。
