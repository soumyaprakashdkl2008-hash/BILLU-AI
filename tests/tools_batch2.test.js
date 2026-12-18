import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { notesTools } from '../tools/notes.js';
import { timeTools } from '../tools/time.js';
import { mathTools } from '../tools/math.js';
import { unitTools } from '../tools/units.js';
import { textTools } from '../tools/text.js';
import { DATA_DIR } from '../tools/_store.js';

const mapTools = (arr) => Object.fromEntries(arr.map((t) => [t.name, t]));
const call = (tool, args = {}) => tool.runAsync({ args, toolContext: {} });

test('Batch 2 tool group counts are exact (15 + 15 + 15 + 10 + 20 = 75)', () => {
  assert.equal(notesTools.length, 15);
  assert.equal(timeTools.length, 15);
  assert.equal(mathTools.length, 15);
  assert.equal(unitTools.length, 10);
  assert.equal(textTools.length, 20);
});

test('Notes & To-Do tools (all 15) CRUD, tags, priority, due dates, summary, and confirm guards', async () => {
  const n = mapTools(notesTools);
  const storePath = path.join(DATA_DIR, 'notes_todos.json');
  const hadFile = fs.existsSync(storePath);
  const origContent = hadFile ? fs.readFileSync(storePath, 'utf8') : null;

  try {
    const addedNote = await call(n.add_note, {
      title: 'ML Syllabus',
      content: 'Linear regression and decision trees',
      tags: ['Study'],
    });
    assert.equal(addedNote.status, 'success');
    const noteId = addedNote.result.id;

    const listedNotes = await call(n.list_notes, { limit: 10 });
    assert.ok(listedNotes.result.some((x) => x.id === noteId));

    const edited = await call(n.edit_note, { id: noteId, content: 'Linear regression, trees, and SVM' });
    assert.match(edited.result.content, /SVM/);

    const tagged = await call(n.add_note_tag, { id: noteId, tag: 'Exam' });
    assert.ok(tagged.result.tags.includes('exam'));

    const byTag = await call(n.list_notes_by_tag, { tag: 'exam' });
    assert.ok(byTag.result.some((x) => x.id === noteId));

    const searched = await call(n.search_notes, { query: 'regression' });
    assert.ok(searched.result.some((x) => x.id === noteId));

    const task1 = await call(n.add_task, { title: 'Revise pandas', priority: 'low', dueDate: '2020-01-01' });
    assert.equal(task1.status, 'success');
    const taskId = task1.result.id;

    const prio = await call(n.prioritize_task, { id: taskId, priority: 'high' });
    assert.equal(prio.result.priority, 'high');

    const overdue = await call(n.list_overdue_tasks);
    assert.ok(overdue.result.overdue.some((t) => t.id === taskId));

    const dueUpd = await call(n.set_task_due_date, { id: taskId, dueDate: '2026-12-31' });
    assert.equal(dueUpd.result.dueDate, '2026-12-31');

    const pending = await call(n.list_tasks, { filter: 'pending' });
    assert.ok(pending.result.some((t) => t.id === taskId));

    const summary = await call(n.daily_notes_todo_summary);
    assert.ok(summary.result.totalNotes >= 1);
    assert.ok(summary.result.pendingCount >= 1);

    const completed = await call(n.complete_task, { id: taskId });
    assert.equal(completed.result.done, true);

    const delNoteGuard = await call(n.delete_note, { id: noteId });
    assert.equal(delNoteGuard.status, 'confirmation_required');
    const delNoteOk = await call(n.delete_note, { id: noteId, confirm: true });
    assert.equal(delNoteOk.status, 'success');

    const delTaskGuard = await call(n.delete_task, { id: taskId });
    assert.equal(delTaskGuard.status, 'confirmation_required');
    const delTaskOk = await call(n.delete_task, { id: taskId, confirm: true });
    assert.equal(delTaskOk.status, 'success');
  } finally {
    if (hadFile) fs.writeFileSync(storePath, origContent, 'utf8');
    else if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  }
});

