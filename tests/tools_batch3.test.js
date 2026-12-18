import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileTools } from '../tools/files.js';
import { dataTools } from '../tools/data.js';
import { studyTools } from '../tools/study.js';
import { productivityTools } from '../tools/productivity.js';
import { DATA_DIR, WORKSPACE_DIR } from '../tools/_store.js';

const mapTools = (arr) => Object.fromEntries(arr.map((t) => [t.name, t]));
const call = (tool, args = {}) => tool.runAsync({ args, toolContext: {} });

test('Batch 3 tool group counts are exact (15 + 20 + 15 + 10 = 60)', () => {
  assert.equal(fileTools.length, 15);
  assert.equal(dataTools.length, 20);
  assert.equal(studyTools.length, 15);
  assert.equal(productivityTools.length, 10);
});

test('Files tools (all 15) + sandbox traversal & confirm guards', async () => {
  const f = mapTools(fileTools);
  const sub = `_test_batch3_${Date.now()}`;
  const subAbs = path.join(WORKSPACE_DIR, sub);

  try {
    // Path traversal & .env protection
    const esc1 = await call(f.read_workspace_file, { filePath: '../.env' });
    assert.equal(esc1.status, 'error');
    const esc2 = await call(f.read_workspace_file, { filePath: 'C:\\Windows\\win.ini' });
    assert.equal(esc2.status, 'error');
    const esc3 = await call(f.write_workspace_file, { filePath: '../../hack.txt', content: 'x' });
    assert.equal(esc3.status, 'error');

    const mk = await call(f.create_workspace_folder, { folderPath: sub });
    assert.equal(mk.status, 'success');

    const wr = await call(f.write_workspace_file, { filePath: `${sub}/notes.txt`, content: 'line1' });
    assert.equal(wr.status, 'success');

    // Overwrite requires confirm: true
    const ovGuard = await call(f.write_workspace_file, { filePath: `${sub}/notes.txt`, content: 'line2' });
    assert.equal(ovGuard.status, 'confirmation_required');

    const app = await call(f.append_workspace_file, { filePath: `${sub}/notes.txt`, content: 'line2' });
    assert.equal(app.status, 'success');

    const rd = await call(f.read_workspace_file, { filePath: `${sub}/notes.txt` });
    assert.match(rd.result.content, /line1\nline2/);

    const cnt = await call(f.count_file_lines, { filePath: `${sub}/notes.txt` });
    assert.equal(cnt.result.totalLines, 2);

    const ls = await call(f.list_workspace_files, { folder: sub });
    assert.ok(ls.result.some((x) => x.name === 'notes.txt'));

    const cp = await call(f.copy_workspace_file, { fromPath: `${sub}/notes.txt`, toPath: `${sub}/copy.txt` });
    assert.equal(cp.status, 'success');

    const rn = await call(f.rename_workspace_file, { fromPath: `${sub}/copy.txt`, toPath: `${sub}/renamed.txt` });
    assert.equal(rn.status, 'success');

    const sName = await call(f.search_files_by_name, { query: 'renamed' });
    assert.ok(sName.result.some((p) => p.includes('renamed.txt')));

    const sIn = await call(f.search_inside_files, { query: 'line2' });
    assert.ok(sIn.result.some((h) => h.file.includes('notes.txt')));

    const info = await call(f.get_file_info, { filePath: `${sub}/notes.txt` });
    assert.equal(info.result.type, 'file');

    await call(f.write_workspace_file, { filePath: `${sub}/sample.csv`, content: 'name,score\nA,10\nB,20' });
    const csvPrev = await call(f.preview_workspace_csv, { filePath: `${sub}/sample.csv`, rows: 1 });
    assert.deepEqual(csvPrev.result.headers, ['name', 'score']);
    assert.equal(csvPrev.result.totalRows, 2);

    await call(f.write_workspace_file, { filePath: `${sub}/cfg.json`, content: '{"ok":true}' });
    const jsonRd = await call(f.read_workspace_json, { filePath: `${sub}/cfg.json` });
    assert.equal(jsonRd.result.ok, true);

    const zipped = await call(f.zip_workspace_folder, { folderPath: sub, outputZipPath: `${sub}/archive.zip` });
    assert.equal(zipped.status, 'success');
    assert.ok(zipped.result.fileCount >= 3);

    const delGuard = await call(f.delete_workspace_file, { filePath: `${sub}/renamed.txt` });
    assert.equal(delGuard.status, 'confirmation_required');
    const delOk = await call(f.delete_workspace_file, { filePath: `${sub}/renamed.txt`, confirm: true });
    assert.equal(delOk.status, 'success');
  } finally {
    if (fs.existsSync(subAbs)) fs.rmSync(subAbs, { recursive: true, force: true });
  }
});

