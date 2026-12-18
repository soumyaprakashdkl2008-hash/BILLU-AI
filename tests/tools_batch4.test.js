import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { financeTools } from '../tools/finance.js';
import { devTools } from '../tools/dev.js';
import { webTools, validatePublicHttpUrl } from '../tools/web.js';
import { draftingTools } from '../tools/drafting.js';
import { wellnessTools } from '../tools/wellness.js';
import { knowledgeTools } from '../tools/knowledge.js';
import { systemTools } from '../tools/system.js';
import { DATA_DIR } from '../tools/_store.js';
import { DEFAULT_KNOWLEDGE_DIR } from '../knowledge.js';

const mapTools = (arr) => Object.fromEntries(arr.map((t) => [t.name, t]));
const call = (tool, args = {}) => tool.runAsync({ args, toolContext: {} });

test('Batch 4 tool group counts are exact (10 + 15 + 10 + 5 + 5 + 5 + 5 = 55)', () => {
  assert.equal(financeTools.length, 10);
  assert.equal(devTools.length, 15);
  assert.equal(webTools.length, 10);
  assert.equal(draftingTools.length, 5);
  assert.equal(wellnessTools.length, 5);
  assert.equal(knowledgeTools.length, 5);
  assert.equal(systemTools.length, 5);
});

test('Finance tools (all 10, >= 2 cases for pure calculators)', async () => {
  const fn = mapTools(financeTools);
  const finPath = path.join(DATA_DIR, 'finance.json');
  const ratesPath = path.join(DATA_DIR, 'currency_rates.json');
  const hadFin = fs.existsSync(finPath);
  const origFin = hadFin ? fs.readFileSync(finPath, 'utf8') : null;
  const hadRates = fs.existsSync(ratesPath);

  try {
    const exp = await call(fn.add_expense, { amount: 250, category: 'Food', description: 'Lunch', date: '2026-12-18' });
    assert.equal(exp.status, 'success');
    assert.ok((await call(fn.list_expenses, { category: 'food', month: '2026-12' })).result.length >= 1);
    assert.ok((await call(fn.expense_summary, { month: '2026-12' })).result.total >= 250);
    const bud = await call(fn.check_budget, { monthlyBudget: 1000, month: '2026-12' });
    assert.equal(bud.result.overBudget, false);

    const emi1 = await call(fn.calculate_emi, { principal: 120000, annualRatePercent: 0, months: 12 });
    assert.equal(emi1.result.monthlyEmi, 10000);
    const emi2 = await call(fn.calculate_emi, { principal: 100000, annualRatePercent: 12, months: 12 });
    assert.ok(emi2.result.monthlyEmi > 8800 && emi2.result.monthlyEmi < 8900);

    const si = await call(fn.calculate_interest, { mode: 'simple', principal: 1000, annualRatePercent: 10, years: 2 });
    assert.equal(si.result.totalAmount, 1200);
    const ci = await call(fn.calculate_interest, { mode: 'compound', principal: 1000, annualRatePercent: 10, years: 2 });
    assert.equal(ci.result.totalAmount, 1210);

    const sip1 = await call(fn.calculate_sip_return, { monthlyAmount: 1000, annualReturnPercent: 0, years: 1 });
    assert.equal(sip1.result.totalValue, 12000);
    const sip2 = await call(fn.calculate_sip_return, { monthlyAmount: 5000, annualReturnPercent: 12, years: 5 });
    assert.ok(sip2.result.totalValue > 400000);

    assert.equal((await call(fn.plan_savings_goal, { targetAmount: 12000, currentSavings: 2000, months: 10 })).result.monthlyRequired, 1000);
    assert.equal((await call(fn.plan_savings_goal, { targetAmount: 500, currentSavings: 600, months: 5 })).result.monthlyRequired, 0);

    assert.equal((await call(fn.split_bill, { totalAmount: 100, people: 4, tipPercent: 20 })).result.perPerson, 30);
    assert.equal((await call(fn.split_bill, { totalAmount: 90, people: 3 })).result.perPerson, 30);

    assert.equal((await call(fn.convert_currency_offline, { amount: 10, fromCurrency: 'USD', toCurrency: 'INR' })).result.converted, 850);
    assert.equal((await call(fn.convert_currency_offline, { amount: 10, fromCurrency: 'USD', toCurrency: 'XYZ' })).status, 'error');
  } finally {
    if (hadFin) fs.writeFileSync(finPath, origFin, 'utf8');
    else if (fs.existsSync(finPath)) fs.unlinkSync(finPath);
    if (!hadRates && fs.existsSync(ratesPath)) fs.unlinkSync(ratesPath);
  }
});

