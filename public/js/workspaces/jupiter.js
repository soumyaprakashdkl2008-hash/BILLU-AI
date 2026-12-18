// Jupiter: Knowledge & Research Center — cited local knowledge search, verified web research & saved source links.
import { authHeaders, confirmDialog, showToast } from '../ui.js';
import { mountPlanetChat } from './aiClient.js';

export async function mountJupiterWorkspace(planet, container, opts = {}) {
  container.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'pw-grid jupiter-grid';

  const researchCard = document.createElement('section');
  researchCard.className = 'pw-card jupiter-card';

  const form = document.createElement('form');
  form.className = 'pw-inline-form';
  const qInp = document.createElement('input');
  qInp.className = 'form-input';
  qInp.placeholder = 'Search your notes + verified web sources...';
  qInp.value = opts.initialQuery || '';
  qInp.required = true;
  const webChkWrap = document.createElement('label');
  webChkWrap.className = 'pw-inline-toggle';
  const webChk = document.createElement('input');
  webChk.type = 'checkbox'; webChk.checked = true;
  webChkWrap.append(webChk, document.createTextNode(' Include Web'));
  const goBtn = document.createElement('button');
  goBtn.type = 'submit'; goBtn.className = 'mini-btn'; goBtn.textContent = '🔍 Research';
  form.append(qInp, webChkWrap, goBtn);

  const resultsEl = document.createElement('div');
  resultsEl.className = 'pw-list-scroll';

  const linksHeader = document.createElement('div');
  linksHeader.className = 'pw-subhead';
  linksHeader.textContent = 'Saved Research Links & Notes';
  const linksEl = document.createElement('div');
  linksEl.className = 'pw-list-scroll';

  let savedLinks = [];
  let chatCtrl = null;

  async function refreshLinks() {
    try {
      const r = await fetch('/universe/items?kind=jupiter_link', { headers: authHeaders() });
      savedLinks = r.ok ? (await r.json()).items || [] : [];
    } catch { savedLinks = []; }
    linksEl.innerHTML = '';
    if (!savedLinks.length) {
      const emp = document.createElement('small');
      emp.className = 'pw-muted';
      emp.textContent = 'Click "Save Source" on any research match to pin it here.';
      linksEl.appendChild(emp);
      return;
    }
    savedLinks.forEach((lk) => {
      const row = document.createElement('div');
      row.className = 'mem-item';
      const head = document.createElement('div');
      head.className = 'mem-item-head';
      if (lk.data?.url) {
        const a = document.createElement('a');
        a.href = lk.data.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = lk.title || lk.data.url;
        head.appendChild(a);
      } else {
        const s = document.createElement('strong');
        s.textContent = lk.title || 'Note Citation';
        head.appendChild(s);
      }
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'mini-btn danger'; del.textContent = '×';
      del.onclick = async () => {
        const ok = await confirmDialog({ title: 'Remove Saved Link', message: `Remove "${lk.title}"?`, confirmLabel: 'Remove', danger: true });
        if (!ok) return;
        await fetch(`/universe/items/${encodeURIComponent(lk.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() });
        refreshLinks();
      };
      head.appendChild(del);
      row.appendChild(head);
      if (lk.data?.snippet) {
        const p = document.createElement('small');
        p.className = 'pw-muted';
        p.textContent = lk.data.snippet.slice(0, 140);
        row.appendChild(p);
      }
      linksEl.appendChild(row);
    });
  }

  async function runResearch(queryRaw) {
    const q = String(queryRaw || qInp.value || '').trim();
    if (q.length < 2) return;
    resultsEl.innerHTML = '<div class="state-box">Searching knowledge notes &amp; verified web sources...</div>';
    try {
      const res = await fetch('/universe/research', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ query: q, includeWeb: webChk.checked }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Research failed.');
      resultsEl.innerHTML = '';

      const allSources = [...(data.noteSources || []), ...(data.webSources || [])];
      if (!allSources.length) {
        const msg = data.webStatus?.startsWith('unavailable')
          ? `Nothing matching "${q}" in your local notes, and live web search is currently offline (${data.webStatus}). Try uploading notes or asking general questions carefully.`
          : `No verified matches found for "${q}" in your notes or live search results.`;
        const box = document.createElement('div');
        box.className = 'state-box';
        box.textContent = msg;
        resultsEl.appendChild(box);
        return;
      }

      if (data.webStatus?.startsWith('unavailable')) {
        const warn = document.createElement('div');
        warn.className = 'pw-muted';
        warn.style.marginBottom = '6px';
        warn.textContent = `ℹ️ Live web unreachable (${data.webStatus}); showing verified local note citations only.`;
        resultsEl.appendChild(warn);
      }

      allSources.forEach((src) => {
        const card = document.createElement('div');
        card.className = 'mem-item';
        const top = document.createElement('div');
        top.className = 'mem-item-head';
        const badge = document.createElement('span');
        badge.className = 'pw-pill-tag';
        badge.textContent = src.sourceType === 'notes' ? '📄 From Your Notes' : '🌐 Verified Web Source';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button'; saveBtn.className = 'mini-btn'; saveBtn.textContent = '+ Save Source';
        saveBtn.onclick = async () => {
          await fetch('/universe/items', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ kind: 'jupiter_link', title: src.title, data: src }),
          });
          showToast('Saved source to Jupiter collection.', 'success', 1600);
          refreshLinks();
        };
        top.append(badge, saveBtn);

        const titleEl = document.createElement('strong');
        titleEl.textContent = src.title;
        titleEl.style.display = 'block';
        titleEl.style.marginTop = '4px';
        const snip = document.createElement('div');
        snip.className = 'mem-val';
        snip.textContent = src.snippet;

        card.append(top, titleEl, snip);
        if (src.url) {
          const link = document.createElement('a');
          link.href = src.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          link.className = 'mini-btn';
          link.style.display = 'inline-block'; link.style.marginTop = '5px';
          link.textContent = 'Open Verified Link ↗';
          card.appendChild(link);
        }
        resultsEl.appendChild(card);
      });
    } catch (err) {
      resultsEl.innerHTML = '';
      const errBox = document.createElement('div');
      errBox.className = 'state-box err';
      errBox.textContent = err.message;
      resultsEl.appendChild(errBox);
    }
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    runResearch();
  };

  researchCard.append(form, resultsEl, linksHeader, linksEl);
  refreshLinks();
  if (opts.initialQuery) runResearch(opts.initialQuery);

  const chatCard = document.createElement('section');
  chatCard.className = 'pw-card jupiter-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);
  grid.append(researchCard, chatCard);
  container.appendChild(grid);

  chatCtrl = mountPlanetChat({
    container: chatMount,
    planet,
    placeholder: 'Ask Jupiter to compare sources, synthesize your notes, or summarize findings...',
    actionButtons: [
      {
        label: 'Save to Knowledge Note',
        onClick: async (content) => {
          const fname = `research-${Date.now().toString().slice(-5)}.md`;
          const res = await fetch('/knowledge/upload', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ filename: fname, content }),
          });
          if (res.ok) showToast(`Saved answer as ${fname} in Knowledge Library!`, 'success');
        },
      },
    ],
  });
}
