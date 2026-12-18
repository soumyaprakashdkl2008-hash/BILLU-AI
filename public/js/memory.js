// Memory panel module: view, add, edit, delete (with confirmation), export, and clear user profile memory.
import { authHeaders, confirmDialog, showToast } from './ui.js';

export function initMemoryPanel({ onProfileUpdated } = {}) {
  const panel = document.getElementById('memory-panel');
  const listEl = document.getElementById('memory-list');
  const addForm = document.getElementById('memory-add-form');
  const addKeyInput = document.getElementById('mem-add-key');
  const addValInput = document.getElementById('mem-add-val');
  const exportBtn = document.getElementById('mem-export-btn');
  const clearBtn = document.getElementById('mem-clear-btn');
  const toggleAddBtn = document.getElementById('mem-toggle-add-btn');

  let currentProfile = {};

  function setStateBox(text, isErr = false) {
    listEl.innerHTML = '';
    const box = document.createElement('div');
    box.className = `state-box ${isErr ? 'err' : ''}`;
    box.textContent = text;
    if (isErr) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'mini-btn';
      retry.style.marginTop = '8px';
      retry.textContent = 'Retry';
      retry.onclick = () => fetchProfile();
      box.appendChild(document.createElement('br'));
      box.appendChild(retry);
    }
    listEl.appendChild(box);
  }

  function renderProfile(profile) {
    currentProfile = profile || {};
    onProfileUpdated?.(currentProfile);
    const entries = Object.entries(currentProfile).filter(([k]) => k !== 'account_provider');
    const filled = entries.filter(([, v]) => String(v ?? '').trim() !== '');

    if (!entries.length || !filled.length) {
      setStateBox('Nothing saved in memory yet. Click "+ Add Detail" or tell BILLU AI about yourself in Chat!');
      return;
    }

    listEl.innerHTML = '';
    for (const [k, v] of entries) {
      const valStr = String(v ?? '').trim();
      const card = document.createElement('div');
      card.className = 'mem-item';

      const head = document.createElement('div');
      head.className = 'mem-item-head';
      const keySpan = document.createElement('span');
      keySpan.className = 'mem-key';
      keySpan.textContent = k;

      const actions = document.createElement('div');
      actions.className = 'mem-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'mini-btn';
      editBtn.textContent = 'Edit';
      editBtn.setAttribute('aria-label', `Edit ${k}`);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn danger';
      delBtn.textContent = 'Delete';
      delBtn.setAttribute('aria-label', `Delete ${k}`);

      actions.append(editBtn, delBtn);
      head.append(keySpan, actions);

      const valDiv = document.createElement('div');
      valDiv.className = 'mem-val';
      valDiv.textContent = valStr || '—';

      editBtn.onclick = () => {
        valDiv.innerHTML = '';
        const inp = document.createElement('input');
        inp.className = 'form-input';
        inp.value = valStr;
        inp.setAttribute('aria-label', `New value for ${k}`);
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.gap = '6px';
        row.style.marginTop = '6px';
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'mini-btn';
        save.textContent = 'Save';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'mini-btn';
        cancel.textContent = 'Cancel';
        cancel.onclick = () => renderProfile(currentProfile);
        save.onclick = () => saveField(k, inp.value);
        inp.onkeydown = (e) => {
          if (e.key === 'Enter') saveField(k, inp.value);
          if (e.key === 'Escape') renderProfile(currentProfile);
        };
        row.append(save, cancel);
        valDiv.append(inp, row);
        inp.focus();
      };

      delBtn.onclick = async () => {
        const ok = await confirmDialog({
          title: 'Delete Memory Field',
          message: `Remove "${k}" from BILLU AI's memory?`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await fetch(`/profile/field/${encodeURIComponent(k)}?confirm=true`, {
            method: 'DELETE',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ confirm: true }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not delete field.');
          renderProfile(data.profile);
          showToast(`Deleted "${k}".`, 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      };

      card.append(head, valDiv);
      listEl.appendChild(card);
    }
  }

  async function saveField(key, value) {
    try {
      const res = await fetch('/profile/field', {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ key, value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save field.');
      renderProfile(data.profile);
      showToast(`Saved "${key}".`, 'success');
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    }
  }

  async function fetchProfile() {
    setStateBox('Loading remembered details...');
    try {
      const res = await fetch('/profile', { headers: authHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      renderProfile(data);
    } catch (err) {
      setStateBox(`Could not load memory: ${err.message}`, true);
    }
  }

  async function clearAllMemory(skipConfirm = false) {
    if (!skipConfirm) {
      const ok = await confirmDialog({
        title: 'Clear All Memory',
        message: 'Clear everything BILLU AI remembers about you? This cannot be undone.',
        confirmLabel: 'Clear All Memory',
        danger: true,
      });
      if (!ok) return false;
    }
    try {
      const res = await fetch('/profile/clear', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ confirm: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not clear memory.');
      renderProfile(data.profile);
      showToast('Memory cleared.', 'success');
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    }
  }

  toggleAddBtn?.addEventListener('click', () => {
    const hidden = addForm.classList.toggle('hidden');
    if (!hidden) addKeyInput.focus();
  });

  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const k = addKeyInput.value.trim();
    const v = addValInput.value.trim();
    if (!k || !v) return showToast('Enter both a field name and value.', 'error');
    if (await saveField(k, v)) {
      addKeyInput.value = '';
      addValInput.value = '';
      addForm.classList.add('hidden');
    }
  });

  exportBtn?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(currentProfile, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'billu-memory-profile.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported profile memory JSON.', 'success');
  });

  clearBtn?.addEventListener('click', () => clearAllMemory(false));

  return {
    panel,
    fetchProfile,
    renderProfile,
    clearAllMemory,
    getProfile: () => currentProfile,
  };
}
