/* service-worker.js — 右鍵選單(掃描 QR + 填入驗證碼) + 訊息中繼 (Brave/Chrome/Edge 通用 MV3) */
importScripts('../common/auth-core.js');

var FILL_PREFIX = 'fill:';

function entryTitle(e) {
  return (e.issuer ? e.issuer + ' · ' : '') + e.name;
}

function rebuildMenus() {
  if (!chrome.contextMenus) return;
  try {
    chrome.contextMenus.removeAll(function () {
      chrome.contextMenus.create({
        id: 'scan-qr-bind',
        title: '掃描此 QRCode 綁定到 2FA 驗證器',
        contexts: ['image']
      });
      chrome.contextMenus.create({
        id: 'scan-page-qr',
        title: '掃描本頁 QRCode 綁定 2FA',
        contexts: ['page', 'frame']
      });
      chrome.contextMenus.create({
        id: 'fill-parent',
        title: '填入 2FA 驗證碼',
        contexts: ['editable']
      });
      chrome.storage.local.get(['totp_entries_v1'], function (res) {
        var all = Array.isArray(res.totp_entries_v1) ? res.totp_entries_v1 : [];
        var menu = all.filter(function (e) { return e.showInMenu !== false; });
        menu.slice(0, 10).forEach(function (e) {
          chrome.contextMenus.create({
            id: FILL_PREFIX + e.id,
            parentId: 'fill-parent',
            title: entryTitle(e),
            contexts: ['editable']
          });
        });
        if (menu.length > 10) {
          chrome.contextMenus.create({
            id: 'fill-more',
            parentId: 'fill-parent',
            title: '更多帳號… (另有 ' + (menu.length - 10) + ' 組)',
            contexts: ['editable']
          });
        }
        if (!menu.length) {
          chrome.contextMenus.create({
            id: 'fill-empty',
            parentId: 'fill-parent',
            title: all.length ? '所有帳號已從右鍵選單隱藏 (在工具列圖示中開啟)' : '尚無帳號,請先掃描 QR 綁定',
            enabled: false,
            contexts: ['editable']
          });
        }
      });
    });
  } catch (e) { /* 某些瀏覽器限制,忽略 */ }
}

function ensureContentScript(tabId) {
  return chrome.scripting.executeScript({
    target: { tabId: tabId },
    files: ['lib/jsQR.min.js', 'src/common/auth-core.js', 'src/content/content.js']
  });
}

async function fillCodeFor(tab, entryId) {
  const got = await chrome.storage.local.get(['totp_entries_v1']);
  const all = Array.isArray(got.totp_entries_v1) ? got.totp_entries_v1 : [];
  const e = all.find(function (x) { return x.id === entryId; });
  if (!e) return false;
  let code;
  try {
    if (e.type === 'hotp') {
      code = await AuthCore.hotp(AuthCore.base32Decode(e.secret), e.counter || 0, e.algorithm, e.digits, 'hotp');
      e.counter = (e.counter || 0) + 1;
      await chrome.storage.local.set({ totp_entries_v1: all });
    } else {
      code = await AuthCore.totp(e);
    }
  } catch (err) { return false; }
  try {
    await chrome.tabs.sendMessage(tab.id, { cmd: 'FILL_CODE', code: code, focused: true });
  } catch (e2) {
    try {
      await ensureContentScript(tab.id);
      await chrome.tabs.sendMessage(tab.id, { cmd: 'FILL_CODE', code: code, focused: true });
    } catch (e3) { return false; }
  }
  chrome.action.setBadgeText({ text: '✓', tabId: tab.id });
  chrome.action.setBadgeBackgroundColor({ color: '#30A46C', tabId: tab.id });
  setTimeout(function () { chrome.action.setBadgeText({ text: '', tabId: tab.id }); }, 2500);
  return true;
}

chrome.runtime.onInstalled.addListener(function () {
  rebuildMenus();
  try { chrome.alarms.create('tick', { periodInMinutes: 0.5 }); } catch (e) {}
});

