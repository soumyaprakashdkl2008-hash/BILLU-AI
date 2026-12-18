import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { errMsg } from '../api.js';

export default function Login() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try { await signIn(mode, f); nav('/'); }
    catch (x) { setErr(errMsg(x)); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen grid md:grid-cols-2">
      <div className="bg-pine text-white p-10 flex flex-col justify-end">
        <h1 className="text-5xl font-bold leading-tight max-w-md">A study coach that remembers you.</h1>
        <p className="mt-4 max-w-md text-white/80">Mentor keeps your exam dates, weak topics and habits, plans your week, and re-plans when life gets in the way.</p>
      </div>
      <form onSubmit={submit} className="p-10 flex flex-col justify-center gap-4 max-w-md w-full mx-auto">
        <h2 className="text-2xl font-semibold">{mode === 'login' ? 'Sign in' : 'Create your account'}</h2>
        <label className="text-sm font-medium">Email
          <input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2" />
        </label>
        <label className="text-sm font-medium">Password (6+ characters)
          <input type="password" required minLength={6} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2" />
        </label>
        {err && <p role="alert" className="text-sm text-alert">{err}</p>}
        <button disabled={busy} className="rounded-md bg-pine hover:bg-pine-dark text-white py-2 font-medium disabled:opacity-60">
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
        <button type="button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')} className="text-sm underline text-muted text-left">
          {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}
