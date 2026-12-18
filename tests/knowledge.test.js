import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chunkText, searchKnowledge } from '../knowledge.js';

function makeTempKnowledgeDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'billu-kb-'));
  fs.writeFileSync(
    path.join(dir, 'ml_notes.md'),
    '# Evaluation Metrics\n\nFor imbalanced datasets, use Precision, Recall, and F1-score instead of raw accuracy.\n\n# Preprocessing\n\nAlways fit scalers only on the training split to avoid data leakage.',
    'utf-8'
  );
  fs.writeFileSync(
    path.join(dir, 'todo.txt'),
    'Build the churn prediction dashboard in Python using scikit-learn.',
    'utf-8'
  );
  return dir;
}

test('chunkText splits long documents into readable chunks', () => {
  const chunks = chunkText('Paragraph one.\n\nParagraph two.\n\nParagraph three.', 25);
  assert.ok(chunks.length >= 2);
});

test('searchKnowledge finds relevant passages from .md and .txt files', () => {
  const dir = makeTempKnowledgeDir();
  try {
    const res = searchKnowledge('imbalanced precision recall', { knowledgeDir: dir });
    assert.equal(res.found, true);
    assert.equal(res.matches[0].file, 'ml_notes.md');
    assert.match(res.matches[0].excerpt, /Precision, Recall/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('searchKnowledge reports clearly when nothing relevant is found', () => {
  const dir = makeTempKnowledgeDir();
  try {
    const res = searchKnowledge('quantum astrophysics black hole', { knowledgeDir: dir });
    assert.equal(res.found, false);
    assert.equal(res.matches.length, 0);
    assert.match(res.message, /Nothing relevant found/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
