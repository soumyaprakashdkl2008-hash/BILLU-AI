// Mars: Project & Coding Center — projects, To-Do/Doing/Done task board, project notes & Python/Java/Web assistant (no fake execution).
import { authHeaders, confirmDialog, showToast } from '../ui.js';
import { mountPlanetChat } from './aiClient.js';

export async function mountMarsWorkspace(planet, container) {
  container.innerHTML = '';

  const hudNotice = document.createElement('div');
  hudNotice.className = 'mars-hud-banner';
  hudNotice.textContent = '🛠️ Static Engineering & Project Assistant — generates, explains, and debugs Python, Java & HTML/CSS/JS safely (no live server-side code execution).';

  const grid = document.createElement('div');
  grid.className = 'pw-grid mars-grid';

  const boardCard = document.createElement('section');
  boardCard.className = 'pw-card mars-card';

  const chatCard = document.createElement('section');
  chatCard.className = 'pw-card mars-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);

  grid.append(boardCard, chatCard);
  container.append(hudNotice, grid);

  let projects = [];
  let tasks = [];
  let activeProjectId = '';
  let chatCtrl = null;

  async function refreshMars() {
    try {
      const [pRes, tRes] = await Promise.all([
        fetch('/universe/items?kind=mars_project', { headers: authHeaders() }),
        fetch('/universe/items?kind=mars_task', { headers: authHeaders() }),
      ]);
      projects = pRes.ok ? (await pRes.json()).items || [] : [];
      tasks = tRes.ok ? (await tRes.json()).items || [] : [];
      if (!activeProjectId && projects.length) activeProjectId = projects[0].id;
    } catch {
      projects = []; tasks = [];
    }
    renderBoard();
  }

  function renderBoard() {
    boardCard.innerHTML = '';

    // Add project bar
    const pForm = document.createElement('form');
    pForm.className = 'pw-inline-form';
    const pName = document.createElement('input');
    pName.className = 'form-input'; pName.placeholder = 'New project (e.g. Heart Disease ML App)'; pName.required = true;
    const pDue = document.createElement('input');
    pDue.type = 'date'; pDue.className = 'form-input';
    const pAdd = document.createElement('button');
    pAdd.type = 'submit'; pAdd.className = 'mini-btn'; pAdd.textContent = '+ Project';
    pForm.append(pName, pDue, pAdd);
    pForm.onsubmit = async (e) => {
      e.preventDefault();
      const res = await fetch('/universe/items', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          kind: 'mars_project',
          title: pName.value.trim(),
          data: { status: 'active', deadline: pDue.value || '', notes: '' },
        }),
      });
      if (res.ok) {
        const d = await res.json();
        activeProjectId = d.item?.id || '';
        pName.value = '';
        showToast('Project created on Mars!', 'success');
        refreshMars();
      }
    };

    // Project selector pills
    const pStrip = document.createElement('div');
    pStrip.className = 'pw-prompts';
    if (!projects.length) {
      const emp = document.createElement('small');
      emp.className = 'pw-muted';
      emp.textContent = 'Create your first project above to organize tasks cleanly.';
      pStrip.appendChild(emp);
    } else {
      projects.forEach((p) => {
        const pillWrap = document.createElement('div');
        pillWrap.style.display = 'inline-flex';
        pillWrap.style.alignItems = 'center';
        pillWrap.style.gap = '4px';

        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `prompt-chip${p.id === activeProjectId ? ' active' : ''}`;
        pill.textContent = `🚀 ${p.title}${p.data?.deadline ? ` · ${p.data.deadline}` : ''}`;
        pill.onclick = () => {
          activeProjectId = p.id;
          renderBoard();
        };

        const delProj = document.createElement('button');
        delProj.type = 'button';
        delProj.className = 'mini-btn danger';
        delProj.textContent = '×';
        delProj.title = `Delete project ${p.title}`;
        delProj.setAttribute('aria-label', `Delete project ${p.title}`);
        delProj.onclick = async () => {
          const ok = await confirmDialog({
            title: 'Delete Mars Project',
            message: `Delete project "${p.title}" and its tasks?`,
            confirmLabel: 'Delete Project',
            danger: true,
          });
          if (!ok) return;
          const delTasks = tasks.filter((t) => t.data?.projectId === p.id);
          await Promise.all([
            fetch(`/universe/items/${encodeURIComponent(p.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() }),
            ...delTasks.map((t) =>
              fetch(`/universe/items/${encodeURIComponent(t.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() })
            ),
          ]);
          if (activeProjectId === p.id) activeProjectId = '';
          showToast(`Deleted project "${p.title}".`, 'info', 1800);
          refreshMars();
        };

        pillWrap.append(pill, delProj);
        pStrip.appendChild(pillWrap);
      });
    }

    // Add task form
    const tForm = document.createElement('form');
    tForm.className = 'pw-inline-form';
    const tInp = document.createElement('input');
    tInp.className = 'form-input'; tInp.placeholder = 'Add task (e.g. Build feature pipeline)'; tInp.required = true;
    const tBtn = document.createElement('button');
    tBtn.type = 'submit'; tBtn.className = 'mini-btn'; tBtn.textContent = '+ Task';
    tForm.append(tInp, tBtn);
    tForm.onsubmit = async (e) => {
      e.preventDefault();
      await fetch('/universe/items', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          kind: 'mars_task',
          title: tInp.value.trim(),
          data: { projectId: activeProjectId || 'general', status: 'todo' },
        }),
      });
      tInp.value = '';
      refreshMars();
    };

    // 3-Column To Do / Doing / Done Board
    const kanban = document.createElement('div');
    kanban.className = 'mars-kanban';
    const filteredTasks = activeProjectId ? tasks.filter((t) => t.data?.projectId === activeProjectId || t.data?.projectId === 'general') : tasks;

    [['todo', 'To Do'], ['doing', 'Doing'], ['done', 'Done']].forEach(([st, label]) => {
      const col = document.createElement('div');
      col.className = 'mars-col';
      const h = document.createElement('strong');
      const colTasks = filteredTasks.filter((t) => (t.data?.status || 'todo') === st);
      h.textContent = `${label} (${colTasks.length})`;
      col.appendChild(h);

      if (!colTasks.length) {
        const empty = document.createElement('small');
        empty.className = 'pw-muted';
        empty.textContent = 'Empty';
        col.appendChild(empty);
      }

      colTasks.forEach((task) => {
        const card = document.createElement('div');
        card.className = 'mars-task-card';
        const txt = document.createElement('div');
        txt.textContent = task.title;
        const btns = document.createElement('div');
        btns.className = 'pw-quick-actions';
        const nextMap = { todo: ['doing', 'Start →'], doing: ['done', 'Done ✓'], done: ['todo', '↺ Reopen'] };
        const [nextStatus, nextLbl] = nextMap[st];
        const moveBtn = document.createElement('button');
        moveBtn.type = 'button'; moveBtn.className = 'mini-btn'; moveBtn.textContent = nextLbl;
        moveBtn.onclick = async () => {
          await fetch('/universe/items', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ id: task.id, kind: 'mars_task', title: task.title, data: { ...task.data, status: nextStatus } }),
          });
          refreshMars();
        };
        const delBtn = document.createElement('button');
        delBtn.type = 'button'; delBtn.className = 'mini-btn danger'; delBtn.textContent = '×';
        delBtn.onclick = async () => {
          const ok = await confirmDialog({ title: 'Delete Task', message: `Remove task "${task.title}"?`, confirmLabel: 'Delete', danger: true });
          if (!ok) return;
          await fetch(`/universe/items/${encodeURIComponent(task.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() });
          refreshMars();
        };
        btns.append(moveBtn, delBtn);
        card.append(txt, btns);
        col.appendChild(card);
      });
      kanban.appendChild(col);
    });

    // Coding Language Quick Helpers
    const codeTools = document.createElement('div');
    codeTools.className = 'pw-quick-actions';
    [
      ['🐍 Python Help', 'Help me write clean Python code with error handling and an explanation for: '],
      ['☕ Java Help', 'Explain and show clean idiomatic Java OOP code for: '],
      ['🌐 HTML/CSS/JS', 'Help me build modular responsive HTML/CSS/JS for: '],
      ['🐞 Debug Error', 'Analyze this stack trace/bug carefully without guessing and show the fix: '],
      ['📄 Draft README', () => `Draft a crisp, accurate README section for my active project: ${projects.find((p) => p.id === activeProjectId)?.title || 'My Project'}`],
    ].forEach(([lbl, tpl]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mini-btn'; b.textContent = lbl;
      b.onclick = () => {
        const prompt = typeof tpl === 'function' ? tpl() : `${tpl}${projects.find((p) => p.id === activeProjectId)?.title || ''}`;
        chatCtrl?.sendPrompt(prompt);
      };
      codeTools.appendChild(b);
    });

    boardCard.append(pForm, pStrip, tForm, kanban, codeTools);
  }

  refreshMars();
  chatCtrl = mountPlanetChat({
    container: chatMount,
    planet,
    placeholder: 'Paste code to debug, ask Python/Java/JS questions, or break down a goal...',
  });
}
