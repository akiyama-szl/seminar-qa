// セミナー質問フォーム サーバー
// 依存パッケージなし（Node.js 18 以上）。起動: node server.js
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const LIMITS = { title: 100, text: 1000, name: 40, questionsPerSeminar: 2000 };

// ---------- 永続化（JSONファイル） ----------
let db = { seminars: {} };
try {
  db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (!db.seminars) db.seminars = {};
} catch { /* 初回起動 */ }

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DATA_FILE);
  }, 200);
}

const id = (n = 8) => crypto.randomBytes(n).toString('base64url');

function defaultSettings() {
  return {
    likesEnabled: false,     // いいね!で上位表示
    showNames: true,         // ユーザ名表示
    deadlineMode: 'none',    // none | countdown | datetime
    countdownMinutes: 30,    // カウントダウン式の長さ（分）
    deadlineAt: null,        // 締切時刻（epoch ms）。countdown は「開始」で確定
  };
}

// ---------- 状態の整形 ----------
function isClosed(s) {
  return s.settings.deadlineMode !== 'none' && s.settings.deadlineAt != null && Date.now() >= s.settings.deadlineAt;
}

function publicQuestion(q, s, clientId) {
  return {
    id: q.id,
    no: q.no,
    text: q.text,
    name: s.settings.showNames ? q.name : '',
    status: q.status,
    likes: q.likes.length,
    liked: clientId ? q.likes.includes(clientId) : false,
    mine: clientId ? q.clientId === clientId : false,
    createdAt: q.createdAt,
  };
}

function sortQuestions(list, s) {
  return list.slice().sort((a, b) => {
    if (s.settings.likesEnabled && b.likes.length !== a.likes.length) return b.likes.length - a.likes.length;
    return a.createdAt - b.createdAt;
  });
}

function stateFor(s, { host = false, clientId = null } = {}) {
  const visible = s.questions.filter(q => q.status !== 'resolved');
  const out = {
    id: s.id,
    title: s.title,
    settings: s.settings,
    closed: isClosed(s),
    now: Date.now(),
    questions: sortQuestions(visible, s).map(q => publicQuestion(q, s, clientId)),
  };
  if (host) {
    out.resolved = s.questions
      .filter(q => q.status === 'resolved')
      .sort((a, b) => (b.resolvedAt || 0) - (a.resolvedAt || 0))
      .map(q => publicQuestion(q, s));
    out.totalCount = s.questions.length;
  } else if (!s.settings.likesEnabled) {
    // いいね!オフのとき、参加者には自分の質問だけ返す
    out.questions = out.questions.filter(q => q.mine);
  }
  return out;
}

// ---------- SSE（リアルタイム配信） ----------
const streams = new Map(); // seminarId -> Set<{res, host, clientId}>

function broadcast(s) {
  const set = streams.get(s.id);
  if (!set) return;
  for (const c of set) {
    c.res.write(`data: ${JSON.stringify(stateFor(s, c))}\n\n`);
  }
}

setInterval(() => {
  for (const set of streams.values()) for (const c of set) c.res.write(': ping\n\n');
}, 25000).unref();

// 締切の瞬間に全員へ配信
const deadlineTimers = new Map();
function scheduleDeadline(s) {
  clearTimeout(deadlineTimers.get(s.id));
  const at = s.settings.deadlineAt;
  if (s.settings.deadlineMode === 'none' || at == null) return;
  const ms = at - Date.now();
  if (ms <= 0 || ms > 2 ** 31 - 1) return;
  deadlineTimers.set(s.id, setTimeout(() => broadcast(s), ms + 50));
}
Object.values(db.seminars).forEach(scheduleDeadline);

