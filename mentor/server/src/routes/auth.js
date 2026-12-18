import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import db from '../db.js';
import { sign, validate } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';

const r = Router();
const creds = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6),
});

r.post('/register', validate(creds), asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (await db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'Email already registered' });
  try {
    const user = await db.prepare('INSERT INTO users(email,password_hash) VALUES(?,?) RETURNING id')
      .get(email, bcrypt.hashSync(password, 10));
    res.json({ token: sign({ id: user.id, email }), email });
  } catch (error) {
    if (error.code === '23505' || error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Email already registered' });
    }
    throw error;
  }
}));

r.post('/login', validate(creds), asyncHandler(async (req, res) => {
  const u = await db.prepare('SELECT * FROM users WHERE email=?').get(req.body.email);
  if (!u || !bcrypt.compareSync(req.body.password, u.password_hash)) return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: sign(u), email: u.email });
}));

export default r;
