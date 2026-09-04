/* auth-core.js — 無依賴 2FA 核心,同時可用於 popup / options / content / service-worker
 * 支援: TOTP(RFC6238) SHA1/SHA256/SHA512, HOTP(RFC4226), Steam Guard,
 *       otpauth:// 解析, otpauth-migration:// (Google Authenticator 匯出) 解析,
 *       JSON / CSV / 純文字 自動識別匯入。
 * 全域命名空間: AuthCore
 */
(function (global) {
  'use strict';

  var BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  // 翻譯助手:有 I18n 時翻譯,否則回傳預設字串 (例: node 測試環境)
  function tr(key, def, subs) {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        var v = I18n.t(key, subs);
        if (v && v !== key) return v;
      }
    } catch (e) { /* ignore */ }
    return def;
  }

  function cleanSecret(s) {
    return String(s || '').toUpperCase().replace(/[\s\-_=]/g, '').replace(/[^A-Z2-7]/g, '');
  }

  function base32Decode(input) {
    var clean = cleanSecret(input);
    if (!clean) throw new Error(tr('err_secret_empty', 'Secret 為空'));
    var bits = 0, value = 0, bytes = [];
    for (var i = 0; i < clean.length; i++) {
      var idx = BASE32_ALPHABET.indexOf(clean[i]);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((value >>> bits) & 0xff);
      }
    }
    return new Uint8Array(bytes);
  }

  function base32Encode(bytes) {
    var out = '', bits = 0, value = 0;
    for (var i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += BASE32_ALPHABET[(value >>> bits) & 31];
      }
    }
    if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    while (out.length % 8 !== 0) out += '=';
    return out;
  }

  function base64ToBytes(b64) {
    var s = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    // 同時支援瀏覽器 atob 與 Node Buffer
    if (typeof atob === 'function') {
      var bin = atob(s);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } else if (typeof Buffer !== 'undefined') {
      var buf = Buffer.from(s, 'base64');
      return new Uint8Array(buf);
    }
    throw new Error(tr('err_b64_decode', '環境不支援 base64 解碼'));
  }

  function bytesToBase64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    throw new Error(tr('err_b64_encode', '環境不支援 base64 編碼'));
  }

  function counterBytes(counter) {
    var b = new Uint8Array(8);
    var c = counter;
    for (var i = 7; i >= 0; i--) {
      b[i] = c & 0xff;
      c = Math.floor(c / 256);
    }
    return b;
  }

  function cryptoSubtle() {
    if (typeof crypto !== 'undefined' && crypto.subtle) return crypto.subtle;
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto.subtle;
    return null;
  }

  function hmacDigest(algorithm, keyBytes, msgBytes) {
    var subtle = cryptoSubtle();
    var algoName = 'SHA-1';
    var a = String(algorithm || 'SHA1').toUpperCase().replace(/-/g, '');
    if (a === 'SHA256') algoName = 'SHA-256';
    else if (a === 'SHA512') algoName = 'SHA-512';
    else algoName = 'SHA-1';
    if (!subtle) return Promise.reject(new Error(tr('err_webcrypto', '此環境不支援 WebCrypto')));
    return subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: { name: algoName } }, false, ['sign'])
      .then(function (key) { return subtle.sign('HMAC', key, msgBytes); })
      .then(function (sig) { return new Uint8Array(sig); });
  }

  function truncateCode(hmac, digits) {
    var offset = hmac[hmac.length - 1] & 0x0f;
    var code = ((hmac[offset] & 0x7f) << 24) |
               ((hmac[offset + 1] & 0xff) << 16) |
               ((hmac[offset + 2] & 0xff) << 8) |
               (hmac[offset + 3] & 0xff);
    var mod = Math.pow(10, digits);
    var s = String(code % mod);
    while (s.length < digits) s = '0' + s;
    return s;
  }

  var STEAM_CHARS = '23456789BCDFGHJKMNPQRTVWXY';

  function steamCode(hmac) {
    var offset = hmac[hmac.length - 1] & 0x0f;
    var code = ((hmac[offset] & 0x7f) << 24) |
               ((hmac[offset + 1] & 0xff) << 16) |
               ((hmac[offset + 2] & 0xff) << 8) |
               (hmac[offset + 3] & 0xff);
    var out = '';
    for (var i = 0; i < 5; i++) {
      out += STEAM_CHARS[code % STEAM_CHARS.length];
      code = Math.floor(code / STEAM_CHARS.length);
    }
    return out;
  }

  function hotp(secretBytes, counter, algorithm, digits, type) {
    return hmacDigest(algorithm, secretBytes, counterBytes(counter)).then(function (hmac) {
      if (String(type || '').toLowerCase() === 'steam') return steamCode(hmac);
      return truncateCode(hmac, digits || 6);
    });
  }

  function totp(entry, forTimeMs) {
    var period = entry.period || 30;
    var now = typeof forTimeMs === 'number' ? forTimeMs : Date.now();
    var counter = Math.floor(Math.floor(now / 1000) / period);
    var secretBytes;
    try {
      secretBytes = base32Decode(entry.secret);
    } catch (e) {
      return Promise.reject(e);
    }
    if (!secretBytes.length) return Promise.reject(new Error(tr('err_secret_undecode', 'Secret 無效')));
    return hotp(secretBytes, counter, entry.algorithm || 'SHA1', entry.digits || 6, entry.type);
  }

  function secondsRemaining(period, forTimeMs) {
    var p = period || 30;
    var now = typeof forTimeMs === 'number' ? forTimeMs : Date.now();
    var sec = Math.floor(now / 1000);
    return p - (sec % p);
  }

  function uid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function normalizeEntry(raw) {
    var e = {
      id: raw.id || uid(),
      name: String(raw.name || raw.label || raw.account || tr('default_name', '未命名')).slice(0, 120),
      issuer: String(raw.issuer || '').slice(0, 120),
      secret: cleanSecret(raw.secret || ''),
      algorithm: String(raw.algorithm || 'SHA1').toUpperCase().replace(/-/g, ''),
      digits: parseInt(raw.digits, 10) === 8 ? 8 : (String(raw.type).toLowerCase() === 'steam' ? 5 : 6),
      period: parseInt(raw.period, 10) > 0 ? parseInt(raw.period, 10) : 30,
      type: String(raw.type || 'totp').toLowerCase() === 'hotp' ? 'hotp' :
            (String(raw.type).toLowerCase() === 'steam' ? 'steam' : 'totp'),
      counter: parseInt(raw.counter, 10) > 0 ? parseInt(raw.counter, 10) : 0,
      showInMenu: raw.showInMenu !== false,
      createdAt: raw.createdAt || Date.now()
    };
    if (e.algorithm === 'SHA256' || e.algorithm === 'SHA512') { /* ok */ }
    else e.algorithm = 'SHA1';
    if (e.type === 'steam') e.digits = 5;
    return e;
  }

  function validateEntry(e) {
    if (!e.secret || e.secret.length < 8) return tr('err_secret_short', 'Secret 太短或無效(至少 8 個 base32 字元)');
    try {
      var b = base32Decode(e.secret);
      if (!b.length) return tr('err_secret_undecode', 'Secret 無法解碼');
    } catch (err) {
      return tr('err_secret_format', 'Secret 格式錯誤:$1', [err.message]);
    }
    return null;
  }

  // ---- otpauth:// 解析 ----
  function parseOtpAuthUrl(url) {
    var s = String(url || '').trim();
    if (!/^otpauth:\/\//i.test(s)) return null;
    var m = s.match(/^otpauth:\/\/([^/?]+)\/([^?]+)(\?(.*))?$/i);
    if (!m) return null;
    var type = m[1].toLowerCase();
    if (type !== 'totp' && type !== 'hotp' && type !== 'steam') type = 'totp';
    var labelRaw = '';
    try { labelRaw = decodeURIComponent(m[2]); } catch (e) { labelRaw = m[2]; }
    var params = {};
    var q = m[4] || '';
    q.split('&').forEach(function (kv) {
      var idx = kv.indexOf('=');
      if (idx < 0) return;
      var k = kv.slice(0, idx).toLowerCase();
      var v = kv.slice(idx + 1);
      try { v = decodeURIComponent(v); } catch (e) { /* keep raw */ }
      params[k] = v;
    });
    var name = labelRaw, issuer = params.issuer || '';
    // label 可能是 "Issuer:account"
    if (labelRaw.indexOf(':') >= 0 && !issuer) {
      var parts = labelRaw.split(':');
      issuer = parts.shift();
      name = parts.join(':');
    } else if (labelRaw.indexOf(':') >= 0 && issuer) {
      var p2 = labelRaw.split(':');
      if (p2.length > 1) name = p2.slice(1).join(':');
    }
    if (!params.secret) return null;
    return normalizeEntry({
      name: name || issuer || tr('default_name', '未命名'),
      issuer: issuer || '',
      secret: params.secret,
      algorithm: (params.algorithm || 'SHA1'),
      digits: parseInt(params.digits, 10) || 6,
      period: parseInt(params.period, 10) || 30,
      type: type,
      counter: parseInt(params.counter, 10) || 0
    });
  }

  function buildOtpAuthUrl(e) {
    var label = (e.issuer ? e.issuer + ':' + e.name : e.name);
    var p = 'secret=' + encodeURIComponent(cleanSecret(e.secret));
    if (e.issuer) p += '&issuer=' + encodeURIComponent(e.issuer);
    p += '&algorithm=' + encodeURIComponent(e.algorithm || 'SHA1');
    p += '&digits=' + encodeURIComponent(String(e.digits || 6));
    p += '&period=' + encodeURIComponent(String(e.period || 30));
    if (e.type === 'hotp') p += '&counter=' + encodeURIComponent(String(e.counter || 0));
    return 'otpauth://' + (e.type || 'totp') + '/' + encodeURIComponent(label) + '?' + p;
  }

  // ---- otpauth-migration:// 解析 (Google Authenticator 匯出 QR) ----
  // proto: MigrationPayload { repeated OtpParameters otp_parameters = 1; ... }
  // OtpParameters { 1:secret bytes, 2:name string, 3:issuer string, 4:algorithm enum, 5:digits enum, 6:type enum, 7:counter int64 }
  function readVarint(buf, pos) {
    var result = 0, shift = 0, i = pos;
    while (i < buf.length) {
      var b = buf[i++];
      result += (b & 0x7f) * Math.pow(2, shift);
      shift += 7;
      if ((b & 0x80) === 0) break;
      if (shift > 63) throw new Error(tr('err_varint', 'varint 過長'));
    }
    return { value: result, next: i };
  }

  function parseOtpParameters(buf) {
    var pos = 0, out = { secret: new Uint8Array(0), name: '', issuer: '', algorithm: 1, digits: 1, type: 2, counter: 0 };
    while (pos < buf.length) {
      var tag = readVarint(buf, pos); pos = tag.next;
      var field = tag.value >> 3, wire = tag.value & 7;
      if (wire === 0) {
        var v = readVarint(buf, pos); pos = v.next;
        if (field === 4) out.algorithm = v.value;
        else if (field === 5) out.digits = v.value;
        else if (field === 6) out.type = v.value;
        else if (field === 7) out.counter = v.value;
      } else if (wire === 2) {
        var len = readVarint(buf, pos); pos = len.next;
        var bytes = buf.slice(pos, pos + len.value); pos += len.value;
        var str = '';
        try {
          if (typeof TextDecoder !== 'undefined') str = new TextDecoder().decode(bytes);
        } catch (e) { str = ''; }
        if (field === 1) out.secret = bytes;
        else if (field === 2) out.name = str;
        else if (field === 3) out.issuer = str;
      } else {
        throw new Error(tr('err_wire', '不支援的 wire type $1', [wire]));
      }
    }
    return out;
  }

  function parseMigrationUrl(url) {
    var s = String(url || '').trim();
    if (!/^otpauth-migration:\/\//i.test(s)) return [];
    var m = s.match(/[?&]data=([^&]+)/i);
    if (!m) return [];
    var b64 = decodeURIComponent(m[1]);
    var buf;
    try { buf = base64ToBytes(b64); } catch (e) { return []; }
    var entries = [];
    var pos = 0;
    var ALGO = { 1: 'SHA1', 2: 'SHA256', 3: 'SHA512', 4: 'MD5' };
    while (pos < buf.length) {
      var tag;
      try { tag = readVarint(buf, pos); } catch (e) { break; }
      pos = tag.next;
      var field = tag.value >> 3, wire = tag.value & 7;
      if (field === 1 && wire === 2) {
        var len = readVarint(buf, pos); pos = len.next;
        var payload = buf.slice(pos, pos + len.value); pos += len.value;
        try {
          var p = parseOtpParameters(payload);
          if (p.secret && p.secret.length) {
            entries.push(normalizeEntry({
              name: p.name || p.issuer || tr('imported_name', '匯入帳號'),
              issuer: p.issuer || '',
              secret: base32Encode(p.secret),
              algorithm: ALGO[p.algorithm] || 'SHA1',
              digits: p.digits === 2 ? 8 : 6,
              period: 30,
              type: p.type === 1 ? 'hotp' : 'totp',
              counter: p.counter || 0
            }));
          }
        } catch (e) { /* skip bad param */ }
      } else if (wire === 0) {
        var v = readVarint(buf, pos); pos = v.next;
      } else if (wire === 2) {
        var l2 = readVarint(buf, pos); pos = l2.next + l2.value;
      } else { break; }
    }
    return entries;
  }

  function extractUrlsFromText(text) {
    var out = [];
    var re = /(otpauth-migration:\/\/[^\s"'<>]+|otpauth:\/\/[^\s"'<>]+)/gi;
    var mm;
    while ((mm = re.exec(String(text || ''))) !== null) {
      // 去掉尾端標點
      var u = mm[1].replace(/[.,;)\]]+$/, '');
      out.push(u);
    }
    return out;
  }

  // ---- 萬用匯入:自動識別 ----
  function detectAndParseImport(text) {
    var entries = [], errors = [];
    var s = String(text || '').trim();
    if (!s) return { entries: entries, errors: [tr('err_empty_content', '內容為空')] };

    // 1) 試 JSON
    if (/^[\s]*[\[{]/.test(s)) {
      try {
        var obj = JSON.parse(s);
        var arr = Array.isArray(obj) ? obj : (obj.entries || obj.accounts || obj.items || obj.data || null);
        if (arr && Array.isArray(arr)) {
          arr.forEach(function (it, i) {
            if (typeof it === 'string') {
              var fromStr = parseOneLine(it);
              if (fromStr) entries.push(fromStr);
              else errors.push(tr('err_item_unparse', '第 $1 筆:無法解析', [i + 1]));
            } else if (it && typeof it === 'object') {
              // 相容 Authy / Bitwarden / 2FAS / Aegis / Google 匯出
              var cand = it.secret || it.seed || it.key || it.uri || it.otpauth || it.url || '';
              var base = {
                name: it.name || it.label || it.account || it.accountName || it.title || it.service || tr('imported_name', '匯入帳號'),
                issuer: it.issuer || it.service || it.provider || '',
                secret: typeof cand === 'string' && /^otpauth:/i.test(cand) ? '' : cand,
                algorithm: it.algorithm || it.algo || 'SHA1',
                digits: it.digits || it.length || 6,
                period: it.period || it.timestep || 30,
                type: it.type || 'totp',
                counter: it.counter || 0
              };
              if (typeof cand === 'string' && /^otpauth:/i.test(cand)) {
                var p = parseOtpAuthUrl(cand);
                if (p) { if (!p.name || p.name === tr('default_name', '未命名')) p.name = base.name; if (!p.issuer) p.issuer = base.issuer; entries.push(p); }
                else errors.push(tr('err_item_otp', '第 $1 筆:otpauth 解析失敗', [i + 1]));
              } else if (typeof cand === 'string' && /^otpauth-migration:/i.test(cand)) {
                var mm2 = parseMigrationUrl(cand);
                if (mm2.length) entries.push.apply(entries, mm2);
                else errors.push(tr('err_item_migration', '第 $1 筆:migration 解析失敗', [i + 1]));
              } else {
                var n = normalizeEntry(base);
                var err = validateEntry(n);
                if (err) errors.push(tr('err_item_invalid', '第 $1 筆:$2', [i + 1, err]));
                else entries.push(n);
              }
            }
          });
          return { entries: entries, errors: errors };
        }
        // 非陣列 JSON 也嘗試當單筆
        if (obj && typeof obj === 'object' && (obj.secret || obj.uri)) {
          return detectAndParseImport(JSON.stringify([obj]));
        }
      } catch (e) { /* 不是合法 JSON,往下走 */ }
    }

    // 2) 逐行解析 (otpauth:// / migration:// / CSV / 純 secret)
    var lines = s.split(/\r?\n/);
    lines.forEach(function (line, idx) {
      var t = line.trim();
      if (!t || /^#/.test(t)) return;
      // 一行內可能有多個 URL
      var urls = extractUrlsFromText(t);
      if (urls.length) {
        urls.forEach(function (u) {
          if (/^otpauth-migration:/i.test(u)) {
            var ms = parseMigrationUrl(u);
            if (ms.length) entries.push.apply(entries, ms);
            else errors.push(tr('err_line_migration', '第 $1 行:migration QR 無內容', [idx + 1]));
          } else {
            var p = parseOtpAuthUrl(u);
            if (p) entries.push(p);
            else errors.push(tr('err_line_otp', '第 $1 行:otpauth 解析失敗', [idx + 1]));
          }
        });
        return;
      }
      var one = parseOneLine(t);
      if (one) entries.push(one);
      else errors.push(tr('err_line_unknown', '第 $1 行:無法識別,應為 otpauth://、migration://、CSV 或 Base32 secret', [idx + 1]));
    });
    return { entries: entries, errors: errors };
  }

  function parseOneLine(line) {
    var t = String(line || '').trim().replace(/^["']|["']$/g, '');
    if (!t) return null;
    if (/^otpauth:/i.test(t)) return parseOtpAuthUrl(t);
    if (/^otpauth-migration:/i.test(t)) {
      var ms = parseMigrationUrl(t);
      return ms[0] || null;
    }
    // CSV: name,secret,issuer[,algorithm,digits,period]
    if (t.indexOf(',') >= 0 || t.indexOf(';') >= 0 || t.indexOf('\t') >= 0) {
      var sep = t.indexOf(';') >= 0 ? ';' : (t.indexOf('\t') >= 0 ? '\t' : ',');
      var cols = t.split(sep).map(function (c) { return c.trim().replace(/^["']|["']$/g, ''); });
      // 跳過標題列
      if (/secret|seed|key/i.test(cols.join(',')) && /name|account|label/i.test(cols.join(','))) return null;
      if (cols.length >= 2) {
        var cand;
        // 自動找哪一欄像 secret (最長的 base32 欄)
        var secretIdx = -1, best = -1;
        cols.forEach(function (c, i) {
          var cl = cleanSecret(c);
          if (cl.length > best && cl.length >= 8) { best = cl.length; secretIdx = i; }
        });
        if (secretIdx >= 0) {
          var nameIdx = secretIdx === 0 ? 1 : 0;
          cand = normalizeEntry({
            name: cols[nameIdx] || tr('imported_name', '匯入帳號'),
            secret: cols[secretIdx],
            issuer: cols.length >= 3 ? (cols[2] && secretIdx !== 2 ? cols[2] : '') : '',
            algorithm: cols[3] || 'SHA1',
            digits: cols[4] || 6,
            period: cols[5] || 30
          });
          if (!validateEntry(cand)) return cand;
        }
      }
      return null;
    }
    // 純 secret (可能含空格): "JBSW Y3DP ..." 或 "name: SECRET"
    var mName = t.match(/^(.{1,64}?)\s*[:=]\s*([A-Z2-7a-z\s\-_=]{8,})$/);
    if (mName) {
      var cand2 = normalizeEntry({ name: mName[1].trim(), secret: mName[2] });
      if (!validateEntry(cand2)) return cand2;
      return null;
    }
    var only = cleanSecret(t);
    if (only.length >= 8 && /^[A-Z2-7]+$/.test(only)) {
      var cand3 = normalizeEntry({ name: tr('imported_name', '匯入帳號'), secret: only });
      if (!validateEntry(cand3)) return cand3;
    }
    return null;
  }

  global.AuthCore = {
    cleanSecret: cleanSecret,
    base32Decode: base32Decode,
    base32Encode: base32Encode,
    base64ToBytes: base64ToBytes,
    bytesToBase64: bytesToBase64,
    totp: totp,
    hotp: hotp,
    secondsRemaining: secondsRemaining,
    normalizeEntry: normalizeEntry,
    validateEntry: validateEntry,
    parseOtpAuthUrl: parseOtpAuthUrl,
    buildOtpAuthUrl: buildOtpAuthUrl,
    parseMigrationUrl: parseMigrationUrl,
    extractUrlsFromText: extractUrlsFromText,
    detectAndParseImport: detectAndParseImport,
    uid: uid
  };
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this));