// ---------- HTTP ユーティリティ ----------
function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function hostOk(s, req, url) {
  const key = req.headers['x-host-key'] || url.searchParams.get('key');
  if (!key || typeof key !== 'string') return false;
  const a = Buffer.from(key), b = Buffer.from(s.hostKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// 簡易レート制限（10 秒あたり：同じ端末 5 投稿まで、同じIP 60 投稿まで）
// 会場Wi-Fiでは全員が同じIPになるため、IP の上限は緩めにしている
const postLog = new Map();
function hit(key, max) {
  const now = Date.now();
  const arr = (postLog.get(key) || []).filter(t => now - t < 10000);
  arr.push(now);
  postLog.set(key, arr);
  return arr.length > max;
}
const rateLimited = (ip, cid) => hit('ip:' + ip, 60) || (cid ? hit('c:' + cid, 5) : false);
setInterval(() => postLog.clear(), 60000).unref();

// Zoom Apps の埋め込みブラウザが必須とするセキュリティヘッダー（OWASP）
const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://appssdk.zoom.us",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveFile(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR)) return send(res, 404, 'Not found');
  fs.readFile(full, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...SECURITY_HEADERS,
    });
    res.end(buf);
  });
}

// ---------- ルーティング ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const m = (re) => p.match(re);
  let r;

  // ページ
  if (req.method === 'GET') {
    if (p === '/') return serveFile(res, 'index.html');
    if (m(/^\/s\/[\w-]+\/?$/)) return serveFile(res, 'participant.html');
    if (m(/^\/host\/[\w-]+\/?$/)) return serveFile(res, 'host.html');
    if (p === '/favicon.svg' || p === '/favicon.ico') return serveFile(res, 'favicon.svg');
    if (p === '/healthz') return send(res, 200, 'ok');
    if (m(/^\/(css|js|vendor)\/[\w.-]+$/)) return serveFile(res, p.slice(1));
  }

  // セミナー作成
  if (req.method === 'POST' && p === '/api/seminars') {
    const body = await readJson(req);
    const title = str(body.title, LIMITS.title) || '無題のセミナー';
    const s = {
      id: id(6), hostKey: id(18), title,
      createdAt: Date.now(), settings: defaultSettings(), questions: [],
    };
    db.seminars[s.id] = s;
    save();
    return send(res, 201, { id: s.id, hostKey: s.hostKey, title });
  }

  if ((r = m(/^\/api\/seminars\/([\w-]+)(\/.*)?$/))) {
    const s = db.seminars[r[1]];
    if (!s) return send(res, 404, { error: 'セミナーが見つかりません' });
    const sub = r[2] || '';
    const clientId = str(url.searchParams.get('client') || req.headers['x-client-id'], 64) || null;

    // 状態取得
    if (req.method === 'GET' && sub === '') {
      const host = url.searchParams.has('key') ? hostOk(s, req, url) : false;
      if (url.searchParams.has('key') && !host) return send(res, 403, { error: '主催者キーが違います' });
      return send(res, 200, stateFor(s, { host, clientId }));
    }

    // SSE
    if (req.method === 'GET' && sub === '/events') {
      const host = url.searchParams.has('key') ? hostOk(s, req, url) : false;
      if (url.searchParams.has('key') && !host) return send(res, 403, { error: '主催者キーが違います' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      const c = { res, host, clientId };
      if (!streams.has(s.id)) streams.set(s.id, new Set());
      streams.get(s.id).add(c);
      res.write(`data: ${JSON.stringify(stateFor(s, c))}\n\n`);
      req.on('close', () => streams.get(s.id)?.delete(c));
      return;
    }

    // 質問投稿
    if (req.method === 'POST' && sub === '/questions') {
      if (isClosed(s)) return send(res, 409, { error: '質問の受付は終了しました' });
      const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
      const body = await readJson(req);
      if (rateLimited(ip, str(body.clientId, 64))) return send(res, 429, { error: '投稿が早すぎます。少し待ってからお試しください' });
      if (s.questions.length >= LIMITS.questionsPerSeminar) return send(res, 409, { error: '質問数の上限に達しました' });
      const text = str(body.text, LIMITS.text);
      if (!text) return send(res, 400, { error: '質問を入力してください' });
      s.seq = (s.seq || 0) + 1;
      const q = {
        id: id(6), no: s.seq, text, name: str(body.name, LIMITS.name),
        clientId: str(body.clientId, 64) || null,
        status: 'open', likes: [], createdAt: Date.now(),
      };
      s.questions.push(q);
      save(); broadcast(s);
      return send(res, 201, { id: q.id });
    }

    // いいね!（トグル）
    if (req.method === 'POST' && (r = sub.match(/^\/questions\/([\w-]+)\/like$/))) {
      if (!s.settings.likesEnabled) return send(res, 409, { error: 'いいね!は無効です' });
      const q = s.questions.find(x => x.id === r[1]);
      if (!q || q.status === 'resolved') return send(res, 404, { error: '質問が見つかりません' });
      const body = await readJson(req);
      const cid = str(body.clientId, 64);
      if (!cid) return send(res, 400, { error: 'clientId が必要です' });
      const i = q.likes.indexOf(cid);
      if (i >= 0) q.likes.splice(i, 1); else q.likes.push(cid);
      save(); broadcast(s);
      return send(res, 200, { likes: q.likes.length, liked: i < 0 });
    }

    // ここから主催者のみ
    if (!hostOk(s, req, url)) return send(res, 403, { error: '主催者キーが必要です' });

    // 状態変更（解決 / 保留 / 未対応に戻す）
    if (req.method === 'POST' && (r = sub.match(/^\/questions\/([\w-]+)\/status$/))) {
      const q = s.questions.find(x => x.id === r[1]);
      if (!q) return send(res, 404, { error: '質問が見つかりません' });
      const body = await readJson(req);
      if (!['open', 'hold', 'resolved'].includes(body.status)) return send(res, 400, { error: 'status が不正です' });
      q.status = body.status;
      q.resolvedAt = body.status === 'resolved' ? Date.now() : undefined;
      save(); broadcast(s);
      return send(res, 200, { ok: true });
    }

    // 質問削除（不適切な投稿など）
    if (req.method === 'DELETE' && (r = sub.match(/^\/questions\/([\w-]+)$/))) {
      const i = s.questions.findIndex(x => x.id === r[1]);
      if (i < 0) return send(res, 404, { error: '質問が見つかりません' });
      s.questions.splice(i, 1);
      save(); broadcast(s);
      return send(res, 200, { ok: true });
    }

    // 設定変更
    if (req.method === 'PATCH' && sub === '/settings') {
      const b = await readJson(req);
      const st = s.settings;
      if (typeof b.title === 'string') s.title = str(b.title, LIMITS.title) || s.title;
      if (typeof b.likesEnabled === 'boolean') st.likesEnabled = b.likesEnabled;
      if (typeof b.showNames === 'boolean') st.showNames = b.showNames;
      if (['none', 'countdown', 'datetime'].includes(b.deadlineMode)) {
        if (b.deadlineMode !== st.deadlineMode) st.deadlineAt = null;
        st.deadlineMode = b.deadlineMode;
      }
      if (Number.isFinite(b.countdownMinutes)) st.countdownMinutes = Math.min(Math.max(Math.round(b.countdownMinutes), 1), 24 * 60);
      if (b.deadlineAt === null || Number.isFinite(b.deadlineAt)) st.deadlineAt = b.deadlineAt;
      if (b.startCountdown === true && st.deadlineMode === 'countdown') st.deadlineAt = Date.now() + st.countdownMinutes * 60000;
      save(); scheduleDeadline(s); broadcast(s);
      return send(res, 200, stateFor(s, { host: true }));
    }

    return send(res, 404, { error: 'Not found' });
  }

  send(res, 404, 'Not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    if (!res.headersSent) send(res, 400, { error: err.message || 'Bad request' });
  });
});

server.listen(PORT, () => console.log(`セミナー質問フォーム: http://localhost:${PORT}`));

function shutdown() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(db));
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