test('Time & Reminders tools (all 15)', async () => {
  const t = mapTools(timeTools);
  const storePath = path.join(DATA_DIR, 'reminders.json');
  const hadFile = fs.existsSync(storePath);
  const origContent = hadFile ? fs.readFileSync(storePath, 'utf8') : null;

  try {
    const nowRes = await call(t.get_current_datetime, { timeZone: 'UTC' });
    assert.equal(nowRes.status, 'success');
    assert.equal(nowRes.result.timeZone, 'UTC');

    const tzRes = await call(t.convert_timezone, { dateTime: '2026-12-18T12:00:00Z', toTimeZone: 'Asia/Kolkata' });
    assert.equal(tzRes.status, 'success');
    assert.match(tzRes.result.formatted, /5:30/);

    const diffRes = await call(t.date_difference, { startDate: '2026-01-01', endDate: '2026-01-11' });
    assert.equal(diffRes.result.days, 10);
    assert.equal(diffRes.result.hours, 240);

    const addRes = await call(t.add_days_to_date, { date: '2026-01-01', days: 31 });
    assert.equal(addRes.result.date, '2026-02-01');

    const wdRes = await call(t.get_weekday, { date: '2026-12-18' });
    assert.equal(wdRes.result.weekday, 'Friday');

    const cdRes = await call(t.countdown_to_date, { targetDate: '2026-12-25', fromDate: '2026-12-18' });
    assert.equal(cdRes.result.daysLeft, 7);
    assert.equal(cdRes.result.isPast, false);

    const workRes = await call(t.count_working_days, { startDate: '2026-12-14', endDate: '2026-12-20' });
    assert.equal(workRes.result.workingDays, 5);

    const rem = await call(t.create_reminder, { text: 'Submit assignment', dueAt: '2026-12-20T09:00:00Z' });
    assert.equal(rem.status, 'success');
    const remList = await call(t.list_reminders);
    assert.ok(remList.result.some((r) => r.id === rem.result.id));

    const delRemGuard = await call(t.delete_reminder, { id: rem.result.id });
    assert.equal(delRemGuard.status, 'confirmation_required');
    const delRemOk = await call(t.delete_reminder, { id: rem.result.id, confirm: true });
    assert.equal(delRemOk.status, 'success');

    const rec = await call(t.create_recurring_reminder, { text: 'Drink water', frequency: 'daily', time: '09:00' });
    assert.equal(rec.status, 'success');
    const recList = await call(t.list_recurring_reminders);
    assert.ok(recList.result.some((r) => r.id === rec.result.id));

    const delRecGuard = await call(t.delete_recurring_reminder, { id: rec.result.id });
    assert.equal(delRecGuard.status, 'confirmation_required');
    const delRecOk = await call(t.delete_recurring_reminder, { id: rec.result.id, confirm: true });
    assert.equal(delRecOk.status, 'success');

    const wkRes = await call(t.get_week_number, { date: '2026-01-01' });
    assert.equal(wkRes.result.week, 1);

    const ageRes = await call(t.calculate_age, { birthDate: '2000-05-10', asOfDate: '2026-05-15' });
    assert.deepEqual(ageRes.result, { years: 26, months: 0, days: 5 });
  } finally {
    if (hadFile) fs.writeFileSync(storePath, origContent, 'utf8');
    else if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  }
});

