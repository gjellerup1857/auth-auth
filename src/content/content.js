/* content.js — 頁面 QRCode 掃描 + 自動填入 */
(function () {
  'use strict';

  try { if (typeof I18n !== 'undefined' && I18n.init) I18n.init(); } catch (e) { /* ignore */ }

  function decodeWithJsQR(imageData, w, h) {
    try {
      if (typeof jsQR === 'function') {
        var r = jsQR(imageData.data, w, h);
        if (r && r.data) return r.data;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  async function decodeWithBarcodeDetector(bitmapOrCanvas) {
    try {
      if (typeof BarcodeDetector === 'undefined') return [];
      var detector = new BarcodeDetector({ formats: ['qr_code'] });
      var res = await detector.detect(bitmapOrCanvas);
      return (res || []).map(function (r) { return r.rawValue; }).filter(Boolean);
    } catch (e) { return []; }
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = src;
    });
  }

  function canvasFromImage(img) {
    var c = document.createElement('canvas');
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (!w || !h) return null;
    // 放大太小的 QR 以利辨識
    var scale = w < 200 ? Math.ceil(300 / Math.max(w, 1)) : 1;
    c.width = w * scale; c.height = h * scale;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  async function decodeCanvas(canvas) {
    var found = [];
    // 1) 原生 BarcodeDetector (最準)
    try {
      var native = await decodeWithBarcodeDetector(canvas);
      native.forEach(function (v) { if (found.indexOf(v) < 0) found.push(v); });
    } catch (e) {}
    // 2) jsQR 備援
    if (!found.length) {
      try {
        var ctx = canvas.getContext('2d', { willReadFrequently: true });
        var id = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var v = decodeWithJsQR(id, canvas.width, canvas.height);
        if (v && found.indexOf(v) < 0) found.push(v);
        // 反色再試一次 (深色模式 QR)
        if (!v) {
          var d = id.data;
          for (var i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i+1] = 255 - d[i+1]; d[i+2] = 255 - d[i+2]; }
          ctx.putImageData(id, 0, 0);
          var id2 = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var v2 = decodeWithJsQR(id2, canvas.width, canvas.height);
          if (v2 && found.indexOf(v2) < 0) found.push(v2);
        }
      } catch (e) {}
    }
    return found;
  }

  async function decodeImageUrl(url) {
    try {
      var img = await loadImage(url);
      var c = canvasFromImage(img);
      if (!c) return [];
      return await decodeCanvas(c);
    } catch (e) {
      return [];
    }
  }

  function collectCandidates(specificSrc) {
    var urls = [];
    function push(u) { if (u && u.indexOf('data:') === 0) { if (u.length < 2000000) urls.push(u); } else if (u && /^https?:/.test(u)) urls.push(u); }
    if (specificSrc) { push(specificSrc); return urls.slice(0, 3); }
    document.querySelectorAll('img').forEach(function (img) {
      push(img.currentSrc || img.src);
    });
    // 背景圖 / 較大的 image 元素也試
    document.querySelectorAll('canvas').forEach(function () { /* canvas 另行處理 */ });
    return urls.slice(0, 25);
  }

  async function scanPage(specificSrc) {
    var decoded = [];
    // A) 頁面文字直接找 otpauth 連結 (有些站會把 secret 顯示成文字)
    try {
      var textUrls = (typeof AuthCore !== 'undefined')
        ? AuthCore.extractUrlsFromText(document.body ? document.body.innerText || '' : '')
        : [];
      textUrls.forEach(function (u) { if (decoded.indexOf(u) < 0) decoded.push(u); });
    } catch (e) {}

    // B) canvas 元素直接解
    var canvases = Array.prototype.slice.call(document.querySelectorAll('canvas')).slice(0, 10);
    for (var ci = 0; ci < canvases.length; ci++) {
      try {
        var vals = await decodeCanvas(canvases[ci]);
        vals.forEach(function (v) { if (decoded.indexOf(v) < 0) decoded.push(v); });
      } catch (e) {}
    }

    // C) 圖片逐張解
    var urls = collectCandidates(specificSrc);
    for (var i = 0; i < urls.length; i++) {
      var vals2 = await decodeImageUrl(urls[i]);
      for (var j = 0; j < vals2.length; j++) {
        if (decoded.indexOf(vals2[j]) < 0) decoded.push(vals2[j]);
      }
      if (decoded.length >= 10) break;
    }

    // 過濾出驗證器相關,沒有的話也回傳全部(讓 popup 顯示)
    var otpOnly = decoded.filter(function (d) { return /otpauth(-migration)?:\/\//i.test(d); });
    return { all: decoded.slice(0, 20), otp: otpOnly.slice(0, 20) };
  }

  function fillCode(code, focusedOnly) {
    var selectors = [
      'input[inputmode="numeric"]', 'input[name*="otp" i]', 'input[name*="code" i]',
      'input[name*="token" i]', 'input[name*="totp" i]', 'input[autocomplete="one-time-code"]',
      'input[type="text"]', 'input[type="number"]', 'input:not([type])'
    ];
    var inputs = [];
    // 右鍵填入:優先使用目前聚焦的元素
    if (focusedOnly && document.activeElement) {
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable) && !ae.disabled && !ae.readOnly) {
        inputs.push(ae);
      }
    }
    selectors.forEach(function (s) {
      try { document.querySelectorAll(s).forEach(function (el) { if (inputs.indexOf(el) < 0) inputs.push(el); }); } catch (e) {}
    });
    // 找可見 + 未 disabled 的
    var visible = inputs.filter(function (el) {
      if (el.disabled || el.readOnly) return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    // 6 格分散輸入框 (常見於驗證頁);右鍵填入時只填聚焦的那一格
    if (!focusedOnly && visible.length >= 6 && /^\d{6,8}$/.test(code)) {
      var digits = code.split('');
      var group = visible.slice(0, digits.length);
      var allSingle = group.every(function (el) { return (el.maxLength === 1 || el.getAttribute('maxlength') === '1'); });
      if (allSingle) {
        group.forEach(function (el, i) {
          el.focus();
          document.execCommand('selectAll', false, null);
          document.execCommand('insertText', false, digits[i]);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        return { ok: true, mode: 'split' };
      }
    }
    var target = visible[0];
    if (!target) return { ok: false };
    target.focus();
    try { document.execCommand('selectAll', false, null); } catch (e) { target.select && target.select(); }
    try { document.execCommand('insertText', false, code); }
    catch (e) { target.value = code; }
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, mode: 'single' };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || !msg.cmd) return;
      if (msg.cmd === 'SCAN_QR') {
        scanPage(msg.srcUrl || null).then(function (r) { sendResponse({ ok: true, data: r }); })
          .catch(function (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); });
        return true;
      }
      if (msg.cmd === 'FILL_CODE') {
        try { sendResponse({ ok: true, data: fillCode(String(msg.code || ''), !!msg.focused) }); }
        catch (e) { sendResponse({ ok: false, error: String(e) }); }
      }
    });
  }
})();
