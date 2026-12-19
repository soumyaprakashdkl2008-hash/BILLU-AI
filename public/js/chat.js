// Chat module: streaming SSE, Stop button, safe Markdown bubbles, timestamps, Copy, Regenerate, multi-chat history, search, .md export & attachments.
import { getSettings } from './settings.js';
import { authHeaders, confirmDialog, formatBytes, formatTime, renderSafeMarkdown, showToast } from './ui.js';

const CHATS_KEY = 'billu_chats_v1';
const MAX_FILES = 5;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_TEXT_EXT = /\.(txt|md|csv|json|js|mjs|cjs|ts|tsx|jsx|py|html|css|xml|yaml|yml|log|sql)$/i;

const SUGGESTED_PROMPTS = [
  'What do you remember about me?',
  'Summarize my knowledge notes',
  'Give me a 60-minute Pomodoro study plan',
  'Calculate EMI for 100000 at 10% for 24 months',
  'Show all 17 specialist tool groups',
];

function classifyFriendlyError(raw) {
  const text = String(raw || '');
  const low = text.toLowerCase();
  if (!navigator.onLine || low.includes('failed to fetch') || low.includes('networkerror')) {
    return 'Cannot reach the BILLU AI server. Check that your server is running (npm start) and your internet connection is active.';
  }
  if (low.includes('gemini_api_key') || low.includes('api key') || low.includes('api_key') || low.includes('401') || low.includes('403')) {
    return 'API key issue: your GEMINI_API_KEY in .env seems missing or invalid. Update .env and restart the server.';
  }
  if (low.includes('not found') || low.includes('404')) {
    return 'Model not found: try choosing another model in Settings -> Model or checking MODEL_NAME in .env.';
  }
  if (low.includes('503') || low.includes('busy') || low.includes('rate') || low.includes('429')) {
    return 'Gemini is temporarily busy or rate-limited. Wait a few seconds and click Regenerate.';
  }
  if (low.includes('timed out') || low.includes('abort')) {
    return 'Request timed out before finishing. Try again or pick a faster model in Settings.';
  }
  return text || 'Something went wrong.';
}