test('Math tools (all 15, >= 2 cases each)', async () => {
  const m = mapTools(mathTools);

  assert.equal((await call(m.calculate_expression, { expression: '2 + 3 * (4 - 1)^2' })).result, 29);
  assert.equal((await call(m.calculate_expression, { expression: '10 / 0' })).status, 'error');

  assert.equal((await call(m.calculate_percentage, { mode: 'percent_of', a: 25, b: 200 })).result, 50);
  assert.equal((await call(m.calculate_percentage, { mode: 'percent_change', a: 100, b: 125 })).result, 25);

  assert.equal((await call(m.simplify_ratio, { values: [12, 18] })).result.formatted, '2:3');
  assert.equal((await call(m.simplify_ratio, { values: [10, 20, 30] })).result.formatted, '1:2:3');

  const avg1 = await call(m.compute_averages, { numbers: [1, 2, 2, 3, 7] });
  assert.equal(avg1.result.mean, 3);
  assert.equal(avg1.result.median, 2);
  assert.deepEqual(avg1.result.mode, [2]);
  const avg2 = await call(m.compute_averages, { numbers: [10, 20, 30, 40] });
  assert.equal(avg2.result.median, 25);

  const sd1 = await call(m.compute_std_dev, { numbers: [2, 4, 4, 4, 5, 5, 7, 9] });
  assert.equal(sd1.result.stdDev, 2);
  const sd2 = await call(m.compute_std_dev, { numbers: [5], sample: true });
  assert.equal(sd2.status, 'error');

  assert.equal((await call(m.check_prime, { n: 29 })).result.isPrime, true);
  assert.equal((await call(m.check_prime, { n: 27 })).result.isPrime, false);

  assert.equal((await call(m.compute_gcd, { numbers: [24, 36] })).result, 12);
  assert.equal((await call(m.compute_gcd, { numbers: [14, 21, 35] })).result, 7);

  assert.equal((await call(m.compute_lcm, { numbers: [4, 6] })).result, 12);
  assert.equal((await call(m.compute_lcm, { numbers: [3, 5, 6] })).result, 30);

  assert.equal((await call(m.compute_factorial, { n: 0 })).result, 1);
  assert.equal((await call(m.compute_factorial, { n: 5 })).result, 120);

  assert.equal((await call(m.compute_power_root, { mode: 'power', base: 2, exponentOrDegree: 10 })).result, 1024);
  assert.equal((await call(m.compute_power_root, { mode: 'root', base: 27, exponentOrDegree: 3 })).result, 3);

  assert.equal((await call(m.round_number, { value: 3.14159, decimals: 2 })).result, 3.14);
  assert.equal((await call(m.round_number, { value: 3.14159, decimals: 2, mode: 'ceil' })).result, 3.15);

  assert.equal((await call(m.number_to_words, { number: 42 })).result, 'forty-two');
  assert.equal((await call(m.number_to_words, { number: 0 })).result, 'zero');

  assert.equal((await call(m.convert_base, { value: '255', fromBase: 10, toBase: 16 })).result, 'FF');
  assert.equal((await call(m.convert_base, { value: '1010', fromBase: 2, toBase: 10 })).result, '10');

  const rn1 = await call(m.random_number, { min: 1, max: 10, integer: true });
  assert.ok(Number.isInteger(rn1.result) && rn1.result >= 1 && rn1.result <= 10);
  const rn2 = await call(m.random_number, { min: 5, max: 1, integer: true });
  assert.equal(rn2.status, 'error');

  const q1 = await call(m.solve_quadratic, { a: 1, b: -5, c: 6 });
  assert.equal(q1.result.type, 'two_real');
  assert.deepEqual(q1.result.roots, [3, 2]);
  const q2 = await call(m.solve_quadratic, { a: 1, b: 0, c: 1 });
  assert.equal(q2.result.type, 'complex');
});

