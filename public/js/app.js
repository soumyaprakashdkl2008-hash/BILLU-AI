// Main application entry point wiring solar, settings, voice, memory, notes, chat, auth, status pill, profile menu & shortcuts.
import { getPlanetById, getSelectableBodies, VALID_PLANET_IDS } from '/config/planets.js';
import { initChat } from './chat.js';
import { initAdminLogs } from './logs.js';
import { initMemoryPanel } from './memory.js';
import { initNotesPanel } from './notes.js';
import { createViewRouter } from './router.js';
import { initWorkspaceShell } from './workspaces/shell.js';
import { initCommandCenter } from './workspaces/commandCenter.js';
import { initUniverseOverview } from './workspaces/overview.js';
import { mountMercuryWorkspace } from './workspaces/mercury.js';
import { mountVenusWorkspace } from './workspaces/venus.js';
import { mountEarthWorkspace } from './workspaces/earth.js';
import { mountMarsWorkspace } from './workspaces/mars.js';
import { mountJupiterWorkspace } from './workspaces/jupiter.js';
import { mountSaturnWorkspace } from './workspaces/saturn.js';
import { mountNeptuneWorkspace } from './workspaces/neptune.js';
import {
  applyVisualSettings,
  closeSettingsModal,
  getSettings,
  loadFeatureFlagsClient,
  loadModelCatalog,
  openSettingsModal,
  setServerHealthSnapshot,
  subscribeFeatureFlags,
  subscribeSettings,
  updateSettings,
} from './settings.js';
import { initSolarSystem } from './solar.js';
import {
  cycleThemeChoice,
  setNightOptions,
  setThemeChoice,
  subscribeTheme,
  toggleNightMode,
} from './theme.js';
import { authHeaders, showToast } from './ui.js';
import { initVoice } from './voice.js';

applyVisualSettings();

let currentUser = { userId: 'user1', provider: 'guest', role: 'guest', name: getSettings().displayName || 'Soumya', email: '' };
let currentMode = 'chat';
let lastHealth = { ok: false, model: '', knowledgeFiles: 0, apiKeyConfigured: false };
let selectedProvider = 'email';
let authMode = 'login';
let providerMap = {};

// Core UI elements
const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const oauthNote = document.getElementById('oauth-note');
const passwordWrap = document.getElementById('password-wrap');
const authModeToggle = document.getElementById('auth-mode-toggle');
const loginErr = document.getElementById('login-error');
const guestBtn = document.getElementById('guest-login-btn');

const navLinks = document.getElementById('nav-links');
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const healthPill = document.getElementById('health-pill');
const accountPill = document.getElementById('account-pill');
const profileMenu = document.getElementById('profile-menu');
const exploreToolbar = document.getElementById('explore-toolbar');

let chatApi = null;

// Initialize Solar, Voice, Memory, Notes, and Chat modules cleanly
let planetRouter = null;
const viewAnnouncer = document.getElementById('view-announcer');
const planetPickerBtn = document.getElementById('planet-picker-btn');
const planetListMenu = document.getElementById('planet-list-menu');

function announceView(text) {
  if (viewAnnouncer) viewAnnouncer.textContent = text;
}

let pendingWorkspaceOptions = {};
let commandCenterApi = null;
let overviewApi = null;

const WORKSPACE_MOUNT_MAP = {
  mercury: mountMercuryWorkspace,
  venus: mountVenusWorkspace,
  earth: mountEarthWorkspace,
  mars: mountMarsWorkspace,
  jupiter: mountJupiterWorkspace,
  saturn: mountSaturnWorkspace,
  neptune: mountNeptuneWorkspace,
};

const workspaceShell = initWorkspaceShell({
  onReturnToSolar: () => planetRouter?.navigateToSolar(),
  onSwitchPlanet: (id) => planetRouter?.navigateToPlanet(id),
  onOpenCommandCenter: () => commandCenterApi?.open(),
  onMountPlanet: async (body, mountEl, prevOpts) => {
    const fn = WORKSPACE_MOUNT_MAP[body.id];
    if (!fn) throw new Error(`Workspace "${body.id}" is not available yet.`);
    await fn(body, mountEl, {
      ...prevOpts,
      onProfileSync: () => memoryApi.fetchProfile(),
      onNavigatePlanet: (targetId, nextOpts = {}) => {
        pendingWorkspaceOptions = nextOpts;
        planetRouter?.navigateToPlanet(targetId);
      },
    });
  },
});

const solar = initSolarSystem({
  onAskAboutPlanet: (question) => {
    setMode('chat');
    chatApi?.sendMessage(question);
  },
  onPlanetSelect: (body) => {
    planetRouter?.navigateToPlanet(body.id);
  },
  onPlanetClear: () => {
    planetRouter?.navigateToSolar();
  },
  onTransitionDone: async (body) => {
    if (!body?.hasWorkspace) return;
    document.body.classList.add('in-planet-workspace');
    document.getElementById('composer-dock')?.classList.add('hidden');
    document.getElementById('chat-shell')?.classList.add('explore-hidden');
    memoryApi.panel.classList.add('hidden');
    notesApi.panel.classList.add('hidden');
    await workspaceShell.openWorkspace(body.id, pendingWorkspaceOptions);
    pendingWorkspaceOptions = {};
    if (window.innerWidth <= 768) solar.setSceneSuspended(true);
  },
});

