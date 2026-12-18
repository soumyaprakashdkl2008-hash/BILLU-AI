import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Agent from './pages/Agent.jsx';
import Memory from './pages/Memory.jsx';
import Progress from './pages/Progress.jsx';

const link = ({ isActive }) =>
  `px-3 py-1.5 rounded-md text-sm font-medium ${isActive ? 'bg-pine text-white' : 'text-ink hover:bg-white'}`;

function Shell({ children }) {
  const { email, signOut } = useAuth();
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-paper sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-4 flex-wrap">
          <span className="font-display text-xl font-bold text-pine mr-2">Mentor</span>
          <nav className="flex gap-1 flex-wrap">
            <NavLink to="/" end className={link}>Today</NavLink>
            <NavLink to="/agent" className={link}>Ask Mentor</NavLink>
            <NavLink to="/memory" className={link}>What I remember</NavLink>
            <NavLink to="/progress" className={link}>Progress</NavLink>
          </nav>
          <div className="ml-auto text-sm text-muted flex items-center gap-3">
            <span className="hidden sm:inline">{email}</span>
            <button onClick={signOut} className="underline">Sign out</button>
          </div>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-6">{children}</main>
    </div>
  );
}

export default function App() {
  const { email } = useAuth();
  if (!email) return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/agent" element={<Agent />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
