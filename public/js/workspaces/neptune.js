// Neptune: Creative Intelligence Center — idea board cards, creative modes, story/content sparks & Send-to-Mars action.
import { authHeaders, confirmDialog, showToast } from '../ui.js';
import { mountPlanetChat } from './aiClient.js';

const CREATIVE_MODES = [
  ['brainstorm', '💡 Brainstorm'],
  ['story', '📖 Story Starter'],
  ['content', '🎬 Content / Reels Ideas'],
  ['presentation', '🎤 Presentation Hook'],
  ['social', '📱 Social Post'],
];

export async function mountNeptuneWorkspace(planet, container, opts = {}) {
  container.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'pw-grid neptune-grid';

  const boardCard = document.createElement('section');
  boardCard.className = 'pw-card neptune-card';

  const form = document.createElement('form');
  form.className = 'pw-inline-form';
  const titleInp = document.createElement('input');
  titleInp.className = 'form-input'; titleInp.placeholder = 'Idea title (e.g. AI Exam Buddy Reels Series)'; titleInp.required = true;
  const tagInp = document.createElement('input');
  tagInp.className = 'form-input'; tagInp.placeholder = 'Tag (startup, story, video)'; tagInp.style.maxWidth = '130px';
  const addBtn = document.createElement('button');
  addBtn.type = 'submit'; addBtn.className = 'mini-btn'; addBtn.textContent = '+ Pin Idea';
  form.append(titleInp, tagInp, addBtn);

  const modesRow = document.createElement('div');
  modesRow.className = 'pw-prompts';
  let activeMode = 'brainstorm';
  let chatCtrl = null;

  CREATIVE_MODES.forEach(([id, lbl]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'prompt-chip';
    b.textContent = lbl;
    b.onclick = () => {
      activeMode = id;
      const topic = titleInp.value.trim() || 'an AI personal universe assistant for students';
      chatCtrl?.sendPrompt(`Creative mode [${id}]: Generate original, vivid ideas for "${topic}". Include punchy titles and hooks.`);
    };
    modesRow.appendChild(b);
  });

  const ideasListEl = document.createElement('div');
  ideasListEl.className = 'pw-list-scroll';
  let ideas = [];

  async function refreshIdeas() {
    try {
      const r = await fetch('/universe/items?kind=neptune_idea', { headers: authHeaders() });
      ideas = r.ok ? (await r.json()).items || [] : [];
    } catch { ideas = []; }
    ideas.sort((a, b) => Number(Boolean(b.data?.pinned)) - Number(Boolean(a.data?.pinned)));
    ideasListEl.innerHTML = '';

    if (!ideas.length) {
      const emp = document.createElement('div');
      emp.className = 'state-box';
      emp.textContent = 'No idea cards yet. Pin an idea above or save an AI brainstorm below!';
      ideasListEl.appendChild(emp);
      return;
    }

    ideas.forEach((idea) => {
      const card = document.createElement('div');
      card.className = 'mem-item neptune-idea-card';
      const head = document.createElement('div');
      head.className = 'mem-item-head';
      const strong = document.createElement('strong');
      strong.textContent = `${idea.data?.pinned ? '📌 ' : '🌊 '}${idea.title}`;
      const tag = document.createElement('span');
      tag.className = 'pw-pill-tag';
      tag.textContent = idea.data?.tag || activeMode;
      head.append(strong, tag);

      if (idea.data?.body) {
        const bodyP = document.createElement('div');
        bodyP.className = 'mem-val';
        bodyP.textContent = idea.data.body.slice(0, 220);
        card.appendChild(bodyP);
      }

      const acts = document.createElement('div');
      acts.className = 'pw-quick-actions';
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button'; pinBtn.className = 'mini-btn';
      pinBtn.textContent = idea.data?.pinned ? 'Unpin' : 'Pin';
      pinBtn.onclick = async () => {
        await fetch('/universe/items', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ id: idea.id, kind: 'neptune_idea', title: idea.title, data: { ...idea.data, pinned: !idea.data?.pinned } }),
        });
        refreshIdeas();
      };

      const improveBtn = document.createElement('button');
      improveBtn.type = 'button'; improveBtn.className = 'mini-btn';
      improveBtn.textContent = '✨ Expand Idea';
      improveBtn.onclick = () => chatCtrl?.sendPrompt(`Make this idea stronger, more original, and practical: "${idea.title}" ${idea.data?.body || ''}`);

      const toMarsBtn = document.createElement('button');
      toMarsBtn.type = 'button'; toMarsBtn.className = 'mini-btn';
      toMarsBtn.textContent = '♂️ Send to Mars';
      toMarsBtn.onclick = async () => {
        const ok = await confirmDialog({
          title: 'Send Idea to Mars Project Hub',
          message: `Create a new project "${idea.title}" inside Mars Workspace?`,
          confirmLabel: 'Create on Mars',
        });
        if (!ok) return;
        const r = await fetch('/universe/items', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ kind: 'mars_project', title: idea.title, data: { status: 'active', notes: idea.data?.body || '' } }),
        });
        if (r.ok) {
          showToast(`Created Mars project "${idea.title}"!`, 'success');
          opts.onNavigatePlanet?.('mars');
        }
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button'; delBtn.className = 'mini-btn danger'; delBtn.textContent = '×';
      delBtn.onclick = async () => {
        const ok = await confirmDialog({ title: 'Delete Idea', message: `Delete idea "${idea.title}"?`, confirmLabel: 'Delete', danger: true });
        if (!ok) return;
        await fetch(`/universe/items/${encodeURIComponent(idea.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() });
        refreshIdeas();
      };

      acts.append(pinBtn, improveBtn, toMarsBtn, delBtn);
      card.prepend(head);
      card.appendChild(acts);
      ideasListEl.appendChild(card);
    });
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    const t = titleInp.value.trim();
    if (!t) return;
    await fetch('/universe/items', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ kind: 'neptune_idea', title: t, data: { tag: tagInp.value.trim() || 'creative', body: '', pinned: false } }),
    });
    titleInp.value = ''; tagInp.value = '';
    showToast('Idea pinned on Neptune!', 'success');
    refreshIdeas();
  };

  boardCard.append(form, modesRow, ideasListEl);
  refreshIdeas();

  const chatCard = document.createElement('section');
  chatCard.className = 'pw-card neptune-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);
  grid.append(boardCard, chatCard);
  container.appendChild(grid);

  chatCtrl = mountPlanetChat({
    container: chatMount,
    planet,
    placeholder: 'Ask Neptune to brainstorm concepts, stories, titles, or content ideas...',
    actionButtons: [
      {
        label: '+ Save as Idea Card',
        onClick: async (reply) => {
          const title = reply.split('\n')[0].replace(/[#*`]/g, '').trim().slice(0, 80) || 'Creative Idea';
          await fetch('/universe/items', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ kind: 'neptune_idea', title, data: { tag: activeMode, body: reply.slice(0, 500), pinned: false } }),
          });
          showToast('Saved to Neptune Idea Board!', 'success');
          refreshIdeas();
        },
      },
    ],
  });
}