function renderPlanetPickerMenu(activePlanetId = null) {
  if (!planetListMenu) return;
  planetListMenu.innerHTML = '';
  for (const body of getSelectableBodies()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `dropdown-item planet-menu-item${activePlanetId === body.id ? ' active' : ''}`;
    btn.setAttribute('role', 'menuitem');
    btn.setAttribute('data-planet-id', body.id);
    if (activePlanetId === body.id) btn.setAttribute('aria-current', 'true');

    const dot = document.createElement('span');
    dot.className = 'planet-dot';
    dot.style.backgroundColor = body.accentColor;

    const icon = document.createElement('span');
    icon.textContent = body.icon;
    icon.setAttribute('aria-hidden', 'true');

    const meta = document.createElement('div');
    meta.className = 'planet-menu-meta';
    const title = document.createElement('strong');
    title.textContent = body.name;
    const sub = document.createElement('small');
    sub.textContent = body.functionTitle;
    meta.append(title, sub);

    btn.append(dot, icon, meta);
    btn.onclick = () => {
      planetListMenu.classList.add('hidden');
      planetPickerBtn?.setAttribute('aria-expanded', 'false');
      planetRouter?.navigateToPlanet(body.id);
    };
    planetListMenu.appendChild(btn);
  }
}

planetRouter = createViewRouter({
  validIds: VALID_PLANET_IDS,
  onRouteChange: (route, { source } = {}) => {
    renderPlanetPickerMenu(route.planetId);
    if (route.view === 'planet' && route.planetId) {
      const body = getPlanetById(route.planetId);
      if (body) {
        if (planetPickerBtn) planetPickerBtn.textContent = `${body.icon} ${body.name} ▾`;
        if (!body.hasWorkspace) {
          workspaceShell.closeWorkspace();
          document.body.classList.remove('in-planet-workspace');
          document.getElementById('composer-dock')?.classList.remove('hidden');
        } else {
          document.getElementById('chat-shell')?.classList.add('explore-hidden');
        }
        solar.setSceneSuspended(false);
        solar.selectPlanetById(body.id, { fromRoute: true });
        announceView(`Focused on ${body.name}: ${body.functionTitle}`);
        return;
      }
    }
    workspaceShell.closeWorkspace();
    document.body.classList.remove('in-planet-workspace');
    document.getElementById('composer-dock')?.classList.remove('hidden');
    solar.setSceneSuspended(false);
    document.getElementById('chat-shell')?.classList.toggle('explore-hidden', currentMode === 'explore');
    if (planetPickerBtn) planetPickerBtn.textContent = '🪐 Planets ▾';
    if (source !== 'init') solar.closePlanetCard({ fromRoute: true });
    announceView('Showing full Solar System view');
  },
});

function closeAllDropdowns(except = '') {
  if (except !== 'planet') {
    planetListMenu?.classList.add('hidden');
    planetPickerBtn?.setAttribute('aria-expanded', 'false');
  }
  if (except !== 'theme') {
    document.getElementById('theme-dropdown')?.classList.add('hidden');
    document.getElementById('theme-menu-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (except !== 'night') {
    document.getElementById('night-popover')?.classList.add('hidden');
    document.getElementById('night-popover-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (except !== 'profile') {
    profileMenu?.classList.add('hidden');
    accountPill?.setAttribute('aria-expanded', 'false');
  }
}

function closeMobileNav() {
  navLinks?.classList.remove('mobile-open');
  mobileMenuBtn?.setAttribute('aria-expanded', 'false');
}

planetPickerBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllDropdowns('planet');
  const open = planetListMenu?.classList.toggle('hidden') === false;
  planetPickerBtn.setAttribute('aria-expanded', String(open));
  if (open) planetListMenu?.querySelector('button')?.focus();
});

planetListMenu?.addEventListener('keydown', (e) => {
  const items = Array.from(planetListMenu.querySelectorAll('button'));
  const idx = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' && items.length) {
    e.preventDefault();
    items[(idx + 1) % items.length].focus();
  } else if (e.key === 'ArrowUp' && items.length) {
    e.preventDefault();
    items[(idx - 1 + items.length) % items.length].focus();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    planetListMenu.classList.add('hidden');
    planetPickerBtn?.setAttribute('aria-expanded', 'false');
    planetPickerBtn?.focus();
  }
});

renderPlanetPickerMenu();
planetRouter.start();

const voice = initVoice({
  msgInput: document.getElementById('msg'),
  onInputChange: () => chatApi?.autoResize(),
  onMicEnergy: (lvl) => solar.setMicEnergy(lvl),
});

const memoryApi = initMemoryPanel({
  onProfileUpdated: (prof) => {
    if (prof?.name && currentUser.provider === 'guest') {
      currentUser.name = prof.name;
      updateAccountBadge();
    }
  },
});

