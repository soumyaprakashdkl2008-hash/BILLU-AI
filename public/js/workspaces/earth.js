// Earth: Study Intelligence Center — subjects & exam countdowns, study planner, spaced-repetition flashcards, quizzes & Pomodoro.
import { authHeaders, confirmDialog, showToast } from '../ui.js';
import { mountPlanetChat } from './aiClient.js';
import { computeDaysUntilExam, scheduleNextFlashcardReview } from './earthLogic.js';

export async function mountEarthWorkspace(planet, container) {
  container.innerHTML = '';

  const statsStrip = document.createElement('div');
  statsStrip.className = 'earth-stats-strip';

  const tabsBar = document.createElement('div');
  tabsBar.className = 'pw-subtabs';
  const tabs = [
    ['subjects', '📚 Subjects & Exams'],
    ['flashcards', '🃏 Flashcards'],
    ['pomodoro', '⏱ Pomodoro & Quiz'],
  ];
  let activeTab = 'subjects';

  const leftBody = document.createElement('div');
  leftBody.className = 'pw-card earth-card';
  const chatCard = document.createElement('div');
  chatCard.className = 'pw-card earth-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);

  const mainGrid = document.createElement('div');
  mainGrid.className = 'pw-grid earth-grid';

  const leftWrap = document.createElement('div');
  leftWrap.className = 'pw-col-stack';
  leftWrap.append(statsStrip, tabsBar, leftBody);
  mainGrid.append(leftWrap, chatCard);
  container.appendChild(mainGrid);

  let subjects = [];
  let flashcards = [];
  let currentCardIdx = 0;
  let cardFlipped = false;

  async function refreshStudyData() {
    try {
      const [subRes, fcRes] = await Promise.all([
        fetch('/universe/items?kind=earth_subject', { headers: authHeaders() }),
        fetch('/universe/items?kind=earth_flashcard', { headers: authHeaders() }),
      ]);
      subjects = subRes.ok ? (await subRes.json()).items || [] : [];
      flashcards = fcRes.ok ? (await fcRes.json()).items || [] : [];
    } catch {
      subjects = []; flashcards = [];
    }
    renderStats();
    renderActiveTab();
  }

  function renderStats() {
    const nowIso = new Date().toISOString();
    const due = flashcards.filter((c) => !c.data?.nextReviewAt || c.data.nextReviewAt <= nowIso).length;
    const avgProg = subjects.length
      ? Math.round(subjects.reduce((a, s) => a + Number(s.data?.progressPct || 0), 0) / subjects.length)
      : 0;
    const upcoming = subjects
      .map((s) => computeDaysUntilExam(s.data?.examDate))
      .filter((d) => d !== null && d >= 0)
      .sort((a, b) => a - b)[0];

    statsStrip.innerHTML = '';
    [
      ['Subjects', String(subjects.length)],
      ['Next Exam', upcoming !== undefined ? `${upcoming} day(s)` : 'Not set'],
      ['Cards Due', `${due} / ${flashcards.length}`],
      ['Avg Progress', `${avgProg}%`],
    ].forEach(([lbl, val]) => {
      const c = document.createElement('div');
      c.className = 'earth-stat-pill';
      const s = document.createElement('span'); s.textContent = lbl;
      const b = document.createElement('strong'); b.textContent = val;
      c.append(s, b);
      statsStrip.appendChild(c);
    });
  }

  function renderTabs() {
    tabsBar.innerHTML = '';
    tabs.forEach(([id, lbl]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pw-tab${activeTab === id ? ' active' : ''}`;
      b.setAttribute('data-tab', id);
      b.textContent = lbl;
      b.onclick = () => {
        activeTab = id;
        renderTabs();
        renderActiveTab();
      };
      tabsBar.appendChild(b);
    });
  }

  let chatCtrl = null;

  function renderActiveTab() {
    leftBody.innerHTML = '';
    if (activeTab === 'subjects') {
      const form = document.createElement('form');
      form.className = 'pw-inline-form';
      const subjInp = document.createElement('input');
      subjInp.className = 'form-input';
      subjInp.placeholder = 'Subject name (e.g. Data Science / DBMS)';
      subjInp.required = true;
      const dateInp = document.createElement('input');
      dateInp.type = 'date';
      dateInp.className = 'form-input';
      dateInp.value = '2026-12-28';
      const addBtn = document.createElement('button');
      addBtn.type = 'submit';
      addBtn.className = 'mini-btn';
      addBtn.textContent = '+ Add Subject';
      form.append(subjInp, dateInp, addBtn);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const name = subjInp.value.trim();
        if (!name) return;
        const r = await fetch('/universe/items', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            kind: 'earth_subject',
            title: name,
            data: { examDate: dateInp.value || '', progressPct: 0, topics: '' },
          }),
        });
        if (r.ok) {
          subjInp.value = '';
          showToast(`Added subject "${name}".`, 'success');
          refreshStudyData();
        }
      };

      const planBtn = document.createElement('button');
      planBtn.type = 'button';
      planBtn.className = 'primary-btn';
      planBtn.style.margin = '8px 0';
      planBtn.textContent = '📅 Generate AI Study Timetable from My Subjects';
      planBtn.onclick = () => {
        const list = subjects.length
          ? subjects.map((s) => `${s.title} (exam: ${s.data?.examDate || 'TBD'}, ${s.data?.progressPct || 0}% done)`).join('; ')
          : 'Data Science, Statistics, Machine Learning, SQL';
        chatCtrl?.sendPrompt(`Build a realistic daily study timetable prioritized by exam dates and current progress for: ${list}. Keep it practical!`);
      };

      const listEl = document.createElement('div');
      listEl.className = 'pw-list-scroll';
      if (!subjects.length) {
        const emp = document.createElement('div');
        emp.className = 'state-box';
        emp.textContent = 'No study subjects saved yet. Add your exam subjects above!';
        listEl.appendChild(emp);
      } else {
        subjects.forEach((subj) => {
          const item = document.createElement('div');
          item.className = 'mem-item';
          const top = document.createElement('div');
          top.className = 'mem-item-head';
          const title = document.createElement('strong');
          title.textContent = subj.title;
          const days = computeDaysUntilExam(subj.data?.examDate);
          const badge = document.createElement('span');
          badge.className = 'pw-pill-tag';
          badge.textContent = days === null ? 'No date' : days === 0 ? 'Exam Today!' : days > 0 ? `${days}d left` : 'Completed';
          top.append(title, badge);

          const progRow = document.createElement('div');
          progRow.className = 'pw-prog-row';
          const rng = document.createElement('input');
          rng.type = 'range'; rng.min = '0'; rng.max = '100'; rng.step = '5';
          rng.value = String(subj.data?.progressPct || 0);
          const pct = document.createElement('span');
          pct.textContent = `${rng.value}%`;
          rng.oninput = () => { pct.textContent = `${rng.value}%`; };
          rng.onchange = async () => {
            await fetch('/universe/items', {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                id: subj.id,
                kind: 'earth_subject',
                title: subj.title,
                data: { ...subj.data, progressPct: Number(rng.value) },
              }),
            });
            refreshStudyData();
          };
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'mini-btn danger';
          delBtn.textContent = 'Delete';
          delBtn.onclick = async () => {
            const ok = await confirmDialog({ title: 'Delete Subject', message: `Remove "${subj.title}"?`, confirmLabel: 'Delete', danger: true });
            if (!ok) return;
            await fetch(`/universe/items/${encodeURIComponent(subj.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() });
            refreshStudyData();
          };
          progRow.append(rng, pct, delBtn);
          item.append(top, progRow);
          listEl.appendChild(item);
        });
      }
      leftBody.append(form, planBtn, listEl);
    }

    if (activeTab === 'flashcards') {
      const form = document.createElement('form');
      form.className = 'pw-inline-form';
      const frontInp = document.createElement('input');
      frontInp.className = 'form-input'; frontInp.placeholder = 'Question / Term'; frontInp.required = true;
      const backInp = document.createElement('input');
      backInp.className = 'form-input'; backInp.placeholder = 'Answer / Explanation'; backInp.required = true;
      const addBtn = document.createElement('button');
      addBtn.type = 'submit'; addBtn.className = 'mini-btn'; addBtn.textContent = '+ Card';
      form.append(frontInp, backInp, addBtn);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const r = await fetch('/universe/items', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            kind: 'earth_flashcard',
            title: frontInp.value.trim(),
            data: { front: frontInp.value.trim(), back: backInp.value.trim(), box: 1, nextReviewAt: new Date().toISOString() },
          }),
        });
        if (r.ok) {
          frontInp.value = ''; backInp.value = '';
          showToast('Flashcard saved!', 'success');
          refreshStudyData();
        }
      };

      const deckWrap = document.createElement('div');
      deckWrap.className = 'pw-flashcard-stage';
      if (!flashcards.length) {
        const emp = document.createElement('div');
        emp.className = 'state-box';
        emp.textContent = 'No flashcards yet. Add a card above or ask Earth AI to generate quiz cards from your notes!';
        deckWrap.appendChild(emp);
      } else {
        const card = flashcards[currentCardIdx % flashcards.length];
        const cardBtn = document.createElement('button');
        cardBtn.type = 'button';
        cardBtn.className = 'pw-flashcard';
        cardBtn.textContent = cardFlipped ? `💡 ${card.data?.back || ''}` : `❓ ${card.data?.front || card.title}`;
        cardBtn.onclick = () => {
          cardFlipped = !cardFlipped;
          renderActiveTab();
        };

        const controls = document.createElement('div');
        controls.className = 'pw-quick-actions';
        [['again', 'Again'], ['good', 'Good'], ['easy', 'Easy']].forEach(([rating, lbl]) => {
          const rBtn = document.createElement('button');
          rBtn.type = 'button';
          rBtn.className = 'mini-btn';
          rBtn.textContent = `${lbl} (Box ${card.data?.box || 1})`;
          rBtn.onclick = async () => {
            const nextData = scheduleNextFlashcardReview(card.data, rating);
            await fetch('/universe/items', {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ id: card.id, kind: 'earth_flashcard', title: card.title, data: nextData }),
            });
            cardFlipped = false;
            currentCardIdx = (currentCardIdx + 1) % flashcards.length;
            showToast(`Scheduled next review in Box ${nextData.box}.`, 'info', 1600);
            refreshStudyData();
          };
          controls.appendChild(rBtn);
        });
        const delCard = document.createElement('button');
        delCard.type = 'button';
        delCard.className = 'mini-btn danger';
        delCard.textContent = 'Delete Card';
        delCard.onclick = async () => {
          const ok = await confirmDialog({ title: 'Delete Flashcard', message: 'Remove this flashcard?', confirmLabel: 'Delete', danger: true });
          if (!ok) return;
          await fetch(`/universe/items/${encodeURIComponent(card.id)}?confirm=true`, { method: 'DELETE', headers: authHeaders() });
          cardFlipped = false;
          refreshStudyData();
        };
        controls.appendChild(delCard);
        deckWrap.append(cardBtn, controls);
      }
      leftBody.append(form, deckWrap);
    }

    if (activeTab === 'pomodoro') {
      const box = document.createElement('div');
      box.className = 'pw-col-stack';
      let secondsLeft = 25 * 60;
      let timerId = null;

      const clockDisp = document.createElement('div');
      clockDisp.className = 'pomo-clock';
      const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      clockDisp.textContent = `🍅 ${fmt(secondsLeft)}`;

      const row = document.createElement('div');
      row.className = 'pw-quick-actions';
      const startBtn = document.createElement('button');
      startBtn.type = 'button'; startBtn.className = 'mini-btn'; startBtn.textContent = '▶ Start Focus (25m)';
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button'; resetBtn.className = 'mini-btn'; resetBtn.textContent = '↺ Reset';
      startBtn.onclick = () => {
        if (timerId) {
          clearInterval(timerId); timerId = null; startBtn.textContent = '▶ Resume';
        } else {
          startBtn.textContent = '⏸ Pause';
          timerId = setInterval(() => {
            secondsLeft = Math.max(0, secondsLeft - 1);
            clockDisp.textContent = `🍅 ${fmt(secondsLeft)}`;
            if (secondsLeft === 0) {
              clearInterval(timerId); timerId = null;
              showToast('Pomodoro focus block finished! Time for a 5-minute break.', 'success', 4500);
            }
          }, 1000);
        }
      };
      resetBtn.onclick = () => {
        if (timerId) { clearInterval(timerId); timerId = null; }
        secondsLeft = 25 * 60;
        startBtn.textContent = '▶ Start Focus (25m)';
        clockDisp.textContent = `🍅 ${fmt(secondsLeft)}`;
      };
      row.append(startBtn, resetBtn);

      const quizBtn = document.createElement('button');
      quizBtn.type = 'button'; quizBtn.className = 'primary-btn';
      quizBtn.textContent = '🧪 Generate 5-Question Quiz From My Notes';
      quizBtn.onclick = () => chatCtrl?.sendPrompt('Check my knowledge notes first and generate a 5-question interactive quiz (with answers at the end). If my notes do not cover anything, ask me what topic to quiz!');

      box.append(clockDisp, row, quizBtn);
      leftBody.appendChild(box);
    }
  }

  renderTabs();
  refreshStudyData();

  chatCtrl = mountPlanetChat({
    container: chatMount,
    planet,
    placeholder: 'Ask a study question, request a quiz, or upload notes to cite...',
    actionButtons: [
      { label: 'Explain simply', onClick: (prev) => chatCtrl?.sendPrompt(`Explain this much more simply using an everyday analogy: ${prev.slice(0, 400)}`) },
      { label: 'Go deeper', onClick: (prev) => chatCtrl?.sendPrompt(`Go deeper into the math/mechanism behind this: ${prev.slice(0, 400)}`, { overrideLength: 'detailed' }) },
    ],
  });
}
