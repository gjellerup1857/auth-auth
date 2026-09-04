/* popup.js */
(function () {
  'use strict';
  var entries = [];
  var codes = {}; // id -> code
  var filter = '';

  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, s) { return I18n.t(k, s); };

  function localizeStatic() {
    // data-i18n 元素: textContent / placeholder / title 翻譯
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
  }

  function toast(msg) {
    var tt = document.createElement('div');
    tt.className = 'toast'; tt.textContent = msg;
    document.body.appendChild(tt);
    setTimeout(function () { tt.remove(); }, 1800);
  }

  function copyText(s) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () { toast(t('toast_copied', [s])); }, function () { fallbackCopy(s); });
    } else fallbackCopy(s);
  }
  function fallbackCopy(s) {
    var ta = document.createElement('textarea');
    ta.value = s; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(t('toast_copied', [s])); } catch (e) { toast(t('toast_copy_fail')); }
    ta.remove();
  }

  async function refreshCodes() {
    var now = Date.now();
    var jobs = entries.map(function (e) {
      if (e.type === 'hotp') {
        return AuthCore.hotp(AuthCore.base32Decode(e.secret), e.counter || 0, e.algorithm, e.digits, 'hotp')
          .then(function (c) { codes[e.id] = c; }).catch(function () { codes[e.id] = '------'; });
      }
      return AuthCore.totp(e, now).then(function (c) { codes[e.id] = c; }).catch(function () { codes[e.id] = '------'; });
    });
    await Promise.all(jobs);
    render();
  }

  function ringSvg(remain, period) {
    var r = 14, c = 2 * Math.PI * r;
    var frac = remain / (period || 30);
    var color = remain <= 5 ? '#e5484d' : (remain <= 10 ? '#f5a524' : '#30a46c');
    return '<svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="' + r + '" fill="none" stroke="#e2e6ec" stroke-width="4"/>' +
      '<circle cx="18" cy="18" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="4" stroke-linecap="round" ' +
      'stroke-dasharray="' + (c * frac).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 18 18)"/>' +
      '<text x="18" y="23" text-anchor="middle" font-size="11" fill="#1b1e24">' + remain + '</text></svg>';
  }

  function render() {
    var list = $('list');
    list.innerHTML = '';
    var shown = entries.filter(function (e) {
      if (!filter) return true;
      return (e.name + ' ' + e.issuer).toLowerCase().indexOf(filter) >= 0;
    });
    $('empty').classList.toggle('hidden', entries.length > 0);
    shown.forEach(function (e) {
      var card = document.createElement('div');
      card.className = 'card';
      var remain = e.type === 'hotp' ? null : AuthCore.secondsRemaining(e.period || 30);
      card.innerHTML = '<div class="meta"><div class="issuer"></div><div class="acc"></div>' +
        '<div class="code" title="' + t('code_title') + '"></div></div>' +
        (remain != null ? ringSvg(remain, e.period || 30) : '<button class="mini" data-act="next">HOTP<br>' + t('btn_next') + '</button>') +
        '<div class="acts"><button class="mini" data-act="menu" title="' + t('btn_context') + '">' + t('btn_context') + '</button>' +
        '<button class="mini" data-act="fill">' + t('btn_fill') + '</button>' +
        '<button class="mini" data-act="edit">' + t('btn_edit') + '</button>' +
        '<button class="mini" data-act="del">' + t('btn_delete') + '</button></div>';
      card.querySelector('.issuer').textContent = e.issuer || t('no_issuer');
      card.querySelector('.acc').textContent = e.name;
      var codeEl = card.querySelector('.code');
      var code = codes[e.id] || '…';
      codeEl.textContent = code.length > 6 ? code.slice(0, 3) + ' ' + code.slice(3) : (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);
      codeEl.addEventListener('click', function () { copyText((codes[e.id] || '').replace(/\s/g, '')); });
      card.querySelector('[data-act="fill"]').addEventListener('click', function () { autofill(codes[e.id] || ''); });
      card.querySelector('[data-act="del"]').addEventListener('click', async function () {
        if (!confirm(t('confirm_delete', [e.name]))) return;
        entries = entries.filter(function (x) { return x.id !== e.id; });
        await AuthStore.saveAll(entries);
        await refreshCodes();
      });
      var menuBtn = card.querySelector('[data-act="menu"]');
      if (e.showInMenu === false) menuBtn.classList.add('off');
      menuBtn.addEventListener('click', async function () {
        e.showInMenu = (e.showInMenu === false) ? true : false;
        menuBtn.classList.toggle('off', e.showInMenu === false);
        await AuthStore.saveAll(entries);
        toast(e.showInMenu === false ? t('toast_hidden_menu') : t('toast_shown_menu'));
      });
      card.querySelector('[data-act="edit"]').addEventListener('click', async function () {
        var name = prompt(t('prompt_name_label'), e.name);
        if (name === null) return;
        var issuer = prompt(t('prompt_issuer_label'), e.issuer || '');
        if (issuer === null) return;
        e.name = String(name).trim() || t('default_name');
        e.issuer = String(issuer).trim();
        await AuthStore.saveAll(entries);
        await refreshCodes();
      });
      var nextBtn = card.querySelector('[data-act="next"]');
      if (nextBtn) nextBtn.addEventListener('click', async function () {
        e.counter = (e.counter || 0) + 1;
        await AuthStore.saveAll(entries);
        await refreshCodes();
      });
      list.appendChild(card);
    });
    var now = new Date();
    $('clock').textContent = t('updated_at', [now.toLocaleTimeString()]);
  }

  async function autofill(code) {
    code = String(code || '').replace(/\s/g, '');
    if (!code) return;
    copyText(code);
    try {
      var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]) await chrome.tabs.sendMessage(tabs[0].id, { cmd: 'FILL_CODE', code: code });
    } catch (e) { /* 可能無 content,已複製即可 */ }
  }

  // ---- 掃描本頁 QR ----
  async function scanPage() {
    $('scanBar').classList.remove('hidden');
    $('scanMsg').textContent = t('scan_default');
    $('scanResults').classList.add('hidden');
    $('scanResults').innerHTML = '';
    try {
      var res = await chrome.runtime.sendMessage({ cmd: 'SCAN_ACTIVE_TAB' });
      if (!res || !res.ok) {
        $('scanMsg').textContent = t('scan_fail', [(res && res.error) || '?']);
        return;
      }
      var otp = (res.data && res.data.otp) || [];
      if (!otp.length) {
        var all = (res.data && res.data.all) || [];
        $('scanMsg').textContent = all.length ? t('scan_not_otp', [all.length]) : t('scan_none');
        return;
      }
      $('scanMsg').textContent = t('scan_found', [otp.length]);
      var box = $('scanResults');
      box.classList.remove('hidden');
      var parsed = [];
      otp.forEach(function (u) {
        if (/^otpauth-migration:/i.test(u)) {
          AuthCore.parseMigrationUrl(u).forEach(function (e) { parsed.push(e); });
        } else {
          var p = AuthCore.parseOtpAuthUrl(u);
          if (p) parsed.push(p);
        }
      });
      if (!parsed.length) { $('scanMsg').textContent = t('scan_unparsable'); return; }
      parsed.forEach(function (e) {
        var div = document.createElement('div');
        div.className = 'scan-item';
        div.innerHTML = '<span></span><button class="btn small">' + t('btn_add_one') + '</button>';
        div.querySelector('span').textContent = (e.issuer ? e.issuer + ' · ' : '') + e.name;
        div.querySelector('button').addEventListener('click', async function () {
          var r = await AuthStore.addMany([e]);
          entries = await AuthStore.loadAll();
          await refreshCodes();
          toast(t('toast_added', [r.total]));
        });
        box.appendChild(div);
      });
      var allBtn = document.createElement('button');
      allBtn.className = 'btn primary';
      allBtn.textContent = t('btn_add_all', [parsed.length]);
      allBtn.addEventListener('click', async function () {
        var r = await AuthStore.addMany(parsed);
        entries = await AuthStore.loadAll();
        await refreshCodes();
        toast(t('toast_added_all', [r.total]));
      });
      box.appendChild(allBtn);
    } catch (e) {
      $('scanMsg').textContent = t('scan_fail', [e.message]);
    }
  }

  document.addEventListener('DOMContentLoaded', async function () {
    await I18n.init();
    localizeStatic();
    entries = await AuthStore.loadAll();
    await refreshCodes();
    setInterval(refreshCodes, 1000);

    $('search').addEventListener('input', function (e) { filter = e.target.value.trim().toLowerCase(); render(); });
    $('btnScan').addEventListener('click', scanPage);
    $('scanClose').addEventListener('click', function () { $('scanBar').classList.add('hidden'); $('scanResults').classList.add('hidden'); });
    $('btnManage').addEventListener('click', function () { chrome.runtime.openOptionsPage(); });
    $('btnCopyAll').addEventListener('click', function () {
      var s = entries.map(function (e) { return e.name + ': ' + (codes[e.id] || ''); }).join('\n');
      if (s) copyText(s);
    });
    $('btnAdd').addEventListener('click', function () { $('addForm').classList.toggle('hidden'); });
    $('btnCancelManual').addEventListener('click', function () { $('addForm').classList.add('hidden'); });
    $('btnSaveManual').addEventListener('click', async function () {
      try {
        var e = AuthCore.normalizeEntry({
          name: $('fName').value.trim() || t('default_name'),
          issuer: $('fIssuer').value.trim(),
          secret: $('fSecret').value,
          algorithm: $('fAlgo').value,
          digits: $('fDigits').value,
          period: $('fPeriod').value
        });
        var err = AuthCore.validateEntry(e);
        if (err) { toast(err); return; }
        await AuthStore.addMany([e]);
        entries = await AuthStore.loadAll();
        $('addForm').classList.add('hidden');
        $('fName').value = ''; $('fIssuer').value = ''; $('fSecret').value = '';
        await refreshCodes();
        toast(t('toast_saved'));
      } catch (err2) { toast(t('toast_save_fail', [err2.message])); }
    });
  });
})();