const notesApi = initNotesPanel({
  onCountChange: (cnt) => {
    lastHealth.knowledgeFiles = cnt;
    renderHealthPill();
  },
});

const logsApi = initAdminLogs();

function applyFeatureFlagsToUi(flags = {}) {
  const memOn = flags.memory !== false;
  const notesOn = flags.knowledgeNotes !== false;
  const solarOn = flags.solar3d !== false;
  const voiceOn = flags.voice !== false;
  const attachOn = flags.attachments !== false;
  const multiOn = flags.multiChat !== false;

  document.getElementById('nav-memory')?.classList.toggle('hidden', !memOn);
  if (!memOn) memoryApi.panel.classList.add('hidden');
  document.getElementById('nav-notes')?.classList.toggle('hidden', !notesOn);
  if (!notesOn) notesApi.panel.classList.add('hidden');
  document.getElementById('nav-explore')?.classList.toggle('hidden', !solarOn);
  document.getElementById('reset-orbit-btn')?.classList.toggle('hidden', !solarOn);
  document.getElementById('solar-canvas')?.classList.toggle('hidden', !solarOn);
  if (!solarOn && currentMode === 'explore') setMode('chat');

  document.getElementById('mic-btn')?.classList.toggle('hidden', !voiceOn);
  document.getElementById('tts-btn')?.classList.toggle('hidden', !voiceOn);
  document.getElementById('attach-btn')?.classList.toggle('hidden', !attachOn);
  document.getElementById('saved-chats-btn')?.classList.toggle('hidden', !multiOn);
  document.getElementById('new-chat-btn')?.classList.toggle('hidden', !multiOn);
}
subscribeFeatureFlags(applyFeatureFlagsToUi);

chatApi = initChat({
  voice,
  onAfterReply: () => memoryApi.fetchProfile(),
  onAgentPulse: (v) => solar.setAgentPulse(v),
  onOpenChatMode: () => setMode('chat'),
});

commandCenterApi = initCommandCenter({
  getActivePlanet: () => workspaceShell.getActivePlanet(),
  getVoiceApi: () => voice,
  onNavigatePlanet: (id, nextOpts = {}) => {
    pendingWorkspaceOptions = nextOpts;
    planetRouter?.navigateToPlanet(id);
  },
  onReturnSolar: ({ openChatMode } = {}) => {
    planetRouter?.navigateToSolar();
    if (openChatMode) setMode('chat');
  },
  onUploadNoteDone: () => notesApi.fetchNotes(),
});

overviewApi = initUniverseOverview({
  onSelectPlanet: (id) => planetRouter?.navigateToPlanet(id),
});

document.getElementById('command-center-btn')?.addEventListener('click', () => commandCenterApi.open());
document.getElementById('overview-btn')?.addEventListener('click', () => overviewApi.open());

const shareModal = document.getElementById('share-modal');
const shareModalBody = document.getElementById('share-modal-body');

async function openShareModal() {
  if (!shareModal || !shareModalBody) return;
  shareModal.classList.remove('hidden');
  shareModalBody.innerHTML = '<div class="state-box">Loading local &amp; Wi-Fi share links...</div>';
  const currentHash = window.location.hash || '#/solar';
  try {
    const res = await fetch('/share/info', { credentials: 'same-origin' });
    const data = res.ok ? await res.json() : { localUrl: window.location.origin, lanUrls: [] };
    shareModalBody.innerHTML = '';

    const addCopyCard = (label, hint, urlText) => {
      const card = document.createElement('div');
      card.className = 'mem-item';
      const head = document.createElement('div');
      head.className = 'mem-item-head';
      const strong = document.createElement('strong');
      strong.textContent = label;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'mini-btn';
      copyBtn.textContent = 'Copy Link';
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(urlText);
        showToast(`Copied: ${urlText}`, 'success', 2200);
      };
      head.append(strong, copyBtn);

      const urlBox = document.createElement('input');
      urlBox.className = 'form-input';
      urlBox.readOnly = true;
      urlBox.value = urlText;
      urlBox.style.marginTop = '6px';
      urlBox.onclick = () => urlBox.select();

      const small = document.createElement('small');
      small.className = 'pw-muted';
      small.style.display = 'block';
      small.style.marginTop = '4px';
      small.textContent = hint;

      card.append(head, urlBox, small);
      shareModalBody.appendChild(card);
    };

    addCopyCard(
      '💻 This Computer (Localhost)',
      'Works on this Windows PC with full voice microphone support.',
      `${data.localUrl}${currentHash}`
    );

    const lanList = (data.lanUrls || []).filter((l) => !l.isVirtual);
    if (lanList.length) {
      lanList.forEach((l) => {
        addCopyCard(
          `📶 Same Wi-Fi / LAN (${l.label})`,
          'Anyone on the same Wi-Fi or mobile hotspot can open this URL directly.',
          `${l.url}${currentHash}`
        );
      });
    } else if (data.primaryLanUrl) {
      addCopyCard(
        '📶 Local Network Link',
        'Share with devices on the same network.',
        `${data.primaryLanUrl}${currentHash}`
      );
    }

    const note = document.createElement('small');
    note.className = 'pw-muted';
    note.style.display = 'block';
    note.style.marginTop = '6px';
    note.textContent =
      'Tip: If another device on your Wi-Fi cannot connect, allow Node.js on TCP port 3000 in Windows Defender Firewall. To share over the public internet outside Wi-Fi, forward port 3000 cleanly (for example via VS Code Ports or cloudflared).';
    shareModalBody.appendChild(note);
  } catch (err) {
    shareModalBody.innerHTML = '';
    const eBox = document.createElement('div');
    eBox.className = 'state-box err';
    eBox.textContent = `Could not inspect share links: ${err.message}`;
    shareModalBody.appendChild(eBox);
  }
}

