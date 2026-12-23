'use strict';
(() => {
  const { api, h, toast, fmtJST } = App;
  const KEY = 'sqa.mySeminars';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };

  function render() {
    const list = load();
    document.getElementById('mine').hidden = list.length === 0;
    const ul = document.getElementById('mylist');
    ul.replaceChildren(...list.map(s => h('li', {},
      h('div', {}, h('strong', { text: s.title }), h('div', { class: 'hint', text: `作成: ${fmtJST(s.createdAt)}` })),
      h('a', { class: 'btn small', href: `/host/${s.id}#key=${s.hostKey}`, text: '会場表示を開く' }),
    )));
  }

  document.getElementById('create').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    try {
      const title = document.getElementById('title').value;
      const s = await api('POST', '/api/seminars', { title });
      const list = load();
      list.unshift({ id: s.id, hostKey: s.hostKey, title: s.title, createdAt: Date.now() });
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, 50)));
      location.href = `/host/${s.id}#key=${s.hostKey}`;
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  });

  render();
})();