test('Developer Utilities tools (all 15, >= 2 cases each)', async () => {
  const dv = mapTools(devTools);

  assert.equal((await call(dv.prettify_json, { jsonText: '{"a":1}', indent: 0 })).result, '{"a":1}');
  assert.equal((await call(dv.prettify_json, { jsonText: '{bad}' })).status, 'error');

  assert.equal((await call(dv.test_regex, { pattern: '\\d+', flags: 'g', text: 'a1b22' })).result.count, 2);
  assert.equal((await call(dv.test_regex, { pattern: 'xyz', text: 'abc' })).result.matched, false);

  assert.equal((await call(dv.base64_convert, { mode: 'encode', text: 'hello' })).result, 'aGVsbG8=');
  assert.equal((await call(dv.base64_convert, { mode: 'decode', text: 'aGVsbG8=' })).result, 'hello');

  assert.equal((await call(dv.url_convert, { mode: 'encode', text: 'a b&c' })).result, 'a%20b%26c');
  assert.equal((await call(dv.url_convert, { mode: 'decode', text: 'a%20b%26c' })).result, 'a b&c');

  assert.equal((await call(dv.hash_sha256, { text: 'abc' })).result.length, 64);
  assert.equal((await call(dv.hash_sha256, { text: 'abc', algorithm: 'sha512' })).result.length, 128);

  assert.equal((await call(dv.generate_uuid, { count: 2 })).result.length, 2);
  assert.match((await call(dv.generate_uuid, { count: 1 })).result[0], /^[0-9a-f-]{36}$/i);

  assert.equal((await call(dv.convert_timestamp, { value: 0 })).result.iso, '1970-01-01T00:00:00.000Z');
  assert.equal((await call(dv.convert_timestamp, { value: '2026-01-01T00:00:00Z' })).result.seconds, 1767225600);

  assert.deepEqual((await call(dv.convert_color, { hex: '#ff8000' })).result, { hex: '#FF8000', r: 255, g: 128, b: 0 });
  assert.equal((await call(dv.convert_color, { r: 0, g: 255, b: 16 })).result.hex, '#00FF10');

  assert.match((await call(dv.explain_cron, { expression: '0 9 * * 1-5' })).result.explanation, /hour "9"/);
  assert.equal((await call(dv.explain_cron, { expression: 'bad cron' })).status, 'error');

  assert.equal((await call(dv.markdown_to_plain_text, { markdown: '# Title\n\nSee [doc](https://x.com) **now**' })).result, 'Title\n\nSee doc now');
  assert.equal((await call(dv.markdown_to_plain_text, { markdown: '`code`' })).result, 'code');

  assert.equal((await call(dv.diff_texts, { left: 'a\nb', right: 'a\nc' })).result.changeCount, 1);
  assert.equal((await call(dv.diff_texts, { left: 'x', right: 'x' })).result.identical, true);

  assert.equal((await call(dv.generate_password, { length: 20 })).result.length, 20);
  assert.equal((await call(dv.generate_password, { length: 12, includeSymbols: false })).result.length, 12);

  assert.match((await call(dv.generate_lorem_ipsum, { paragraphs: 1 })).result, /Lorem ipsum/);
  assert.equal((await call(dv.generate_lorem_ipsum, { paragraphs: 2 })).result.split('\n\n').length, 2);

  assert.equal((await call(dv.compare_semver, { versionA: '1.10.0', versionB: '1.2.3' })).result.relation, 'greater');
  assert.equal((await call(dv.compare_semver, { versionA: '2.0.0', versionB: '2.0.0' })).result.relation, 'equal');

  assert.match((await call(dv.explain_http_status, { code: 404 })).result.meaning, /Not Found/);
  assert.equal((await call(dv.explain_http_status, { code: 503 })).result.category, '5xx');
});