document.getElementById('share-btn')?.addEventListener('click', openShareModal);
document.getElementById('share-close-btn')?.addEventListener('click', () => shareModal?.classList.add('hidden'));

// ================= STATUS PILL & ACCOUNT BADGE =================
function renderHealthPill() {
  const s = getSettings();
  const activeModel = s.model || lastHealth.model || 'gemini';
  const notesCount = lastHealth.knowledgeFiles ?? 0;

  healthPill.innerHTML = '';
  const dot = document.createElement('span');
  dot.className = `dot ${lastHealth.ok ? '' : 'offline'}`;
  const label = document.createElement('span');
  label.textContent = lastHealth.ok
    ? `${activeModel} · ${notesCount} note(s)`
    : `Offline · ${notesCount} note(s)`;

  healthPill.append(dot, label);
  healthPill.title = lastHealth.ok
    ? `Connected to BILLU AI (${activeModel}) · ${notesCount} knowledge note(s) · API key ${lastHealth.apiKeyConfigured ? 'OK' : 'missing'}. Click to open Settings.`
    : 'Server offline or unreachable. Click to open Settings.';
}

async function refreshHealthAndCatalog() {
  await loadModelCatalog();
  const flags = await loadFeatureFlagsClient();
  applyFeatureFlagsToUi(flags);
  try {
    const res = await fetch('/health', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('bad status');
    const data = await res.json();
    lastHealth = data;
    setServerHealthSnapshot(data);
    renderHealthPill();
  } catch {
    lastHealth = { ok: false, model: getSettings().model || 'offline', knowledgeFiles: lastHealth.knowledgeFiles || 0 };
    renderHealthPill();
  }
  notesApi.fetchNotes();
}

subscribeSettings(() => {
  renderHealthPill();
  updateGuestButtonLabel();
});

function updateAccountBadge() {
  const display = currentUser.name || getSettings().displayName || currentUser.email || 'Friend';
  const prov = (currentUser.provider || 'guest').toUpperCase();
  const roleTag = currentUser.role === 'admin' ? 'ADMIN' : prov;
  accountPill.textContent = `${roleTag} · ${display} ▾`;
  document.getElementById('profile-menu-name').textContent = display;
  document.getElementById('profile-menu-sub').textContent =
    `${prov} (${currentUser.role || 'guest'})${currentUser.email ? ` · ${currentUser.email}` : ''}`;
  const isAdmin = currentUser.role === 'admin';
  document.getElementById('logs-btn')?.classList.toggle('hidden', !isAdmin);
  document.getElementById('menu-logs-btn')?.classList.toggle('hidden', !isAdmin);
}

function updateGuestButtonLabel() {
  if (guestBtn) {
    const name = getSettings().displayName || 'Soumya';
    guestBtn.textContent = `Continue as ${name} (Local)`;
  }
}

// ================= NAVIGATION & MODES =================
let savedPanelState = { memoryOpen: true, notesOpen: false };

function setMode(mode) {
  if (planetRouter?.getRoute().view === 'planet') {
    planetRouter.navigateToSolar();
  }
  currentMode = mode;
  const chatShell = document.getElementById('chat-shell');
  const navChat = document.getElementById('nav-chat');
  const navExplore = document.getElementById('nav-explore');
  const memBtn = document.getElementById('nav-memory');
  const notesBtn = document.getElementById('nav-notes');

  const isExplore = mode === 'explore';
  chatShell.classList.toggle('explore-hidden', isExplore);
  exploreToolbar.classList.toggle('hidden', !isExplore);
  navChat.classList.toggle('active', !isExplore);
  navExplore.classList.toggle('active', isExplore);
  navChat.setAttribute('aria-selected', String(!isExplore));
  navExplore.setAttribute('aria-selected', String(isExplore));
  navLinks.classList.remove('mobile-open');

  if (isExplore) {
    savedPanelState = {
      memoryOpen: !memoryApi.panel.classList.contains('hidden') || memoryApi.panel.classList.contains('mobile-open'),
      notesOpen: !notesApi.panel.classList.contains('hidden') || notesApi.panel.classList.contains('mobile-open'),
    };
    memoryApi.panel.classList.add('hidden');
    memoryApi.panel.classList.remove('mobile-open');
    notesApi.panel.classList.add('hidden');
    notesApi.panel.classList.remove('mobile-open');
    memBtn?.classList.remove('active');
    notesBtn?.classList.remove('active');
  } else {
    if (window.innerWidth > 768) {
      memoryApi.panel.classList.toggle('hidden', !savedPanelState.memoryOpen);
      notesApi.panel.classList.toggle('hidden', !savedPanelState.notesOpen);
      memBtn?.classList.toggle('active', savedPanelState.memoryOpen);
      notesBtn?.classList.toggle('active', savedPanelState.notesOpen);
    }
  }
  solar.setExploreActive(isExplore);
}

function toggleSidePanel(which) {
  if (currentMode === 'explore') {
    setMode('chat');
  }
  const memPanel = memoryApi.panel;
  const notesPanel = notesApi.panel;
  const memBtn = document.getElementById('nav-memory');
  const notesBtn = document.getElementById('nav-notes');
  const target = which === 'memory' ? memPanel : notesPanel;
  const other = which === 'memory' ? notesPanel : memPanel;
  const btn = which === 'memory' ? memBtn : notesBtn;
  const otherBtn = which === 'memory' ? notesBtn : memBtn;

  if (window.innerWidth <= 768) {
    other.classList.remove('mobile-open');
    const openNow = target.classList.toggle('mobile-open');
    btn.classList.toggle('active', openNow);
    otherBtn.classList.remove('active');
  } else {
    const isHidden = target.classList.toggle('hidden');
    btn.classList.toggle('active', !isHidden);
  }

  navLinks.classList.remove('mobile-open');
  if (which === 'notes') notesApi.fetchNotes();
  else memoryApi.fetchProfile();
}

// ================= DISPLAY NAME / PROFILE MENU / SIGN OUT =================
async function changeDisplayName(newName) {
  const clean = String(newName || '').trim().slice(0, 60);
  if (!clean) return;
  updateSettings({ displayName: clean });
  currentUser.name = clean;
  updateAccountBadge();
  try {
    const res = await fetch('/auth/display-name', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: clean }),
    });
    const data = await res.json();
    if (res.ok && data.profile) {
      memoryApi.renderProfile(data.profile);
    }
  } catch {}
}