chrome.runtime.onStartup.addListener(rebuildMenus);
chrome.storage.onChanged.addListener(function (changes, area) {
  if (area === 'local' && changes.totp_entries_v1) rebuildMenus();
});

chrome.contextMenus.onClicked.addListener(async function (info, tab) {
  try {
    if (!tab || tab.id == null) return;

    // 填入驗證碼: 直接以帳號 id 為選單 id
    if (info.menuItemId.indexOf(FILL_PREFIX) === 0) {
      await fillCodeFor(tab, info.menuItemId.slice(FILL_PREFIX.length));
      return;
    }
    if (info.menuItemId === 'fill-more') {
      try { await chrome.action.openPopup(); } catch (e) {}
      return;
    }
    if (info.menuItemId !== 'scan-qr-bind' && info.menuItemId !== 'scan-page-qr') return;

    const srcUrl = info.menuItemId === 'scan-qr-bind' ? (info.srcUrl || null) : null;
    let res;
    try {
      res = await chrome.tabs.sendMessage(tab.id, { cmd: 'SCAN_QR', srcUrl: srcUrl });
    } catch (e) {
      await ensureContentScript(tab.id);
      res = await chrome.tabs.sendMessage(tab.id, { cmd: 'SCAN_QR', srcUrl: srcUrl });
    }
    const otp = (res && res.data && res.data.otp) || [];
    if (!otp.length) {
      chrome.action.setBadgeText({ text: '!', tabId: tab.id });
      chrome.action.setBadgeBackgroundColor({ color: '#E5484D', tabId: tab.id });
      setTimeout(function () { chrome.action.setBadgeText({ text: '', tabId: tab.id }); }, 4000);
      return;
    }
    const entries = [];
    otp.forEach(function (u) {
      if (/^otpauth-migration:/i.test(u)) {
        AuthCore.parseMigrationUrl(u).forEach(function (e) { entries.push(e); });
      } else {
        var p = AuthCore.parseOtpAuthUrl(u);
        if (p) entries.push(p);
      }
    });
    if (entries.length) {
      const got = await chrome.storage.local.get(['totp_entries_v1']);
      const all = Array.isArray(got.totp_entries_v1) ? got.totp_entries_v1 : [];
      const seen = new Set(all.map(function (e) { return e.issuer + '|' + e.name + '|' + e.secret; }));
      let added = 0;
      entries.forEach(function (e) {
        const k = e.issuer + '|' + e.name + '|' + e.secret;
        if (!seen.has(k)) { all.push(e); seen.add(k); added++; }
      });
      await chrome.storage.local.set({ totp_entries_v1: all });
      chrome.action.setBadgeText({ text: String(added || ''), tabId: tab.id });
      chrome.action.setBadgeBackgroundColor({ color: '#30A46C', tabId: tab.id });
      setTimeout(function () { chrome.action.setBadgeText({ text: '', tabId: tab.id }); }, 4000);
      try { await chrome.action.openPopup(); } catch (e) {}
    }
  } catch (e) { /* 靜默 */ }
});

// popup 要求掃描目前分頁時的中繼 (處理 content 尚未注入的情況)
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.cmd === 'SCAN_ACTIVE_TAB') {
    (async function () {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab) { sendResponse({ ok: false, error: '找不到目前分頁' }); return; }
      try {
        const r = await chrome.tabs.sendMessage(tab.id, { cmd: 'SCAN_QR', srcUrl: null });
        sendResponse({ ok: true, data: r.data || r });
      } catch (e) {
        try {
          await ensureContentScript(tab.id);
          const r2 = await chrome.tabs.sendMessage(tab.id, { cmd: 'SCAN_QR', srcUrl: null });
          sendResponse({ ok: true, data: r2.data || r2 });
        } catch (e2) {
          sendResponse({ ok: false, error: '無法讀取本頁(可能是 chrome:// 或瀏覽器設定頁,請改用截圖/上傳 QR 圖片)' });
        }
      }
    })();
    return true;
  }
});
