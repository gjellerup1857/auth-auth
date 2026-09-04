/* i18n.js — 統一翻譯入口 (popup / options / content / background 共用)
 * 使用 chrome.i18n 讀取各語系 messages.json。
 * 可直接在 HTML 用 __MSG_key__ 佔位符,或在 JS 用 I18n.t('key', [sub1])。
 * 缺少翻譯時回傳 key 本身,方便偵測漏翻。
 */
(function (global) {
  'use strict';

  var API = {
    getMessage: function (key, subs) {
      try {
        if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
          return chrome.i18n.getMessage(key, subs);
        }
      } catch (e) { /* ignore */ }
      return null;
    },

    // 取目前介面語系,如 zh_TW / en / ja / ko
    getLocale: function () {
      try {
        if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) {
          return chrome.i18n.getUILanguage();
        }
        var nav = (global.navigator && (global.navigator.language || global.navigator.userLanguage)) || 'en';
        return String(nav).replace('-', '_');
      } catch (e) { return 'en'; }
    },

    // 翻譯;subs 為替代字串陣列 (對應 messages.json 中的 $1 $2)
    t: function (key, subs) {
      var m = API.getMessage(key, subs);
      if (m === null || m === undefined || m === '') return key;
      return m;
    }
  };

  global.I18n = API;
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this));
