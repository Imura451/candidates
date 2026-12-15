#!/usr/bin/env node
/* ============================================================================
   候補者の履歴書に鍵をかけて、人材バンクに載せる道具

     node tools/resume-lock.js            … 新しい／差し替えた履歴書だけ鍵をかける
     node tools/resume-lock.js --all      … 全員かけ直す（パスワードを変えたとき）
     node tools/resume-lock.js vn-02 ph-03 … 指定した人だけかけ直す
     node tools/resume-lock.js --new-password … パスワードを作り直す（このあと --all）

   しくみ
     ・元の履歴書は、OneDrive の「候補者書類」フォルダに置いたままです。
       リポジトリ（一般公開）には、鍵のかかったファイルしか入りません。
     ・各候補者フォルダの「人材バンク用_履歴書.pdf」を読みます。
       このPDFは、身分証の写しを抜き、連絡先を黒塗りしたものにしてください。
     ・パスワードは「候補者書類\人材バンク_履歴書パスワード.txt」にあります。
       リポジトリには入れません。
     ・鍵は AES-256-GCM。パスワードから PBKDF2-SHA256（60万回）で作ります。
       ブラウザの Web Crypto で開くので、パスワードが無いと中身は読めません。

   出力（assets/resumes/ → ビルドで docs/c/ にコピーされます）
     <slug>.pages.bin … ページの画像（ページ上でそのまま見るためのもの）
     <slug>.pdf.bin   … PDF（「PDFで保存」用）

   注意：一度公開したファイルは、Git の履歴に残り続けます。
         パスワードを変えても、古いパスワードで古いファイルは開けます。
   ============================================================================ */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { webcrypto } = require('crypto');
const subtle = webcrypto.subtle;

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_DIR = path.join(ROOT, 'assets', 'resumes');
const SRC_DIR = process.env.CANDIDATE_DOCS ||
  path.join(os.homedir(), 'OneDrive', 'ドキュメント', '候補者書類');
const PDF_NAME = '人材バンク用_履歴書.pdf';
const PASS_FILE = path.join(SRC_DIR, '人材バンク_履歴書パスワード.txt');
const ITER = 600000;          // ページ側の resume-viewer と同じ値にすること
const MAGIC_ENC = 'GKE1';
const MAGIC_PAGES = 'GKP1';

/* パスワードの表記ゆれを吸収（大文字・空白・ハイフンを無視）。ページ側と同じ処理 */
const normPass = p => String(p).toLowerCase().replace(/[^a-z0-9]/g, '');

function readPassword() {
  if (!fs.existsSync(PASS_FILE)) return '';
  const line = fs.readFileSync(PASS_FILE, 'utf8').split(/\r?\n/)
    .map(l => l.trim()).find(l => l.startsWith('パスワード：'));
  return line ? line.slice('パスワード：'.length).trim() : '';
}

function newPassword() {
  const A = 'abcdefghijkmnpqrstuvwxyz23456789';   // 見間違えやすい l 1 o 0 を除く
  const b = webcrypto.getRandomValues(new Uint8Array(12));
  const s = Array.from(b, x => A[x % A.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

async function encrypt(plain, pass) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const base = await subtle.importKey('raw', new TextEncoder().encode(normPass(pass)), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  return Buffer.concat([Buffer.from(MAGIC_ENC), salt, iv, ct]);
}

/* ページ画像をひとまとめにする：GKP1 + ヘッダ長(4byte) + JSON + JPEG… */
function packPages(dir, n) {
  const imgs = [];
  for (let i = 1; i <= n; i++) imgs.push(fs.readFileSync(path.join(dir, `p${i}.jpg`)));
  const head = Buffer.from(JSON.stringify({ pages: imgs.map(b => b.length) }), 'utf8');
  const len = Buffer.alloc(4); len.writeUInt32BE(head.length);
  return Buffer.concat([Buffer.from(MAGIC_PAGES), len, head, ...imgs]);
}

function pythonCmd() {
  for (const c of ['python', 'py', 'python3']) {
    try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return c; } catch (e) { /* 次へ */ }
  }
  throw new Error('Python が見つかりません（ページ画像を作るのに使います）');
}

async function main() {
  const args = process.argv.slice(2);
  if (!fs.existsSync(SRC_DIR)) throw new Error(`候補者書類のフォルダがありません: ${SRC_DIR}`);

  if (args.includes('--new-password')) {
    const p = newPassword();
    fs.writeFileSync(PASS_FILE, [
      '人材バンクの履歴書を開くパスワードです。',
      '企業の方にだけお伝えしてください。リポジトリ（一般公開）には入れません。',
      '大文字・小文字、ハイフンの有無は区別しません。',
      '',
      `パスワード：${p}`,
      `作成日：${new Date().toISOString().slice(0, 10)}`,
      '',
      '変えるときは node tools/resume-lock.js --new-password のあと --all を実行します。',
      ''
    ].join('\r\n'), 'utf8');
    console.log(`パスワードを作りました → ${PASS_FILE}`);
    console.log('続けて node tools/resume-lock.js --all を実行してください。');
    return;
  }

  const pass = readPassword();
  if (!pass) throw new Error(`パスワードのファイルがありません。先に --new-password を実行してください: ${PASS_FILE}`);

  const slugs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, '_slugs.json'), 'utf8'));
  const all = args.includes('--all');
  const only = args.filter(a => !a.startsWith('--'));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const py = pythonCmd();
  let done = 0;

  for (const folder of fs.readdirSync(SRC_DIR).sort()) {
    const m = /^([a-z]{2}-\d+)_/.exec(folder);
    if (!m) continue;
    const id = m[1];
    const pdf = path.join(SRC_DIR, folder, PDF_NAME);
    if (!fs.existsSync(pdf)) continue;
    const dataFile = path.join(DATA_DIR, id + '.json');
    const slug = slugs[id];
    if (!slug || !fs.existsSync(dataFile)) { console.log(`  とばす: ${id}（人材バンクに登録がありません）`); continue; }
    const c = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    if ((c.status || '求職中') !== '求職中') { console.log(`  とばす: ${id}（${c.status}）`); continue; }

    const outPages = path.join(OUT_DIR, slug + '.pages.bin');
    const outPdf = path.join(OUT_DIR, slug + '.pdf.bin');
    const fresh = fs.existsSync(outPages) && fs.existsSync(outPdf) &&
      fs.statSync(outPdf).mtimeMs >= fs.statSync(pdf).mtimeMs;
    if (only.length ? !only.includes(id) : (!all && fresh)) continue;

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gk-resume-'));
    try {
      const n = Number(execFileSync(py, ['-I', path.join(__dirname, 'resume-pages.py'), pdf, tmp], { encoding: 'utf8' }).trim());
      fs.writeFileSync(outPages, await encrypt(packPages(tmp, n), pass));
      fs.writeFileSync(outPdf, await encrypt(fs.readFileSync(pdf), pass));
      console.log(`  鍵をかけました: ${id} → assets/resumes/${slug}.*.bin（${n}ページ）`);
      done++;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  console.log(done ? `${done}人分を書き出しました。node build.js で反映されます。` : '新しく鍵をかけるものはありませんでした。');
}

main().catch(e => { console.error('エラー: ' + e.message); process.exit(1); });
