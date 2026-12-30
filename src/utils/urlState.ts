import { useCallback, useSyncExternalStore } from 'react';

export type ActiveTab =
  'calendar' | 'import' | 'changes' | 'export' | 'settings';

const TAB_SLUGS: Record<ActiveTab, string> = {
  calendar: 'kalender',
  import: 'dienstplaene',
  changes: 'aenderungen',
  export: 'export',
  settings: 'dienstzeiten',
};

// The state lives in the hash because GitHub Pages serves a single index.html
// and because hashes are never sent to a server.
const lastQueryByTab: Partial<Record<ActiveTab, string>> = {};

export function parseHash(hash: string): {
  tab: ActiveTab;
  params: URLSearchParams;
} {
  const [slug, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const tab = (Object.keys(TAB_SLUGS) as ActiveTab[]).find(
    (key) => TAB_SLUGS[key] === slug,
  );
  return { tab: tab ?? 'calendar', params: new URLSearchParams(query) };
}

export function buildHash(tab: ActiveTab, params: URLSearchParams): string {
  const query = params.toString();
  return `#${TAB_SLUGS[tab]}${query ? `?${query}` : ''}`;
}

function emitHashChange() {
  window.dispatchEvent(new Event('hashchange'));
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}

/** Opens a tab with the filters it had when the user last left it. */
export function navigateToTab(tab: ActiveTab) {
  const current = parseHash(window.location.hash);
  if (current.tab === tab) return;
  lastQueryByTab[current.tab] = current.params.toString();
  window.history.pushState(
    null,
    '',
    buildHash(tab, new URLSearchParams(lastQueryByTab[tab])),
  );
  emitHashChange();
  window.scrollTo(0, 0);
}

/** Presets a filter of a tab that is not open right now. */
export function presetTabParam(tab: ActiveTab, key: string, value: string) {
  const params = new URLSearchParams(lastQueryByTab[tab]);
  params.set(key, value);
  lastQueryByTab[tab] = params.toString();
}

export function useActiveTab(): ActiveTab {
  return parseHash(useHash()).tab;
}

export function useUrlParam(
  key: string,
): [string | null, (value: string | null) => void] {
  const value = parseHash(useHash()).params.get(key);
  const setValue = useCallback(
    (next: string | null) => {
      const { tab, params } = parseHash(window.location.hash);
      if (next === null) params.delete(key);
      else params.set(key, next);
      window.history.replaceState(null, '', buildHash(tab, params));
      emitHashChange();
    },
    [key],
  );
  return [value, setValue];
}

/** A URL parameter limited to known options. The fallback is not written to the URL. */
export function useUrlOption<T extends string>(
  key: string,
  options: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const [raw, setRaw] = useUrlParam(key);
  const value = options.includes(raw as T) ? (raw as T) : fallback;
  const setValue = useCallback(
    (next: T) => setRaw(next === fallback ? null : next),
    [setRaw, fallback],
  );
  return [value, setValue];
}
