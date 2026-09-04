/* i18n.js — 統一翻譯入口 (popup / options / content / background 共用)
 * 優先使用使用者手動選擇的語言 (存在 storage 的 auth_locale),
 * 未設定 (auto) 時使用 chrome.i18n (跟隨瀏覽器語言)。
 * 手動語言的字典來自 locales.js (由 messages.json 產生)。
 * JS 用 I18n.t('key', [sub1]); HTML 靜態文字用 data-i18n 屬性。
 * 缺少翻譯時回傳 key 本身,方便偵測漏翻。
 */
(function (global) {
  'use strict';

  var STORE_KEY = 'auth_locale';
  var override = 'auto'; // 'auto' | 'en' | 'zh_TW' | 'zh_CN' | 'ja' | 'ko'
  var ready = false;

  function dict() {
    try {
      if (typeof I18nDict !== 'undefined' && I18nDict) return I18nDict;
    } catch (e) { /* ignore */ }
    return null;
  }

  function subPlaceholders(msg, subs) {
    if (!subs) return msg;
    var arr = Array.isArray(subs) ? subs : [subs];
    arr.forEach(function (sv, i) {
      msg = String(msg).split('$' + (i + 1)).join(String(sv));
    });
    return msg;
  }

  var API = {
    getMessage: function (key, subs) {
      // 1) 手動覆寫
      if (override && override !== 'auto') {
        var d = dict();
        if (d && d[override] && d[override][key] !== undefined && d[override][key] !== '') {
          return subPlaceholders(d[override][key], subs);
        }
      }
      // 2) 瀏覽器語言
      try {
        if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
          return chrome.i18n.getMessage(key, subs);
        }
      } catch (e) { /* ignore */ }
      return null;
    },

    // 取目前有效語系 (手動設定優先)
    getLocale: function () {
      if (override && override !== 'auto') return override;
      try {
        if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) {
          return chrome.i18n.getUILanguage();
        }
        var nav = (global.navigator && (global.navigator.language || global.navigator.userLanguage)) || 'en';
        return String(nav).replace('-', '_');
      } catch (e) { return 'en'; }
    },

    getOverride: function () { return override; },

    // 讀取已儲存的手動語言;各進入點啟動時呼叫一次即可
    init: function () {
      if (ready) return Promise.resolve(override);
      return new Promise(function (resolve) {
        try {
          var c = (typeof chrome !== 'undefined' && chrome.storage) ? chrome :
                  (typeof browser !== 'undefined' && browser.storage ? browser : null);
          if (!c) { ready = true; resolve(override); return; }
          c.storage.local.get([STORE_KEY], function (res) {
            var v = res && res[STORE_KEY];
            if (v === 'en' || v === 'zh_TW' || v === 'zh_CN' || v === 'ja' || v === 'ko' || v === 'auto') {
              override = v;
            }
            ready = true;
            resolve(override);
          });
        } catch (e) { ready = true; resolve(override); }
      });
    },

    // 儲存手動語言 ('auto' 表示跟隨瀏覽器)
    setLocale: function (loc) {
      override = (loc === 'en' || loc === 'zh_TW' || loc === 'zh_CN' || loc === 'ja' || loc === 'ko') ? loc : 'auto';
      try {
        var c = (typeof chrome !== 'undefined' && chrome.storage) ? chrome :
                (typeof browser !== 'undefined' && browser.storage ? browser : null);
        if (c) {
          var obj = {};
          obj[STORE_KEY] = override;
          c.storage.local.set(obj, function () {});
        }
      } catch (e) { /* ignore */ }
      return override;
    },

    // 翻譯;subs 為替代字串陣列 (對應訊息中的 $1 $2)
    t: function (key, subs) {
      var m = API.getMessage(key, subs);
      if (m === null || m === undefined || m === '') return key;
      return m;
    }
  };

  global.I18n = API;
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this));
