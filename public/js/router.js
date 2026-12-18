// Browser hash router syncing app view ("solar" or "planet:<id>") with URL hash (#/solar, #/planet/<id>).
import { VALID_PLANET_IDS } from '/config/planets.js';
import { buildHashRoute, parseHashRoute } from './routerLogic.js';

export { buildHashRoute, parseHashRoute };

/** Create a browser hash router with Back/Forward support and invalid-hash fallback. */
export function createViewRouter({ validIds = VALID_PLANET_IDS, onRouteChange } = {}) {
  const listeners = new Set();
  if (typeof onRouteChange === 'function') listeners.add(onRouteChange);

  let currentRoute = parseHashRoute(typeof window !== 'undefined' ? window.location.hash : '', validIds);

  function notify(route, meta = {}) {
    currentRoute = route;
    for (const fn of listeners) fn(route, meta);
  }

  function navigateToHash(targetHash, { replace = false, source = 'program' } = {}) {
    const route = parseHashRoute(targetHash, validIds);
    const canonical = buildHashRoute(route.view, route.planetId, validIds);
    if (typeof window !== 'undefined') {
      if (replace && window.history?.replaceState) {
        window.history.replaceState(null, '', canonical);
      } else if (window.location.hash !== canonical) {
        window.location.hash = canonical;
      }
    }
    notify(route, { source });
    return route;
  }

  function handleHashChange() {
    const raw = window.location.hash;
    const parsed = parseHashRoute(raw, validIds);
    const canonical = buildHashRoute(parsed.view, parsed.planetId, validIds);
    if (raw && raw !== canonical && window.history?.replaceState) {
      window.history.replaceState(null, '', canonical);
    }
    if (parsed.view !== currentRoute.view || parsed.planetId !== currentRoute.planetId) {
      notify(parsed, { source: 'hashchange' });
    }
  }

  function start() {
    if (typeof window === 'undefined') return currentRoute;
    const raw = window.location.hash;
    const parsed = parseHashRoute(raw, validIds);
    const canonical = buildHashRoute(parsed.view, parsed.planetId, validIds);
    if (!raw || raw !== canonical) {
      window.history?.replaceState?.(null, '', canonical);
    }
    currentRoute = parsed;
    window.addEventListener('hashchange', handleHashChange);
    notify(currentRoute, { source: 'init' });
    return currentRoute;
  }

  function stop() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', handleHashChange);
    }
  }

  return {
    start,
    stop,
    getRoute: () => currentRoute,
    navigateToSolar: (opts = {}) => navigateToHash('#/solar', opts),
    navigateToPlanet: (planetId, opts = {}) => navigateToHash(buildHashRoute('planet', planetId, validIds), opts),
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
