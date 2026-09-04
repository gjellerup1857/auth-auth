/* store.js — chrome.storage.local 封裝 */
(function (global) {
  'use strict';
  var KEY = 'totp_entries_v1';

  function getChrome() {
    if (typeof chrome !== 'undefined' && chrome.storage) return chrome;
    if (typeof browser !== 'undefined' && browser.storage) return browser;
    return null;
  }

  function loadAll() {
    return new Promise(function (resolve) {
      var c = getChrome();
      if (!c) { resolve([]); return; }
      try {
        c.storage.local.get([KEY], function (res) {
          if (c.runtime && c.runtime.lastError) { resolve([]); return; }
          resolve(Array.isArray(res[KEY]) ? res[KEY] : []);
        });
      } catch (e) { resolve([]); }
    });
  }

  function saveAll(entries) {
    return new Promise(function (resolve, reject) {
      var c = getChrome();
      if (!c) { reject(new Error('無 storage API')); return; }
      var obj = {};
      obj[KEY] = entries;
      c.storage.local.set(obj, function () {
        if (c.runtime && c.runtime.lastError) reject(new Error(c.runtime.lastError.message));
        else resolve(true);
      });
    });
  }

  async function addMany(newEntries) {
    var all = await loadAll();
    var seen = new Set(all.map(function (e) { return (e.issuer + '|' + e.name + '|' + e.secret); }));
    var added = 0;
    newEntries.forEach(function (e) {
      var k = (e.issuer + '|' + e.name + '|' + e.secret);
      if (!seen.has(k)) { all.push(e); seen.add(k); added++; }
    });
    await saveAll(all);
    return { total: all.length, added: added };
  }

  global.AuthStore = { loadAll: loadAll, saveAll: saveAll, addMany: addMany, KEY: KEY };
})(typeof self !== 'undefined' ? self : this);
