# 贡献指南

感谢你有兴趣为 Gmail 验证码助手做贡献！

## 环境要求

- Node.js 20+（运行测试脚本）
- Windows + PowerShell（冒烟测试、图标生成脚本；也可在 Linux/macOS 上开发，但冒烟测试需自行适配浏览器路径）

## 开发流程

1. Fork 本仓库并克隆到本地
2. 加载扩展：`chrome://extensions` → 开发者模式 → 加载已解压的扩展程序 → 选择项目目录
3. 修改代码
4. 运行测试：

```bash
# 单元测试（必跑）
node scripts/test-extractor.mjs

# 冒烟测试（Windows + Edge，改动 UI/后台逻辑时建议跑）
pwsh -File scripts/run-smoke-test.ps1
```

5. 提交并推送，发起 Pull Request

## 提交规范

- 提交信息使用 Conventional Commits 风格：`feat:` / `fix:` / `refactor:` / `docs:` / `test:` / `chore:`
- 每个提交只做一件事，保持可回溯
- 不要提交 `scripts/artifacts/` 下的截图（已 gitignore）

## 代码约定

- 纯逻辑（验证码提取、设置常量）放在 `lib/`，保持不依赖 Chrome API，便于单测
- 消息协议常量统一使用 `lib/settings.js` 中的 `MSG`
- 新增识别规则时必须在 `scripts/test-extractor.mjs` 补充用例
- 冒烟测试断言修改后同步更新 `scripts/smoke-test.mjs`

## 安全说明

- 本项目只申请 `gmail.readonly` 权限；不要引入需要更高权限的功能
- 不要在代码、提交信息、issue 中粘贴真实的 Client ID / Secret / token
- 涉及隐私的行为变更（如增加权限、上传数据）需在 PR 描述中明确说明