import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import db from './db.js';
import { auth } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import memoryRoutes from './routes/memories.js';
import progressRoutes from './routes/progress.js';
import proactiveRoutes from './routes/proactive.js';
import agentRoutes from './routes/agent.js';
import { startJobs } from './jobs/proactive.js';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set. Copy .env.example to .env');

const app = express();
app.use(cors({ origin: (process.env.CLIENT_URL || 'http://localhost:5173').split(',') }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/memories', auth, memoryRoutes);
app.use('/api/progress', auth, progressRoutes);
app.use('/api/proactive', auth, proactiveRoutes);
app.use('/api/agent', auth, agentRoutes);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

startJobs();
const port = process.env.PORT || 4000;
const server = app.listen(port, () => console.log(`Mentor API listening on :${port}`));

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
