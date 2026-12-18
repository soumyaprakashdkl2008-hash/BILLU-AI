import { useState } from 'react';

const META = {
  memory: ['Memory', 'bg-pine'],
  plan: ['Plan', 'bg-ink'],
  ask: ['Question', 'bg-amber'],
  bind: ['Prepared', 'bg-muted'],
  approval: ['Approval', 'bg-amber'],
  tool_call: ['Tool call', 'bg-pine'],
  observation: ['Observation', 'bg-pine'],
  reflection: ['Reflection', 'bg-muted'],
  memory_update: ['Remembered', 'bg-pine'],
  final: ['Answer', 'bg-ink'],
};

function summary(t) {
  switch (t.type) {
    case 'plan': return t.steps ? t.steps.map((s, i) => `${i + 1}. ${s.tool}${s.why ? `, ${s.why}` : ''}`).join('\n') : t.text;
    case 'tool_call': return `${t.tool}${t.why ? `, ${t.why}` : ''}`;
    case 'observation': return `${t.tool}: ${t.ok ? 'worked' : 'failed'}${t.attempts > 1 ? ` after ${t.attempts} attempts` : ''}`;
    case 'approval': return `${t.tool}: ${t.approved ? 'you approved' : 'you rejected'}`;
    case 'ask': return `${t.question} → ${t.answer}`;
    case 'bind': return `${t.tool}: ${t.text}`;
    case 'final': return 'Final answer ready';
    default: return t.text;
  }
}

function detail(t) {
  if (t.type === 'tool_call' || t.type === 'bind') return t.args;
  if (t.type === 'observation') return t.output;
  if (t.items?.length) return t.items;
  return null;
}

export default function Trace({ events }) {
  return (
    <ol className="border-l-2 border-line ml-2 space-y-3">
      {events.map((t, i) => <Row key={i} t={t} />)}
    </ol>
  );
}

function Row({ t }) {
  const [open, setOpen] = useState(false);
  const [label, color] = META[t.type] || [t.type, 'bg-muted'];
  const d = detail(t);
  const failed = t.type === 'observation' && !t.ok;
  return (
    <li className="relative pl-5">
      <span className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ${failed ? 'bg-alert' : color}`} />
      <div className="text-sm">
        <span className="font-semibold">{label}</span>{' '}
        <span className={`whitespace-pre-line ${failed ? 'text-alert' : 'text-muted'}`}>{summary(t)}</span>
        {d != null && (
          <button onClick={() => setOpen(!open)} className="ml-2 text-xs underline text-pine" aria-expanded={open}>
            {open ? 'Hide details' : 'Show details'}
          </button>
        )}
      </div>
      {open && (
        <pre className="mt-1 text-xs bg-white border border-line rounded-md p-2 overflow-x-auto">
          {typeof d === 'string' ? d : JSON.stringify(d, null, 2)}
        </pre>
      )}
    </li>
  );
}
