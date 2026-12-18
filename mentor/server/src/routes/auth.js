import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import db from '../db.js';
import { sign, validate } from '../middleware/auth.js';

const r = Router();
const creds = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6),
});

r.post('/register', validate(creds), (req, res) => {
  const { email, password } = req.body;
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'Email already registered' });
  const id = db.prepare('INSERT INTO users(email,password_hash) VALUES(?,?)').run(email, bcrypt.hashSync(password, 10)).lastInsertRowid;
  res.json({ token: sign({ id, email }), email });
});

r.post('/login', validate(creds), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(req.body.email);
  if (!u || !bcrypt.compareSync(req.body.password, u.password_hash)) return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: sign(u), email: u.email });
});

export default r;