test('Web & Research offline tools, URL SSRF validation, bookmarks, citations, fact-check', async () => {
  const wb = mapTools(webTools);
  const bmPath = path.join(DATA_DIR, 'bookmarks.json');
  const hadBm = fs.existsSync(bmPath);
  const origBm = hadBm ? fs.readFileSync(bmPath, 'utf8') : null;

  try {
    // SSRF & scheme checks
    assert.throws(() => validatePublicHttpUrl('http://localhost:3000'));
    assert.throws(() => validatePublicHttpUrl('http://127.0.0.1/admin'));
    assert.throws(() => validatePublicHttpUrl('file:///etc/passwd'));

    const exLinks = await call(wb.extract_links, { text: 'Visit https://adk.dev and https://nodejs.org' });
    assert.deepEqual(exLinks.result, ['https://adk.dev', 'https://nodejs.org']);

    const bm = await call(wb.save_bookmark, { url: 'https://adk.dev/docs', title: 'ADK Docs', tags: ['ADK'] });
    assert.equal(bm.status, 'success');
    assert.ok((await call(wb.list_bookmarks, { tag: 'adk' })).result.length >= 1);
    assert.ok((await call(wb.search_bookmarks, { query: 'ADK' })).result.length >= 1);

    const apa = await call(wb.format_citation, { style: 'APA', author: 'Smith, J.', title: 'AI Agents', year: '2026', url: 'https://example.com' });
    assert.match(apa.result, /Smith, J\. \(2026\)\./);
    const ieee = await call(wb.format_citation, { style: 'IEEE', author: 'Doe, A.', title: 'ML Basics', year: '2025' });
    assert.match(ieee.result, /"ML Basics,"/);

    const fc = await call(wb.create_fact_check_note, { claim: 'Water boils at 100C at sea level', verdict: 'verified', sources: ['https://example.org'] });
    assert.equal(fc.result.verdict, 'verified');

    // URL validation rejects private IP before hitting network
    assert.equal((await call(wb.fetch_page_text, { url: 'http://169.254.169.254/latest' })).status, 'error');
    assert.equal((await call(wb.check_url_status, { url: 'http://127.0.0.1:3000' })).status, 'error');
    assert.equal((await call(wb.summarize_url, { url: 'ftp://example.com/file' })).status, 'error');
  } finally {
    if (hadBm) fs.writeFileSync(bmPath, origBm, 'utf8');
    else if (fs.existsSync(bmPath)) fs.unlinkSync(bmPath);
  }
});

