# BILLU AI — Complete Capability Guide & Live Demo Script

> **Project:** BILLU AI (`billu-ai-agent`)  
> **Stack:** Node.js (ES Modules), Express 5, `@google/adk` (`^2.6.0`), `@google/genai`, SQLite (`node:sqlite`), Three.js (`^0.187.0`), Zod, optional Supabase sync.  
> **URL:** `http://localhost:3000/#/solar` (or your LAN link via the navbar **🔗 Share** button).

---

## Part 1: 30-Second Pitch Script (What You Can Read Out Loud)

> *"This is **BILLU AI**, a personal AI assistant designed as an interactive 3D AI Universe rather than an ordinary chat window. Instead of splitting into separate disconnected bots, it connects **one central Google ADK AI brain** and **one shared SQLite memory and session** to **seven specialized planet workspaces**, backed by **200 tools across 17 specialist agents**, **voice input with automatic Gemini audio fallback**, **document/note research**, **Light/Dark/Night eye-comfort themes**, and **multi-device Wi-Fi sharing**."*

---

## Part 2: Complete Capabilities Reference (What BILLU AI Can Do)

### 1. Interactive 3D Solar System Navigation
- **Real-Time 3D Scene (Three.js)**: Custom Sun plasma shader, 8 procedural orbiting planets (`Mercury` through `Neptune`), Saturn shadowed rings, Earth clouds + orbiting Moon, an instanced Asteroid Belt, starfield, and adaptive device quality (`Auto` scales stars/asteroids down automatically on slower devices).
- **Touch & Mouse Precision**: Enlarged invisible raycast colliders make small planets (like Mercury) easy to click or tap on laptops, tablets, and phones; hovering highlights the planet with an accent halo, pointer cursor, slight enlargement, and floating tooltip (`name · purpose`).
- **Cinematic Focus & Return**: Clicking any planet slows its orbit, dims surrounding worlds, smoothly glides the camera to it (or jumps cleanly under **Reduce Motion**), and opens its workspace. You can always return cleanly via **← Return to Solar System**, **`Esc`**, or the browser **Back** button (`#/solar` ↔ `#/planet/<id>`).
- **Accessible Keyboard Selector**: Open **`🪐 Planets ▾`** (`Tab`, `ArrowUp`/`ArrowDown`, `Enter`) or press **`1`–`7`** anytime to jump directly to workspaces.

---

### 2. One Central AI Brain + Seven Specialized Planet Workspaces
All workspaces share your authenticated user identity, profile memory, SQLite database (`data/billu.db`), and ADK conversation session while injecting workspace-specific instructions and tools on the server:

| Key | Planet | Center Role | Capabilities & Tools |
|---|---|---|---|
| `1` | **☿️ Mercury** | **Quick Intelligence Center** | Concise 1–3 sentence mode; 1-click **Calculate**, **Unit Convert**, **Rewrite Crisp**, **Translate**, **Quick Summary**, **Time / Date**; Recent Quick Questions history; **Expand answer** toggle. |
| `2` | **♀️ Venus** | **Personal Intelligence Center** | View, edit, and clear remembered profile fields (`name`, `interests`, `goals`, `learningStyle`, `language`, `currentProjects`); **"Remember about me"** privacy toggle; live **AI Personality Tone** (`warm`, `concise`, `formal`, `coach`), **Explanation Level**, and **Answer Length** controls; Theme/Settings shortcuts. |
| `3` | **🌍 Earth** | **Study Intelligence Center** | Subject tracker with exam countdowns & progress sliders; **AI Study Timetable** generator; **Leitner Spaced-Repetition Flashcards** (`Again` / `Good` / `Easy`); **25-minute Pomodoro timer**; note-grounded **AI Quizzes**; **`Explain simply`** & **`Go deeper`** reply actions. |
| `4` | **♂️ Mars** | **Project & Coding Center** | Create & delete SQLite-backed projects with deadlines; **To Do / Doing / Done** Kanban task board; quick helpers for **Python**, **Java**, **HTML/CSS/JS**, **Debugging**, and **README** drafting (clearly labeled as static engineering assistance—never claims live code execution). |
| `5` | **♃ Jupiter** | **Knowledge & Research Center** | Searches your local `knowledge/` `.txt`/`.md` notes **plus** live public DuckDuckGo web sources; clearly badges local notes vs. verified web sources; **Save Source** bookmarks; **Save to Knowledge Note** button; honestly reports when nothing verified or online is found. |
| `6` | **🪐 Saturn** | **AI Memory Center** | Real categorized **Memory Matrix** (`Personal`, `Interests`, `Goals`, `Learning`, `Projects`, `Conversations`) with search & confirmation-guarded delete (no fabricated memories); plus the **Knowledge Notes Vault** to upload, inspect, summarize, and delete `.txt`/`.md` documents. |
| `7` | **♆ Neptune** | **Creative Intelligence Center** | Pinned **Idea Board** with tags & search/management; creative modes (**Brainstorm**, **Story Starter**, **Content / Reels Ideas**, **Presentation Hook**, **Social Post**); **`+ Save as Idea Card`**; 1-click **`♂️ Send to Mars`** project creation. |
| — | **☀️ Sun · 🪨 Asteroid Belt · ⛢ Uranus** | **Info Cards (`Coming Soon`)** | Clickable 3D info cards displaying real NASA size, Sun distance, day length, moons, and facts cleanly reserved without invented functions. |