async function signOut() {
  voice.stopMic();
  voice.cancelSpeech();
  try {
    await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {}
  localStorage.removeItem('billu_auth_token');
  profileMenu.classList.add('hidden');
  appView.classList.add('hidden');
  loginView.classList.remove('hidden');
  showToast('Signed out cleanly.', 'info', 2200);
}

// ================= SETTINGS & MODALS =================
function triggerOpenSettings() {
  profileMenu.classList.add('hidden');
  navLinks.classList.remove('mobile-open');
  openSettingsModal({
    onDisplayNameChange: changeDisplayName,
    getVoices: voice.getVoices,
    onTestVoice: voice.testVoice,
    onBackupRestored: async () => {
      await refreshHealthAndCatalog();
      await memoryApi.fetchProfile();
      await chatApi.syncFromServer(currentUser.name);
    },
    onExportAllData: () => {
      const bundle = {
        exportedAt: new Date().toISOString(),
        settings: getSettings(),
        profile: memoryApi.getProfile(),
        chats: chatApi.getChatsData(),
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'billu-ai-all-data.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported all BILLU AI data.', 'success');
    },
    onClearAllData: async () => {
      await memoryApi.clearAllMemory(true);
      await chatApi.clearCurrentChat(true);
      chatApi.wipeAllLocalChats();
      showToast('All remembered profile memory and local chats deleted.', 'success');
    },
  });
}

// ================= LOGIN / SESSION RESTORE =================
async function loadProviders() {
  try {
    providerMap = await (await fetch('/auth/providers')).json();
  } catch {
    providerMap = {};
  }
}

function openProviderLogin(provider) {
  loginErr.classList.add('hidden');
  const info = providerMap[provider];
  const label = info?.label || provider;
  if (info?.configured) {
    window.location.href = `/auth/oauth/${provider}`;
    return;
  }
  selectedProvider = provider;
  passwordWrap.classList.add('hidden');
  oauthNote.classList.remove('hidden');
  oauthNote.textContent = `✓ ${label} Quick Sign-In ready — confirm your name & email below to open your private ${label} profile (live cloud OAuth redirect is optional in Supabase).`;
  document.getElementById('login-submit-btn').textContent = `Launch with ${label} 🐱`;
  document.getElementById('login-email').focus();
}

function enterWorkspace(user, profile) {
  currentUser = {
    userId: user.userId || 'user1',
    provider: user.provider || 'guest',
    role: user.role || 'guest',
    name: user.name || profile?.name || getSettings().displayName || 'Friend',
    email: user.email || '',
  };
  updateAccountBadge();
  memoryApi.renderProfile(profile);
  loginView.classList.add('hidden');
  appView.classList.remove('hidden');
  refreshHealthAndCatalog();
  chatApi.syncFromServer(currentUser.name);
  chatApi.focusInput();
}

async function tryRestoreSession() {
  if (window.location.hash && window.location.hash.includes('access_token=')) {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = params.get('access_token');
    history.replaceState(null, '', window.location.pathname + window.location.search);
    if (accessToken) {
      try {
        const res = await fetch('/auth/session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken }),
        });
        if (res.ok) {
          const data = await res.json();
          enterWorkspace(data.user, data.profile);
          return;
        }
      } catch {}
    }
  }

  try {
    const res = await fetch('/auth/me', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json();
    enterWorkspace(data.user, data.profile);
  } catch {}
}

// ================= BIND EVENTS =================
document.querySelectorAll('[data-oauth]').forEach((btn) => {
  btn.addEventListener('click', () => openProviderLogin(btn.dataset.oauth));
});

authModeToggle?.addEventListener('click', () => {
  selectedProvider = 'email';
  authMode = authMode === 'login' ? 'signup' : 'login';
  passwordWrap.classList.remove('hidden');
  oauthNote.classList.add('hidden');
  loginErr.classList.add('hidden');
  authModeToggle.textContent = authMode === 'login' ? 'New user? Create account' : 'Already have an account? Sign in';
  document.getElementById('login-submit-btn').textContent =
    authMode === 'login' ? 'Launch BILLU AI 🐱' : 'Create Account 🐱';
});

document.getElementById('login-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginErr.classList.add('hidden');
  const name = document.getElementById('login-name').value.trim();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  try {
    const res = await fetch('/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: authMode,
        provider: selectedProvider,
        name,
        email,
        password: selectedProvider === 'email' ? password : '',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sign-in failed');
    if (data.needsConfirmation) {
      oauthNote.classList.remove('hidden');
      oauthNote.textContent = data.message;
      return;
    }
    enterWorkspace(data.user, data.profile);
  } catch (err) {
    loginErr.textContent = err.message;
    loginErr.classList.remove('hidden');
  }
});

guestBtn?.addEventListener('click', async () => {
  loginErr.classList.add('hidden');
  try {
    const res = await fetch('/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'guest', name: getSettings().displayName || 'Soumya', email: '' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Guest login failed');
    enterWorkspace(data.user, data.profile);
  } catch (err) {
    loginErr.textContent = err.message;
    loginErr.classList.remove('hidden');
  }
});

// Navbar bindings
document.getElementById('nav-chat')?.addEventListener('click', () => { closeMobileNav(); setMode('chat'); });
document.getElementById('nav-explore')?.addEventListener('click', () => { closeMobileNav(); setMode('explore'); });
document.getElementById('nav-memory')?.addEventListener('click', () => { closeMobileNav(); toggleSidePanel('memory'); });
document.getElementById('nav-notes')?.addEventListener('click', () => { closeMobileNav(); toggleSidePanel('notes'); });
document.getElementById('close-memory-btn')?.addEventListener('click', () => toggleSidePanel('memory'));
document.getElementById('close-notes-btn')?.addEventListener('click', () => toggleSidePanel('notes'));

mobileMenuBtn?.addEventListener('click', () => {
  const open = navLinks.classList.toggle('mobile-open');
  mobileMenuBtn.setAttribute('aria-expanded', String(open));
});

healthPill?.addEventListener('click', triggerOpenSettings);
document.getElementById('settings-btn')?.addEventListener('click', triggerOpenSettings);
document.getElementById('settings-close-btn')?.addEventListener('click', closeSettingsModal);
document.getElementById('settings-done-btn')?.addEventListener('click', closeSettingsModal);

document.getElementById('reset-orbit-btn')?.addEventListener('click', () => {
  solar.resetOrbit();
  showToast('Orbit view and speed reset.', 'info', 1800);
});
document.getElementById('clear-chat-btn')?.addEventListener('click', () => chatApi.clearCurrentChat(false));
document.getElementById('signout-btn')?.addEventListener('click', signOut);

// Profile menu bindings
accountPill?.addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllDropdowns('profile');
  const hidden = profileMenu.classList.toggle('hidden');
  accountPill.setAttribute('aria-expanded', String(!hidden));
});

