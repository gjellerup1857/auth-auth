/* options.js — 匯入/匯出/圖片 QR 辨識 */
(function () {
  'use strict';
  var pending = [];
  var all = [];
  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, s) { return I18n.t(k, s); };

  function localizeStatic() {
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
        '<button class="btn small" data-a="edit">' + t('btn_rename') + '</button>' +
        '<button class="btn small" data-a="uri">' + t('btn_copy_otp') + '</button>' +
        '<button class="btn small" data-a="del">' + t('btn_delete') + '</button>' +
        '<label class="menu-tog" title="' + t('label_context') + '"><input type="checkbox" data-a="menu">' + t('label_context') + '</label>';
      div.querySelector('.grow').textContent = (e.issuer ? e.issuer + ' · ' : '') + e.name + ' (' + e.algorithm + '/' + e.digits + '/' + (e.period || 30) + 's)';
      div.querySelector('code').textContent = e.secret.slice(0, 20) + '…';
      div.querySelector('[data-a="uri"]').addEventListener('click', function () {
        var u = AuthCore.buildOtpAuthUrl(e);
        (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(
          function () { alert(t('alert_copied')); }, function () { prompt(t('prompt_copy_link'), u); });
      });
      div.querySelector('[data-a="del"]').addEventListener('click', async function () {
        if (!confirm(t('confirm_delete', [e.name]))) return;
        all = all.filter(function (x) { return x.id !== e.id; });
        await AuthStore.saveAll(all);
        reload();
      });
      div.querySelector('[data-a="edit"]').addEventListener('click', async function () {
        var name = prompt(t('prompt_name_label'), e.name);
        if (name === null) return;
        var issuer = prompt(t('prompt_issuer_label'), e.issuer || '');
        if (issuer === null) return;
        e.name = String(name).trim() || t('default_name');
        e.issuer = String(issuer).trim();
        await AuthStore.saveAll(all);
        reload();
      });
      var menuCb = div.querySelector('[data-a="menu"]');
      menuCb.checked = e.showInMenu !== false;
      menuCb.addEventListener('change', async function () {
        e.showInMenu = menuCb.checked;
        await AuthStore.saveAll(all);
        alert(e.showInMenu === false ? t('alert_hidden', [e.name]) : t('alert_shown', [e.name]));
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
    if (!pending.length && !r.errors.length) { box.innerHTML = '<div class="prev-item err">' + t('preview_empty') + '</div>'; return; }
    pending.forEach(function (e) {
      var d = document.createElement('div');
      d.className = 'prev-item';
      d.textContent = t('preview_item', [(e.issuer ? e.issuer + ' · ' : '') + e.name, e.algorithm, e.digits, (e.period || 30)]);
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
      more.textContent = t('preview_more', [r.errors.length - 10]);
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

  document.addEventListener('DOMContentLoaded', async function () {
    await I18n.init();
    localizeStatic();
    // 語言選單:顯示目前設定,切換後立即重譯整頁
    try {
      var langSel = $('langSelect');
      if (langSel) {
        langSel.value = I18n.getOverride();
        langSel.addEventListener('change', async function () {
          I18n.setLocale(langSel.value);
          localizeStatic();
          $('preview').innerHTML = '';
          $('qrPreview').innerHTML = '';
          pending = [];
          await reload();
        });
      }
    } catch (e) { /* ignore */ }
    reload();
    $('btnPreview').addEventListener('click', doPreview);
    $('btnImport').addEventListener('click', async function () {
      doPreview();
      if (!pending.length) { alert(t('alert_import_empty')); return; }
      var bad = pending.map(AuthCore.validateEntry).filter(Boolean);
      if (bad.length) { alert(t('alert_import_bad', [bad.length, bad[0]])); return; }
      var r = await AuthStore.addMany(pending);
      alert(t('alert_import_done', [r.added, r.total]));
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
        if (!vals.length) { alert(t('decode_no_qr')); return; }
        $('importText').value = vals.join('\n');
        doPreview();
      } else {
        var txt = await f.text();
        $('importText').value = txt;
        doPreview();
      }
      e.target.value = '';
    });
    $('btnDecodeFile').addEventListener('click', async function () {
      var f = $('qrFile').files[0];
      if (!f) { alert(t('decode_pick_first')); return; }
      var vals = await decodeFile(f);
      var box = $('qrPreview');
      box.innerHTML = '';
      if (!vals.length) { box.innerHTML = '<div class="prev-item err">' + t('decode_bad') + '</div>'; return; }
      vals.forEach(function (v) {
        var d = document.createElement('div');
        d.className = 'prev-item';
        var isOtp = /otpauth(-migration)?:\/\//i.test(v);
        d.innerHTML = '<div>' + (isOtp ? t('qr_is_otp') : t('qr_label')) + ': <code>' + esc(v.slice(0, 120)) + (v.length > 120 ? '…' : '') + '</code></div>';
        if (isOtp) {
          var btn = document.createElement('button');
          btn.className = 'btn primary';
          btn.textContent = t('btn_add_account');
          btn.style.marginTop = '6px';
          btn.addEventListener('click', async function () {
            var es = [];
            if (/^otpauth-migration:/i.test(v)) es = AuthCore.parseMigrationUrl(v);
            else { var p = AuthCore.parseOtpAuthUrl(v); if (p) es = [p]; }
            if (!es.length) { alert(t('alert_parse_fail')); return; }
            var r = await AuthStore.addMany(es);
            alert(t('alert_added_done', [r.total]));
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
      if (!all.length) { alert(t('export_empty')); return; }
      download('authenticator-backup.json', JSON.stringify(all.map(function (e) {
        return { name: e.name, issuer: e.issuer, secret: e.secret, algorithm: e.algorithm, digits: e.digits, period: e.period, type: e.type, counter: e.counter, showInMenu: e.showInMenu };
      }), null, 2));
    });
    $('btnExportUri').addEventListener('click', function () {
      if (!all.length) { alert(t('export_empty')); return; }
      download('authenticator-backup.txt', all.map(function (e) { return AuthCore.buildOtpAuthUrl(e); }).join('\n'));
    });
    $('btnWipe').addEventListener('click', async function () {
      if (!confirm(t('confirm_wipe1', [all.length]))) return;
      if (!confirm(t('confirm_wipe2'))) return;
      await AuthStore.saveAll([]);
      reload();
    });
    $('search2').addEventListener('input', function (e) { renderManage(e.target.value.trim().toLowerCase()); });
  });
})();
