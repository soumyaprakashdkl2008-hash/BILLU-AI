# Mentor: a personal study-coach agent

Mentor remembers each student's goals, habits and weak topics, builds study plans, nudges them every morning, and re-plans when they fall behind.

**Problem.** Students get generic study advice that ignores their exam dates, weak topics and habits, and generic assistants forget them between chats.

**Solution.** A LangGraph agent that plans, calls tools, reflects, asks for approval before risky actions, and keeps long-term memory the user can view, edit and delete.

## Agent architecture

```
Goal ─► load (memory + progress) ─► planner ─┬─► ask (interrupt) ─► planner
                                             └─► bind ─► approval (interrupt) ─► executor ─► reflector ─┐
                                                              ▲                                          │
                                                              └──────── next step / replan on failure ◄──┘
                                                                                                         ▼
                                                                         finalize (answer + memory extraction)
```

| Node | Job |
|---|---|
| load | Reads memories, 14 days of progress, active plan |
| planner | LLM returns a JSON plan (max 6 steps) or a clarifying question |
| ask | Pauses with `interrupt()` when essential info (e.g. exam date) is missing |
| bind | Generates arguments for `replace_plan` / `schedule_reminder` after earlier observations exist |
| approval | Pauses with `interrupt()` before any risky tool. Approve or reject in the UI |
| executor | Zod-validates args, runs the tool, retries 3x with exponential backoff |
| reflector | Judges each observation. Falls back (search down), replans once (other failures) or continues |
| finalize | Writes the answer and saves durable facts to memory |

**Tools:** `memory_read`, `memory_write`, `progress_log`, `calendar_planner` (calculator), `web_search` (Tavily), and the risky ones that need approval: `schedule_reminder`, `replace_plan`, `delete_memory`.

**Proactive behaviour.** A `node-cron` job runs daily at 07:00: it writes a personalised daily nudge and, if logged minutes are under 70% of planned minutes, adds a "re-plan" suggestion. Re-planning still goes through the agent, so saving the new plan needs your approval. The plan page shows v1 to v2 diffs.

**Requirement checklist:** plan then execute then result; 7 tools (5 real APIs/DB/calculator); step trace UI over SSE; retries, fallback and ask-user; approval for risky actions; DB-backed memory with a view/edit/delete page; proactive suggestions; progress tracking and plan adaptation. API key is only in `server/.env`.

## Run locally

Requires Node 20+.

```bash
# backend
cd server && cp .env.example .env     # set GEMINI_API_KEY and JWT_SECRET (TAVILY_API_KEY optional)
npm install && npm run dev            # http://localhost:4000

# frontend (new terminal)
cd client && cp .env.example .env
npm install && npm run dev            # http://localhost:5173
```

Get a free Gemini key at https://aistudio.google.com/apikey and a Tavily key at https://tavily.com (optional; without it `web_search` fails and the agent shows its fallback).

## Deploy

- **Backend (Render/Railway):** root `server`, build `npm install`, start `npm start`. Env: `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `TAVILY_API_KEY`, `CLIENT_URL=<your frontend URL>`. SQLite lives in `DB_PATH`, so attach a persistent disk and set `DB_PATH=/data/mentor.db`; free tiers without a disk reset data on restart.
- **Frontend (Vercel/Netlify):** root `client`, build `npm run build`, output `dist`. Env: `VITE_API_URL=<backend URL>/api`. Add a rewrite of all paths to `/index.html` for React Router.
- Paused runs (waiting for approval) are held in memory, so they are lost if the backend restarts mid-run. Swap `MemorySaver` in `server/src/agent/graph.js` for a database checkpointer for production.

## Demo script (3-5 min)

1. Sign up, go to **Ask Mentor**, send "Prepare me for my DBMS exam in 3 weeks and save a plan". Answer the exam-date question. Show the trace.
2. Approve the `replace_plan` modal. Show the plan saved.
3. Open **What I remember**, edit one fact, delete another.
4. In **Progress**, log a small session, then press **Check in now** on **Today**. Click "Adjust my plan", approve, and show the v1 to v2 diff.

## Structure

```
client/  React + Vite + Tailwind (pages: Login, Today, Ask Mentor, Memory, Progress)
server/  Express, JWT, bcrypt, Zod, SQLite
  src/agent/   graph.js (LangGraph), tools.js, run.js (streaming)
  src/routes/  auth, agent (SSE), memories, progress, proactive
  src/jobs/    proactive.js (cron)
```