export function initChat({ voice, onAfterReply, onAgentPulse, onOpenChatMode }) {
  const chatEl = document.getElementById('chat');
  const msgInput = document.getElementById('msg');
  const sendBtn = document.getElementById('send-btn');
  const stopBtn = document.getElementById('stop-btn');
  const searchInput = document.getElementById('chat-search');
  const searchCount = document.getElementById('chat-search-count');

  const fileTray = document.getElementById('file-tray');
  const attachBtn = document.getElementById('attach-btn');
  const fileInput = document.getElementById('file-input');
  const dropzone = document.getElementById('dropzone');
  const attachedBar = document.getElementById('attached-bar');

  const chatsModal = document.getElementById('chats-modal');
  const chatsListEl = document.getElementById('saved-chats-list');

  let chatsStore = loadChatsStore();
  let attachedFiles = [];
  let activeAbort = null;
  let lastUserPayload = null;

  function loadChatsStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(CHATS_KEY) || 'null');
      if (raw && Array.isArray(raw.chats) && raw.chats.length) return raw;
    } catch {}
    const id = `chat_${Date.now()}`;
    return {
      activeId: id,
      chats: [{ id, title: 'New Chat', updatedAt: new Date().toISOString(), messages: [] }],
    };
  }

  function saveChatsStore() {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chatsStore));
  }

  function getActiveChat() {
    let c = chatsStore.chats.find((x) => x.id === chatsStore.activeId);
    if (!c) {
      c = chatsStore.chats[0];
      chatsStore.activeId = c.id;
    }
    return c;
  }

  function autoResize() {
    msgInput.style.height = 'auto';
    msgInput.style.height = `${Math.min(msgInput.scrollHeight, 130)}px`;
  }

  function renderAttachments() {
    attachedBar.innerHTML = '';
    attachedBar.classList.toggle('hidden', attachedFiles.length === 0);
    attachedFiles.forEach((f, idx) => {
      const chip = document.createElement('span');
      chip.className = 'file-chip';
      const label = document.createElement('span');
      label.textContent = `📎 ${f.name} (${formatBytes(f.size)})`;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Remove ${f.name}`);
      rm.onclick = () => {
        attachedFiles.splice(idx, 1);
        renderAttachments();
      };
      chip.append(label, rm);
      attachedBar.appendChild(chip);
    });
  }

  function isAllowedAttachment(file) {
    if (ALLOWED_TEXT_EXT.test(file.name) || file.type.startsWith('text/') || file.type === 'application/json') {
      return 'text';
    }
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name) || file.type.startsWith('image/')) {
      return 'binary';
    }
    return null;
  }

  async function handleFiles(fileList) {
    for (const file of Array.from(fileList)) {
      if (attachedFiles.length >= MAX_FILES) {
        showToast(`Maximum ${MAX_FILES} attachments per message.`, 'error');
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        showToast(`"${file.name}" exceeds the ${formatBytes(MAX_FILE_BYTES)} per-file limit.`, 'error');
        continue;
      }
      const kind = isAllowedAttachment(file);
      if (!kind) {
        showToast(`Unsupported file type "${file.name}". Allowed: text, markdown, CSV, JSON, code, PDF, images.`, 'error');
        continue;
      }
      if (kind === 'text') {
        attachedFiles.push({
          name: file.name,
          size: file.size,
          mimeType: file.type || 'text/plain',
          textContent: await file.text(),
        });
      } else {
        const base64Data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = String(reader.result || '');
            resolve(res.includes(',') ? res.split(',')[1] : res);
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        attachedFiles.push({
          name: file.name,
          size: file.size,
          mimeType: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'image/png'),
          base64Data,
        });
      }
    }
    renderAttachments();
  }

  function applySearchFilter() {
    const q = (searchInput?.value || '').trim().toLowerCase();
    const bubbles = chatEl.querySelectorAll('.bubble');
    let hits = 0;
    bubbles.forEach((b) => {
      b.classList.remove('search-dim', 'search-hit');
      if (!q) return;
      const hit = b.textContent.toLowerCase().includes(q);
      b.classList.add(hit ? 'search-hit' : 'search-dim');
      if (hit) hits += 1;
    });
    if (searchCount) searchCount.textContent = q ? `${hits} match${hits === 1 ? '' : 'es'}` : '';
  }

  function buildBubbleElement(msgObj, isLatestBot) {
    const div = document.createElement('div');
    div.className = `bubble ${msgObj.role}`;

    const head = document.createElement('div');
    head.className = 'bubble-head';
    const sender = document.createElement('span');
    sender.className = 'bubble-sender';
    sender.textContent = msgObj.role === 'me' ? 'You' : msgObj.role === 'err' ? '🐱 BILLU AI (Error)' : '🐱 BILLU AI';
    const timeSpan = document.createElement('span');
    timeSpan.textContent = msgObj.ts ? formatTime(msgObj.ts) : '';
    head.append(sender, timeSpan);
    div.appendChild(head);

    if (msgObj.files?.length) {
      const fRow = document.createElement('div');
      fRow.className = 'bubble-files';
      msgObj.files.forEach((name) => {
        const tag = document.createElement('span');
        tag.className = 'file-tag';
        tag.textContent = `📎 ${name}`;
        fRow.appendChild(tag);
      });
      div.appendChild(fRow);
    }

    const body = document.createElement('div');
    body.className = 'bubble-body';
    if (msgObj.role === 'me') {
      body.style.whiteSpace = 'pre-wrap';
      body.textContent = msgObj.text;
    } else if (msgObj.typing) {
      const sp = document.createElement('span');
      sp.className = 'typing-dots';
      sp.textContent = msgObj.text;
      body.appendChild(sp);
    } else {
      renderSafeMarkdown(body, msgObj.text);
    }
    div.appendChild(body);

    if (msgObj.role !== 'me' && !msgObj.typing) {
      const actions = document.createElement('div');
      actions.className = 'bubble-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'mini-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.setAttribute('aria-label', 'Copy reply');
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(msgObj.text);
          showToast('Reply copied!', 'success', 1800);
        } catch {
          showToast('Could not copy to clipboard.', 'error');
        }
      };
      actions.appendChild(copyBtn);

      if (isLatestBot && lastUserPayload) {
        const regenBtn = document.createElement('button');
        regenBtn.type = 'button';
        regenBtn.className = 'mini-btn';
        regenBtn.textContent = 'Regenerate';
        regenBtn.setAttribute('aria-label', 'Regenerate last reply');
        regenBtn.onclick = () => regenerateLastReply();
        actions.appendChild(regenBtn);
      }

      if (msgObj.trace && msgObj.trace.length) {
        div.appendChild(buildTraceElement(msgObj.trace));
      }
      div.appendChild(actions);
    }

    return { div, body };
  }

  function buildTraceElement(steps = [], startOpen = false) {
    const details = document.createElement('details');
    details.className = 'agent-trace';
    if (startOpen) details.open = true;

    const summary = document.createElement('summary');
    const toolCount = steps.filter((s) => s.type === 'tool_call').length;
    const routeCount = steps.filter((s) => s.type === 'route').length;
    const parts = [`${steps.length} step${steps.length === 1 ? '' : 's'}`];
    if (routeCount) parts.push(`${routeCount} route${routeCount === 1 ? '' : 's'}`);
    if (toolCount) parts.push(`${toolCount} tool call${toolCount === 1 ? '' : 's'}`);
    summary.textContent = `🧭 Agent Trace (${parts.join(' · ')})`;
    details.appendChild(summary);

    const list = document.createElement('ol');
    list.className = 'trace-list';
    const iconMap = { plan: '🧭', route: '🔀', tool_call: '🔧', tool_result: '👁' };
    const labelMap = { plan: 'Plan', route: 'Delegate', tool_call: 'Tool Call', tool_result: 'Observed' };
    for (const s of steps) {
      const li = document.createElement('li');
      li.className = `trace-step trace-${s.type || 'tool_call'}`;
      const head = document.createElement('div');
      head.className = 'trace-step-head';
      head.textContent = `${iconMap[s.type] || '•'} ${labelMap[s.type] || s.type}${s.tool ? ` · ${s.tool}` : ''}`;
      li.appendChild(head);
      if (s.detail) {
        const det = document.createElement('div');
        det.className = 'trace-step-detail';
        det.textContent = s.detail;
        li.appendChild(det);
      }
      list.appendChild(li);
    }
    details.appendChild(list);
    return details;
  }

  function renderActiveChat(welcomeName = '') {
    const chat = getActiveChat();
    chatEl.innerHTML = '';

    if (!chat.messages.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-prompts';
      const h3 = document.createElement('h3');
      h3.textContent = `Meow${welcomeName ? ` ${welcomeName}` : ''}! 🐱 I'm BILLU AI`;
      const p = document.createElement('p');
      p.textContent = 'Pick a starter prompt below, drop a file with +, talk with the mic, or click any 3D planet.';
      const chips = document.createElement('div');
      chips.className = 'prompt-chips';
      SUGGESTED_PROMPTS.forEach((prompt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'prompt-chip';
        btn.textContent = prompt;
        btn.onclick = () => sendMessage(prompt);
        chips.appendChild(btn);
      });
      empty.append(h3, p, chips);
      chatEl.appendChild(empty);
      return;
    }

    // Track index of last assistant/error message for Regenerate button
    let lastBotIdx = -1;
    chat.messages.forEach((m, idx) => {
      if (m.role !== 'me') lastBotIdx = idx;
    });

    chat.messages.forEach((m, idx) => {
      const { div } = buildBubbleElement(m, idx === lastBotIdx);
      chatEl.appendChild(div);
    });
    chatEl.scrollTop = chatEl.scrollHeight;
    applySearchFilter();
  }

  async function sendMessage(overrideText = null, overrideFiles = null) {
    if (activeAbort) return;
    const message = (overrideText !== null ? overrideText : msgInput.value).trim();
    const filesToSend = overrideFiles !== null ? overrideFiles : attachedFiles.splice(0, attachedFiles.length);
    if (!message && !filesToSend.length) return;

    voice?.stopMic?.();
    onOpenChatMode?.();
    if (overrideText === null) {
      msgInput.value = '';
      autoResize();
    }
    renderAttachments();
    if (!fileTray.classList.contains('hidden')) {
      fileTray.classList.add('hidden');
      attachBtn.classList.remove('active');
    }

    const chat = getActiveChat();
    if (!chat.messages.length && message) {
      chat.title = message.slice(0, 38) + (message.length > 38 ? '...' : '');
    }

    lastUserPayload = { message, files: filesToSend };
    chat.messages.push({
      role: 'me',
      text: message || '(Attached files)',
      files: filesToSend.map((f) => f.name),
      ts: new Date().toISOString(),
    });
    chat.updatedAt = new Date().toISOString();
    saveChatsStore();
    renderActiveChat();

    // Create temporary streaming bubble
    const liveBotObj = { role: 'bot', text: 'BILLU AI is thinking', ts: new Date().toISOString(), typing: true };
    const { div: liveDiv, body: liveBody } = buildBubbleElement(liveBotObj, false);
    chatEl.appendChild(liveDiv);
    chatEl.scrollTop = chatEl.scrollHeight;

    activeAbort = new AbortController();
    sendBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
    onAgentPulse?.(1);
    voice?.setThinking?.(true, 'BILLU AI is thinking...');

    let hasText = false;
    let accumulated = '';
    let abortedByUser = false;
    const traceSteps = [];
    let liveTraceEl = null;

    const settingsSnapshot = getSettings();

    try {
      const chat = getActiveChat();
      const res = await fetch('/chat/stream', {
        method: 'POST',
        credentials: 'same-origin',
        signal: activeAbort.signal,
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          chatId: chat.id,
          message,
          attachments: filesToSend,
          settings: {
            model: settingsSnapshot.model,
            temperature: settingsSnapshot.temperature,
            responseLength: settingsSnapshot.responseLength,
            rememberMemory: settingsSnapshot.rememberMemory,
            useNotes: settingsSnapshot.useNotes,
            displayName: settingsSnapshot.displayName,
            language: settingsSnapshot.language,
          },
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data: ')) continue;
            const payload = JSON.parse(line.slice(6));
            if (payload.error) {
              throw new Error(payload.error);
            } else if (payload.trace) {
              traceSteps.push(payload.trace);
              const nextTrace = buildTraceElement(traceSteps, traceSteps.length <= 4);
              if (liveTraceEl) liveTraceEl.replaceWith(nextTrace);
              else liveDiv.appendChild(nextTrace);
              liveTraceEl = nextTrace;
              chatEl.scrollTop = chatEl.scrollHeight;
            } else if (payload.delta) {
              hasText = true;
              accumulated += payload.delta;
              renderSafeMarkdown(liveBody, accumulated);
              chatEl.scrollTop = chatEl.scrollHeight;
            }
          }
        }
      }

      const finalText = accumulated.trim() || '(No response)';
      chat.messages.push({ role: 'bot', text: finalText, trace: traceSteps, ts: new Date().toISOString() });
      chat.updatedAt = new Date().toISOString();
      saveChatsStore();
      renderActiveChat();

      if (hasText) voice?.speakText?.(finalText);
      else voice?.setThinking?.(false);
      onAfterReply?.();
    } catch (err) {
      if (err.name === 'AbortError') {
        abortedByUser = true;
        const partial = accumulated.trim();
        const savedText = partial ? `${partial}\n\n*(Stopped)*` : '*(Generation stopped)*';
        chat.messages.push({ role: 'bot', text: savedText, trace: traceSteps, ts: new Date().toISOString() });
        voice?.setThinking?.(false);
      } else {
        const friendly = classifyFriendlyError(err.message);
        chat.messages.push({ role: 'err', text: friendly, trace: traceSteps, ts: new Date().toISOString() });
        voice?.setError?.(friendly);
        showToast(friendly, 'error', 4200);
      }
      saveChatsStore();
      renderActiveChat();
    } finally {
      activeAbort = null;
      onAgentPulse?.(0);
      voice?.setThinking?.(false);
      sendBtn.classList.remove('hidden');
      stopBtn.classList.add('hidden');
      if (!abortedByUser) msgInput.focus();
    }
  }

  async function regenerateLastReply() {
    if (!lastUserPayload || activeAbort) return;
    const chat = getActiveChat();
    if (chat.messages.length && chat.messages[chat.messages.length - 1].role !== 'me') {
      chat.messages.pop();
    }
    if (chat.messages.length && chat.messages[chat.messages.length - 1].role === 'me') {
      chat.messages.pop();
    }
    saveChatsStore();
    await sendMessage(lastUserPayload.message, lastUserPayload.files);
  }

  async function clearCurrentChat(skipConfirm = false) {
    if (!skipConfirm) {
      const ok = await confirmDialog({
        title: 'Clear Conversation',
        message: 'Clear all messages in the current chat? Your remembered profile memory and Knowledge Notes will stay safe.',
        confirmLabel: 'Clear Chat',
        danger: true,
      });
      if (!ok) return;
    }
    if (activeAbort) activeAbort.abort();
    voice?.cancelSpeech?.();
    const chat = getActiveChat();
    chat.messages = [];
    chat.title = 'New Chat';
    lastUserPayload = null;
    saveChatsStore();
    try {
      await fetch('/chat/clear', { method: 'POST', headers: authHeaders() });
    } catch {}
    renderActiveChat();
    showToast('Chat cleared.', 'info', 2000);
  }

  function exportActiveChatMarkdown() {
    const chat = getActiveChat();
    const md = [
      `# BILLU AI Chat — ${chat.title}`,
      `*Exported ${new Date().toLocaleString()}*`,
      '',
      ...chat.messages.map((m) => `### ${m.role === 'me' ? 'You' : 'BILLU AI'} (${formatTime(m.ts)})\n\n${m.text}\n`),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chat.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'billu_chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported chat as Markdown (.md).', 'success');
  }

  function openSavedChatsModal() {
    const renderList = () => {
      chatsListEl.innerHTML = '';
      chatsStore.chats.forEach((c) => {
        const row = document.createElement('div');
        row.className = 'mem-item';
        const isCurrent = c.id === chatsStore.activeId;
        const head = document.createElement('div');
        head.className = 'mem-item-head';
        const title = document.createElement('strong');
        title.textContent = `${isCurrent ? '● ' : ''}${c.title}`;
        const meta = document.createElement('span');
        meta.style.fontSize = '11px';
        meta.style.color = 'var(--subtle)';
        meta.textContent = `${c.messages.length} msg`;
        head.append(title, meta);

        const acts = document.createElement('div');
        acts.className = 'panel-toolbar';
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'mini-btn';
        openBtn.textContent = isCurrent ? 'Active' : 'Open';
        openBtn.disabled = isCurrent;
        openBtn.onclick = async () => {
          chatsStore.activeId = c.id;
          if (!c.messages?.length) {
            try {
              const r = await fetch(`/chats/${encodeURIComponent(c.id)}/messages`, { credentials: 'same-origin' });
              if (r.ok) {
                const d = await r.json();
                c.messages = (d.messages || []).map((m) => ({
                  role: m.role === 'user' ? 'me' : m.role === 'assistant' ? 'bot' : m.role,
                  text: m.content,
                  files: m.files || [],
                  ts: m.createdAt,
                }));
              }
            } catch {}
          }
          saveChatsStore();
          renderActiveChat();
          chatsModal.classList.add('hidden');
        };

        const renBtn = document.createElement('button');
        renBtn.type = 'button';
        renBtn.className = 'mini-btn';
        renBtn.textContent = 'Rename';
        renBtn.onclick = async () => {
          const next = window.prompt('Rename chat:', c.title);
          if (next && next.trim()) {
            c.title = next.trim().slice(0, 60);
            saveChatsStore();
            fetch(`/chats/${encodeURIComponent(c.id)}`, {
              method: 'PATCH',
              credentials: 'same-origin',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ title: c.title }),
            }).catch(() => {});
            renderList();
          }
        };

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mini-btn danger';
        delBtn.textContent = 'Delete';
        delBtn.onclick = async () => {
          const ok = await confirmDialog({
            title: 'Delete Saved Chat',
            message: `Delete chat "${c.title}"?`,
            confirmLabel: 'Delete',
            danger: true,
          });
          if (!ok) return;
          fetch(`/chats/${encodeURIComponent(c.id)}?confirm=true`, {
            method: 'DELETE',
            credentials: 'same-origin',
          }).catch(() => {});
          chatsStore.chats = chatsStore.chats.filter((x) => x.id !== c.id);
          if (!chatsStore.chats.length) {
            const freshId = `chat_${Date.now()}`;
            chatsStore.chats.push({ id: freshId, title: 'New Chat', updatedAt: new Date().toISOString(), messages: [] });
          }
          if (chatsStore.activeId === c.id) chatsStore.activeId = chatsStore.chats[0].id;
          saveChatsStore();
          renderActiveChat();
          renderList();
        };

        acts.append(openBtn, renBtn, delBtn);
        row.append(head, acts);
        chatsListEl.appendChild(row);
      });
    };
    renderList();
    chatsModal.classList.remove('hidden');
  }

  function createNewChat() {
    if (activeAbort) activeAbort.abort();
    const fresh = { id: `chat_${Date.now()}`, title: 'New Chat', updatedAt: new Date().toISOString(), messages: [] };
    chatsStore.chats.unshift(fresh);
    chatsStore.activeId = fresh.id;
    lastUserPayload = null;
    saveChatsStore();
    renderActiveChat();
    chatsModal.classList.add('hidden');
    showToast('Started a new chat.', 'info', 1800);
  }

  // Event listeners
  msgInput.addEventListener('input', autoResize);
  msgInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  sendBtn.addEventListener('click', () => sendMessage());
  stopBtn.addEventListener('click', () => activeAbort?.abort());
  searchInput?.addEventListener('input', applySearchFilter);

  attachBtn.addEventListener('click', () => {
    const hidden = fileTray.classList.toggle('hidden');
    attachBtn.classList.toggle('active', !hidden);
  });
  dropzone?.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => { handleFiles(e.target.files); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => dropzone?.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach((ev) => dropzone?.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); }));
  dropzone?.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));

  document.getElementById('new-chat-btn')?.addEventListener('click', createNewChat);
  document.getElementById('modal-new-chat-btn')?.addEventListener('click', createNewChat);
  document.getElementById('saved-chats-btn')?.addEventListener('click', openSavedChatsModal);
  document.getElementById('export-chat-md-btn')?.addEventListener('click', exportActiveChatMarkdown);

  async function syncFromServer(welcomeName = '') {
    // One-time seamless migration of any legacy localStorage chats into SQLite
    try {
      const legacy = JSON.parse(localStorage.getItem(CHATS_KEY) || 'null');
      if (legacy?.chats?.some((c) => c.messages?.length)) {
        await fetch('/chats/import', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ chats: legacy.chats }),
        });
      }
    } catch {}

    try {
      const res = await fetch('/chats', { credentials: 'same-origin' });
      if (!res.ok) return renderActiveChat(welcomeName);
      const data = await res.json();
      if (Array.isArray(data.chats) && data.chats.length) {
        const mapped = data.chats.map((c) => ({
          id: c.id,
          title: c.title,
          updatedAt: c.updated_at,
          messages: [],
        }));
        const firstId = mapped[0].id;
        const msgRes = await fetch(`/chats/${encodeURIComponent(firstId)}/messages`, { credentials: 'same-origin' });
        if (msgRes.ok) {
          const md = await msgRes.json();
          mapped[0].messages = (md.messages || []).map((m) => ({
            role: m.role === 'user' ? 'me' : m.role === 'assistant' ? 'bot' : m.role,
            text: m.content,
            files: m.files || [],
            ts: m.createdAt,
          }));
        }
        chatsStore = { activeId: firstId, chats: mapped };
        saveChatsStore();
      } else {
        const id = `chat_${Date.now()}`;
        chatsStore = { activeId: id, chats: [{ id, title: 'New Chat', updatedAt: new Date().toISOString(), messages: [] }] };
        saveChatsStore();
      }
    } catch {}
    renderActiveChat(welcomeName);
  }

  return {
    sendMessage,
    clearCurrentChat,
    renderActiveChat,
    syncFromServer,
    autoResize,
    getChatsData: () => chatsStore,
    wipeAllLocalChats: () => {
      const id = `chat_${Date.now()}`;
      chatsStore = { activeId: id, chats: [{ id, title: 'New Chat', updatedAt: new Date().toISOString(), messages: [] }] };
      saveChatsStore();
      renderActiveChat();
    },
    focusInput: () => msgInput.focus(),
  };
}
