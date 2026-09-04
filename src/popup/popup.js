/* popup.js */
(function () {
  'use strict';
  var entries = [];
  var codes = {}; // id -> code
  var filter = '';

  var $ = function (id) { return document.getElementById(id); };

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 1800);
  }

  function copyText(s) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () { toast('已複製 ' + s); }, function () { fallbackCopy(s); });
    } else fallbackCopy(s);
  }
  function fallbackCopy(s) {
    var ta = document.createElement('textarea');
    ta.value = s; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已複製 ' + s); } catch (e) { toast('複製失敗'); }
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
        '<div class="code" title="點擊複製"></div></div>' +
        (remain != null ? ringSvg(remain, e.period || 30) : '<button class="mini" data-act="next">HOTP<br>下一組</button>') +
        '<div class="acts"><button class="mini" data-act="menu" title="是否顯示在右鍵選單">右鍵</button>' +
        '<button class="mini" data-act="fill">填入</button>' +
        '<button class="mini" data-act="edit">編輯</button>' +
        '<button class="mini" data-act="del">刪除</button></div>';
      card.querySelector('.issuer').textContent = e.issuer || '(無發行者)';
      card.querySelector('.acc').textContent = e.name;
      var codeEl = card.querySelector('.code');
      var code = codes[e.id] || '…';
      codeEl.textContent = code.length > 6 ? code.slice(0, 3) + ' ' + code.slice(3) : (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);
      codeEl.addEventListener('click', function () { copyText((codes[e.id] || '').replace(/\s/g, '')); });
      card.querySelector('[data-act="fill"]').addEventListener('click', function () { autofill(codes[e.id] || ''); });
      card.querySelector('[data-act="del"]').addEventListener('click', async function () {
        if (!confirm('刪除「' + e.name + '」?')) return;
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
        toast(e.showInMenu === false ? '已從右鍵選單隱藏' : '已顯示於右鍵選單');
      });
      card.querySelector('[data-act="edit"]').addEventListener('click', async function () {
        var name = prompt('帳號名稱:', e.name);
        if (name === null) return;
        var issuer = prompt('發行者(可留空):', e.issuer || '');
        if (issuer === null) return;
        e.name = String(name).trim() || '未命名';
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
    $('clock').textContent = '更新於 ' + now.toLocaleTimeString();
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
    $('scanMsg').textContent = '正在掃描本頁 QRCode…';
    $('scanResults').classList.add('hidden');
    $('scanResults').innerHTML = '';
    try {
      var res = await chrome.runtime.sendMessage({ cmd: 'SCAN_ACTIVE_TAB' });
      if (!res || !res.ok) {
        $('scanMsg').textContent = '掃描失敗:' + ((res && res.error) || '未知錯誤');
        return;
      }
      var otp = (res.data && res.data.otp) || [];
      if (!otp.length) {
        var all = (res.data && res.data.all) || [];
        $('scanMsg').textContent = all.length ? '找到 ' + all.length + ' 個 QRCode,但都不是驗證器綁定碼' : '本頁找不到 QRCode,請確認已顯示綁定 QR 或改用右鍵選單點圖片掃描';
        return;
      }
      $('scanMsg').textContent = '找到 ' + otp.length + ' 個綁定碼,選擇要加入的:';
      var box = $('scanResults');
      box.classList.remove('hidden');
      // 逐個解析預覽
      var parsed = [];
      otp.forEach(function (u) {
        if (/^otpauth-migration:/i.test(u)) {
          AuthCore.parseMigrationUrl(u).forEach(function (e) { parsed.push(e); });
        } else {
          var p = AuthCore.parseOtpAuthUrl(u);
          if (p) parsed.push(p);
        }
      });
      if (!parsed.length) { $('scanMsg').textContent = 'QRCode 內容無法解析為驗證器帳號'; return; }
      parsed.forEach(function (e) {
        var div = document.createElement('div');
        div.className = 'scan-item';
        div.innerHTML = '<span></span><button class="btn small">＋ 加入</button>';
        div.querySelector('span').textContent = (e.issuer ? e.issuer + ' · ' : '') + e.name;
        div.querySelector('button').addEventListener('click', async function () {
          var r = await AuthStore.addMany([e]);
          entries = await AuthStore.loadAll();
          await refreshCodes();
          toast('已加入 (' + r.total + ' 組)');
        });
        box.appendChild(div);
      });
      // 一鍵全加入
      var allBtn = document.createElement('button');
      allBtn.className = 'btn primary';
      allBtn.textContent = '全部加入 (' + parsed.length + ')';
      allBtn.addEventListener('click', async function () {
        var r = await AuthStore.addMany(parsed);
        entries = await AuthStore.loadAll();
        await refreshCodes();
        toast('已加入,共 ' + r.total + ' 組');
      });
      box.appendChild(allBtn);
    } catch (e) {
      $('scanMsg').textContent = '掃描失敗:' + e.message;
    }
  }

  document.addEventListener('DOMContentLoaded', async function () {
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
          name: $('fName').value.trim() || '未命名',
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
        toast('已新增');
      } catch (err2) { toast('新增失敗:' + err2.message); }
    });
  });
})();
