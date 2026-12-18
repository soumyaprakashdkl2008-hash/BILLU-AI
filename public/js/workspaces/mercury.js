// Mercury: Quick Intelligence Center — fast Q&A, quick math/units/rewrite/translate/summarize commands & compact chat.
import { mountPlanetChat } from './aiClient.js';

const RECENT_KEY = 'billu_mercury_recent_v1';

function loadRecent() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') || [];
  } catch {
    return [];
  }
}

function saveRecent(q) {
  const clean = String(q || '').trim();
  if (!clean) return;
  const list = [clean, ...loadRecent().filter((x) => x !== clean)].slice(0, 6);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {}
}

export async function mountMercuryWorkspace(planet, container) {
  container.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'pw-grid mercury-layout';

  // Left: Quick-access command dock & recent history
  const toolsCard = document.createElement('section');
  toolsCard.className = 'pw-card mercury-card';
  toolsCard.innerHTML = `
    <div class="pw-card-head">
      <h4>⚡ Quick Command Deck</h4>
      <span class="pw-pill-tag">1–3 Sentence Mode</span>
    </div>
    <p class="pw-muted">Click any fast tool to run a concise prompt immediately:</p>
  `;

  const actionGrid = document.createElement('div');
  actionGrid.className = 'pw-quick-actions';

  const quickInp = document.createElement('input');
  quickInp.className = 'form-input';
  quickInp.placeholder = 'Optional text, formula, or value (e.g. 25 kg to lbs, or draft text)...';
  quickInp.setAttribute('aria-label', 'Quick command operand or text');

  const commands = [
    ['🧮 Calculate', (v) => `Calculate accurately in 1 line: ${v || '(145 * 12) / 3 + sqrt(144)'}`],
    ['📐 Unit Convert', (v) => `Convert concisely: ${v || '75 kilometers per hour to meters per second and miles per hour'}`],
    ['✏️ Rewrite Crisp', (v) => `Rewrite clearly and concisely in 2 options: ${v || 'i am writing to ask when our data science assignment deadline is?'}`],
    ['🌐 Translate', (v) => `Translate cleanly into Hindi and English with pronunciation if helpful: ${v || 'Welcome to our cosmic AI workspace!'}`],
    ['📝 Quick Summary', (v) => `Summarize in 2 crisp bullet points: ${v || 'What is overfitting and how do cross-validation and regularization prevent it?'}`],
    ['⏱ Time / Date', (v) => `Give current UTC vs IST vs Tokyo date/time details concisely: ${v || 'now'}`],
  ];

  let chatCtrl = null;
  commands.forEach(([label, buildPrompt]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn mercury-cmd-btn';
    btn.textContent = label;
    btn.onclick = () => {
      const prompt = buildPrompt(quickInp.value.trim());
      saveRecent(prompt);
      renderRecent();
      chatCtrl?.sendPrompt(prompt, { overrideLength: 'short' });
    };
    actionGrid.appendChild(btn);
  });

  const recentBox = document.createElement('div');
  recentBox.className = 'pw-recent-list';
  function renderRecent() {
    recentBox.innerHTML = '';
    const hdr = document.createElement('div');
    hdr.className = 'pw-subhead';
    hdr.textContent = 'Recent Quick Questions';
    recentBox.appendChild(hdr);
    const items = loadRecent();
    if (!items.length) {
      const empty = document.createElement('small');
      empty.className = 'pw-muted';
      empty.textContent = 'Your latest fast queries will appear here for 1-click re-ask.';
      recentBox.appendChild(empty);
      return;
    }
    items.forEach((txt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pw-recent-chip';
      b.textContent = txt.length > 70 ? `${txt.slice(0, 67)}...` : txt;
      b.title = txt;
      b.onclick = () => chatCtrl?.sendPrompt(txt, { overrideLength: 'short' });
      recentBox.appendChild(b);
    });
  }

  toolsCard.append(quickInp, actionGrid, recentBox);
  renderRecent();

  // Right: Compact Quick AI Chat
  const chatCard = document.createElement('section');
  chatCard.className = 'pw-card mercury-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);

  grid.append(toolsCard, chatCard);
  container.appendChild(grid);

  chatCtrl = mountPlanetChat({
    container: chatMount,
    planet,
    compact: true,
    placeholder: 'Ask a fast question in Mercury (short 1–3 sentence answers)...',
    onAssistantReply: (_reply, userPrompt) => {
      saveRecent(userPrompt);
      renderRecent();
    },
  });
}
