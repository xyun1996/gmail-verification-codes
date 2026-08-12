# 排错手册

按症状查找。登录类错误发生时，弹窗会显示插件实际发送的 `redirect_uri` 与 `client_id`，先复制这些信息再对照下表。

## 一、登录 / OAuth 错误

### 1. `Error 400: redirect_uri_mismatch`

**原因**：授权请求里的重定向地址未在该 OAuth 客户端注册。

**排查**：

1. 设置页确认「授权重定向 URI」= `https://<你的扩展ID>.chromiumapp.org/`
2. 控制台打开该客户端核对：
   - **Web 应用**类型：重定向 URI 列表里必须有上面这个地址（粘贴的是完整 URL，所见即所得）
   - **Chrome 扩展程序**类型：「商品 ID（Item ID）」必须与扩展 ID 逐字符一致（重定向由 Item ID 自动派生，页面上不显示，抄错一个字母就会 mismatch）
3. 修改后等 1~2 分钟再试

**快速自测**（不依赖插件，直接模拟请求）：

```powershell
curl.exe -s -D - -o NUL "https://accounts.google.com/o/oauth2/v2/auth?client_id=<ClientID>&response_type=token&redirect_uri=<编码后的重定向URI>&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fgmail.readonly"
```

- 返回 `Location: .../signin/identifier?...` → 配置正确
- 返回 `Location: .../signin/oauth/error?authError=...redirect_uri_mismatch...` → 仍不匹配

**实战建议**：优先使用 **Web 应用**类型客户端（重定向 URI 可显式编辑），避免 Item ID 手输错误。

### 2. `Error 401: deleted_client`

**原因**：插件里保存的 Client ID 对应的客户端已被删除（或保存的是旧值）。

**修复**：

1. 控制台「凭据」确认当前客户端存在，复制它的 Client ID
2. 设置页粘贴新值 → 保存 → 确认「存储中已保存的 Client ID」行已更新
3. 若错误信息里的 `client_id=` 仍是旧值 → 说明保存未生效或点登录的不是同一个扩展实例（检查 `chrome://extensions` 是否有多个副本）

### 3. `The user did not approve access`

**原因**：授权窗口未完成批准。

**逐项排查**：

1. 是否手动取消了弹窗（点「取消」或关了窗口）
2. OAuth 同意屏幕 → 「测试用户」里是否添加了你的 Gmail（没加会拒绝）
3. 授权页是否显示红色错误页 → 把错误文字截图记录
4. Gmail API 是否在**同一个项目**下启用

### 4. `Error 401: invalid_client`

**原因**：Client ID 不存在或格式错误。检查设置页是否粘贴完整、有无多余空格，客户端是否在别的项目里。

### 5. 授权页提示「应用未验证 / 正在测试模式」

测试模式应用的正常提示，点「高级 → 继续前往」即可。测试用户 7 天过期后需在同意屏幕重新确认。

### 6. token 过期（约 1 小时）

- 未填 Client Secret：弹窗点「登录 Gmail」重新授权
- 已填 Client Secret：自动续期，无需操作

## 二、识别问题

### 验证码没显示

1. 邮件是否在设置的**时间窗口**内（默认 3 天）
2. 验证码是否为**图片**（插件只识别文本）
3. 邮件正文是否为纯 HTML 且数字被拆成独立元素（银行邮件常见）
4. 验证码距离关键词超过 100 字符（超出扫描窗口）
5. 数字之间夹了不可见字符

验证提取规则是否正常：`node scripts/test-extractor.mjs`。

### 误报 / 显示了非验证码数字

- 低置信度候选已被过滤；若仍误报，检查该邮件是否在弱关键词（如 code/pin）附近出现其他数字（如账号、日期）
- 年份数字（19xx/20xx）在弱关键词下不采信

## 三、测试环境问题

### Chrome 不加载 `--load-extension`

Chrome 151+ 已移除该命令行参数。手动加载走 `chrome://extensions` → 开发者模式；自动化测试用 Edge（`pwsh scripts/run-smoke-test.ps1`）。

### 扩展 ID 变了

未发布扩展的 ID 由**本地绝对路径**决定，移动/重命名目录即变。ID 变化后需同步修改 OAuth 客户端的 Item ID / 重定向 URI。需要固定 ID 时可在 manifest.json 加 `key` 字段（商店公钥），或固定目录路径。

### 冒烟测试失败快速定位

1. 用 `node scripts/probe-ext.mjs <port>` 确认扩展已加载及 manifest 名称
2. 用 `node scripts/debug-popup.mjs <port> <扩展ID>` 查看弹窗实际渲染内容
3. 查看 `scripts/artifacts/` 下的截图

## 四、其他

- 弹窗一直「尚未刷新」：确认已配置且已登录；alarm 在浏览器关闭时不触发，下次打开浏览器由 `onStartup` 刷新
- 设置了自动刷新但没生效：确认 `refreshMinutes > 0`；修改后需「保存设置」
- 复制按钮显示「失败」：浏览器拒绝剪贴板写入（无焦点/权限），真实点击场景通常正常