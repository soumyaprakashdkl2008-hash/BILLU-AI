// Global AI Command Center (Ctrl+K): context-aware Ask BILLU AI, doc attachments, voice dictation, workspace switching & search.
import { getSelectableBodies, getWorkspacePlanets } from '/config/planets.js';
import { buildTraceDetails, streamPlanetPrompt } from './aiClient.js';
import { authHeaders, formatBytes, renderSafeMarkdown, showToast } from '../ui.js';

const MAX_CMD_FILES = 3;
const MAX_CMD_BYTES = 4 * 1024 * 1024;

export function initCommandCenter({
  getActivePlanet,
  getVoiceApi,
  onNavigatePlanet,
  onReturnSolar,
  onUploadNoteDone,
} = {}) {
  const modal = document.getElementById('command-center-modal');
  const closeBtn = document.getElementById('cmd-close-btn');
  const inputEl = document.getElementById('cmd-input');
  const contextBadge = document.getElementById('cmd-context-badge');
  const askBtn = document.getElementById('cmd-ask-btn');
  const attachBtn = document.getElementById('cmd-attach-btn');
  const attachInp = document.getElementById('cmd-attach-input');
  const attachedBar = document.getElementById('cmd-attached-bar');
  const uploadBtn = document.getElementById('cmd-upload-btn');
  const uploadInp = document.getElementById('cmd-upload-input');
  const micBtn = document.getElementById('cmd-mic-btn');
  const solarBtn = document.getElementById('cmd-solar-btn');
  const resultsEl = document.getElementById('cmd-results');
  const answerEl = document.getElementById('cmd-answer');

  let cachedItems = null;
  let activeAbort = null;
  let attachedFiles = [];

  function renderCmdAttachments() {
    if (!attachedBar) return;
    attachedBar.innerHTML = '';
    attachedBar.classList.toggle('hidden', attachedFiles.length === 0);
    attachedFiles.forEach((f, idx) => {
      const chip = document.createElement('span');
      chip.className = 'file-chip';
      const lbl = document.createElement('span');
      lbl.textContent = `📎 ${f.name} (${formatBytes(f.size)})`;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Remove ${f.name}`);
      rm.onclick = () => {
        attachedFiles.splice(idx, 1);
        renderCmdAttachments();
      };
      chip.append(lbl, rm);
      attachedBar.appendChild(chip);
    });
  }

  async function refreshSearchIndex() {
    try {
      const [itemsRes, notesRes, chatsRes] = await Promise.all([
        fetch('/universe/items', { headers: authHeaders() }),
        fetch('/knowledge', { headers: authHeaders() }),
        fetch('/chats', { headers: authHeaders() }),
      ]);
      const itemsData = itemsRes.ok ? await itemsRes.json() : { items: [] };
      const notesData = notesRes.ok ? await notesRes.json() : { files: [] };
      const chatsData = chatsRes.ok ? await chatsRes.json() : { chats: [] };
      cachedItems = {
        items: itemsData.items || [],
        notes: notesData.files || [],
        chats: chatsData.chats || [],
      };
    } catch {
      cachedItems = { items: [], notes: [], chats: [] };
    }
  }

  function renderResults(queryRaw = '') {
    if (!resultsEl) return;
    const q = String(queryRaw || '').trim().toLowerCase();
    resultsEl.innerHTML = '';

    const planets = q
      ? getSelectableBodies().filter((p) =>
          `${p.name} ${p.functionTitle} ${p.functionDescription}`.toLowerCase().includes(q)
        )
      : getWorkspacePlanets();

    planets.slice(0, 7).forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmd-result-item';
      const left = document.createElement('span');
      left.textContent = `${p.icon} Open ${p.name} — ${p.functionTitle}`;
      const tag = document.createElement('small');
      tag.textContent = p.comingSoon ? 'Info card' : 'Workspace';
      btn.append(left, tag);
      btn.onclick = () => {
        close();
        onNavigatePlanet?.(p.id);
      };
      resultsEl.appendChild(btn);
    });

    if (q && cachedItems) {
      for (const noteName of cachedItems.notes) {
        if (!noteName.toLowerCase().includes(q)) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cmd-result-item';
        const left = document.createElement('span');
        left.textContent = `📄 Note: ${noteName}`;
        const tag = document.createElement('small');
        tag.textContent = 'Jupiter / Saturn';
        btn.append(left, tag);
        btn.onclick = () => {
          close();
          onNavigatePlanet?.('jupiter', { initialQuery: noteName });
        };
        resultsEl.appendChild(btn);
      }

      for (const it of cachedItems.items) {
        if (it.kind === 'activity') continue;
        const hay = `${it.title} ${JSON.stringify(it.data || {})}`.toLowerCase();
        if (!hay.includes(q)) continue;
        const targetPlanet = it.kind.startsWith('mars')
          ? 'mars'
          : it.kind.startsWith('earth')
            ? 'earth'
            : it.kind.startsWith('neptune')
              ? 'neptune'
              : it.kind.startsWith('jupiter')
                ? 'jupiter'
                : 'saturn';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cmd-result-item';
        const left = document.createElement('span');
        left.textContent = `${it.kind.replace('_', ' ')}: ${it.title || '(Untitled)'}`;
        const tag = document.createElement('small');
        tag.textContent = targetPlanet;
        btn.append(left, tag);
        btn.onclick = () => {
          close();
          onNavigatePlanet?.(targetPlanet);
        };
        resultsEl.appendChild(btn);
      }

      for (const ch of cachedItems.chats) {
        if (!String(ch.title || '').toLowerCase().includes(q)) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cmd-result-item';
        const left = document.createElement('span');
        left.textContent = `💬 Chat: ${ch.title}`;
        const tag = document.createElement('small');
        tag.textContent = 'History';
        btn.append(left, tag);
        btn.onclick = () => {
          close();
          onReturnSolar?.({ openChatMode: true });
        };
        resultsEl.appendChild(btn);
      }
    }
  }

  async function askContextualQuestion() {
    const q = inputEl.value.trim();
    if (!q && !attachedFiles.length) {
      showToast('Type a question or attach a document for BILLU AI.', 'info');
      return;
    }
    const active = getActivePlanet?.();
    activeAbort?.abort();
    activeAbort = new AbortController();
    answerEl.classList.remove('hidden');
    answerEl.innerHTML = `<div class="state-box">Thinking${active ? ` inside ${active.icon} ${active.name} context` : ''}...</div>`;
    const filesToSend = [...attachedFiles];
    attachedFiles = [];
    renderCmdAttachments();

    const traceSteps = [];
    let liveTraceEl = null;
    try {
      const mdBox = document.createElement('div');
      mdBox.className = 'md-content';
      answerEl.innerHTML = '';
      answerEl.appendChild(mdBox);
      await streamPlanetPrompt({
        planetId: active?.hasWorkspace ? active.id : '',
        message: q || 'Please analyze and summarize these attached documents.',
        files: filesToSend,
        signal: activeAbort.signal,
        onTrace: (step) => {
          traceSteps.push(step);
          const next = buildTraceDetails(traceSteps, traceSteps.length <= 4);
          if (liveTraceEl) liveTraceEl.replaceWith(next);
          else answerEl.appendChild(next);
          liveTraceEl = next;
        },
        onChunk: (txt) => renderSafeMarkdown(mdBox, txt),
      });
    } catch (err) {
      if (err.name !== 'AbortError') {
        answerEl.innerHTML = '';
        const errDiv = document.createElement('div');
        errDiv.className = 'state-box err';
        errDiv.textContent = `⚠️ ${err.message}`;
        answerEl.appendChild(errDiv);
      }
    }
  }

  async function open() {
    const active = getActivePlanet?.();
    if (contextBadge) {
      contextBadge.textContent = active?.hasWorkspace
        ? `Context locked: ${active.icon} ${active.name} (${active.functionTitle})`
        : 'Context: Universe / General BILLU AI';
    }
    modal.classList.remove('hidden');
    renderCmdAttachments();
    renderResults(inputEl.value);
    await refreshSearchIndex();
    renderResults(inputEl.value);
    inputEl.focus();
  }

  function close() {
    activeAbort?.abort();
    getVoiceApi?.()?.stopMic?.();
    modal.classList.add('hidden');
  }

  inputEl?.addEventListener('input', () => renderResults(inputEl.value));
  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      askContextualQuestion();
    }
  });
  askBtn?.addEventListener('click', askContextualQuestion);
  closeBtn?.addEventListener('click', close);
  solarBtn?.addEventListener('click', () => {
    close();
    onReturnSolar?.();
  });

  micBtn?.addEventListener('click', async () => {
    const v = getVoiceApi?.();
    if (!v?.toggleMicForTarget) {
      showToast('Voice module is initializing...', 'info');
      return;
    }
    await v.toggleMicForTarget(inputEl, () => renderResults(inputEl.value));
    const st = v.getState?.();
    if (micBtn) micBtn.textContent = st === 'listening' ? '🔴 Stop Voice' : '🎤 Voice Input';
  });

  attachBtn?.addEventListener('click', () => attachInp?.click());
  attachInp?.addEventListener('change', async (e) => {
    for (const file of Array.from(e.target.files || [])) {
      if (attachedFiles.length >= MAX_CMD_FILES) {
        showToast(`Maximum ${MAX_CMD_FILES} files per Command Center prompt.`, 'error');
        break;
      }
      if (file.size > MAX_CMD_BYTES) {
        showToast(`"${file.name}" exceeds 4 MB limit.`, 'error');
        continue;
      }
      const isText = /\.(txt|md|csv|json|js|ts|py|html|css|sql)$/i.test(file.name) || file.type.startsWith('text/');
      if (isText) {
        attachedFiles.push({ name: file.name, size: file.size, mimeType: file.type || 'text/plain', kind: 'text', text: (await file.text()).slice(0, 60000) });
      } else {
        const dataUrl = await new Promise((resolve) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.readAsDataURL(file);
        });
        attachedFiles.push({ name: file.name, size: file.size, mimeType: file.type || 'application/octet-stream', kind: 'binary', base64: dataUrl.split(',')[1] || '' });
      }
    }
    attachInp.value = '';
    renderCmdAttachments();
  });

  uploadBtn?.addEventListener('click', () => uploadInp?.click());
  uploadInp?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    uploadInp.value = '';
    if (!file) return;
    if (!/\.(txt|md)$/i.test(file.name)) {
      showToast('Upload a .txt or .md note to add to your Knowledge Library.', 'error');
      return;
    }
    try {
      const content = await file.text();
      const res = await fetch('/knowledge/upload', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ filename: file.name, content, confirm: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      showToast(`Uploaded "${file.name}" to Knowledge Notes!`, 'success');
      onUploadNoteDone?.();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  return { open, close, isOpen: () => !modal.classList.contains('hidden') };
}
