// Shared planet-aware streaming AI client & per-planet saved thread store.
import { getSettings } from '../settings.js';
import { authHeaders, formatTime, renderSafeMarkdown, showToast } from '../ui.js';

const THREADS_KEY = 'billu_planet_threads_v1';
const BEHAVIOR_KEY = 'billu_planet_behavior_v1';

export function getCustomBehavior() {
  try {
    return {
      tone: 'warm',
      explanationLevel: 'balanced',
      responseLength: '',
      ...(JSON.parse(localStorage.getItem(BEHAVIOR_KEY) || '{}') || {}),
    };
  } catch {
    return { tone: 'warm', explanationLevel: 'balanced', responseLength: '' };
  }
}

export function setCustomBehavior(patch) {
  const next = { ...getCustomBehavior(), ...patch };
  try {
    localStorage.setItem(BEHAVIOR_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function loadPlanetThreads() {
  try {
    return JSON.parse(localStorage.getItem(THREADS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function getPlanetThread(planetId) {
  const all = loadPlanetThreads();
  return Array.isArray(all[planetId]) ? all[planetId] : [];
}

export function savePlanetThread(planetId, messages) {
  const all = loadPlanetThreads();
  all[planetId] = (messages || []).slice(-30);
  try {
    localStorage.setItem(THREADS_KEY, JSON.stringify(all));
  } catch {}
}

export function clearPlanetThread(planetId) {
  const all = loadPlanetThreads();
  delete all[planetId];
  try {
    localStorage.setItem(THREADS_KEY, JSON.stringify(all));
  } catch {}
}

export function logPlanetActivity(planetId, label) {
  fetch('/universe/items', {
    method: 'POST',
    credentials: 'same-origin',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'activity',
      title: String(label || '').slice(0, 120),
      data: { planetId, ts: new Date().toISOString() },
    }),
  }).catch(() => {});
}

export function buildTraceDetails(steps = [], startOpen = false) {
  const details = document.createElement('details');
  details.className = 'agent-trace';
  if (startOpen) details.open = true;
  const toolCount = steps.filter((s) => s.type === 'tool_call').length;
  const routeCount = steps.filter((s) => s.type === 'route').length;
  const parts = [`${steps.length} step${steps.length === 1 ? '' : 's'}`];
  if (routeCount) parts.push(`${routeCount} route${routeCount === 1 ? '' : 's'}`);
  if (toolCount) parts.push(`${toolCount} tool call${toolCount === 1 ? '' : 's'}`);
  const summary = document.createElement('summary');
  summary.textContent = `🧭 Agent Trace (${parts.join(' · ')})`;
  details.appendChild(summary);

  const list = document.createElement('ol');
  list.className = 'trace-list';
  const iconMap = { plan: '🧭', route: '🔀', tool_call: '🔧', tool_result: '👁' };
  const labelMap = { plan: 'Plan', route: 'Delegate', tool_call: 'Tool Call', tool_result: 'Observed' };
  steps.forEach((s) => {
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
  });
  details.appendChild(list);
  return details;
}

/**
 * Stream a contextual reply from `/chat/stream` scoped to a specific planet workspace.
 */
export async function streamPlanetPrompt({
  planetId,
  message,
  files = [],
  onChunk,
  onTrace,
  signal,
  overrideLength,
}) {
  const s = getSettings();
  const behavior = getCustomBehavior();
  const responseLength = overrideLength || behavior.responseLength || (planetId === 'mercury' ? 'short' : s.responseLength || 'normal');
  const attachments = (files || []).map((f) => ({
    name: f.name,
    mimeType: f.mimeType || 'text/plain',
    ...(f.textContent ? { textContent: f.textContent } : f.text ? { textContent: f.text } : {}),
    ...(f.base64Data ? { base64Data: f.base64Data } : f.base64 ? { base64Data: f.base64 } : {}),
  }));

  const res = await fetch('/chat/stream', {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      message,
      attachments,
      settings: {
        model: s.model,
        temperature: s.temperature,
        responseLength,
        rememberMemory: s.rememberMemory,
        useNotes: s.useNotes,
        displayName: s.displayName,
        language: s.language,
        planetId: planetId || '',
        behaviorTone: behavior.tone || 'warm',
        explanationLevel: behavior.explanationLevel || 'balanced',
      },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || 'Could not reach BILLU AI.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      let ev;
      try { ev = JSON.parse(raw); } catch { continue; }
      if (ev.error) throw new Error(ev.error);
      if (ev.trace) onTrace?.(ev.trace);
      const piece = ev.delta ?? ev.chunk ?? ev.text ?? '';
      if (piece) {
        full += piece;
        onChunk?.(full);
      }
    }
  }
  return full.trim();
}

/**
 * Mount a reusable contextual mini-chat widget inside any planet workspace panel.
 * Preserves per-planet thread + draft text cleanly and renders markdown safely.
 */
export function mountPlanetChat({
  container,
  planet,
  placeholder = 'Ask BILLU AI inside this workspace...',
  suggestedPrompts = [],
  onAssistantReply,
  compact = false,
  actionButtons = [],
}) {
  const drafts = new Map();
  let abortCtrl = null;
  let sending = false;

  container.innerHTML = '';
  const root = document.createElement('div');
  root.className = `pw-chat${compact ? ' compact' : ''}`;

  const chipsBar = document.createElement('div');
  chipsBar.className = 'pw-prompts';
  const promptsToRender = (Array.isArray(suggestedPrompts) && suggestedPrompts.length ? suggestedPrompts : planet.suggestedPrompts) || [];
  promptsToRender.forEach((txt) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'prompt-chip';
    chip.textContent = txt;
    chip.onclick = () => {
      inp.value = txt;
      sendCurrent();
    };
    chipsBar.appendChild(chip);
  });

  const logEl = document.createElement('div');
  logEl.className = 'pw-chat-log';
  logEl.setAttribute('aria-live', 'polite');

  const form = document.createElement('form');
  form.className = 'pw-chat-form';
  const inp = document.createElement('textarea');
  inp.className = 'form-input pw-chat-input';
  inp.rows = compact ? 1 : 2;
  inp.placeholder = placeholder;
  inp.value = drafts.get(planet.id) || '';
  inp.setAttribute('aria-label', `${planet.name} AI prompt input`);

  const sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.className = 'send-btn';
  sendBtn.textContent = 'Ask ✨';

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'stop-btn hidden';
  stopBtn.textContent = 'Stop';
  stopBtn.onclick = () => abortCtrl?.abort();

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'mini-btn';
  clearBtn.title = 'Clear this planet thread';
  clearBtn.textContent = 'Clear';
  clearBtn.onclick = () => {
    clearPlanetThread(planet.id);
    renderThread();
    showToast(`${planet.name} conversation cleared.`, 'info', 1800);
  };

  let showSharedHistory = false;
  let sharedHistoryCache = [];
  const sharedToggleBtn = document.createElement('button');
  sharedToggleBtn.type = 'button';
  sharedToggleBtn.className = 'mini-btn';
  sharedToggleBtn.title = 'Switch between this planet view and your shared central BILLU AI history';
  sharedToggleBtn.textContent = '📜 Shared History';
  sharedToggleBtn.onclick = async () => {
    showSharedHistory = !showSharedHistory;
    sharedToggleBtn.textContent = showSharedHistory ? `${planet.icon} Planet View` : '📜 Shared History';
    if (showSharedHistory) {
      try {
        const res = await fetch('/chat/history', { headers: authHeaders() });
        const data = res.ok ? await res.json() : { messages: [] };
        sharedHistoryCache = data.messages || [];
      } catch {
        sharedHistoryCache = [];
      }
    }
    renderThread();
  };

  form.append(inp, sendBtn, stopBtn, sharedToggleBtn, clearBtn);

  function renderThread() {
    const msgs = showSharedHistory ? sharedHistoryCache.slice(-30) : getPlanetThread(planet.id);
    logEl.innerHTML = '';
    if (!msgs.length) {
      const empty = document.createElement('div');
      empty.className = 'state-box';
      empty.textContent = showSharedHistory
        ? 'No shared BILLU AI conversation history saved yet.'
        : promptsToRender.length
          ? `No messages in ${planet.name} yet. Click a suggestion above or ask a question!`
          : `No messages in ${planet.name} yet. Ask BILLU AI anything below!`;
      logEl.appendChild(empty);
      return;
    }
    msgs.forEach((m, idx) => {
      const isUser = m.role === 'user' || m.role === 'me';
      const bubble = document.createElement('div');
      bubble.className = `bubble ${isUser ? 'me' : 'bot'}`;

      const head = document.createElement('div');
      head.className = 'bubble-head';
      const sender = document.createElement('span');
      sender.className = 'bubble-sender';
      sender.textContent = isUser ? 'You' : showSharedHistory ? '🐱 BILLU AI (Shared)' : `${planet.icon} ${planet.name}`;
      const time = document.createElement('span');
      time.textContent = formatTime(m.ts);
      head.append(sender, time);

      const content = document.createElement('div');
      content.className = 'bubble-body md-content';
      if (isUser) content.textContent = m.content;
      else renderSafeMarkdown(content, m.content);

      const foot = document.createElement('div');
      foot.className = 'bubble-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'mini-btn';
      copy.textContent = 'Copy';
      copy.onclick = () => {
        navigator.clipboard?.writeText(m.content || '');
        showToast('Copied!', 'success', 1400);
      };
      foot.appendChild(copy);

      if (!isUser) {
        if (planet.id === 'mercury' && idx === msgs.length - 1) {
          const expandBtn = document.createElement('button');
          expandBtn.type = 'button';
          expandBtn.className = 'mini-btn';
          expandBtn.textContent = 'Expand answer';
          expandBtn.onclick = () => sendPrompt(`Expand your previous answer in clearer detail: ${msgs[idx - 1]?.content || m.content}`, { overrideLength: 'detailed' });
          foot.appendChild(expandBtn);
        }
        actionButtons.forEach((ab) => {
          const extra = document.createElement('button');
          extra.type = 'button';
          extra.className = 'mini-btn';
          extra.textContent = ab.label;
          extra.onclick = () => ab.onClick(m.content);
          foot.appendChild(extra);
        });
      }

      if (Array.isArray(m.trace) && m.trace.length) {
        bubble.append(head, content, buildTraceDetails(m.trace), foot);
      } else {
        bubble.append(head, content, foot);
      }
      logEl.appendChild(bubble);
    });
    logEl.scrollTop = logEl.scrollHeight;
  }

  async function sendPrompt(textRaw, opts = {}) {
    const clean = String(textRaw || '').trim();
    if (!clean || sending) return;
    sending = true;
    sendBtn.disabled = true;
    stopBtn.classList.remove('hidden');

    const msgs = getPlanetThread(planet.id);
    msgs.push({ role: 'user', content: clean, ts: new Date().toISOString() });
    savePlanetThread(planet.id, msgs);
    renderThread();

    // Live streaming bubble
    const streamBubble = document.createElement('div');
    streamBubble.className = 'bubble bot';
    const streamMd = document.createElement('div');
    streamMd.className = 'bubble-body md-content';
    streamMd.textContent = `${planet.icon} Thinking in ${planet.name}...`;
    streamBubble.appendChild(streamMd);
    logEl.appendChild(streamBubble);
    logEl.scrollTop = logEl.scrollHeight;

    const traceSteps = [];
    let liveTraceEl = null;
    abortCtrl = new AbortController();
    try {
      const reply = await streamPlanetPrompt({
        planetId: planet.id,
        message: clean,
        signal: abortCtrl.signal,
        overrideLength: opts.overrideLength,
        onTrace: (step) => {
          traceSteps.push(step);
          const next = buildTraceDetails(traceSteps, traceSteps.length <= 4);
          if (liveTraceEl) liveTraceEl.replaceWith(next);
          else streamBubble.appendChild(next);
          liveTraceEl = next;
          logEl.scrollTop = logEl.scrollHeight;
        },
        onChunk: (partial) => {
          renderSafeMarkdown(streamMd, partial);
          logEl.scrollTop = logEl.scrollHeight;
        },
      });
      const updated = getPlanetThread(planet.id);
      updated.push({ role: 'assistant', content: reply || '(Empty response)', trace: traceSteps, ts: new Date().toISOString() });
      savePlanetThread(planet.id, updated);
      logPlanetActivity(planet.id, `${planet.name}: ${clean.slice(0, 60)}`);
      renderThread();
      onAssistantReply?.(reply, clean);
    } catch (err) {
      if (err.name === 'AbortError') {
        streamMd.textContent = 'Stopped generation.';
      } else {
        streamMd.textContent = `⚠️ ${err.message}`;
      }
    } finally {
      sending = false;
      sendBtn.disabled = false;
      stopBtn.classList.add('hidden');
      abortCtrl = null;
    }
  }

  function sendCurrent() {
    const val = inp.value.trim();
    if (!val) return;
    inp.value = '';
    drafts.delete(planet.id);
    sendPrompt(val);
  }

  inp.addEventListener('input', () => drafts.set(planet.id, inp.value));
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendCurrent();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sendCurrent();
  });

  root.append(chipsBar, logEl, form);
  container.appendChild(root);
  renderThread();

  return {
    sendPrompt,
    focus: () => inp.focus(),
  };
}
