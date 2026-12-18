import { useEffect, useState } from 'react';
import { api, errMsg } from '../api.js';

const CATS = ['goal', 'preference', 'habit', 'weakness', 'fact'];

export default function Memory() {
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState({ category: 'goal', key: '', value: '' });
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');

  const load = () => api.get('/memories').then((r) => setRows(r.data)).catch((e) => setErr(errMsg(e)));
  useEffect(() => { load(); }, []);

  const wrap = (p) => p.then((r) => { setRows(r.data); setErr(''); }).catch((e) => setErr(errMsg(e)));
  const add = (e) => { e.preventDefault(); wrap(api.post('/memories', draft)).then(() => setDraft({ ...draft, key: '', value: '' })); };
  const save = () => { wrap(api.patch(`/memories/${edit.id}`, { category: edit.category, key: edit.key, value: edit.value })); setEdit(null); };
  const del = (m) => { if (confirm(`Forget "${m.key}"?`)) wrap(api.delete(`/memories/${m.id}`)); };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">What I remember</h1>
        <p className="text-muted text-sm mt-1 max-w-prose">Mentor uses these facts to personalise your plans. Edit anything that is wrong or delete what you do not want kept.</p>
      </div>
      {err && <p role="alert" className="text-alert text-sm">{err}</p>}

      <div className="overflow-x-auto bg-white border border-line rounded-md">
        <table className="w-full text-sm">
          <thead className="text-left text-muted border-b border-line">
            <tr><th className="p-3">Type</th><th className="p-3">Fact</th><th className="p-3">Detail</th><th className="p-3">Where I learned it</th><th className="p-3"></th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="p-4 text-muted">Nothing yet. Chat with Mentor or add a fact below.</td></tr>}
            {rows.map((m) => edit?.id === m.id ? (
              <tr key={m.id} className="border-b border-line bg-paper">
                <td className="p-2"><select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} className="border border-line rounded px-1 py-1">{CATS.map((c) => <option key={c}>{c}</option>)}</select></td>
                <td className="p-2"><input aria-label="Fact" value={edit.key} onChange={(e) => setEdit({ ...edit, key: e.target.value })} className="border border-line rounded px-2 py-1 w-full" /></td>
                <td className="p-2"><input aria-label="Detail" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} className="border border-line rounded px-2 py-1 w-full" /></td>
                <td></td>
                <td className="p-2 whitespace-nowrap"><button onClick={save} className="text-pine font-medium mr-3">Save</button><button onClick={() => setEdit(null)} className="underline">Cancel</button></td>
              </tr>
            ) : (
              <tr key={m.id} className="border-b border-line last:border-0 align-top">
                <td className="p-3">{m.category}</td>
                <td className="p-3 font-medium">{m.key}</td>
                <td className="p-3">{m.value}</td>
                <td className="p-3 text-muted max-w-48">{m.source}</td>
                <td className="p-3 whitespace-nowrap"><button onClick={() => setEdit(m)} className="underline mr-3">Edit</button><button onClick={() => del(m)} className="text-alert underline">Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={add} className="flex flex-wrap gap-2 items-end">
        <label className="text-sm">Type<select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className="block mt-1 border border-line rounded-md px-2 py-2 bg-white">{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="text-sm">Fact<input required value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} placeholder="best_study_time" className="block mt-1 border border-line rounded-md px-3 py-2 bg-white" /></label>
        <label className="text-sm grow">Detail<input required value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} placeholder="Mornings, before 10am" className="block mt-1 w-full border border-line rounded-md px-3 py-2 bg-white" /></label>
        <button className="rounded-md bg-pine text-white px-4 py-2 font-medium">Add fact</button>
      </form>
    </div>
  );
}
