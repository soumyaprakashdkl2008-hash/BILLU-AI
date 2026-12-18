import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPlanetById,
  getSelectableBodies,
  getWorkspacePlanets,
  PLANET_REGISTRY,
  VALID_PLANET_IDS,
} from '../config/planets.js';
import { buildHashRoute, parseHashRoute } from '../public/js/routerLogic.js';

test('PLANET_REGISTRY contains all 10 cosmic bodies with required fields and coming-soon rules', () => {
  assert.equal(PLANET_REGISTRY.length, 10);
  const expectedWorkspaces = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'neptune'];
  const expectedComingSoon = ['sun', 'asteroid_belt', 'uranus'];

  for (const body of getSelectableBodies()) {
    assert.ok(body.id && body.name && body.icon && body.accentColor);
    assert.ok(body.tagline && body.functionTitle);
    assert.ok(body.facts?.size && body.facts?.sunDist && body.facts?.dayLength && body.facts?.moons && body.facts?.funFact);
    assert.ok(body.orbit);

    if (expectedWorkspaces.includes(body.id)) {
      assert.equal(body.hasWorkspace, true, `${body.id} must have hasWorkspace=true`);
      assert.equal(body.comingSoon, false, `${body.id} must have comingSoon=false`);
      assert.ok(body.workspace?.component && body.workspace?.title);
      assert.ok(body.agent?.id && body.agent?.systemInstruction && Array.isArray(body.agent?.allowedTools));
      assert.ok(Array.isArray(body.suggestedPrompts) && body.suggestedPrompts.length >= 1);
    } else {
      assert.ok(expectedComingSoon.includes(body.id));
      assert.equal(body.hasWorkspace, false, `${body.id} must remain comingSoon`);
      assert.equal(body.comingSoon, true);
      assert.match(body.functionTitle, /coming soon/i);
    }
  }

  assert.equal(getWorkspacePlanets().length, 7);
  assert.equal(getPlanetById('EARTH')?.id, 'earth');
  assert.equal(getPlanetById('unknown'), null);
});

test('Hash router parses valid planet hashes and safely falls back on invalid/XSS hashes', () => {
  assert.deepEqual(parseHashRoute('#/planet/earth', VALID_PLANET_IDS), { view: 'planet', planetId: 'earth' });
  assert.deepEqual(parseHashRoute('#/planet/asteroid_belt/', VALID_PLANET_IDS), { view: 'planet', planetId: 'asteroid_belt' });
  assert.deepEqual(parseHashRoute('#/solar', VALID_PLANET_IDS), { view: 'solar', planetId: null });
  assert.deepEqual(parseHashRoute('', VALID_PLANET_IDS), { view: 'solar', planetId: null });
  assert.deepEqual(parseHashRoute('#/planet/pluto', VALID_PLANET_IDS), { view: 'solar', planetId: null });
  assert.deepEqual(parseHashRoute('#/planet/<script>alert(1)</script>', VALID_PLANET_IDS), { view: 'solar', planetId: null });

  assert.equal(buildHashRoute('planet', 'SATURN', VALID_PLANET_IDS), '#/planet/saturn');
  assert.equal(buildHashRoute('planet', 'pluto', VALID_PLANET_IDS), '#/solar');
  assert.equal(buildHashRoute('solar', null, VALID_PLANET_IDS), '#/solar');
});