test('Data & CSV/JSON tools (all 20, >= 2 cases each)', async () => {
  const d = mapTools(dataTools);
  const csv = 'dept,score,age\nDS,90,20\nDS,80,22\nCS,70,21';
  const sub = `_test_data_${Date.now()}`;
  const subAbs = path.join(WORKSPACE_DIR, sub);

  try {
    const ld1 = await call(d.load_csv, { csvText: csv });
    assert.equal(ld1.result.rowCount, 3);
    const ld2 = await call(d.load_csv, { csvText: '' });
    assert.equal(ld2.status, 'error');

    assert.equal((await call(d.preview_data, { csvText: csv, limit: 2 })).result.preview.length, 2);
    assert.equal((await call(d.preview_data, { records: [{ a: 1 }, { a: 2 }, { a: 3 }], limit: 1 })).result.preview.length, 1);

    assert.deepEqual((await call(d.get_column_names, { csvText: csv })).result, ['dept', 'score', 'age']);
    assert.deepEqual((await call(d.get_column_names, { records: [{ x: 1, y: 2 }] })).result, ['x', 'y']);

    const st1 = await call(d.summary_statistics, { csvText: csv });
    assert.equal(st1.result.score.mean, 80);
    const st2 = await call(d.summary_statistics, { records: [{ s: 'only_text' }] });
    assert.deepEqual(st2.result, {});

    assert.equal((await call(d.filter_rows, { csvText: csv, column: 'score', operator: 'gte', value: 80 })).result.count, 2);
    assert.equal((await call(d.filter_rows, { csvText: csv, column: 'dept', operator: 'contains', value: 'cs' })).result.count, 1);

    assert.equal((await call(d.sort_rows, { csvText: csv, column: 'score', order: 'asc' })).result[0].score, '70');
    assert.equal((await call(d.sort_rows, { csvText: csv, column: 'score', order: 'desc' })).result[0].score, '90');

    assert.deepEqual((await call(d.group_by_aggregate, { csvText: csv, groupBy: 'dept', agg: 'count' })).result, { DS: 2, CS: 1 });
    assert.deepEqual((await call(d.group_by_aggregate, { csvText: csv, groupBy: 'dept', valueColumn: 'score', agg: 'avg' })).result, { DS: 85, CS: 70 });

    const pv1 = await call(d.pivot_table, { csvText: 'r,c,v\nA,X,2\nA,X,3', rowField: 'r', colField: 'c', valueField: 'v', agg: 'sum' });
    assert.equal(pv1.result.A.X, 5);
    const pv2 = await call(d.pivot_table, { csvText: 'r,c\nA,X\nB,Y', rowField: 'r', colField: 'c', agg: 'count' });
    assert.equal(pv2.result.B.Y, 1);

    assert.equal((await call(d.find_missing_values, { csvText: 'a,b\n1,\n,2' })).result.missingByColumn.a, 1);
    assert.equal((await call(d.find_missing_values, { csvText: csv })).result.missingByColumn.score, 0);

    assert.equal((await call(d.remove_duplicate_rows, { csvText: 'id,v\n1,a\n1,a\n2,b' })).result.uniqueCount, 2);
    assert.equal((await call(d.remove_duplicate_rows, { csvText: 'id,v\n1,a\n1,b', keyColumns: ['id'] })).result.uniqueCount, 1);

    assert.equal((await call(d.compute_correlation, { csvText: 'x,y\n1,2\n2,4\n3,6', columnX: 'x', columnY: 'y' })).result.correlation, 1);
    assert.equal((await call(d.compute_correlation, { csvText: 'x,y\n1,10\n2,8\n3,6', columnX: 'x', columnY: 'y' })).result.correlation, -1);

    assert.deepEqual((await call(d.value_counts, { csvText: csv, column: 'dept' })).result, { DS: 2, CS: 1 });
    assert.deepEqual((await call(d.value_counts, { records: [{ k: 'x' }] , column: 'k' })).result, { x: 1 });

    assert.deepEqual((await call(d.prepare_chart_data, { csvText: csv, labelColumn: 'dept', valueColumn: 'score', chartType: 'pie' })).result.values, [90, 80, 70]);
    assert.equal((await call(d.prepare_chart_data, { csvText: csv, labelColumn: 'dept', valueColumn: 'score' })).result.chartType, 'bar');

    assert.equal((await call(d.format_validate_json, { jsonText: '{"a":1}' })).result.valid, true);
    assert.equal((await call(d.format_validate_json, { jsonText: '{bad}' })).status, 'error');

    assert.equal((await call(d.query_json, { jsonText: '{"user":{"items":[{"name":"Bob"}]}}', path: 'user.items.0.name' })).result, 'Bob');
    assert.equal((await call(d.query_json, { jsonText: '{}', path: 'a.b' })).status, 'error');

    assert.match((await call(d.csv_to_json, { csvText: 'a,b\n1,2' })).result, /"a": "1"/);
    assert.equal((await call(d.csv_to_json, { csvText: '' })).status, 'error');

    assert.equal((await call(d.json_to_csv, { jsonText: '[{"a":1,"b":2}]' })).result, 'a,b\n1,2');
    assert.equal((await call(d.json_to_csv, { jsonText: '[]' })).status, 'error');

    const m1 = await call(d.merge_csvs, { leftCsv: 'id,name\n1,A\n2,B', rightCsv: 'id,grade\n1,95', keyColumn: 'id', joinType: 'inner' });
    assert.equal(m1.result.rowCount, 1);
    const m2 = await call(d.merge_csvs, { leftCsv: 'id,name\n1,A\n2,B', rightCsv: 'id,grade\n1,95', keyColumn: 'id', joinType: 'left' });
    assert.equal(m2.result.rowCount, 2);

    const rc1 = await call(d.rename_column, { csvText: 'old,b\n1,2', oldName: 'old', newName: 'new' });
    assert.deepEqual(rc1.result.headers, ['new', 'b']);
    assert.equal((await call(d.rename_column, { csvText: 'a\n1', oldName: 'missing', newName: 'x' })).status, 'error');

    const ex1 = await call(d.export_data_result, { filePath: `${sub}/out.csv`, format: 'csv', records: [{ a: 1 }] });
    assert.equal(ex1.status, 'success');
    const exGuard = await call(d.export_data_result, { filePath: `${sub}/out.csv`, format: 'csv', records: [{ a: 2 }] });
    assert.equal(exGuard.status, 'confirmation_required');
  } finally {
    if (fs.existsSync(subAbs)) fs.rmSync(subAbs, { recursive: true, force: true });
  }
});

