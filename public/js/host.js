'use strict';
(() => {
  const { api, h, toast, subscribe, deadlineInfo, fmtRemain, fmtJST, fmtTime, toJstInput, fromJstInput, qrSvg } = App;
  const $ = (id) => document.getElementById(id);
  const sid = location.pathname.split('/')[2];

  // 主催者キー：URLの #key=… から読み取り、ブラウザに保存してアドレスバーからは消す
  const keyStore = `sqa.hostKey.${sid}`;
  const hashKey = new URLSearchParams(location.hash.slice(1)).get('key');
  if (hashKey) {
    localStorage.setItem(keyStore, hashKey);
    history.replaceState(null, '', location.pathname);
  }
  const hostKey = localStorage.getItem(keyStore);
  const participantUrl = `${location.origin}/s/${sid}`;
  const hostUrl = `${location.origin}/host/${sid}#key=${hostKey}`;

  const call = (method, path, body) => api(method, `/api/seminars/${sid}${path}`, body, { 'X-Host-Key': hostKey });

  if (!hostKey) return showError('主催者キーがありません', 'セミナー作成時に表示された会場表示用URL（#key=… 付き）から開いてください。');

  let state = null;
  const seen = new Set(); // 表示済みの質問（新着だけアニメーションさせる）
  let openId = null; // モーダルで開いている質問
  let clock;

  // ---------- QR ----------
  $('qrSmall').innerHTML = qrSvg(participantUrl);
  $('urlSmall').textContent = participantUrl;
  $('qrLarge').innerHTML = qrSvg(participantUrl);
  $('urlLarge').textContent = participantUrl;
  $('pUrl').value = participantUrl;
  $('hUrl').value = hostUrl;

  // ---------- 描画 ----------
  function render() {
    document.title = `会場表示｜${state.title}`;
    $('title').textContent = state.title;
    $('qrTitle').textContent = state.title;
    const qs = state.questions;
    const holds = qs.filter(q => q.status === 'hold').length;
    $('count').textContent = `質問 ${qs.length}件` + (holds ? `（保留 ${holds}）` : '');

    const grid = $('grid');
    if (qs.length === 0) {
      grid.replaceChildren(h('div', { class: 'empty' }, 'まだ質問はありません。', h('br'), 'QRコードから質問を受け付けています。'));
    } else {
      grid.replaceChildren(...qs.map(card));
      qs.forEach(q => seen.add(q.id));
    }
    renderSettings();
    renderDeadline();
    if (openId) renderModal();
  }

  function card(q) {
    return h('article', {
      class: 'card' + (q.status === 'hold' ? ' hold' : '') + (seen.has(q.id) ? '' : ' new'), tabindex: '0',
      onclick: () => openModal(q.id),
      onkeydown: (e) => { if (e.key === 'Enter') openModal(q.id); },
    },
      h('div', { class: 'foot' },
        h('span', { class: 'num', text: `#${q.no}` }),
        q.status === 'hold' && h('span', { class: 'tag hold', text: '保留' }),
        h('span', { class: 'spacer' }),
        state.settings.likesEnabled && h('span', { class: 'likes', text: `♥ ${q.likes}` }),
      ),
      h('div', { class: 'text', text: q.text }),
      h('div', { class: 'foot' },
        q.name && h('span', { text: q.name }),
        h('span', { class: 'spacer' }),
        h('span', { text: fmtTime(q.createdAt) }),
      ),
      h('div', { class: 'actions' },
        h('button', {
          class: 'btn small hold' + (q.status === 'hold' ? ' active' : ''), type: 'button',
          text: q.status === 'hold' ? '保留解除' : '保留',
          onclick: (e) => { e.stopPropagation(); setStatus(q, q.status === 'hold' ? 'open' : 'hold'); },
        }),
        h('button', {
          class: 'btn small ok', type: 'button', text: '解決 ✓',
          onclick: (e) => { e.stopPropagation(); setStatus(q, 'resolved'); },
        }),
      ),
    );
  }

  async function setStatus(q, status) {
    try {
      await call('POST', `/questions/${q.id}/status`, { status });
      if (status === 'resolved') toast(`#${q.no} を解決済みにしました`);
    } catch (err) { toast(err.message, true); }
  }

  // ---------- モーダル ----------
  let lastIndex = 0;
  function openModal(id) {
    openId = id;
    $('qModal').hidden = false;
    renderModal();
  }
  function closeModal() { openId = null; $('qModal').hidden = true; }

  function renderModal() {
    const qs = state.questions;
    let i = qs.findIndex(q => q.id === openId);
    if (i < 0) {
      // 解決・削除で消えた場合は同じ位置の次の質問へ
      if (qs.length === 0) return closeModal();
      i = Math.min(lastIndex, qs.length - 1);
      openId = qs[i].id;
    }
    lastIndex = i;
    const q = qs[i];
    $('mNo').textContent = `#${q.no}`;
    $('mLikes').textContent = state.settings.likesEnabled ? `♥ ${q.likes}` : '';
    $('mStatus').replaceChildren(q.status === 'hold' ? h('span', { class: 'tag hold', text: '保留' }) : '');
    $('mPos').textContent = `${i + 1} / ${qs.length}`;
    $('mText').textContent = q.text;
    $('mName').textContent = q.name ? `— ${q.name}` : '';
    $('mHold').textContent = q.status === 'hold' ? '保留解除' : '保留';
    $('mHold').classList.toggle('active', q.status === 'hold');
    $('mPrev').disabled = i === 0;
    $('mNext').disabled = i === qs.length - 1;
  }

  const current = () => state.questions.find(q => q.id === openId);
  function move(d) {
    const qs = state.questions;
    const i = qs.findIndex(q => q.id === openId) + d;
    if (i >= 0 && i < qs.length) { openId = qs[i].id; renderModal(); }
  }
  $('mPrev').onclick = () => move(-1);
  $('mNext').onclick = () => move(1);
  $('mClose').onclick = closeModal;
  $('qModal').onclick = (e) => { if (e.target === e.currentTarget) closeModal(); };
  $('mHold').onclick = () => { const q = current(); if (q) setStatus(q, q.status === 'hold' ? 'open' : 'hold'); };
  $('mResolve').onclick = () => { const q = current(); if (q) setStatus(q, 'resolved'); };
  $('mDelete').onclick = async () => {
    const q = current();
    if (!q || !confirm(`#${q.no} の質問を削除します。元に戻せません。よろしいですか？`)) return;
    try { await call('DELETE', `/questions/${q.id}`); } catch (err) { toast(err.message, true); }
  };

  // QR 拡大
  $('qrBtn').onclick = () => { $('qrModal').hidden = false; };
  $('qrModal').onclick = () => { $('qrModal').hidden = true; };

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'Escape') {
      if (!$('qrModal').hidden) $('qrModal').hidden = true;
      else if (openId) closeModal();
      else if (!$('drawer').hidden) $('drawer').hidden = true;
    }
    if (openId && e.key === 'ArrowLeft') move(-1);
    if (openId && e.key === 'ArrowRight') move(1);
  });

  // ---------- 設定 ----------
  $('settingsBtn').onclick = () => { $('drawer').hidden = false; };
  $('dClose').onclick = () => { $('drawer').hidden = true; };
  document.querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = async () => {
      const v = $(b.dataset.copy).value;
      try { await navigator.clipboard.writeText(v); toast('コピーしました'); }
      catch { $(b.dataset.copy).select(); }
    };
  });

  async function patch(body) {
    try { await call('PATCH', '/settings', body); }
    catch (err) { toast(err.message, true); }
  }

  $('sTitleSave').onclick = () => patch({ title: $('sTitle').value });
  $('sLikes').onchange = (e) => patch({ likesEnabled: e.target.checked });
  $('sNames').onchange = (e) => patch({ showNames: e.target.checked });
  $('sMode').querySelectorAll('button').forEach(b => { b.onclick = () => patch({ deadlineMode: b.dataset.mode }); });
  $('cdMin').onchange = (e) => patch({ countdownMinutes: Number(e.target.value) });
  $('cdStart').onclick = async () => {
    await patch({ countdownMinutes: Number($('cdMin').value) || 30, startCountdown: true });
  };
  $('cdReset').onclick = () => patch({ deadlineAt: null });
  $('dtSave').onclick = () => {
    const v = $('dtInput').value;
    if (!v) return toast('日時を入力してください', true);
    patch({ deadlineAt: fromJstInput(v) });
  };

  let titleInit = false;
  function renderSettings() {
    const st = state.settings;
    if (!titleInit || document.activeElement !== $('sTitle')) { $('sTitle').value = state.title; titleInit = true; }
    $('sLikes').checked = st.likesEnabled;
    $('sNames').checked = st.showNames;
    $('sMode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === st.deadlineMode));
    $('cdBox').hidden = st.deadlineMode !== 'countdown';
    $('dtBox').hidden = st.deadlineMode !== 'datetime';
    if (document.activeElement !== $('cdMin')) $('cdMin').value = st.countdownMinutes;
    if (document.activeElement !== $('dtInput') && st.deadlineMode === 'datetime' && st.deadlineAt) $('dtInput').value = toJstInput(st.deadlineAt);
    $('cdStart').textContent = st.deadlineMode === 'countdown' && st.deadlineAt ? '再スタート' : '開始';

    const rs = state.resolved || [];
    $('resolvedCount').textContent = `${rs.length}件`;
    $('resolvedList').replaceChildren(...(rs.length ? rs.map(q => h('li', {},
      h('span', { class: 'num', text: `#${q.no}` }),
      h('span', { class: 't', text: q.text }),
      h('button', { class: 'btn small', type: 'button', text: '戻す', onclick: () => setStatus(q, 'open') }),
    )) : [h('li', { class: 'hint', text: 'まだありません' })]));
  }

  function renderDeadline() {
    if (!state) return;
    const st = state.settings;
    const d = deadlineInfo(st, clock.now());
    const pill = $('deadline');
    let status = '';
    if (d.kind === 'none') { pill.hidden = true; status = '期限なしで受付中です。'; }
    else if (d.kind === 'pending') {
      pill.hidden = true;
      status = st.deadlineMode === 'countdown' ? '「開始」を押すとカウントダウンが始まります（それまでは受付中）。' : '締切日時が未設定です（受付中）。';
    } else if (d.kind === 'closed') {
      pill.hidden = false; pill.className = 'h-deadline closed'; pill.textContent = '受付終了';
      status = `受付は ${fmtJST(st.deadlineAt)} に終了しました。`;
    } else {
      pill.hidden = false;
      pill.className = 'h-deadline' + (d.remain < 60000 ? ' urgent' : '');
      pill.textContent = st.deadlineMode === 'countdown'
        ? `受付終了まで ${fmtRemain(d.remain)}`
        : `${fmtTime(d.at)} まで（残り ${fmtRemain(d.remain)}）`;
      status = `${fmtJST(st.deadlineAt)}（JST）に受付を終了します。`;
    }
    $('dlStatus').textContent = status;
  }

  function showError(title, text) {
    $('main').hidden = true;
    $('error').hidden = false;
    $('errorTitle').textContent = title;
    $('errorText').textContent = text;
    $('title').textContent = '';
  }

  // ---------- 接続 ----------
  fetch(`/api/seminars/${sid}?key=${encodeURIComponent(hostKey)}`).then(r => {
    if (r.status === 404) { clock && clock.stop(); showError('セミナーが見つかりません', 'URLをご確認ください。'); }
    if (r.status === 403) { clock && clock.stop(); showError('主催者キーが違います', 'セミナー作成時の会場表示用URLから開き直してください。'); }
  });
  clock = subscribe(`/api/seminars/${sid}/events?key=${encodeURIComponent(hostKey)}`,
    (st) => { state = st; render(); },
    (ok) => { $('conn').classList.toggle('off', !ok); $('conn').title = ok ? '接続中' : '再接続中…'; });
  setInterval(renderDeadline, 500);
})();
