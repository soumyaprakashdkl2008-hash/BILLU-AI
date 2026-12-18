import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { streamPost } from '../api.js';
import Trace from '../components/Trace.jsx';

const EXAMPLES = [
  'Prepare me for my DBMS exam in 3 weeks and save a plan',
  'I fell behind this week. Adjust my plan and set daily reminders',
  'Find resources for my weakest topic',
];

export default function Agent() {
  const [params] = useSearchParams();
  const [goal, setGoal] = useState(params.get('goal') || '');
  const [events, setEvents] = useState([]);
  const [runId, setRunId] = useState(null);
  const [pending, setPending] = useState(null);
  const [answer, setAnswer] = useState('');
  const [final, setFinal] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const handle = (ev, data) => {
    if (ev === 'run') setRunId(data.runId);
    if (ev === 'trace') setEvents((p) => [...p, data]);
    if (ev === 'interrupt') setPending(data);
    if (ev === 'final') setFinal(data.text);
    if (ev === 'error') setError(data.message);
  };

  const go = async (path, body) => {
    setRunning(true); setError('');
    try { await streamPost(path, body, handle); }
    catch (e) { setError(e.message); }
    finally { setRunning(false); }
  };

  const start = (e) => {
    e.preventDefault();
    setEvents([]); setFinal(''); setPending(null); setRunId(null);
    go('/agent/run', { goal });
  };

  const resume = (value) => {
    setPending(null); setAnswer('');
    go('/agent/resume', { runId, resume: value });
  };

  return (
    <div className="grid lg:grid-cols-5 gap-6">
      <section className="lg:col-span-2 space-y-4">
        <h1 className="text-2xl font-bold">Ask Mentor</h1>
        <form onSubmit={start} className="space-y-3">
          <label className="text-sm font-medium block" htmlFor="goal">What do you want to get done?</label>
          <textarea id="goal" rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} required minLength={3}
            className="w-full rounded-md border border-line bg-white px-3 py-2" placeholder="Prepare me for my DBMS exam in 3 weeks" />
          <button disabled={running || !!pending} className="rounded-md bg-pine hover:bg-pine-dark text-white px-4 py-2 font-medium disabled:opacity-60">
            {running ? 'Working…' : 'Plan and run'}
          </button>
        </form>
        <div className="text-sm text-muted">
          Try:
          <ul className="mt-1 space-y-1">
            {EXAMPLES.map((x) => <li key={x}><button className="underline text-left" onClick={() => setGoal(x)}>{x}</button></li>)}
          </ul>
        </div>

        {pending?.type === 'approval' && (
          <div role="alertdialog" aria-label="Approval needed" className="border-2 border-amber bg-white rounded-md p-4 space-y-3">
            <h2 className="font-semibold">Approve this action?</h2>
            <p className="text-sm">Mentor wants to run <b>{pending.tool}</b>{pending.why ? `: ${pending.why}` : ''}. This changes your saved data.</p>
            <pre className="text-xs bg-paper rounded p-2 max-h-48 overflow-auto">{JSON.stringify(pending.args, null, 2)}</pre>
            <div className="flex gap-2">
              <button onClick={() => resume({ approved: true })} className="rounded-md bg-pine text-white px-3 py-1.5 text-sm font-medium">Approve</button>
              <button onClick={() => resume({ approved: false })} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium">Reject</button>
            </div>
          </div>
        )}

        {pending?.type === 'ask' && (
          <form onSubmit={(e) => { e.preventDefault(); resume(answer); }} className="border-2 border-amber bg-white rounded-md p-4 space-y-3">
            <label htmlFor="ans" className="font-semibold block">{pending.question}</label>
            <input id="ans" required autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} className="w-full rounded-md border border-line px-3 py-2" />
            <button className="rounded-md bg-pine text-white px-3 py-1.5 text-sm font-medium">Send answer</button>
          </form>
        )}

        {error && <p role="alert" className="text-sm text-alert border border-alert rounded-md p-3 bg-white">{error}</p>}
      </section>

      <section className="lg:col-span-3 space-y-5">
        <h2 className="text-lg font-semibold">What Mentor is doing</h2>
        {events.length === 0 ? <p className="text-muted text-sm">Give Mentor a goal. Each step it plans, each tool it calls and what it sees will appear here.</p> : <Trace events={events} />}
        {final && (
          <div className="bg-white border border-line rounded-md p-4">
            <h3 className="font-semibold mb-2">Answer</h3>
            <div className="whitespace-pre-wrap text-sm leading-relaxed max-w-prose">{final}</div>
          </div>
        )}
      </section>
    </div>
  );
}