test('Study tools (all 15)', async () => {
  const s = mapTools(studyTools);
  const storePath = path.join(DATA_DIR, 'study.json');
  const hadFile = fs.existsSync(storePath);
  const orig = hadFile ? fs.readFileSync(storePath, 'utf8') : null;

  try {
    const fc = await call(s.create_flashcard, { deck: 'ML', front: 'Overfitting?', back: 'Fits noise' });
    assert.equal(fc.status, 'success');
    assert.ok((await call(s.list_flashcards, { deck: 'ml' })).result.length >= 1);
    const rev = await call(s.review_flashcard, { id: fc.result.id, rating: 'easy' });
    assert.ok(rev.result.intervalDays >= 4);

    const q1 = await call(s.generate_quiz_from_notes, { sourceText: 'Supervised learning uses labeled examples to predict targets accurately.' });
    assert.equal(q1.result.length, 1);

    const sr1 = await call(s.schedule_spaced_repetition, { topic: 'Bayes', startDate: '2026-01-01', intervalsDays: [1, 7] });
    assert.equal(sr1.result.schedule[1].reviewDate, '2026-01-08');
    const sr2 = await call(s.schedule_spaced_repetition, { topic: 'SQL', startDate: '2026-01-01', intervalsDays: [3] });
    assert.equal(sr2.result.schedule[0].reviewDate, '2026-01-04');

    const pom1 = await call(s.build_pomodoro_plan, { totalMinutes: 60 });
    assert.equal(pom1.result.totalFocusBlocks, 2);
    const pom2 = await call(s.build_pomodoro_plan, { totalMinutes: 25 });
    assert.equal(pom2.result.totalFocusBlocks, 1);

    const tt = await call(s.build_study_timetable, {
      dailyHours: 6,
      todayDate: '2026-01-01',
      subjects: [{ name: 'Stats', examDate: '2026-01-03' }, { name: 'Python', examDate: '2026-01-07' }],
    });
    assert.equal(tt.result[0].subject, 'Stats');
    assert.ok(tt.result[0].hoursPerDay > tt.result[1].hoursPerDay);

    assert.equal((await call(s.exam_countdown, { subject: 'Math', examDate: '2026-01-03', fromDate: '2026-01-01' })).result.urgency, 'critical');
    assert.equal((await call(s.exam_countdown, { subject: 'Math', examDate: '2026-02-01', fromDate: '2026-01-01' })).result.urgency, 'normal');

    await call(s.manage_topic_checklist, { action: 'add', subject: 'Stats', topic: 'PCA' });
    const tc = await call(s.manage_topic_checklist, { action: 'complete', subject: 'Stats', topic: 'PCA' });
    assert.equal(tc.result.done, true);

    await call(s.formula_sheet_store, { action: 'save', subject: 'Stats', name: 'Z-Score', formula: '(x - mu) / sigma' });
    assert.ok((await call(s.formula_sheet_store, { action: 'search', query: 'Z-Score' })).result.length >= 1);

    await call(s.manage_glossary, { action: 'save', term: 'Epoch', definition: 'One full pass over the training dataset' });
    assert.match((await call(s.manage_glossary, { action: 'lookup', term: 'Epoch' })).result.definition, /full pass/);

    const sum1 = await call(s.summarize_note_text, { text: 'Gradient descent minimizes loss. Learning rate controls step size.' });
    assert.equal(sum1.result.keyPoints.length, 2);

    const rp = await call(s.build_revision_plan, { weakTopics: ['Eigenvalues'], strongTopics: ['Vectors'], daysAvailable: 2 });
    assert.equal(rp.result.length, 2);

    await call(s.track_study_progress, { action: 'log', subject: 'Python', minutes: 90 });
    assert.ok((await call(s.track_study_progress, { action: 'summary' })).result.totalMinutes >= 90);

    const gpa1 = await call(s.calculate_gpa_percentage, { courses: [{ credits: 4, gradePoint: 9 }, { credits: 4, gradePoint: 7 }] });
    assert.equal(gpa1.result.gpa, 8);
    const gpa2 = await call(s.calculate_gpa_percentage, { courses: [{ credits: 3, gradePoint: 4, maxScale: 4 }] });
    assert.equal(gpa2.result.approxPercentage, 100);
  } finally {
    if (hadFile) fs.writeFileSync(storePath, orig, 'utf8');
    else if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  }
});