document.getElementById('menu-rename-btn')?.addEventListener('click', () => {
  profileMenu.classList.add('hidden');
  const next = window.prompt('Enter your display name:', currentUser.name || getSettings().displayName || 'Soumya');
  if (next && next.trim()) {
    changeDisplayName(next.trim());
    showToast(`Display name changed to ${next.trim()}.`, 'success');
  }
});

document.getElementById('menu-session-btn')?.addEventListener('click', () => {
  profileMenu.classList.add('hidden');
  showToast(
    `Session: ${currentUser.provider.toUpperCase()} · ID: ${currentUser.userId} · Model: ${getSettings().model || lastHealth.model}`,
    'info',
    4200
  );
});

document.getElementById('menu-settings-btn')?.addEventListener('click', triggerOpenSettings);
document.getElementById('logs-btn')?.addEventListener('click', () => logsApi.open());
document.getElementById('menu-logs-btn')?.addEventListener('click', () => {
  profileMenu.classList.add('hidden');
  logsApi.open();
});
document.getElementById('menu-signout-btn')?.addEventListener('click', signOut);

// Close modals cleanly
document.getElementById('preview-close-btn')?.addEventListener('click', () => {
  document.getElementById('preview-modal').classList.add('hidden');
});
document.getElementById('chats-close-btn')?.addEventListener('click', () => {
  document.getElementById('chats-modal').classList.add('hidden');
});
document.getElementById('shortcuts-close-btn')?.addEventListener('click', () => {
  document.getElementById('shortcuts-modal').classList.add('hidden');
});
document.getElementById('shortcuts-btn')?.addEventListener('click', () => {
  document.getElementById('shortcuts-modal').classList.remove('hidden');
});

