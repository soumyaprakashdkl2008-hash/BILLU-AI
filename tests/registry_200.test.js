import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryRunner } from '@google/adk';
import { allTools, EXPECTED_TOOL_COUNT, toolGroups, toolRegistry } from '../tools/index.js';
import { specialistAgents } from '../agents/index.js';
import { rootAgent } from '../agent.js';

test('Tool registry contains exactly 200 unique, valid FunctionTools across 17 groups', () => {
  console.log(`Registered BILLU AI tools count: ${allTools.length}`);
  assert.equal(allTools.length, EXPECTED_TOOL_COUNT);
  assert.equal(toolRegistry.length, 200);
  assert.equal(Object.keys(toolGroups).length, 17);

  const seenNames = new Set();
  for (const entry of toolRegistry) {
    assert.ok(entry.name && typeof entry.name === 'string', 'Every tool must have a name');
    assert.ok(!seenNames.has(entry.name), `Duplicate tool name detected: ${entry.name}`);
    seenNames.add(entry.name);
    assert.ok(entry.group && typeof entry.group === 'string', `Tool ${entry.name} missing group`);
    assert.ok(entry.description && entry.description.length >= 10, `Tool ${entry.name} description too short`);
  }
  assert.equal(seenNames.size, 200);
});

test('Root router agent and 17 specialist agents wire cleanly into ADK InMemoryRunner', async () => {
  assert.equal(specialistAgents.length, 17);
  assert.equal(rootAgent.name, 'billu_ai');
  assert.equal(rootAgent.tools.length, 10);
  assert.equal(rootAgent.subAgents.length, 17);

  const totalAcrossSpecialists = specialistAgents.reduce((s, ag) => s + ag.tools.length, 0);
  assert.equal(totalAcrossSpecialists, 200);

  const runner = new InMemoryRunner({ agent: rootAgent, appName: 'registry_verify_app' });
  const session = await runner.sessionService.createSession({ appName: 'registry_verify_app', userId: 'test_router' });
  assert.ok(session.id);
});