test('Productivity tools (all 10)', async () => {
  const p = mapTools(productivityTools);
  const storePath = path.join(DATA_DIR, 'productivity.json');
  const hadFile = fs.existsSync(storePath);
  const orig = hadFile ? fs.readFileSync(storePath, 'utf8') : null;

  try {
    await call(p.track_goal, { action: 'add', title: 'Finish Portfolio', progress: 20 });
    const gUpd = await call(p.track_goal, { action: 'update', title: 'Finish Portfolio', progress: 100 });
    assert.equal(gUpd.result.progress, 100);

    await call(p.track_habit, { action: 'add', name: 'Read 20 pages' });
    const hChk = await call(p.track_habit, { action: 'checkin', name: 'Read 20 pages', date: '2026-12-18' });
    assert.equal(hChk.result.streak, 1);

    const dp = await call(p.create_daily_plan, { topPriorities: ['Finish API'], secondaryTasks: ['Clean inbox'] });
    assert.equal(dp.result.topPriorities[0], 'Finish API');

    const tb1 = await call(p.build_time_blocks, { startTime: '09:00', tasks: [{ title: 'Deep work', minutes: 90 }] });
    assert.equal(tb1.result[0].end, '10:30');
    const tb2 = await call(p.build_time_blocks, { startTime: '23:30', tasks: [{ title: 'Night check', minutes: 60 }] });
    assert.equal(tb2.result[0].end, '00:30');

    await call(p.log_focus_session, { activity: 'Coding tools', minutes: 120 });
    const wr = await call(p.generate_weekly_review);
    assert.ok(wr.result.totalFocusHours >= 2);

    const em = await call(p.prioritize_eisenhower_matrix, {
      items: [
        { title: 'Submit form', urgent: true, important: true },
        { title: 'Learn Rust', urgent: false, important: true },
      ],
    });
    assert.deepEqual(em.result.doNow, ['Submit form']);
    assert.deepEqual(em.result.schedule, ['Learn Rust']);

    const mn = await call(p.format_meeting_notes, { title: 'Sync', notes: ['Reviewed sprint'], actionItems: ['Deploy'] });
    assert.match(mn.result, /- \[ \] Deploy/);

    const dm = await call(p.evaluate_decision_matrix, {
      weights: { cost: 2, speed: 3 },
      options: [{ name: 'A', scores: { cost: 5, speed: 8 } }, { name: 'B', scores: { cost: 9, speed: 2 } }],
    });
    assert.equal(dm.result[0].name, 'A');

    const pd = await call(p.plan_deadlines, { project: 'Capstone', dueDate: '2026-12-30', startDate: '2026-12-10', milestones: ['Data', 'Model'] });
    assert.equal(pd.result.plan.length, 2);
  } finally {
    if (hadFile) fs.writeFileSync(storePath, orig, 'utf8');
    else if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  }
});
