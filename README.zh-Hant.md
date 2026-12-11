# Auth-Auth — 跨瀏覽器 2FA 驗證器擴充功能

**Auth-Auth** 是一款免伺服器、隱私優先的跨瀏覽器（Chrome / Edge / Brave）2FA 驗證器擴充功能，以零建置原生 JavaScript（Manifest V3、WebCrypto、`chrome.storage.local`）打造，讓使用者無須依賴手機或雲端即可在電腦端離線管理所有兩步驟驗證金鑰。它支援 TOTP（SHA1/256/512）、HOTP 與 Steam Guard，能萬用匯入各大驗證器（含 Google Authenticator `otpauth-migration://` protobuf、JSON、CSV、Base32），並提供網頁 QR Code 即時掃描綁定（原生 `BarcodeDetector` + 離線 `jsQR` 備援）、右鍵一鍵填入驗證碼（相容 6 格分散式 OTP 輸入框）與 5 語系即時切換。

> English version: [README.md](README.md)

---

## 功能

### 🗝️ 匯入所有 Authenticator 金鑰
內建萬用匯入,自動識別多種格式:

| 格式 | 來源 |
|---|---|
| `otpauth://totp/hotp/...?secret=…` | Google Authenticator、Microsoft Authenticator、1Password、Bitwarden、Aegis 匯出 |
| `otpauth-migration://offline?data=…` | Google Authenticator「匯出帳號」QR(含完整 protobuf 解析) |
| JSON 陣列 / 單筆 | Aegis、2FAS、Authy、Bitwarden 匯出 |
| CSV (`名稱,Secret,發行者`) | 任何試算表 |
| 純 Base32 Secret | 一行一組 |

自動跳過重複項目,匯入前先顯示預覽。

### 📷 掃描網頁 QRCode 綁定
網站出現「綁定 Google 驗證器」QR 時,不用拿手機:

1. **在 QR 圖片上按右鍵** →「掃描此 QRCode 綁定到 2FA 驗證器」
2. **開啟 popup 按掃描按鈕** — 自動偵測 `<img>`、`<canvas>` 與頁面文字中的 QR 連結
3. **設定頁上傳 QR 截圖**辨識

掃描優先使用原生 `BarcodeDetector`,內建離線 `jsQR` 備援(含深色/反色重掃)。

### ⚡ 右鍵一鍵填入驗證碼
在 2FA 登入頁的輸入框按右鍵 →「填入 2FA 驗證碼」→ 選帳號,即時算出代碼並填入**目前聚焦的欄位**,也支援 6 格分散式 OTP 輸入框。

- 子選單可自定義:popup 或設定頁的「右鍵」開關可控制各帳號是否顯示
- 新增/編輯/刪除帳號時選單自動更新

### 🔐 演算法支援
- TOTP (RFC 6238) — SHA1 / SHA256 / SHA512
- 6 / 8 位代碼、自訂週期
- HOTP (RFC 4226),含 counter 遞增與「下一組」按鈕
- Steam Guard 風格代碼

### ✏️ 完整管理
- 隨時**編輯名稱 / 發行者**(popup 或設定頁)
- 搜尋、每帳號倒數環
- 點選代碼即複製、「複製全部代碼」、一鍵**填入目前網頁**
- 匯出備份:JSON 或 `otpauth://` .txt
- 淺色主題、簡潔 SVG 圖示、介面零表情符號
- **多語系介面** — 繁體中文、簡體中文、英文、日文、韓文(預設跟隨瀏覽器語言,可在設定頁手動切換;所有字串都在 `_locales/`)

## 介面截圖

| Popup — 即時代碼與倒數環 | 設定頁 — 匯入與 QR 辨識 | 設定頁 — 帳號管理 |
|---|---|---|
| ![Popup](screenshots/popup.png) | ![Options import](screenshots/options-import.png) | ![Options manage](screenshots/options-manage.png) |

## 隱私

- 所有金鑰只存於本機 `chrome.storage.local`,**絕不外傳**。
- 無分析、無遙測、無任何網路請求;jsQR 已打包,完全離線可用。
- 建議定期到設定頁「匯出 JSON」作為密碼管理員式的備援。

## 安裝 (Chrome / Edge / Brave)

1. 打開 `chrome://extensions`(或 `edge://extensions`、`brave://extensions`)
2. 開啟右上角「開發人員模式」
3. 點「載入未封裝項目」→ 選擇直接包含 `manifest.json` 與 `_locales/` 的專案根目錄（若為 ZIP 下載請先完整解壓縮）

本專案刻意不需編譯,資料夾載入即可用。

## 專案結構

```
manifest.json                 MV3 manifest(無需建置工具)
_locales/                     5 語系翻譯檔 (en、ja、ko、zh_CN、zh_TW)
icons/                        16 / 32 / 48 / 128(圓角、透明)
screenshots/                  產品介面截圖(popup 與設定頁)
lib/jsQR.min.js               打包的離線 QR 解碼器 (jsQR 1.4.0)
src/common/auth-core.js       零依賴 TOTP/HOTP/otpauth/migration/匯入解析核心
src/common/store.js           chrome.storage.local 封裝
src/common/i18n.js            統一多語系介面入口(跟隨瀏覽器或手動切換)
src/common/locales.js         由 _locales/ 產生的內嵌多語系字典
src/popup/                    代碼列表、掃描、手動新增(淺色主題)
src/options/                  匯入/匯出、上傳 QR 辨識、帳號管理
src/content/content.js        頁面 QR 掃描 + 聚焦欄位填入
src/background/service-worker.js  右鍵選單(掃描與填入) + 訊息中繼
```

## 開發備註

- 全部 JS 皆為 ES2015+ 相容寫法,可直接 `node --check` 驗證
- 右鍵填入選單由 `chrome.storage` 變更事件(`storage.onChanged`)重建
- QR 掃描流程:content script(`SCAN_QR` 訊息)→ background 解析 → 存入 storage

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