---

### 3. Global AI Command Center (`Ctrl+K` / `⌘ Cmd`) & Overview (`🌌 Overview`)
- **Available Everywhere**: Stays reachable on desktop and mobile (`390×844` responsive top bar) across every planet workspace and the Solar System view.
- **Context Locked**: Automatically retains the active planet context when open inside a workspace (`Context locked: ♂️ Mars...`).
- **All-in-One Actions**:
  - Ask context-aware BILLU AI questions with inline **`📎 Attach Doc`** attachments (text, markdown, CSV, JSON, code, PDF, images up to 4 MB).
  - **`+ Save to Notes (.txt/.md)`** directly into `knowledge/`.
  - **`🎤 Voice Input`** dictation directly into the command bar.
  - Instant cross-universe search across **Planets**, **Knowledge Notes**, **Mars Projects/Tasks**, **Saturn Memories**, **Neptune Ideas**, and **Saved Chats**.
- **Universe Overview Dashboard (`🌌 Overview`)**: Shows live real SQLite metrics (Active Workspaces, Projects & Open Tasks, Average Study Progress & Due Flashcards, Memory & Note counts, Saved Ideas, Recently Visited Planets, and Recent Activity timeline).

---

### 4. Built-in Tool Ecosystem (200 Tools in 17 Specialist Agents)
Mounted across 17 specialized ADK sub-agents in `agents/` (`rootAgent` in `agent.js` holds the 10 Memory tools directly and delegates via `transfer_to_agent`):

| # | Specialist Group | Tools | Highlights |
|---|---|---|---|
| 1 | **Memory & Profile** | 10 | Save, get, update, delete (confirm-guarded), list keys, clear, export/import, preferences |
| 2 | **Notes & To-Do** | 15 | Notes CRUD & search, tasks with priority/tags/due dates, daily summary |
| 3 | **Time & Reminders** | 15 | Current time, timezone convert, date diff, countdowns, working days, reminders, age calc |
| 4 | **Math** | 15 | Safe recursive parser (no `eval`), %, ratio, mean/median/mode, std dev, primes, quadratic solver |
| 5 | **Unit Conversion** | 10 | Offline length, weight, temp, volume, speed, area, data size, time, energy, cooking |
| 6 | **Text Utilities** | 20 | Word/char/reading time, case convert, slugify, regex/email/URL extract, diff, readability |
| 7 | **Files (Sandboxed)** | 15 | Strictly sandboxed inside `workspace/` (blocks `..`, `.env`, absolute paths) + zip & CSV/JSON preview |
| 8 | **Data & CSV/JSON** | 20 | Load/preview CSV, stats, filter, sort, group-by, pivot, missing values, correlation, JSON/CSV convert |
| 9 | **Study & Learning** | 15 | Flashcards, quiz helper, spaced repetition, Pomodoro, exam countdown, study timetable, GPA calc |
| 10 | **Productivity & Planning** | 10 | Goal/habit trackers, daily plan, time-blocking, priority/decision matrix, weekly review, focus log |
| 11 | **Finance** | 10 | Expense tracker, budget check, EMI, simple/compound interest, SIP return, split bill, static currency |
| 12 | **Developer Utilities** | 15 | JSON prettify, regex tester, Base64/URL encode, SHA-256, UUID, timestamps, colors, cron explainer, semver |
| 13 | **Web & Research** | 10 | DuckDuckGo search, SSRF-guarded `http/https` page text/link fetch, bookmarks, citations, fact-check log |
| 14 | **Drafting** | 5 | Email templates, formal/informal rewriter, meeting agenda, cover-letter outline, thank-you note |
| 15 | **Wellness** | 5 | BMI calculator (with medical disclaimer), water tracker, sleep log, break reminder, journal prompt |
| 16 | **Knowledge Base** | 5 | Search `knowledge/`, list/add/remove documents (confirm-guarded), document summary |
| 17 | **System Info** | 5 | Strictly read-only app version, tool listings, group inventory, tool stats, `/health` status |

---

### 5. Voice, Themes, Security, Auth & Multi-Device Sharing
- **Voice State Machine (`idle -> listening -> thinking -> speaking`)**:
  - Browser Web `SpeechRecognition` + live mic-level halo reactivity on the 3D Sun.
  - **Automatic Gemini Voice Fallback**: If the browser speech service returns `network` or is unavailable (e.g., embedded/Chromium webviews without Google speech keys), `MediaRecorder` captures in-memory audio only while listening and transcribes it server-side via `POST /voice/transcribe` (never saved to disk).
  - **Read-Aloud (`speechSynthesis`)**: Selectable cat/mentor voice packs, speed controls, and speaker toggle.
