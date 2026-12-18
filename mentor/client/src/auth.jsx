import { createContext, useContext, useState } from 'react';
import { api } from './api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [email, setEmail] = useState(localStorage.getItem('email'));
  const signIn = async (mode, creds) => {
    const { data } = await api.post(`/auth/${mode}`, creds);
    localStorage.setItem('token', data.token);
    localStorage.setItem('email', data.email);
    setEmail(data.email);
  };
  const signOut = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('email');
    setEmail(null);
  };
  return <Ctx.Provider value={{ email, signIn, signOut }}>{children}</Ctx.Provider>;
}