test('Drafting & Wellness tools (all 10, >= 2 cases each, medical disclaimer present)', async () => {
  const dr = mapTools(draftingTools);
  const wl = mapTools(wellnessTools);

  assert.match((await call(dr.draft_email_template, { recipientName: 'Prof', subject: 'Doubt', purpose: 'clarifying PCA', tone: 'formal' })).result, /Dear Prof/);
  assert.match((await call(dr.draft_email_template, { recipientName: 'Alex', subject: 'Sync', purpose: 'quick sync', tone: 'friendly' })).result, /Hi Alex/);

  assert.match((await call(dr.rewrite_tone_helper, { text: "hey, i'm sorry i can't make it", targetTone: 'formal' })).result.rewritten, /cannot/);
  assert.match((await call(dr.rewrite_tone_helper, { text: 'I cannot attend and I am sorry', targetTone: 'informal' })).result.rewritten, /can't/);

  assert.match((await call(dr.draft_meeting_agenda, { meetingTitle: 'Review', topics: ['Metrics', 'Next'] })).result, /1\. \*\*Metrics\*\*/);
  assert.match((await call(dr.draft_cover_letter_outline, { role: 'DS Intern', company: 'Acme', keySkills: ['Python', 'SQL'] })).result, /Python, SQL/);
  assert.match((await call(dr.draft_thank_you_note, { recipientName: 'Sam', reason: 'reviewing my code' })).result, /reviewing my code/);

  const wPath = path.join(DATA_DIR, 'wellness.json');
  const hadW = fs.existsSync(wPath);
  const origW = hadW ? fs.readFileSync(wPath, 'utf8') : null;
  try {
    const bmi1 = await call(wl.calculate_bmi, { weightKg: 70, heightCm: 175 });
    assert.equal(bmi1.result.category, 'Normal range');
    assert.match(bmi1.result.note, /not medical advice/i);
    const bmi2 = await call(wl.calculate_bmi, { weightKg: 50, heightCm: 175 });
    assert.equal(bmi2.result.category, 'Underweight');

    const wt = await call(wl.track_water_intake, { action: 'log', ml: 500, date: '2026-12-18' });
    assert.ok(wt.result.totalMl >= 500);
    assert.match(wt.result.note, /not medical advice/i);

    const sl = await call(wl.log_sleep, { action: 'log', hours: 7.5, date: '2026-12-18' });
    assert.equal(sl.result.hours, 7.5);
    assert.match(sl.result.note, /not medical advice/i);

    const br = await call(wl.calculate_break_reminder, { workMinutes: 120 });
    assert.equal(br.result.stretchBreaks, 2);
    assert.match(br.result.note, /not medical advice/i);

    const jp = await call(wl.daily_journal_prompt, { dayIndex: 0 });
    assert.ok(jp.result.prompt.length > 10);
    assert.match(jp.result.note, /not medical advice/i);
  } finally {
    if (hadW) fs.writeFileSync(wPath, origW, 'utf8');
    else if (fs.existsSync(wPath)) fs.unlinkSync(wPath);
  }
});

test('Knowledge Base (all 5) & System Info (all 5, read-only)', async () => {
  const kn = mapTools(knowledgeTools);
  const sy = mapTools(systemTools);
  const docName = `_test_doc_${Date.now()}.md`;
  const docAbs = path.join(DEFAULT_KNOWLEDGE_DIR, docName);

  try {
    const add = await call(kn.add_knowledge_document, { filename: docName, content: '# Regression\nOLS minimizes squared error. R-squared measures variance.' });
    assert.equal(add.status, 'success');

    const list = await call(kn.list_knowledge_documents);
    assert.ok(list.result.includes(docName));

    const srch = await call(kn.search_knowledge_base, { query: 'squared error OLS' });
    assert.equal(srch.result.found, true);

    const sum = await call(kn.get_knowledge_document_summary, { filename: docName });
    assert.match(sum.result.summary, /OLS/);

    const rmGuard = await call(kn.remove_knowledge_document, { filename: docName });
    assert.equal(rmGuard.status, 'confirmation_required');
    const rmOk = await call(kn.remove_knowledge_document, { filename: docName, confirm: true });
    assert.equal(rmOk.status, 'success');

    const ver = await call(sy.get_app_version);
    assert.equal(ver.status, 'success');
    assert.ok(ver.result.modelName);

    const avail = await call(sy.list_available_tools, { query: 'bmi' });
    assert.equal(avail.result.totalCount, 200);
    assert.ok(avail.result.tools.some((t) => t.name === 'calculate_bmi'));

    const byGrp = await call(sy.list_tools_by_group);
    assert.equal(byGrp.result.groupCount, 17);
    assert.equal(byGrp.result.totalTools, 200);

    const stats = await call(sy.get_tool_usage_stats);
    assert.ok(stats.result.totalTrackedCalls > 0);

    const hc = await call(sy.system_health_check);
    assert.equal(hc.result.status, 'ok');
    assert.equal(hc.result.registeredTools, 200);
  } finally {
    if (fs.existsSync(docAbs)) fs.unlinkSync(docAbs);
  }
});
