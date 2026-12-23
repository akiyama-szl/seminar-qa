'use strict';
(() => {
  const { api, h, toast, subscribe, deadlineInfo, fmtRemain, fmtJST, clientId } = App;
  const sid = location.pathname.split('/')[2];
  const cid = clientId();
  const $ = (id) => document.getElementById(id);
  let state = null, clock = null;

  const nameInput = $('name');
  nameInput.value = localStorage.getItem('sqa.name') || '';
  $('text').addEventListener('input', () => { $('len').textContent = $('text').value.length; });

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('submit');
    btn.disabled = true;
    try {
      const name = state.settings.showNames ? nameInput.value.trim() : '';
      if (state.settings.showNames) localStorage.setItem('sqa.name', nameInput.value.trim());
      await api('POST', `/api/seminars/${sid}/questions`, { text: $('text').value, name, clientId: cid });
      $('text').value = '';
      $('len').textContent = '0';
      toast('質問を送信しました。ありがとうございます！');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  async function like(q) {
    try { await api('POST', `/api/seminars/${sid}/questions/${q.id}/like`, { clientId: cid }); }
    catch (err) { toast(err.message, true); }
  }

  function renderDeadline() {
    if (!state) return;
    const el = $('deadline');
    const d = deadlineInfo(state.settings, clock.now());
    const closed = state.closed || d.kind === 'closed';
    $('form').hidden = closed;
    $('closed').hidden = !closed;
    if (d.kind === 'open') {
      el.hidden = false;
      el.className = 'deadline' + (d.remain < 60000 ? ' urgent' : '');
      el.textContent = state.settings.deadlineMode === 'countdown'
        ? `⏱ 受付終了まで ${fmtRemain(d.remain)}`
        : `⏱ ${fmtJST(d.at)} まで受付（残り ${fmtRemain(d.remain)}）`;
    } else if (closed) {
      el.hidden = false;
      el.className = 'deadline closed';
      el.textContent = '受付終了';
    } else {
      el.hidden = true;
    }
  }

  function render() {
    document.title = `質問を送る｜${state.title}`;
    $('title').textContent = state.title;
    $('nameField').hidden = !state.settings.showNames;
    renderDeadline();

    const likes = state.settings.likesEnabled;
    const qs = state.questions;
    $('listTitle').hidden = !likes && qs.length === 0;
    $('listLabel').textContent = likes ? 'みんなの質問' : 'あなたが送った質問';
    $('listHint').textContent = likes ? '聞きたい質問に いいね! を押してください' : '';

    const list = $('list');
    if (likes && qs.length === 0) {
      list.replaceChildren(h('li', { class: 'empty', text: 'まだ質問はありません' }));
      return;
    }
    list.replaceChildren(...qs.map(q => h('li', { class: 'qitem' },
      likes && h('button', {
        class: 'like' + (q.liked ? ' on' : ''), type: 'button', 'aria-pressed': String(q.liked),
        'aria-label': 'いいね', onclick: () => like(q),
      }, h('span', { class: 'icon', text: q.liked ? '♥' : '♡' }), h('span', { class: 'n', text: q.likes })),
      h('div', { class: 'body' },
        q.text,
        h('div', { class: 'meta' },
          q.mine && h('span', { class: 'tag mine', text: 'あなた' }),
          q.status === 'hold' && h('span', { class: 'tag hold', text: '保留中' }),
          q.name && h('span', { text: q.name }),
        ),
      ),
    )));
  }

  clock = subscribe(`/api/seminars/${sid}/events?client=${encodeURIComponent(cid)}`, (st) => {
    state = st;
    render();
  });
  setInterval(renderDeadline, 500);

  // セミナーが存在しない場合の表示
  fetch(`/api/seminars/${sid}`).then(r => {
    if (r.status === 404) {
      clock.stop();
      $('title').textContent = '';
      $('notfound').hidden = false;
    }
  });
})();
