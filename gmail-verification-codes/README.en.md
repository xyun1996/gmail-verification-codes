# Gmail Verification Codes (Chrome Extension)

View your recent Gmail verification codes with one click. **Read-only** access to your Gmail — it can never modify or delete any message.

## Features

- Fetches recent emails via the Gmail API (`gmail.readonly`) within **3 days / 1 day / 5 hours / 1 hour**
- Detects verification codes: 4/6/8-digit numbers, `G-` prefixed codes (Google format), space-separated digits (`7 2 9 4 1 8`), and alphanumeric codes (both cases)
- Bilingual keyword detection (verification code / OTP / 验证码 / 动态密码 ...) with confidence scoring and false-positive filtering
- Popup shows sender, time, and code context; one-click copy
- Toolbar badge with the total code count; optional auto-refresh (default every 5 minutes)
- Optional Client Secret enables token auto-renewal via Authorization Code + PKCE
- Demo data mode for previewing the UI before configuring OAuth (off by default)

## Quick Start

1. Go to `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select this directory
2. Configure Google OAuth (see README, ~5 minutes)
3. Paste the Client ID in the options page → Save → Sign in → click the icon to see your codes

## Documentation

- [README.md](README.md) — full setup guide (Chinese)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — architecture, data flow, message protocol, OAuth flow, extraction rules
- [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) — troubleshooting handbook
- [CONTRIBUTING.md](CONTRIBUTING.md) — contribution guide
- [CHANGELOG.md](CHANGELOG.md) — release history

## Development & Testing

```bash
# Unit tests (extraction logic, 12 cases)
node scripts/test-extractor.mjs

# Smoke test (Windows + Edge): launches a temporary Edge with the extension
# and asserts 13 UI behaviors, screenshots to scripts/artifacts/
pwsh -File scripts/run-smoke-test.ps1

# Regenerate icons (Windows + PowerShell)
pwsh -File scripts/generate-icons.ps1
```

> Note: Chrome 151+ ignores the `--load-extension` flag, so automated smoke tests use Edge (same Chromium engine). Manual loading is unaffected.

## Security

- Only requests the `gmail.readonly` scope — it cannot read, modify, or delete anything beyond reading your mailbox messages.
- Tokens and credentials are stored only in `chrome.storage.local`, scoped to this extension.

## License

[MIT](LICENSE)