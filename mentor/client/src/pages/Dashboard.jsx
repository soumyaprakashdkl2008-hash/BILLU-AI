import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errMsg } from '../api.js';

export function AdherenceBar({ a }) {
  if (!a || a.ratio == null) return <p className="text-sm text-muted">No plan yet. Ask Mentor to build one and your progress will show here.</p>;
  const pct = Math.min(100, Math.round(a.ratio * 100));
  return (
    <div>
      <div className="flex justify-between text-sm mb-1"><span>Plan v{a.version}: {a.logged} of {a.planned} min</span><span className="font-semibold">{pct}%</span></div>
      <div className="h-2.5 bg-line rounded-full overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full ${pct < 70 ? 'bg-amber' : 'bg-pine'}`} style={{ width: `${pct}%` }} />
      </div>
      {pct < 70 && <p className="text-xs text-muted mt-1">Below 70%, so Mentor will suggest a lighter plan.</p>}
    </div>
  );
}

export default function Dashboard() {
  const [feed, setFeed] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.get('/proactive/feed').then((r) => setFeed(r.data)).catch((e) => setErr(errMsg(e)));
  useEffect(() => { load(); }, []);

  const refresh = async () => {
    setBusy(true); setErr('');
    try { await api.post('/proactive/run'); await load(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const dismiss = (id) => api.post(`/proactive/suggestions/${id}/dismiss`).then(load);
  const done = (id) => api.post(`/proactive/reminders/${id}/done`).then(load);

  if (!feed) return <p className="text-muted">{err || 'Loading…'}</p>;
  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold">Today</h1>
        <button onClick={refresh} disabled={busy} className="rounded-md border border-pine text-pine px-3 py-1.5 text-sm font-medium disabled:opacity-60">
          {busy ? 'Checking…' : 'Check in now'}
        </button>
      </div>
      {err && <p role="alert" className="text-alert text-sm">{err}</p>}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">From Mentor</h2>
        {feed.suggestions.length === 0 && <p className="text-sm text-muted">Nothing new. Mentor checks in every morning at 7:00, or press “Check in now”.</p>}
        {feed.suggestions.map((s) => (
          <div key={s.id} className={`bg-white border rounded-md p-4 ${s.kind === 'replan' ? 'border-amber border-2' : 'border-line'}`}>
            <p className="text-sm max-w-prose whitespace-pre-wrap">{s.text}</p>
            <div className="mt-3 flex gap-3 text-sm">
              {s.action_goal && <Link to={`/agent?goal=${encodeURIComponent(s.action_goal)}`} className="rounded-md bg-pine text-white px-3 py-1.5 font-medium">{s.kind === 'replan' ? 'Adjust my plan' : 'Open in Ask Mentor'}</Link>}
              <button onClick={() => dismiss(s.id)} className="underline text-muted">Dismiss</button>
            </div>
          </div>
        ))}
      </section>

      <div className="grid md:grid-cols-2 gap-6">
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">This week</h2>
          <AdherenceBar a={feed.adherence} />
          <h3 className="text-sm font-semibold pt-2">Sessions today</h3>
          {feed.today.length === 0 ? <p className="text-sm text-muted">No sessions planned today.</p> : (
            <ul className="space-y-2">{feed.today.map((i, k) => <li key={k} className="bg-white border border-line rounded-md p-3 text-sm"><b>{i.topic}</b>, {i.minutes} min<div className="text-muted">{i.task}</div></li>)}</ul>
          )}
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Reminders</h2>
          {feed.reminders.length === 0 ? <p className="text-sm text-muted">No reminders. Ask Mentor to set some.</p> : (
            <ul className="space-y-2">{feed.reminders.map((r) => {
              const due = new Date(r.due_at) <= new Date();
              return <li key={r.id} className="bg-white border border-line rounded-md p-3 text-sm flex justify-between gap-3">
                <span><b className={due ? 'text-alert' : ''}>{due ? 'Due now' : new Date(r.due_at).toLocaleString()}</b><br />{r.text}</span>
                <button onClick={() => done(r.id)} className="underline self-start">Done</button>
              </li>;
            })}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
