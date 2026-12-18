// Pure hash route parser & builder (zero DOM/server-path dependencies for Node & browser sharing).

const PLAIN_SLUG = /^[a-z0-9_]+$/;

/**
 * Parse a location hash into `{ view: 'solar', planetId: null }` or `{ view: 'planet', planetId }`.
 * Invalid, non-plain, or unknown hashes safely fall back to the solar view.
 */
export function parseHashRoute(rawHash = '', validIds = []) {
  const clean = String(rawHash || '').replace(/^#/, '').trim();
  const allowed = new Set(validIds);
  const match = clean.match(/^\/planet\/([a-z0-9_]+)\/?$/);
  if (match) {
    const id = match[1];
    if (PLAIN_SLUG.test(id) && allowed.has(id)) {
      return { view: 'planet', planetId: id };
    }
  }
  return { view: 'solar', planetId: null };
}

/** Build a canonical plain hash string for a view (`#/solar` or `#/planet/<id>`). */
export function buildHashRoute(view = 'solar', planetId = null, validIds = []) {
  if (view === 'planet' && typeof planetId === 'string') {
    const id = planetId.trim().toLowerCase();
    if (PLAIN_SLUG.test(id) && new Set(validIds).has(id)) {
      return `#/planet/${id}`;
    }
  }
  return '#/solar';
}
