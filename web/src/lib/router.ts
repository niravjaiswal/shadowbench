import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'suites' }
  | { name: 'suite'; id: string; tab?: string }
  | { name: 'runs' }
  | { name: 'run'; id: string; tab?: string }
  | { name: 'models' }
  | { name: 'providers' };

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'suites':
      return parts[1] ? { name: 'suite', id: parts[1], tab: parts[2] } : { name: 'suites' };
    case 'runs':
      return parts[1] ? { name: 'run', id: parts[1], tab: parts[2] } : { name: 'runs' };
    case 'models':
      return { name: 'models' };
    case 'providers':
      return { name: 'providers' };
    default:
      return { name: 'home' };
  }
}

export function href(r: Route): string {
  const e = encodeURIComponent;
  switch (r.name) {
    case 'home':
      return '#/';
    case 'suites':
      return '#/suites';
    case 'suite':
      return `#/suites/${e(r.id)}${r.tab ? `/${r.tab}` : ''}`;
    case 'runs':
      return '#/runs';
    case 'run':
      return `#/runs/${e(r.id)}${r.tab ? `/${r.tab}` : ''}`;
    case 'models':
      return '#/models';
    case 'providers':
      return '#/providers';
  }
}

export const go = (r: Route) => {
  window.location.hash = href(r);
};

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
