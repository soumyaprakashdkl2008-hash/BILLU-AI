import { useEffect, useState } from 'react';
import { api, errMsg } from '../api.js';
import { AdherenceBar } from './Dashboard.jsx';

const key = (i) => `${i.date}|${i.topic}|${i.minutes}|${i.task}`;

function PlanDiff({ plans }) {
  const [a, b] = [plans[1], plans[0]]; // previous, latest
  if (!b) return <p className="text-sm text-muted">No plan saved yet. Ask Mentor to “build and save a plan”.</p>;
  const prev = new Set((a?.items || []).map(key));
  const next = new Set(b.items.map(key));
  const col = (p, other, mark) => (
    <div className="bg-white border border-line rounded-md p-3">
      <h3 className="font-semibold text-sm mb-2">v{p.version} {p.status === 'active' ? '(active)' : ''}</h3>
      <ul className="space-y-1 text-sm">
        {p.items.map((i, k) => (
          <li key={k} className={!other.has(key(i)) ? `${mark} rounded px-1` : 'px-1'}>
            <span className="text-muted">{i.date}</span> {i.topic}, {i.minutes} min
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="grid md:grid-cols-2 gap-4">
      {a ? col(a, next, 'bg-alert/10 line-through') : <p className="text-sm text-muted">Only one version so far.</p>}
      {col(b, prev, 'bg-pine/15')}
    </div>
  );
}

export default function Progress() {
  const [data, setData] = useState({ logs: [], adherence: null });
  const [plans, setPlans] = useState([]);
  const [f, setF] = useState({ topic: '', minutes: 30, score: '' });
  const [err, setErr] = useState('');

  const load = () => Promise.all([api.get('/progress'), api.get('/progress/plans')])
    .then(([p, pl]) => { setData(p.data); setPlans(pl.data); }).catch((e) => setErr(errMsg(e)));
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    try {
      await api.post('/progress', { topic: f.topic, minutes: Number(f.minutes), ...(f.score !== '' && { score: Number(f.score) }) });
      setF({ topic: '', minutes: 30, score: '' }); setErr(''); load();
    } catch (x) { setErr(errMsg(x)); }
  };

  const byDay = {};
  data.logs.forEach((l) => { byDay[l.date] = (byDay[l.date] || 0) + l.minutes; });
  const days = Object.entries(byDay).sort().slice(-14);
  const max = Math.max(60, ...days.map(([, m]) => m));

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Progress</h1>
      {err && <p role="alert" className="text-alert text-sm">{err}</p>}
      <AdherenceBar a={data.adherence} />

      <form onSubmit={add} className="flex flex-wrap gap-2 items-end">
        <label className="text-sm grow">Topic studied<input required value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} placeholder="Normalization" className="block mt-1 w-full border border-line rounded-md px-3 py-2 bg-white" /></label>
        <label className="text-sm">Minutes<input type="number" min={1} required value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className="block mt-1 w-24 border border-line rounded-md px-3 py-2 bg-white" /></label>
        <label className="text-sm">Quiz score (optional)<input type="number" min={0} max={100} value={f.score} onChange={(e) => setF({ ...f, score: e.target.value })} className="block mt-1 w-28 border border-line rounded-md px-3 py-2 bg-white" /></label>
        <button className="rounded-md bg-pine text-white px-4 py-2 font-medium">Log session</button>
      </form>

      <section>
        <h2 className="text-lg font-semibold mb-3">Minutes per day</h2>
        {days.length === 0 ? <p className="text-sm text-muted">Log your first session to see your trend.</p> : (
          <div className="flex items-end gap-2 h-40 bg-white border border-line rounded-md p-3 overflow-x-auto">
            {days.map(([d, m]) => (
              <div key={d} className="flex flex-col items-center justify-end h-full min-w-8" title={`${d}: ${m} min`}>
                <span className="text-xs text-muted">{m}</span>
                <div className="w-6 bg-pine rounded-t" style={{ height: `${(m / max) * 85}%` }} />
                <span className="text-[10px] text-muted mt-1">{d.slice(5)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">How your plan changed</h2>
        <PlanDiff plans={plans} />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Recent sessions</h2>
        <ul className="bg-white border border-line rounded-md divide-y divide-line">
          {data.logs.length === 0 && <li className="p-3 text-sm text-muted">No sessions yet.</li>}
          {data.logs.slice(0, 15).map((l) => (
            <li key={l.id} className="p-3 text-sm flex justify-between gap-3">
              <span><b>{l.topic}</b>, {l.minutes} min{l.score != null && `, score ${l.score}`}<span className="text-muted"> on {l.date}</span></span>
              <button onClick={() => api.delete(`/progress/${l.id}`).then(load)} className="underline text-muted">Delete</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
