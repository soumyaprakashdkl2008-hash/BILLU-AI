// Universe Overview Dashboard: total workspaces, recently visited planets, real project/study/memory stats & quick launch.
import { getPlanetById, getWorkspacePlanets } from '/config/planets.js';
import { authHeaders } from '../ui.js';

export function initUniverseOverview({ onSelectPlanet } = {}) {
  const modal = document.getElementById('overview-modal');
  const body = document.getElementById('overview-body');
  const closeBtn = document.getElementById('overview-close-btn');

  async function open() {
    modal.classList.remove('hidden');
    body.innerHTML = '<div class="state-box">Loading real Universe Overview...</div>';
    try {
      const res = await fetch('/universe/overview', { headers: authHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      body.innerHTML = '';

      // Top real metrics row
      const metrics = document.createElement('div');
      metrics.className = 'overview-metrics';
      const st = data.stats || {};
      [
        ['AI Workspaces', String(data.activeWorkspaces || 7)],
        ['Active Projects', `${st.projectsCount || 0} (${st.openTasks || 0} tasks)`],
        ['Study Progress', `${st.avgStudyProgress || 0}% (${st.flashcardsDue || 0} due)`],
        ['Memories / Notes', `${st.memoriesCount || 0} mem · ${st.notesCount || 0} notes`],
        ['Saved Ideas', `${st.ideasCount || 0} ideas`],
      ].forEach(([lbl, val]) => {
        const card = document.createElement('div');
        card.className = 'planet-stat';
        const s = document.createElement('span'); s.textContent = lbl;
        const b = document.createElement('strong'); b.textContent = val;
        card.append(s, b);
        metrics.appendChild(card);
      });
      body.appendChild(metrics);

      // Recently Visited Planets (clickable)
      if (data.recentPlanets?.length) {
        const h = document.createElement('div');
        h.className = 'pw-subhead';
        h.textContent = 'Recently Visited Planets';
        const row = document.createElement('div');
        row.className = 'pw-prompts';
        data.recentPlanets.forEach((pid) => {
          const p = getPlanetById(pid);
          if (!p) return;
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'prompt-chip';
          btn.textContent = `${p.icon} ${p.name}`;
          btn.onclick = () => { close(); onSelectPlanet?.(p.id); };
          row.appendChild(btn);
        });
        body.append(h, row);
      }

      // Quick Launch Grid for all 7 Workspaces
      const qh = document.createElement('div');
      qh.className = 'pw-subhead';
      qh.textContent = 'All 7 Intelligence Workspaces';
      const grid = document.createElement('div');
      grid.className = 'overview-planets-grid';
      getWorkspacePlanets().forEach((p) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'overview-planet-tile';
        card.style.setProperty('--tile-accent', p.accentColor);
        const top = document.createElement('strong');
        top.textContent = `${p.icon} ${p.name}`;
        const fn = document.createElement('span');
        fn.textContent = p.functionTitle;
        const desc = document.createElement('small');
        desc.textContent = p.functionDescription;
        card.append(top, fn, desc);
        card.onclick = () => { close(); onSelectPlanet?.(p.id); };
        grid.appendChild(card);
      });
      body.append(qh, grid);

      // Recent Activities
      const ah = document.createElement('div');
      ah.className = 'pw-subhead';
      ah.textContent = 'Recent Universe Activity';
      const actList = document.createElement('div');
      actList.className = 'pw-list-scroll';
      if (!data.recentActivities?.length) {
        const emp = document.createElement('small');
        emp.className = 'pw-muted';
        emp.textContent = 'Visit any planet or ask a question to see your real activity timeline.';
        actList.appendChild(emp);
      } else {
        data.recentActivities.forEach((act) => {
          const item = document.createElement('div');
          item.className = 'mem-item';
          const ts = act.data?.ts ? new Date(act.data.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
          item.textContent = `${ts ? `[${ts}] ` : ''}${act.title}`;
          actList.appendChild(item);
        });
      }
      body.append(ah, actList);
    } catch (err) {
      body.innerHTML = '';
      const eBox = document.createElement('div');
      eBox.className = 'state-box err';
      eBox.textContent = `Could not load Universe Overview: ${err.message}`;
      body.appendChild(eBox);
    }
  }

  function close() {
    modal.classList.add('hidden');
  }

  closeBtn?.addEventListener('click', close);
  return { open, close, isOpen: () => !modal.classList.contains('hidden') };
}