- **Themes, Night Mode & Auto-Schedule**:
  - **Light**, **Dark Space**, and live OS **System** themes (`Ctrl+Shift+L`) rendered via `themes.css` variables and `theme-preload.js` (zero flash on reload + cross-tab sync).
  - **Night Mode (`Ctrl+Shift+N`)** with `Low`, `Medium`, and `High` warm low-blue intensities layered cleanly over Light or Dark, plus an **Overnight Auto-Schedule** (e.g. `22:00 – 06:00`).
- **Auth, Security & Persistence**:
  - SQLite (`data/billu.db`) with `scrypt` password hashing, `httpOnly` + `SameSite=Lax` cookies, strict CORS (loopback dev origins allowed, untrusted external origins blocked with HTTP `403`), CSP headers, per-IP rate limiting, **ZIP Backup & Restore**, Admin Operational Logs (`🪵 Logs`), and optional Supabase sync.
- **Responsive Phone Sheet & LAN Sharing**:
  - On phones (`<= 768px`), planet workspaces expand into opaque full-screen touch sheets (`#command-center-btn` stays in the header).
  - Click **`🔗 Share`** to copy `http://localhost:3000/#/solar` or your live Wi-Fi/LAN link (`http://<LAN-IP>:3000/#/solar`).

---

## Part 3: Step-by-Step 4-Minute Live Demo Script

Use this flow to demonstrate BILLU AI smoothly in a presentation or viva:

### Scene 1 — Launch, Sign In & Universe Tour *(0:00 – 0:45)*
1. Open **`http://localhost:3000`** in Chrome/Edge and click **Continue as Soumya (Local)** (or sign in via **Google Quick Sign-In**).
2. Click **Explore 3D Solar** (or drag the canvas) to orbit the Sun, Earth's Moon, Asteroid Belt, and Saturn's rings. Hover over a planet to show the floating glow tooltip.
3. Say: *"Every planet here is not decoration—it's a specialized workspace connected to one central AI brain."*

### Scene 2 — Earth: Study Assistant & Notes *(0:45 – 1:45)*
1. Press **`3`** (or click **Earth**): watch the camera zoom in as other planets dim and **Earth · Study Intelligence Center** opens.
2. Add a subject (e.g. `Machine Learning`, exam `2026-12-28`) to show the live **Next Exam countdown** and progress slider, then flip a card in **🃏 Flashcards** or start **🍅 Pomodoro**.
3. Type/ask in Earth chat:
   > `For this session, remember code NOVA-42 for my DBMS study plan, and summarize my knowledge notes simply.`
   - *Typed fallback if offline:* Show an existing study card/flashcard or preview notes in Saturn.

### Scene 3 — Mars & Cross-Planet Shared Brain (`Earth -> Mars`) *(1:45 – 2:30)*
1. Click **♂️ Mars** in the top switcher bar (or press **`4`**).
2. Show the **Project & Coding Center** Kanban board (`To Do -> Doing -> Done`).
3. Click **`📜 Shared History`** in Mars chat to prove the SQLite history carried over from Earth, toggle back to **Planet View**, and ask:
   > `What study code did I mention on Earth? Also give me 1 Python tip cleanly.`
4. Show BILLU AI recalling **`NOVA-42`** immediately on Mars while switching seamlessly into technical coding mode!

### Scene 4 — Jupiter Research, Neptune Creativity -> Mars & Command Center *(2:30 – 3:30)*
1. Press **`5`** (**Jupiter**): search `data` to show real snippets from `data_science_notes.md` alongside verified web results—highlighting zero fake links.
2. Press **`7`** (**Neptune**): create an idea card (e.g. `Exam Revision Visualizer`) and show **`♂️ Send to Mars`** turning a creative concept into a real Mars project.
3. Press **`Ctrl + K`** to open the **Global AI Command Center**: point out `Context locked`, **`📎 Attach Doc`**, and **`🎤 Voice Input`**.

### Scene 5 — Themes, Night Mode & Sharing *(3:30 – 4:00)*
1. Click **← Return to Solar System** (or press **`Esc`**) to watch the smooth camera return.
2. Toggle **Light / Dark** (`Ctrl + Shift + L`) and **Night Mode** (`Ctrl + Shift + N`) so the UI and 3D Solar System adapt live.
3. Click **`🌌 Overview`** to show live totals across all 7 worlds, then **`🔗 Share`** to show how classmates on the same Wi-Fi can open BILLU AI on their phones/laptops.

---

### Offline / Demo Fallback Prompts (Copy-Paste Ready)
- **Mercury Quick Math/Units**: `Convert 120 km/h to m/s and explain in 2 sentences.`
- **Venus Personalization**: `What preferences do you currently remember about me?`
- **Saturn Memory Check**: `List every real memory currently saved in my profile.`
- **Earth Note Quiz**: `Make a 3-question quiz based strictly on my knowledge notes.`
