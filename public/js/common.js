// 共通ユーティリティ
'use strict';

const App = (() => {
  // ブラウザごとの匿名ID（いいね!の重複防止・自分の質問の判定に使用）
  function clientId() {
    let v = localStorage.getItem('sqa.clientId');
    if (!v) {
      v = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
      localStorage.setItem('sqa.clientId', v);
    }
    return v;
  }

  async function api(method, url, body, headers = {}) {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try { data = await res.json(); } catch { /* 空 */ }
    if (!res.ok) throw new Error((data && data.error) || `エラー (${res.status})`);
    return data;
  }

  // 要素生成ヘルパー（テキストは常に textContent で入れる）
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const jstFmt = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', weekday: 'short',
    hour: '2-digit', minute: '2-digit',
  });
  const jstTime = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });
  const fmtJST = (ms) => jstFmt.format(new Date(ms));
  const fmtTime = (ms) => jstTime.format(new Date(ms));

  // epoch ms → datetime-local 用の JST 文字列
  function toJstInput(ms) {
    const d = new Date(ms + 9 * 3600e3);
    return d.toISOString().slice(0, 16);
  }
  // datetime-local の値を JST として解釈
  const fromJstInput = (v) => Date.parse(v + ':00+09:00');

  function fmtRemain(ms) {
    if (ms <= 0) return '0:00';
    const t = Math.ceil(ms / 1000);
    const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
    const p = (n) => String(n).padStart(2, '0');
    return hh > 0 ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
  }

  // SSE 接続（切れたら自動再接続、サーバー時刻とのズレも補正）
  function subscribe(url, onState, onStatus) {
    let es, offset = 0, stopped = false;
    function open() {
      if (stopped) return;
      es = new EventSource(url);
      es.onopen = () => onStatus && onStatus(true);
      es.onmessage = (e) => {
        const st = JSON.parse(e.data);
        offset = st.now - Date.now();
        onState(st);
      };
      es.onerror = () => {
        onStatus && onStatus(false);
        if (es.readyState === EventSource.CLOSED) setTimeout(open, 3000);
      };
    }
    open();
    return { now: () => Date.now() + offset, stop: () => { stopped = true; es && es.close(); } };
  }

  // 締切の表示用情報
  function deadlineInfo(settings, now) {
    if (settings.deadlineMode === 'none') return { kind: 'none' };
    if (settings.deadlineAt == null) return { kind: 'pending' }; // カウントダウン未開始 / 日時未設定
    const remain = settings.deadlineAt - now;
    if (remain <= 0) return { kind: 'closed' };
    return { kind: 'open', remain, at: settings.deadlineAt };
  }

  function qrSvg(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  }

  function toast(msg, isError) {
    let box = document.getElementById('toast');
    if (!box) { box = h('div', { id: 'toast' }); document.body.append(box); }
    const t = h('div', { class: 'toast' + (isError ? ' error' : ''), text: msg });
    box.append(t);
    setTimeout(() => t.remove(), 3000);
  }

  return { clientId, api, h, fmtJST, fmtTime, toJstInput, fromJstInput, fmtRemain, subscribe, deadlineInfo, qrSvg, toast };
})();