test('Unit Conversion tools (all 10, >= 2 cases each)', async () => {
  const u = mapTools(unitTools);

  assert.ok(Math.abs((await call(u.convert_length, { value: 1, from: 'km', to: 'm' })).result - 1000) < 1e-6);
  assert.ok(Math.abs((await call(u.convert_length, { value: 12, from: 'in', to: 'ft' })).result - 1) < 1e-6);

  assert.ok(Math.abs((await call(u.convert_weight, { value: 2, from: 'kg', to: 'g' })).result - 2000) < 1e-6);
  assert.ok(Math.abs((await call(u.convert_weight, { value: 16, from: 'oz', to: 'lb' })).result - 1) < 1e-6);

  assert.equal((await call(u.convert_temperature, { value: 100, from: 'C', to: 'F' })).result, 212);
  assert.equal((await call(u.convert_temperature, { value: 0, from: 'C', to: 'K' })).result, 273.15);

  assert.equal((await call(u.convert_volume, { value: 2, from: 'l', to: 'ml' })).result, 2000);
  assert.ok(Math.abs((await call(u.convert_volume, { value: 4, from: 'qt', to: 'gal' })).result - 1) < 1e-6);

  assert.ok(Math.abs((await call(u.convert_speed, { value: 36, from: 'kmh', to: 'mps' })).result - 10) < 1e-6);
  assert.ok(Math.abs((await call(u.convert_speed, { value: 10, from: 'mps', to: 'kmh' })).result - 36) < 1e-6);

  assert.equal((await call(u.convert_area, { value: 1, from: 'hectare', to: 'sqm' })).result, 10000);
  assert.equal((await call(u.convert_area, { value: 1, from: 'sqkm', to: 'hectare' })).result, 100);

  assert.equal((await call(u.convert_data_size, { value: 1, from: 'GB', to: 'MB' })).result, 1024);
  assert.equal((await call(u.convert_data_size, { value: 2048, from: 'B', to: 'KB' })).result, 2);

  assert.equal((await call(u.convert_time_unit, { value: 2, from: 'hr', to: 'min' })).result, 120);
  assert.equal((await call(u.convert_time_unit, { value: 1, from: 'week', to: 'day' })).result, 7);

  assert.equal((await call(u.convert_energy, { value: 1, from: 'kJ', to: 'J' })).result, 1000);
  assert.equal((await call(u.convert_energy, { value: 1, from: 'kWh', to: 'Wh' })).result, 1000);

  assert.ok(Math.abs((await call(u.convert_cooking_measure, { value: 3, from: 'tsp', to: 'tbsp' })).result - 1) < 1e-3);
  assert.ok(Math.abs((await call(u.convert_cooking_measure, { value: 1, from: 'cup', to: 'ml' })).result - 236.588) < 1e-3);
});

