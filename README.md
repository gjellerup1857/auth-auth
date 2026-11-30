# Auth-Auth — Cross-Browser Authenticator / 2FA Extension

A privacy-first, offline-capable **Manifest V3 browser extension** for Chrome, Edge, and Brave. It stores your TOTP/HOTP/Steam Guard secrets locally, imports keys from **every major authenticator**, and lets you **scan on-page QR codes to bind new accounts** — all without any server.

> 繁體中文版說明請見 [README.zh-Hant.md](README.zh-Hant.md)

---

## Features

### 🗝️ Import from every authenticator
The built-in importer auto-detects nearly any format you paste or upload:

| Format | Source |
|---|---|
| `otpauth://totp/hotp/...?secret=…` | Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden, Aegis exports |
| `otpauth-migration://offline?data=…` | Google Authenticator "Export accounts" QR (includes full protobuf payload parsing) |
| JSON array / single object | Aegis, 2FAS, Authy, Bitwarden exports |
| CSV (`name,secret,issuer`) | Anything from a spreadsheet |
| Plain Base32 secrets | One per line |

Duplicates are skipped automatically. You get a preview before committing the import.

### 📷 Scan page QR codes to bind
When a site shows an "Add to Google Authenticator" QR code, bind it without touching your phone:

1. **Right-click on the QR image** → “掃描此 QRCode 綁定到 2FA 驗證器”
2. **Open the popup and hit the scan button** — auto-detects `<img>`, `<canvas>` and QR links in the page text
3. **Upload a screenshot** of the QR in the options page

Scanning uses the native `BarcodeDetector` when available, with the bundled offline `jsQR` decoder (including inverted/dark-mode re-scan) as fallback.

### ⚡ Fill codes with a right click
On any 2FA login form, right-click inside the input → **“填入 2FA 驗證碼”** → pick the account. The live code is computed in the background and typed into the *focused field* — including split 6-box OTP forms.

- The submenu is fully customizable — toggle each account's visibility from the popup or options page (**右鍵** switch)
- The menu updates automatically as you add/edit/delete accounts

### 🔐 Algorithms
- TOTP (RFC 6238) — SHA1 / SHA256 / SHA512
- 6 or 8 digit codes, custom period
- HOTP (RFC 4226) with counter increment & "next" button
- Steam Guard style codes

### ✏️ Account management
- Edit **name & issuer** anytime (popup or options page)
- Search, sort-free list with per-account countdown rings
- Click a code to copy · “複製全部代碼” (copy-all) · one-click **fill into the current page**
- Export backup as JSON or as `otpauth://` .txt
- Light theme, clean SVG icons, zero emoji in the UI
- **Internationalized UI** — Traditional Chinese, Simplified Chinese, English, Japanese, Korean (auto-follows your browser language; override anytime from the options page; all strings live in `_locales/`)

## Screenshots

| Popup — live codes with countdown rings | Options — import & QR decode | Options — account management |
|---|---|---|
| ![Popup](screenshots/popup.png) | ![Options import](screenshots/options-import.png) | ![Options manage](screenshots/options-manage.png) |

## Privacy

- All secrets live in **`chrome.storage.local`** only — nothing is ever sent anywhere.
- **No analytics, no telemetry, no network calls**, no external CDNs (jsQR is bundled).
- Everything works offline.
- Recommend exporting a JSON backup from the options page as your password-manager-style safety net.

## Install (Chrome / Edge / Brave)

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`)
2. Toggle **Developer mode** (top right)
3. **Load unpacked** → select the `authenticator-extension/` folder

No building step is required — the repo is ready to load as-is by design.

## Project structure

```
manifest.json                 MV3 manifest (no build tooling required)
icons/                        16 / 32 / 48 / 128 px (rounded, transparent)
screenshots/                  product interface shots (popup + options pages)
lib/jsQR.min.js               bundled offline QR decoder (jsQR 1.4.0)
src/common/auth-core.js       Zero-dependency TOTP/HOTP/otpauth/migration/import parser
src/common/store.js           chrome.storage.local wrapper
src/popup/                    Code list, scanning, manual add (light theme)
src/options/                  Import/export, upload-QR decode, manage accounts
src/content/content.js        Page QR scanning + focused-field code filling
src/background/service-worker.js  Context menus (scan & fill) + message relay
```

## Development notes

- All JS files are plain ES5-ish/ES2015+, checkable with `node --check`
- The context-menu fill list is rebuilt from `chrome.storage` on every change (`storage.onChanged`)
- The QR scan flow: content script (`SCAN_QR` message) → background parses → saves to storage

## License

MIT
---

## Support

如果 Auth-Auth 有幫你節省時間，歡迎請作者喝一杯咖啡支持持續維護與開源更新！  
If Auth-Auth saves you time, consider buying the author a coffee:

| Channel | Network / Type | Address / Account |
| --- | --- | --- |
| **PayPal** | Email | `rebeccajessica1989@gmail.com` |
| **USDT** | TRC20 | `TGmHUpqyizzhMwMpudJQct7hY89KA9uYqg` |
| **BNB** | BEP20 / BSC | `0x2e527bcd84549e3e1eecbfe612273f8fb1a2ef84` |
| **BTC** | Bitcoin | `1DXG7P7SEvHzK38Aa8E3mhjkkq7tDpPNyg` |
| **ETH** | ERC20 | `0x2e527bcd84549e3e1eecbfe612273f8fb1a2ef84` |

> 轉帳加密貨幣前請再次確認網路類型。Please double-check the transfer network before sending crypto.

---

## 作者與授權 Author & License

- **Author**: [gjellerup1857](https://github.com/gjellerup1857)
- **Email**: [gjellerup1857@gmail.com](mailto:gjellerup1857@gmail.com)
- **LinkedIn**: [linkedin.com/in/gjellerup1857](https://www.linkedin.com/in/gjellerup1857)
- **License**: Released under the [MIT License](./LICENSE).
