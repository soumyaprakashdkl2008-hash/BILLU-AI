// Admin-only Logs screen module: filterable table of tool calls, errors, auth, and request timings.
import { confirmDialog, showToast } from './ui.js';

export function initAdminLogs() {
  const modal = document.getElementById('logs-modal');
  const tableWrap = document.getElementById('logs-table-wrap');
  const statsRow = document.getElementById('logs-stats');
  const levelSel = document.getElementById('logs-level-filter');
  const catSel = document.getElementById('logs-category-filter');
  const refreshBtn = document.getElementById('logs-refresh-btn');
  const clearBtn = document.getElementById('logs-clear-btn');
  const closeBtn = document.getElementById('logs-close-btn');

  async function fetchLogs() {
    tableWrap.innerHTML = '<div class="state-box">Loading operational logs...</div>';
    const params = new URLSearchParams();
    if (levelSel?.value) params.set('level', levelSel.value);
    if (catSel?.value) params.set('category', catSel.value);
    params.set('limit', '120');

    try {
      const res = await fetch(`/admin/logs?${params.toString()}`, { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const sum = data.summary || {};
      statsRow.textContent = `Total: ${sum.total || 0} · Tool calls: ${sum.toolCalls || 0} · Errors: ${sum.errors || 0} · Avg time: ${sum.avgDurationMs ?? 0} ms`;

      if (!data.logs?.length) {
        tableWrap.innerHTML = '<div class="state-box">No log entries match this filter yet.</div>';
        return;
      }

      tableWrap.innerHTML = '';
      for (const row of data.logs) {
        const card = document.createElement('div');
        card.className = 'mem-item';
        const head = document.createElement('div');
        head.className = 'mem-item-head';
        const title = document.createElement('strong');
        title.textContent = `[${String(row.level).toUpperCase()}] ${row.category}${row.tool_name ? ` · ${row.tool_name}` : ''}${row.action ? ` (${row.action})` : ''}`;
        if (row.level === 'error') title.style.color = 'var(--danger)';
        const meta = document.createElement('span');
        meta.style.fontSize = '11px';
        meta.style.color = 'var(--subtle)';
        meta.textContent = `${row.duration_ms}ms · ${row.user_id} · ${new Date(row.created_at).toLocaleTimeString()}`;
        head.append(title, meta);
        card.appendChild(head);

        if (row.detail) {
          const det = document.createElement('div');
          det.className = 'mem-val';
          det.textContent = row.detail;
          card.appendChild(det);
        }
        tableWrap.appendChild(card);
      }
    } catch (err) {
      tableWrap.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'state-box err';
      box.textContent = `Could not load logs: ${err.message}`;
      tableWrap.appendChild(box);
    }
  }

  refreshBtn?.addEventListener('click', fetchLogs);
  levelSel?.addEventListener('change', fetchLogs);
  catSel?.addEventListener('change', fetchLogs);
  closeBtn?.addEventListener('click', () => modal?.classList.add('hidden'));

  clearBtn?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Clear Operational Logs',
      message: 'Delete all recorded server and tool logs from SQLite?',
      confirmLabel: 'Clear Logs',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch('/admin/logs', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not clear logs.');
      showToast('Operational logs cleared.', 'success');
      fetchLogs();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  return {
    open: () => {
      modal?.classList.remove('hidden');
      fetchLogs();
    },
    close: () => modal?.classList.add('hidden'),
  };
}