// Close dropdowns on outside click
document.addEventListener('click', (e) => {
  if (!e.target.closest('#planet-picker-wrap')) {
    planetListMenu?.classList.add('hidden');
    planetPickerBtn?.setAttribute('aria-expanded', 'false');
  }
  if (!e.target.closest('.user-menu-wrap')) {
    profileMenu?.classList.add('hidden');
    accountPill?.setAttribute('aria-expanded', 'false');
  }
  if (!e.target.closest('#theme-wrap')) {
    document.getElementById('theme-dropdown')?.classList.add('hidden');
    document.getElementById('theme-menu-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (!e.target.closest('#night-wrap')) {
    document.getElementById('night-popover')?.classList.add('hidden');
    document.getElementById('night-popover-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (!e.target.closest('.navbar') && navLinks.classList.contains('mobile-open')) {
    navLinks.classList.remove('mobile-open');
    mobileMenuBtn?.setAttribute('aria-expanded', 'false');
  }
});

// Theme & Night Mode top-bar controls + keyboard sync
const themeBtn = document.getElementById('theme-btn');
const themeMenuBtn = document.getElementById('theme-menu-btn');
const themeDropdown = document.getElementById('theme-dropdown');
const nightBtn = document.getElementById('night-btn');
const nightPopoverBtn = document.getElementById('night-popover-btn');
const nightPopover = document.getElementById('night-popover');
const nightToggleChk = document.getElementById('night-toggle-chk');
const nightIntensitySel = document.getElementById('night-intensity-select');
const nightScheduleChk = document.getElementById('night-schedule-chk');
const nightStartInp = document.getElementById('night-start-time');
const nightEndInp = document.getElementById('night-end-time');
const nightStatusNote = document.getElementById('night-status-note');

function toastThemeChange(state) {
  if (state.prefs.theme === 'system') {
    showToast(`System theme (${state.dataTheme} mode)`, 'info', 2000);
  } else if (state.prefs.theme === 'light') {
    showToast('Light mode on', 'info', 2000);
  } else {
    showToast('Dark mode on', 'info', 2000);
  }
}

function handleCycleTheme() {
  const state = cycleThemeChoice();
  updateSettings({ theme: state.prefs.theme });
  toastThemeChange(state);
}

function handleToggleNight() {
  const state = toggleNightMode();
  showToast(state.nightActive ? `Night mode: ${state.dataNight}` : 'Night mode off', 'info', 2000);
}

subscribeTheme((state) => {
  const iconMap = { light: '☀️', dark: '🌙', system: '🖥️' };
  const labelMap = { light: 'Light', dark: 'Dark', system: `System (${state.dataTheme})` };
  if (themeBtn) {
    themeBtn.textContent = iconMap[state.prefs.theme] || '🌙';
    themeBtn.title = `Theme: ${labelMap[state.prefs.theme]} · Click to cycle (Ctrl+Shift+L)`;
    themeBtn.setAttribute('aria-label', `Current theme ${labelMap[state.prefs.theme]}. Click to cycle Light, Dark, System.`);
  }
  themeDropdown?.querySelectorAll('[data-theme-pick]').forEach((item) => {
    const val = item.getAttribute('data-theme-pick');
    item.classList.toggle('active', val === state.prefs.theme);
    item.setAttribute('aria-checked', String(val === state.prefs.theme));
  });
  if (nightBtn) {
    nightBtn.setAttribute('aria-pressed', String(state.nightActive));
    nightBtn.classList.toggle('active', state.nightActive);
    nightBtn.textContent = state.nightActive ? '🌇' : '🌘';
    nightBtn.title = state.nightActive
      ? `Night Mode: ${state.dataNight} (Click to turn off · Ctrl+Shift+N)`
      : 'Night Mode: Off (Click to turn on · Ctrl+Shift+N)';
  }
  if (nightToggleChk) nightToggleChk.checked = state.nightActive;
  if (nightIntensitySel) nightIntensitySel.value = state.prefs.nightIntensity || 'medium';
  if (nightScheduleChk) nightScheduleChk.checked = Boolean(state.prefs.scheduleEnabled);
  if (nightStartInp && nightStartInp.value !== state.prefs.scheduleStart) nightStartInp.value = state.prefs.scheduleStart;
  if (nightEndInp && nightEndInp.value !== state.prefs.scheduleEnd) nightEndInp.value = state.prefs.scheduleEnd;
  if (nightStatusNote) {
    nightStatusNote.textContent = state.prefs.scheduleEnabled
      ? `Auto schedule: ${state.prefs.scheduleStart} – ${state.prefs.scheduleEnd}${state.prefs.manualOverride?.active ? ' (manual override active)' : ''}`
      : 'Reduce blue light & soften contrast over Light or Dark.';
  }
});

themeBtn?.addEventListener('click', handleCycleTheme);
themeMenuBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllDropdowns('theme');
  const open = themeDropdown?.classList.toggle('hidden') === false;
  themeMenuBtn.setAttribute('aria-expanded', String(open));
});

