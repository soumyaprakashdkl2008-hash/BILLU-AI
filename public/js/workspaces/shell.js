// Shared Planet Workspace Shell: header, breadcrumbs, quick planet switcher, facts toggle, and workspace mounting.
import { getPlanetById, getWorkspacePlanets } from '/config/planets.js';
import { logPlanetActivity } from './aiClient.js';

export function initWorkspaceShell({
  onReturnToSolar,
  onSwitchPlanet,
  onOpenCommandCenter,
  onMountPlanet,
} = {}) {
  const shellEl = document.getElementById('planet-workspace');
  const titleEl = document.getElementById('pw-title');
  const subtitleEl = document.getElementById('pw-subtitle');
  const breadcrumbEl = document.getElementById('pw-breadcrumb');
  const iconEl = document.getElementById('pw-icon');
  const bodyEl = document.getElementById('pw-body');
  const switcherEl = document.getElementById('pw-switcher');
  const factsBoxEl = document.getElementById('pw-facts-drawer');
  const factsToggleBtn = document.getElementById('pw-facts-btn');
  const backBtn = document.getElementById('pw-back-btn');
  const cmdBtn = document.getElementById('pw-cmd-btn');

  let activePlanet = null;
  const savedUiState = new Map();

  function saveCurrentScrollState() {
    if (!activePlanet || !bodyEl) return;
    const activeTab = bodyEl.querySelector('.pw-tab.active')?.getAttribute('data-tab') || '';
    savedUiState.set(activePlanet.id, {
      scrollTop: bodyEl.scrollTop || 0,
      activeTab,
    });
  }

  function renderSwitcher(currentId) {
    if (!switcherEl) return;
    switcherEl.innerHTML = '';
    for (const p of getWorkspacePlanets()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pw-switch-pill${p.id === currentId ? ' active' : ''}`;
      btn.style.setProperty('--pill-accent', p.accentColor);
      btn.textContent = `${p.icon} ${p.name}`;
      btn.title = `${p.name} — ${p.functionTitle}`;
      btn.setAttribute('aria-pressed', String(p.id === currentId));
      btn.onclick = () => onSwitchPlanet?.(p.id);
      switcherEl.appendChild(btn);
    }
  }

  function renderFactsDrawer(body) {
    if (!factsBoxEl) return;
    factsBoxEl.innerHTML = '';
    const stats = [
      ['Size', body.facts.size],
      ['From Sun', body.facts.sunDist],
      ['Day Length', body.facts.dayLength],
      ['Moons', body.facts.moons],
    ];
    const grid = document.createElement('div');
    grid.className = 'planet-stats';
    stats.forEach(([k, v]) => {
      const cell = document.createElement('div');
      cell.className = 'planet-stat';
      const span = document.createElement('span');
      span.textContent = k;
      const strong = document.createElement('strong');
      strong.textContent = v;
      cell.append(span, strong);
      grid.appendChild(cell);
    });
    const factP = document.createElement('p');
    factP.style.margin = '4px 0 0';
    factP.style.fontSize = '12px';
    factP.style.color = 'var(--text-muted)';
    factP.textContent = body.facts.funFact;
    factsBoxEl.append(grid, factP);
  }

  async function openWorkspace(planetId, options = {}) {
    const body = getPlanetById(planetId);
    if (!body || !body.hasWorkspace) return false;

    if (activePlanet && activePlanet.id !== body.id) {
      saveCurrentScrollState();
    }

    activePlanet = body;
    shellEl.style.setProperty('--planet-accent', body.accentColor);
    shellEl.style.setProperty('--planet-secondary', body.secondaryColor || body.accentColor);
    shellEl.setAttribute('data-planet', body.id);

    if (iconEl) iconEl.textContent = body.icon;
    if (titleEl) titleEl.textContent = body.name;
    if (subtitleEl) subtitleEl.textContent = body.functionTitle;
    if (breadcrumbEl) breadcrumbEl.textContent = `Solar System > ${body.name}: ${body.functionTitle}`;

    renderSwitcher(body.id);
    renderFactsDrawer(body);
    factsBoxEl?.classList.add('hidden');
    factsToggleBtn?.setAttribute('aria-expanded', 'false');

    shellEl.classList.remove('hidden');
    logPlanetActivity(body.id, `Visited ${body.name} (${body.functionTitle})`);

    const prevState = savedUiState.get(body.id) || {};
    bodyEl.innerHTML = `<div class="state-box">Loading ${body.name} workspace...</div>`;

    try {
      await onMountPlanet?.(body, bodyEl, { ...prevState, ...options });
      if (prevState.scrollTop) {
        requestAnimationFrame(() => {
          bodyEl.scrollTop = prevState.scrollTop;
        });
      }
    } catch (err) {
      bodyEl.innerHTML = '';
      const errBox = document.createElement('div');
      errBox.className = 'state-box err';
      errBox.textContent = `Could not load ${body.name}: ${err.message}`;
      bodyEl.appendChild(errBox);
    }
    return true;
  }

  function closeWorkspace() {
    saveCurrentScrollState();
    activePlanet = null;
    shellEl.classList.add('hidden');
  }

  factsToggleBtn?.addEventListener('click', () => {
    const open = factsBoxEl?.classList.toggle('hidden') === false;
    factsToggleBtn.setAttribute('aria-expanded', String(open));
  });

  backBtn?.addEventListener('click', () => {
    onReturnToSolar?.();
  });

  cmdBtn?.addEventListener('click', () => {
    onOpenCommandCenter?.();
  });

  return {
    openWorkspace,
    closeWorkspace,
    isOpen: () => !shellEl.classList.contains('hidden'),
    getActivePlanet: () => activePlanet,
  };
}
