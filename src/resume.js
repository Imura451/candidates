/* 鍵つき履歴書を開く（tools/resume-lock.js と同じ方式で復号します）
   ファイルの形：GKE1 + salt(16) + iv(12) + 暗号文（AES-256-GCM）
   鍵：パスワード → PBKDF2-SHA256 60万回。パスワードはこの端末にだけ覚えます。 */
(function () {
  var form = document.querySelector('.rform');
  if (!form) return;
  var ITER = 600000, KEEP = 'gk-resume-pass';
  var input = form.querySelector('input');
  var btn = form.querySelector('button');
  var msg = document.querySelector('.rmsg');
  var view = document.querySelector('.rview');
  var box = document.querySelector('.rpages');
  var save = document.querySelector('.rsave');
  var pdfUrl = '';

  function norm(p) { return String(p).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function say(t, bad) { msg.textContent = t; msg.className = 'rmsg' + (bad ? ' bad' : ''); }
  try { input.value = localStorage.getItem(KEEP) || ''; } catch (e) {}

  if (!window.crypto || !crypto.subtle || !window.fetch) {
    say('このブラウザでは開けません。Chrome や Safari など、新しいブラウザでお試しください。', true);
    btn.disabled = true;
    return;
  }

  function open(url, pass) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('net');
      return r.arrayBuffer();
    }).then(function (buf) {
      var b = new Uint8Array(buf);
      if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'GKE1') throw new Error('net');
      var salt = b.slice(4, 20), iv = b.slice(20, 32), ct = b.slice(32);
      return crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pass)), 'PBKDF2', false, ['deriveKey'])
        .then(function (base) {
          return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' },
            base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        })
        .then(function (key) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct); })
        .then(function (p) { return new Uint8Array(p); }, function () { throw new Error('pass'); });
    });
  }

  function showPages(b) {
    var hl = new DataView(b.buffer, b.byteOffset).getUint32(4);
    var head = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + hl)));
    var at = 8 + hl;
    box.innerHTML = '';
    head.pages.forEach(function (n, i) {
      var img = new Image();
      img.alt = '履歴書 ' + (i + 1) + 'ページ目';
      img.src = URL.createObjectURL(new Blob([b.subarray(at, at + n)], { type: 'image/jpeg' }));
      at += n;
      box.appendChild(img);
    });
    return head.pages.length;
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var pass = input.value;
    if (!norm(pass)) { say('パスワードを入れてください。', true); input.focus(); return; }
    btn.disabled = true;
    say('開いています…');
    open(form.getAttribute('data-pages'), pass).then(function (b) {
      var n = showPages(b);
      try { localStorage.setItem(KEEP, pass); } catch (e) {}
      form.hidden = true;
      form.parentNode.classList.add('open');
      view.hidden = false;
      say('履歴書（' + n + 'ページ）を表示しました。');
      view.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, function (e) {
      if (e.message === 'pass') {
        try { localStorage.removeItem(KEEP); } catch (x) {}
        say('パスワードが違います。もう一度お確かめください。', true);
        input.select();
      } else {
        say('読み込めませんでした。通信の状態をお確かめのうえ、もう一度お試しください。', true);
      }
    }).then(function () { btn.disabled = false; });
  });

  save.addEventListener('click', function () {
    function go() {
      var a = document.createElement('a');
      a.href = pdfUrl;
      a.download = form.getAttribute('data-file');
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    if (pdfUrl) { go(); return; }
    save.disabled = true;
    say('PDFを用意しています…');
    open(form.getAttribute('data-pdf'), input.value).then(function (b) {
      pdfUrl = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
      say('PDFを保存しました。保存できないときは、パソコンのブラウザでお試しください。');
      go();
    }, function () {
      say('PDFを用意できませんでした。もう一度お試しください。', true);
    }).then(function () { save.disabled = false; });
  });
})();
