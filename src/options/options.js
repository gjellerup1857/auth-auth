/* options.js — 匯入/匯出/圖片 QR 辨識 */
(function () {
  'use strict';
  var pending = [];
  var all = [];
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  async function reload() {
    all = await AuthStore.loadAll();
    $('count').textContent = all.length;
    renderManage('');
  }

  function renderManage(filter) {
    var box = $('manageList');
    box.innerHTML = '';
    all.filter(function (e) {
      return !filter || (e.name + ' ' + e.issuer).toLowerCase().indexOf(filter) >= 0;
    }).forEach(function (e) {
      var div = document.createElement('div');
      div.className = 'mrow';
      div.innerHTML = '<span class="grow"></span><code></code>' +
        '<button class="btn small" data-a="edit">改名</button>' +
        '<button class="btn small" data-a="uri">複製 otpauth</button>' +
        '<button class="btn small" data-a="del">刪除</button>' +
        '<label class="menu-tog" title="是否顯示在右鍵選單"><input type="checkbox" data-a="menu">右鍵</label>';
      div.querySelector('.grow').textContent = (e.issuer ? e.issuer + ' · ' : '') + e.name + ' (' + e.algorithm + '/' + e.digits + '/' + (e.period || 30) + 's)';
      div.querySelector('code').textContent = e.secret.slice(0, 20) + '…';
      div.querySelector('[data-a="uri"]').addEventListener('click', function () {
        var u = AuthCore.buildOtpAuthUrl(e);
        (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(
          function () { alert('已複製'); }, function () { prompt('複製此連結:', u); });
      });
      div.querySelector('[data-a="del"]').addEventListener('click', async function () {
        if (!confirm('刪除「' + e.name + '」?')) return;
        all = all.filter(function (x) { return x.id !== e.id; });
        await AuthStore.saveAll(all);
        reload();
      });
      div.querySelector('[data-a="edit"]').addEventListener('click', async function () {
        var name = prompt('帳號名稱:', e.name);
        if (name === null) return;
        var issuer = prompt('發行者(可留空):', e.issuer || '');
        if (issuer === null) return;
        e.name = String(name).trim() || '未命名';
        e.issuer = String(issuer).trim();
        await AuthStore.saveAll(all);
        reload();
      });
      var menuCb = div.querySelector('[data-a="menu"]');
      menuCb.checked = e.showInMenu !== false;
      menuCb.addEventListener('change', async function () {
        e.showInMenu = menuCb.checked;
        await AuthStore.saveAll(all);
        alert(e.showInMenu === false ? '已從右鍵選單隱藏「' + e.name + '」' : '「' + e.name + '」已顯示於右鍵選單');
      });
      box.appendChild(div);
    });
  }

  function doPreview() {
    var text = $('importText').value;
    var r = AuthCore.detectAndParseImport(text);
    pending = r.entries;
    var box = $('preview');
    box.innerHTML = '';
    if (!pending.length && !r.errors.length) { box.innerHTML = '<div class="prev-item err">沒有可識別的內容</div>'; return; }
    pending.forEach(function (e) {
      var d = document.createElement('div');
      d.className = 'prev-item';
      d.textContent = '✓ ' + (e.issuer ? e.issuer + ' · ' : '') + e.name + ' · ' + e.algorithm + '/' + e.digits + '位/' + (e.period || 30) + 's';
      box.appendChild(d);
    });
    r.errors.slice(0, 10).forEach(function (err) {
      var d = document.createElement('div');
      d.className = 'prev-item err';
      d.textContent = '✗ ' + err;
      box.appendChild(d);
    });
    if (r.errors.length > 10) {
      var more = document.createElement('div');
      more.className = 'prev-item err';
      more.textContent = '…還有 ' + (r.errors.length - 10) + ' 個錯誤未顯示';
      box.appendChild(more);
    }
  }

  // ---- 圖片 QR 辨識 (上傳截圖) ----
  function decodeFile(file) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var canvas = $('qrCanvas');
          var scale = img.width < 300 ? 2 : 1;
          canvas.width = img.width * scale;
          canvas.height = img.height * scale;
          var ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          var out = [];
          // 先試原生
          if (typeof BarcodeDetector !== 'undefined') {
            try {
              var det = new BarcodeDetector({ formats: ['qr_code'] });
              det.detect(canvas).then(function (rs) {
                (rs || []).forEach(function (r) { if (r.rawValue) out.push(r.rawValue); });
                if (out.length) { resolve(out); return; }
                resolve(jsqrFallback(ctx, canvas));
              }).catch(function () { resolve(jsqrFallback(ctx, canvas)); });
              return;
            } catch (e) { /* fallthrough */ }
          }
          resolve(jsqrFallback(ctx, canvas));
        } catch (e) { resolve([]); }
        URL.revokeObjectURL(img.src);
      };
      img.onerror = function () { resolve([]); };
      img.src = URL.createObjectURL(file);
    });
  }
  function jsqrFallback(ctx, canvas) {
    try {
      var id = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var r = jsQR(id.data, canvas.width, canvas.height);
      if (r && r.data) return [r.data];
    } catch (e) {}
    return [];
  }

  function download(filename, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = filename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  document.addEventListener('DOMContentLoaded', function () {
    reload();
    $('btnPreview').addEventListener('click', doPreview);
    $('btnImport').addEventListener('click', async function () {
      doPreview();
      if (!pending.length) { alert('沒有可匯入的帳號'); return; }
      var bad = pending.map(AuthCore.validateEntry).filter(Boolean);
      if (bad.length) { alert('有 ' + bad.length + ' 筆無效,請先看預覽: ' + bad[0]); return; }
      var r = await AuthStore.addMany(pending);
      alert('匯入完成!新增 ' + r.added + ' 組,共 ' + r.total + ' 組 (重複已自動跳過)');
      $('importText').value = '';
      $('preview').innerHTML = '';
      pending = [];
      reload();
    });
    $('importFile').addEventListener('change', async function (e) {
      var f = e.target.files[0];
      if (!f) return;
      if (/image\//.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)) {
        var vals = await decodeFile(f);
        if (!vals.length) { alert('圖片中找不到 QRCode'); return; }
        $('importText').value = vals.join('\n');
        doPreview();
      } else {
        var t = await f.text();
        $('importText').value = t;
        doPreview();
      }
      e.target.value = '';
    });
    $('btnDecodeFile').addEventListener('click', async function () {
      var f = $('qrFile').files[0];
      if (!f) { alert('請先選擇 QRCode 截圖'); return; }
      var vals = await decodeFile(f);
      var box = $('qrPreview');
      box.innerHTML = '';
      if (!vals.length) { box.innerHTML = '<div class="prev-item err">找不到 QRCode,請確認截圖清晰完整</div>'; return; }
      vals.forEach(function (v) {
        var d = document.createElement('div');
        d.className = 'prev-item';
        var isOtp = /otpauth(-migration)?:\/\//i.test(v);
        d.innerHTML = '<div>' + (isOtp ? '✓ 驗證器綁定碼' : 'QR 內容') + ': <code>' + esc(v.slice(0, 120)) + (v.length > 120 ? '…' : '') + '</code></div>';
        if (isOtp) {
          var btn = document.createElement('button');
          btn.className = 'btn primary';
          btn.textContent = '加入此帳號';
          btn.style.marginTop = '6px';
          btn.addEventListener('click', async function () {
            var es = [];
            if (/^otpauth-migration:/i.test(v)) es = AuthCore.parseMigrationUrl(v);
            else { var p = AuthCore.parseOtpAuthUrl(v); if (p) es = [p]; }
            if (!es.length) { alert('解析失敗'); return; }
            var r = await AuthStore.addMany(es);
            alert('已加入!共 ' + r.total + ' 組');
            reload();
          });
          d.appendChild(btn);
          // 同時把內容填入匯入框方便批次
          $('importText').value = ($('importText').value ? $('importText').value + '\n' : '') + v;
        }
        box.appendChild(d);
      });
    });
    $('btnExportJson').addEventListener('click', function () {
      if (!all.length) { alert('沒有資料可匯出'); return; }
      download('authenticator-backup.json', JSON.stringify(all.map(function (e) {
        return { name: e.name, issuer: e.issuer, secret: e.secret, algorithm: e.algorithm, digits: e.digits, period: e.period, type: e.type, counter: e.counter };
      }), null, 2));
    });
    $('btnExportUri').addEventListener('click', function () {
      if (!all.length) { alert('沒有資料可匯出'); return; }
      download('authenticator-backup.txt', all.map(function (e) { return AuthCore.buildOtpAuthUrl(e); }).join('\n'));
    });
    $('btnWipe').addEventListener('click', async function () {
      if (!confirm('確定清空全部 ' + all.length + ' 組?請先匯出備份!')) return;
      if (!confirm('再次確認:真的要刪除全部?')) return;
      await AuthStore.saveAll([]);
      reload();
    });
    $('search2').addEventListener('input', function (e) { renderManage(e.target.value.trim().toLowerCase()); });
  });
})();
