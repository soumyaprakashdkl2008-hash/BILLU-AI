// Saturn: AI Memory Center — real categorized memories (no fabricated entries), memory search, CRUD + Knowledge Notes Vault.
import { authHeaders, confirmDialog, formatBytes, showToast } from '../ui.js';
import { mountPlanetChat } from './aiClient.js';

const CATEGORIES = [
  ['all', 'All'],
  ['personal', 'Personal'],
  ['interests', 'Interests'],
  ['goals', 'Goals'],
  ['learning', 'Learning'],
  ['projects', 'Projects'],
  ['conversation', 'Conversations'],
];

export async function mountSaturnWorkspace(planet, container, opts = {}) {
  container.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'pw-grid saturn-grid';

  const leftCard = document.createElement('section');
  leftCard.className = 'pw-card saturn-card';

  const tabsRow = document.createElement('div');
  tabsRow.className = 'pw-subtabs';
  let activeSub = 'memories';
  let activeCat = 'all';

  const contentArea = document.createElement('div');
  contentArea.className = 'pw-col-stack';

  const chatCard = document.createElement('section');
  chatCard.className = 'pw-card saturn-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);

  leftCard.append(tabsRow, contentArea);
  grid.append(leftCard, chatCard);
  container.appendChild(grid);

  let profile = {};
  let memories = [];
  let notes = [];
  let searchFilter = '';

  function renderTabs() {
    tabsRow.innerHTML = '';
    [['memories', '🪐 Memory Matrix'], ['notes', '📄 Knowledge Notes Vault']].forEach(([id, lbl]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pw-tab${activeSub === id ? ' active' : ''}`;
      b.textContent = lbl;
      b.onclick = () => {
        activeSub = id;
        renderTabs();
        renderSubView();
      };
      tabsRow.appendChild(b);
    });
  }

  async function refreshSaturn() {
    try {
      const [pRes, mRes, nRes] = await Promise.all([
        fetch('/profile', { headers: authHeaders() }),
        fetch('/universe/items?kind=saturn_memory', { headers: authHeaders() }),
        fetch('/knowledge', { headers: authHeaders() }),
      ]);
      profile = pRes.ok ? await pRes.json() : {};
      memories = mRes.ok ? (await mRes.json()).items || [] : [];
      const nd = nRes.ok ? await nRes.json() : {};
      notes = nd.details || [];
    } catch {}
    renderSubView();
  }

  function renderSubView() {
    contentArea.innerHTML = '';
    if (activeSub === 'memories') {
      const searchInp = document.createElement('input');
      searchInp.className = 'form-input';
      searchInp.placeholder = 'Search real saved memories...';
      searchInp.value = searchFilter;
      searchInp.oninput = () => {
        searchFilter = searchInp.value;
        renderMemoryRows();
      };

      const catStrip = document.createElement('div');
      catStrip.className = 'pw-prompts';
      CATEGORIES.forEach(([cid, clbl]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `prompt-chip${activeCat === cid ? ' active' : ''}`;
        b.textContent = clbl;
        b.onclick = () => {
          activeCat = cid;
          renderSubView();
        };
        catStrip.appendChild(b);
      });

      const addForm = document.createElement('form');
      addForm.className = 'pw-inline-form';
      const catSel = document.createElement('select');
      catSel.className = 'form-select';
      CATEGORIES.filter(([c]) => c !== 'all').forEach(([cid, clbl]) => {
        const o = document.createElement('option');
        o.value = cid; o.textContent = clbl;
        catSel.appendChild(o);
      });
      const memInp = document.createElement('input');
      memInp.className = 'form-input'; memInp.placeholder = 'Add a verified memory (e.g. Preparing for DBMS viva)'; memInp.required = true;
      const addBtn = document.createElement('button');
      addBtn.type = 'submit'; addBtn.className = 'mini-btn'; addBtn.textContent = '+ Remember';
      addForm.append(catSel, memInp, addBtn);
      addForm.onsubmit = async (e) => {
        e.preventDefault();
        const txt = memInp.value.trim();
        if (!txt) return;
        await fetch('/universe/items', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ kind: 'saturn_memory', title: txt.slice(0, 60), data: { category: catSel.value, text: txt } }),
        });
        memInp.value = '';
        showToast('Memory saved on Saturn.', 'success', 1600);
        refreshSaturn();
      };

      const rowsEl = document.createElement('div');
      rowsEl.className = 'pw-list-scroll';

      function renderMemoryRows() {
        rowsEl.innerHTML = '';
        const q = searchFilter.trim().toLowerCase();

        // Map real profile fields into categories cleanly (never inventing data)
        const profileMap = {
          name: 'personal',
          language: 'personal',
          interests: 'interests',
          goals: 'goals',
          learningStyle: 'learning',
          currentProjects: 'projects',
        };
        const combined = [];
        Object.entries(profile).forEach(([k, v]) => {
          if (k === 'account_provider' || String(v ?? '').trim() === '') return;
          const cat = profileMap[k] || 'personal';
          combined.push({ source: 'profile', id: k, category: cat, title: k, text: String(v) });
        });
        memories.forEach((m) => {
          combined.push({
            source: 'saturn',
            id: m.id,
            category: m.data?.category || 'conversation',
            title: m.data?.category || 'memory',
            text: m.data?.text || m.title,
          });
        });

        const visible = combined.filter((item) => {
          if (activeCat !== 'all' && item.category !== activeCat) return false;
          if (q && !`${item.title} ${item.text}`.toLowerCase().includes(q)) return false;
          return true;
        });

        if (!visible.length) {
          const emp = document.createElement('div');
          emp.className = 'state-box';
          emp.textContent = combined.length
            ? 'No saved memories match this filter.'
            : 'No memories stored yet. Add one above or tell BILLU AI about yourself in chat.';
          rowsEl.appendChild(emp);
          return;
        }

        visible.forEach((item) => {
          const card = document.createElement('div');
          card.className = 'mem-item';
          const h = document.createElement('div');
          h.className = 'mem-item-head';
          const key = document.createElement('span');
          key.className = 'mem-key';
          key.textContent = `${item.category} · ${item.title}`;
          const del = document.createElement('button');
          del.type = 'button'; del.className = 'mini-btn danger'; del.textContent = 'Delete';
          del.onclick = async () => {
            const ok = await confirmDialog({
              title: 'Delete Saved Memory',
              message: `Permanently delete "${item.text.slice(0, 60)}" from BILLU AI memory?`,
              confirmLabel: 'Delete',
              danger: true,
            });
            if (!ok) return;
            if (item.source === 'profile') {
              await fetch(`/profile/field/${encodeURIComponent(item.id)}?confirm=true`, {
                method: 'DELETE',
                headers: authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ confirm: true }),
              });
            } else {
              await fetch(`/universe/items/${encodeURIComponent(item.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() });
            }
            opts.onProfileSync?.();
            refreshSaturn();
          };
          h.append(key, del);
          const val = document.createElement('div');
          val.className = 'mem-val';
          val.textContent = item.text;
          card.append(h, val);
          rowsEl.appendChild(card);
        });
      }

      contentArea.append(searchInp, catStrip, addForm, rowsEl);
      renderMemoryRows();
    } else {
      // Knowledge Notes Vault inside Saturn
      const upWrap = document.createElement('div');
      upWrap.className = 'pw-quick-actions';
      const upInp = document.createElement('input');
      upInp.type = 'file'; upInp.accept = '.txt,.md'; upInp.className = 'hidden';
      const upBtn = document.createElement('button');
      upBtn.type = 'button'; upBtn.className = 'mini-btn'; upBtn.textContent = '+ Upload .txt / .md Note';
      upBtn.onclick = () => upInp.click();
      upInp.onchange = async (e) => {
        const f = e.target.files?.[0];
        upInp.value = '';
        if (!f) return;
        const content = await f.text();
        const r = await fetch('/knowledge/upload', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ filename: f.name, content }),
        });
        if (r.ok) {
          showToast(`Saved ${f.name}`, 'success');
          refreshSaturn();
        }
      };
      upWrap.append(upInp, upBtn);

      const listEl = document.createElement('div');
      listEl.className = 'pw-list-scroll';
      if (!notes.length) {
        const emp = document.createElement('div');
        emp.className = 'state-box';
        emp.textContent = 'No knowledge notes uploaded yet.';
        listEl.appendChild(emp);
      } else {
        notes.forEach((n) => {
          const card = document.createElement('div');
          card.className = 'mem-item';
          const head = document.createElement('div');
          head.className = 'mem-item-head';
          const strong = document.createElement('strong');
          strong.textContent = `📄 ${n.name}`;
          const size = document.createElement('small');
          size.textContent = formatBytes(n.sizeBytes);
          head.append(strong, size);
          const acts = document.createElement('div');
          acts.className = 'panel-toolbar';
          const sumBtn = document.createElement('button');
          sumBtn.type = 'button'; sumBtn.className = 'mini-btn'; sumBtn.textContent = 'Summarize';
          sumBtn.onclick = () => chatCtrl?.sendPrompt(`Read my note "${n.name}" and summarize its main concepts cleanly.`);
          const delBtn = document.createElement('button');
          delBtn.type = 'button'; delBtn.className = 'mini-btn danger'; delBtn.textContent = 'Delete';
          delBtn.onclick = async () => {
            const ok = await confirmDialog({ title: 'Delete Note', message: `Delete "${n.name}"?`, confirmLabel: 'Delete', danger: true });
            if (!ok) return;
            await fetch('/knowledge/file', {
              method: 'DELETE',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ name: n.name, confirm: true }),
            });
            refreshSaturn();
          };
          acts.append(sumBtn, delBtn);
          card.append(head, acts);
          listEl.appendChild(card);
        });
      }
      contentArea.append(upWrap, listEl);
    }
  }

  let chatCtrl = null;
  renderTabs();
  refreshSaturn();

  chatCtrl = mountPlanetChat({
    container: chatMount,
    planet,
    placeholder: 'Ask Saturn to review, update, or organize what BILLU AI remembers...',
    onAssistantReply: () => {
      refreshSaturn();
      opts.onProfileSync?.();
    },
  });
}