test('Text Utilities tools (all 20, >= 2 cases each)', async () => {
  const tx = mapTools(textTools);

  assert.deepEqual((await call(tx.count_words_chars, { text: 'hi there' })).result, {
    words: 2, characters: 8, charactersNoSpaces: 7, lines: 1,
  });
  assert.deepEqual((await call(tx.count_words_chars, { text: '' })).result, {
    words: 0, characters: 0, charactersNoSpaces: 0, lines: 0,
  });

  assert.deepEqual((await call(tx.count_sentences, { text: 'One. Two!\n\nThree?' })).result, {
    sentences: 3, paragraphs: 2,
  });
  assert.deepEqual((await call(tx.count_sentences, { text: '' })).result, { sentences: 0, paragraphs: 0 });

  assert.equal((await call(tx.estimate_reading_time, { text: 'word '.repeat(200), wpm: 200 })).result.minutes, 1);
  assert.equal((await call(tx.estimate_reading_time, { text: '' })).result.minutes, 0);

  assert.equal((await call(tx.convert_case, { text: 'hello world', style: 'camel' })).result, 'helloWorld');
  assert.equal((await call(tx.convert_case, { text: 'Hello World', style: 'snake' })).result, 'hello_world');

  assert.equal((await call(tx.slugify_text, { text: 'Hello, Data Science!' })).result, 'hello-data-science');
  assert.equal((await call(tx.slugify_text, { text: '  Node 24 Release  ' })).result, 'node-24-release');

  assert.equal((await call(tx.remove_duplicate_lines, { text: 'a\nb\na' })).result, 'a\nb');
  assert.equal((await call(tx.remove_duplicate_lines, { text: 'A\na', caseSensitive: false })).result, 'A');

  assert.equal((await call(tx.sort_lines, { text: 'b\na\nc', order: 'asc' })).result, 'a\nb\nc');
  assert.equal((await call(tx.sort_lines, { text: 'b\na\nc', order: 'desc' })).result, 'c\nb\na');

  assert.equal((await call(tx.find_replace_text, { text: 'foo bar foo', find: 'foo', replace: 'baz' })).result, 'baz bar baz');
  assert.equal((await call(tx.find_replace_text, { text: 'Cat cat', find: 'cat', replace: 'dog', caseSensitive: false })).result, 'dog dog');

  assert.deepEqual((await call(tx.extract_emails, { text: 'Mail a@b.com or c@d.org' })).result, ['a@b.com', 'c@d.org']);
  assert.deepEqual((await call(tx.extract_emails, { text: 'none here' })).result, []);

  assert.deepEqual((await call(tx.extract_urls, { text: 'See https://example.com and http://a.b' })).result, ['https://example.com', 'http://a.b']);
  assert.deepEqual((await call(tx.extract_urls, { text: 'plain text' })).result, []);

  assert.deepEqual((await call(tx.extract_numbers, { text: 'temp -3.5 and 42' })).result, [-3.5, 42]);
  assert.deepEqual((await call(tx.extract_numbers, { text: 'no digits' })).result, []);

  assert.equal((await call(tx.remove_extra_spaces, { text: '  a   b\t\tc  ' })).result, 'a b c');
  assert.equal((await call(tx.remove_extra_spaces, { text: 'x\n\n\n\ny' })).result, 'x\n\ny');

  assert.equal((await call(tx.reverse_text, { text: 'abc' })).result, 'cba');
  assert.equal((await call(tx.reverse_text, { text: 'one two three', byWords: true })).result, 'three two one');

  assert.equal((await call(tx.check_palindrome, { text: 'Race car' })).result.isPalindrome, true);
  assert.equal((await call(tx.check_palindrome, { text: 'hello' })).result.isPalindrome, false);

  const rd1 = await call(tx.readability_score, { text: 'The cat sat on the mat. It was a fat cat.' });
  assert.equal(rd1.status, 'success');
  assert.equal(rd1.result.sentences, 2);
  const rd2 = await call(tx.readability_score, { text: 'Simple words work.' });
  assert.equal(rd2.result.words, 3);

  const kf1 = await call(tx.keyword_frequency, { text: 'data science data model data', topN: 2 });
  assert.equal(kf1.result[0].word, 'data');
  assert.equal(kf1.result[0].count, 3);
  const kf2 = await call(tx.keyword_frequency, { text: 'x a b', topN: 5 });
  assert.equal(kf2.result.length, 0);

  assert.equal((await call(tx.truncate_text, { text: 'Hello World!', maxLength: 8 })).result, 'Hello...');
  assert.equal((await call(tx.truncate_text, { text: 'Short', maxLength: 10 })).result, 'Short');

  const df1 = await call(tx.text_diff, { textA: 'a\nb', textB: 'b\nc' });
  assert.deepEqual(df1.result, { removed: ['a'], added: ['c'] });
  const df2 = await call(tx.text_diff, { textA: 'same', textB: 'same' });
  assert.deepEqual(df2.result, { removed: [], added: [] });

  assert.equal((await call(tx.title_case, { text: 'a tale of two cities' })).result, 'A Tale of Two Cities');
  assert.equal((await call(tx.title_case, { text: 'learning python in practice' })).result, 'Learning Python in Practice');

  assert.equal((await call(tx.format_bullet_list, { items: 'apple, banana' })).result, '- apple\n- banana');
  assert.equal((await call(tx.format_bullet_list, { items: 'first\nsecond', numbered: true })).result, '1. first\n2. second');
});