themeDropdown?.querySelectorAll('[data-theme-pick]').forEach((item) => {
  item.addEventListener('click', () => {
    const val = item.getAttribute('data-theme-pick');
    const st = setThemeChoice(val);
    updateSettings({ theme: val });
    themeDropdown.classList.add('hidden');
    themeMenuBtn?.setAttribute('aria-expanded', 'false');
    toastThemeChange(st);
  });
});

nightBtn?.addEventListener('click', handleToggleNight);
nightPopoverBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllDropdowns('night');
  const open = nightPopover?.classList.toggle('hidden') === false;
  nightPopoverBtn.setAttribute('aria-expanded', String(open));
});

nightToggleChk?.addEventListener('change', () => {
  const st = toggleNightMode();
  showToast(st.nightActive ? `Night mode: ${st.dataNight}` : 'Night mode off', 'info', 2000);
});

nightIntensitySel?.addEventListener('change', () => {
  const st = setNightOptions({ nightIntensity: nightIntensitySel.value });
  showToast(
    st.nightActive ? `Night mode: ${st.dataNight}` : `Night intensity set to ${st.prefs.nightIntensity} (Night off)`,
    'info',
    2000
  );
});

nightScheduleChk?.addEventListener('change', () => {
  const on = nightScheduleChk.checked;
  const st = setNightOptions({ scheduleEnabled: on });
  showToast(on ? `Night schedule active (${st.prefs.scheduleStart} – ${st.prefs.scheduleEnd})` : 'Night schedule off', 'info', 2200);
});

[nightStartInp, nightEndInp].forEach((inp) => {
  inp?.addEventListener('change', () => {
    setNightOptions({
      scheduleStart: nightStartInp?.value || '22:00',
      scheduleEnd: nightEndInp?.value || '06:00',
    });
    showToast('Night schedule hours updated.', 'info', 1800);
  });
});

// Global Keyboard Shortcuts: Ctrl+K (Command Center), 1-7 (Planets), ? or Ctrl+/, Ctrl+Shift+L, Ctrl+Shift+N, Esc
const NUMBER_PLANETS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'neptune'];
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName?.toLowerCase();
  const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (commandCenterApi?.isOpen()) commandCenterApi.close();
    else commandCenterApi?.open();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
    e.preventDefault();
    handleCycleTheme();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    handleToggleNight();
  } else if (((e.ctrlKey || e.metaKey) && e.key === '/') || (!isTyping && e.key === '?')) {
    e.preventDefault();
    document.getElementById('shortcuts-modal')?.classList.toggle('hidden');
  } else if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-7]$/.test(e.key)) {
    const pid = NUMBER_PLANETS[Number(e.key) - 1];
    if (pid) {
      e.preventDefault();
      planetRouter?.navigateToPlanet(pid);
    }
  } else if (e.key === 'Escape') {
    const anyDropdownOpen =
      !profileMenu?.classList.contains('hidden') ||
      !planetListMenu?.classList.contains('hidden') ||
      !themeDropdown?.classList.contains('hidden') ||
      !nightPopover?.classList.contains('hidden') ||
      navLinks?.classList.contains('mobile-open');

    const anyModalOpen =
      !document.getElementById('settings-modal')?.classList.contains('hidden') ||
      !document.getElementById('logs-modal')?.classList.contains('hidden') ||
      !document.getElementById('preview-modal')?.classList.contains('hidden') ||
      !document.getElementById('chats-modal')?.classList.contains('hidden') ||
      !document.getElementById('shortcuts-modal')?.classList.contains('hidden') ||
      !document.getElementById('share-modal')?.classList.contains('hidden') ||
      commandCenterApi?.isOpen() ||
      overviewApi?.isOpen();

    closeSettingsModal();
    logsApi.close();
    commandCenterApi?.close();
    overviewApi?.close();
    document.getElementById('share-modal')?.classList.add('hidden');
    document.getElementById('preview-modal')?.classList.add('hidden');
    document.getElementById('chats-modal')?.classList.add('hidden');
    document.getElementById('shortcuts-modal')?.classList.add('hidden');
    profileMenu?.classList.add('hidden');
    planetListMenu?.classList.add('hidden');
    themeDropdown?.classList.add('hidden');
    nightPopover?.classList.add('hidden');
    navLinks?.classList.remove('mobile-open');

    if (anyDropdownOpen || anyModalOpen) return;

    if (planetRouter?.getRoute().view === 'planet') {
      planetRouter.navigateToSolar();
    } else {
      solar.closePlanetCard({ fromRoute: true });
    }
  }
});

updateGuestButtonLabel();
loadProviders().then(tryRestoreSession);
