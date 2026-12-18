// Knowledge Notes panel module: list with size/date, upload .txt/.md, preview, rename, and delete with confirmation.
import { authHeaders, confirmDialog, formatBytes, showToast } from './ui.js';

export function initNotesPanel({ onCountChange } = {}) {
  const panel = document.getElementById('notes-panel');
  const listEl = document.getElementById('notes-list');
  const uploadInput = document.getElementById('notes-upload-input');
  const uploadBtn = document.getElementById('notes-upload-btn');
  const refreshBtn = document.getElementById('notes-refresh-btn');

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
      retry.onclick = () => fetchNotes();
      box.appendChild(document.createElement('br'));
      box.appendChild(retry);
    }
    listEl.appendChild(box);
  }

  function openPreviewModal(note) {
    const modal = document.getElementById('preview-modal');
    document.getElementById('preview-title').textContent = `📄 ${note.name}`;
    document.getElementById('preview-meta').textContent = `${formatBytes(note.sizeBytes)} · Modified ${new Date(note.modifiedAt).toLocaleString()}`;
    document.getElementById('preview-content').textContent = note.content;
    modal.classList.remove('hidden');
  }

  async function previewNote(name) {
    try {
      const res = await fetch(`/knowledge/file?name=${encodeURIComponent(name)}`, { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load note.');
      openPreviewModal(data);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function renameNote(oldName) {
    const ext = oldName.includes('.') ? oldName.slice(oldName.lastIndexOf('.')) : '.md';
    const nextRaw = window.prompt(`Rename "${oldName}" to (.txt or .md):`, oldName);
    if (!nextRaw) return;
    let newName = nextRaw.trim();
    if (!/\.(txt|md)$/i.test(newName)) newName += ext;
    if (newName === oldName) return;
    try {
      let res = await fetch('/knowledge/rename', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ oldName, newName }),
      });
      if (res.status === 409) {
        const ok = await confirmDialog({
          title: 'Overwrite Note',
          message: `"${newName}" already exists. Replace it?`,
          confirmLabel: 'Replace',
          danger: true,
        });
        if (!ok) return;
        res = await fetch('/knowledge/rename', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ oldName, newName, confirm: true }),
        });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rename failed.');
      showToast(`Renamed to ${data.newName}`, 'success');
      await fetchNotes();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function deleteNote(name) {
    const ok = await confirmDialog({
      title: 'Delete Knowledge Note',
      message: `Permanently delete "${name}" from the knowledge folder?`,
      confirmLabel: 'Delete Note',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch('/knowledge/file', {
        method: 'DELETE',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name, confirm: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete note.');
      showToast(`Deleted "${name}".`, 'success');
      await fetchNotes();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function fetchNotes() {
    setStateBox('Loading knowledge notes...');
    try {
      const res = await fetch('/knowledge', { headers: authHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const details = data.details || (data.files || []).map((name) => ({ name, sizeBytes: 0, modifiedAt: '' }));
      onCountChange?.(details.length);

      if (!details.length) {
        setStateBox('No notes found yet. Upload a .txt or .md study note above!');
        return;
      }

      listEl.innerHTML = '';
      for (const note of details) {
        const card = document.createElement('div');
        card.className = 'mem-item';

        const title = document.createElement('div');
        title.className = 'mem-val';
        title.style.fontWeight = '600';
        title.textContent = `📄 ${note.name}`;

        const meta = document.createElement('div');
        meta.className = 'mem-key';
        const dateStr = note.modifiedAt ? new Date(note.modifiedAt).toLocaleDateString() : '';
        meta.textContent = `${formatBytes(note.sizeBytes)}${dateStr ? ` · ${dateStr}` : ''}`;
        meta.style.marginTop = '3px';

        const actions = document.createElement('div');
        actions.className = 'panel-toolbar';
        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'mini-btn';
        prevBtn.textContent = 'Preview';
        prevBtn.onclick = () => previewNote(note.name);

        const renBtn = document.createElement('button');
        renBtn.type = 'button';
        renBtn.className = 'mini-btn';
        renBtn.textContent = 'Rename';
        renBtn.onclick = () => renameNote(note.name);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mini-btn danger';
        delBtn.textContent = 'Delete';
        delBtn.onclick = () => deleteNote(note.name);

        actions.append(prevBtn, renBtn, delBtn);
        card.append(title, meta, actions);
        listEl.appendChild(card);
      }
    } catch (err) {
      setStateBox(`Could not load notes: ${err.message}`, true);
    }
  }

  async function handleUploadFiles(fileList) {
    for (const file of Array.from(fileList)) {
      if (/\.pdf$/i.test(file.name)) {
        showToast('Knowledge folder indexes .txt and .md files. To ask about a .pdf, attach it directly in Chat using +!', 'info', 4800);
        continue;
      }
      if (!/\.(txt|md)$/i.test(file.name)) {
        showToast(`Unsupported note format "${file.name}". Only .txt and .md are supported.`, 'error');
        continue;
      }
      if (file.size > 2 * 1024 * 1024) {
        showToast(`"${file.name}" is too large (max 2 MB for knowledge notes).`, 'error');
        continue;
      }
      const content = await file.text();
      try {
        let res = await fetch('/knowledge/upload', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ filename: file.name, content }),
        });
        if (res.status === 409) {
          const ok = await confirmDialog({
            title: 'Overwrite Knowledge Note',
            message: `"${file.name}" already exists in knowledge/. Replace it?`,
            confirmLabel: 'Overwrite',
            danger: true,
          });
          if (!ok) continue;
          res = await fetch('/knowledge/upload', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ filename: file.name, content, confirm: true }),
          });
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed.');
        showToast(`Added "${file.name}" to Knowledge Notes.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    await fetchNotes();
  }

  uploadBtn?.addEventListener('click', () => uploadInput?.click());
  refreshBtn?.addEventListener('click', () => fetchNotes());
  uploadInput?.addEventListener('change', (e) => {
    handleUploadFiles(e.target.files);
    uploadInput.value = '';
  });

  return { panel, fetchNotes };
}
