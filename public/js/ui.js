// Shared accessible UI helpers: XSS-safe escaping, safe Markdown rendering, toasts, and confirmation modal.

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTime(isoOrMs) {
  try {
    return new Date(isoOrMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function showToast(message, type = 'info', durationMs = 3400) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), durationMs);
}

/** Accessible in-page confirmation modal replacing native window.confirm. */
export function confirmDialog({ title = 'Confirm Action', message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'modal-card small';

    const head = document.createElement('div');
    head.className = 'modal-head';
    const h3 = document.createElement('h3');
    h3.textContent = title;
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'mini-btn';
    closeX.textContent = '×';
    closeX.setAttribute('aria-label', 'Close confirmation');
    head.append(h3, closeX);

    const body = document.createElement('div');
    body.className = 'modal-body';
    const p = document.createElement('p');
    p.style.margin = '0';
    p.textContent = message;
    body.appendChild(p);

    const foot = document.createElement('div');
    foot.className = 'modal-foot';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'pill-btn';
    cancelBtn.textContent = 'Cancel';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = danger ? 'stop-btn' : 'send-btn';
    okBtn.textContent = confirmLabel;

    foot.append(cancelBtn, okBtn);
    card.append(head, body, foot);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);

    const done = (val) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') done(false);
    };
    document.addEventListener('keydown', onKey);
    cancelBtn.onclick = () => done(false);
    closeX.onclick = () => done(false);
    okBtn.onclick = () => done(true);
    backdrop.onclick = (e) => {
      if (e.target === backdrop) done(false);
    };
    okBtn.focus();
  });
}

function renderInlineMarkdown(escapedLine) {
  let s = escapedLine;
  // Clean simple LaTeX delimiters so math like $12 \times 25$ reads cleanly
  s = s.replace(/\$\$([^$]+)\$\$/g, '<code>$1</code>');
  s = s.replace(/\$([^$\n]{1,60})\$/g, (_m, expr) => `<code>${expr.replace(/\\times/g, '×').replace(/\\div/g, '÷')}</code>`);
  // Inline code
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold and italic (avoid matching math like "12 * 25 = 300")
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w*])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
  // Links with http/https validation
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);">${label}</a>`;
  });
  return s;
}

/**
 * Render Markdown text into a DOM element safely (all raw HTML escaped first to prevent XSS).
 */
export function renderSafeMarkdown(container, rawText) {
  container.innerHTML = '';
  const text = String(rawText ?? '').replace(/\r\n/g, '\n');
  const segments = text.split(/(```[a-zA-Z0-9_-]*\n[\s\S]*?```)/g);

  for (const seg of segments) {
    if (!seg) continue;
    const fence = seg.match(/^```([a-zA-Z0-9_-]*)\n([\s\S]*?)```$/);
    if (fence) {
      const lang = fence[1] || 'code';
      const codeText = fence[2].replace(/\n$/, '');
      const wrap = document.createElement('div');
      wrap.className = 'code-block-wrap';

      const head = document.createElement('div');
      head.className = 'code-block-head';
      const langSpan = document.createElement('span');
      langSpan.textContent = lang;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'mini-btn';
      copyBtn.textContent = 'Copy code';
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(codeText);
          showToast('Code copied!', 'success', 1800);
        } catch {
          showToast('Could not copy code.', 'error');
        }
      };
      head.append(langSpan, copyBtn);

      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeText;
      pre.appendChild(code);
      wrap.append(head, pre);
      container.appendChild(wrap);
      continue;
    }

    const block = document.createElement('div');
    const lines = seg.split('\n');
    let html = '';
    let inList = false;
    let listTag = 'ul';

    const closeList = () => {
      if (inList) {
        html += `</${listTag}>`;
        inList = false;
      }
    };

    for (const rawLine of lines) {
      const escaped = escapeHtml(rawLine);
      const heading = escaped.match(/^(#{1,3})\s+(.+)$/);
      const ulMatch = escaped.match(/^\s*[-*]\s+(.+)$/);
      const olMatch = escaped.match(/^\s*\d+\.\s+(.+)$/);

      if (heading) {
        closeList();
        const lvl = heading[1].length;
        html += `<h${lvl}>${renderInlineMarkdown(heading[2])}</h${lvl}>`;
      } else if (ulMatch) {
        if (!inList || listTag !== 'ul') {
          closeList();
          listTag = 'ul';
          inList = true;
          html += '<ul>';
        }
        html += `<li>${renderInlineMarkdown(ulMatch[1])}</li>`;
      } else if (olMatch) {
        if (!inList || listTag !== 'ol') {
          closeList();
          listTag = 'ol';
          inList = true;
          html += '<ol>';
        }
        html += `<li>${renderInlineMarkdown(olMatch[1])}</li>`;
      } else {
        closeList();
        if (escaped.trim() === '') {
          html += '';
        } else {
          html += `<p>${renderInlineMarkdown(escaped)}</p>`;
        }
      }
    }
    closeList();
    block.innerHTML = html;
    container.appendChild(block);
  }
}

export function authHeaders(extra = {}) {
  return { ...extra };
}
