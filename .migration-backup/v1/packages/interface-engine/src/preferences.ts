export const CONTEXT_PREFERENCE_KEY = 'imperador:official-v1:ui:context';
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readContextPreference(storage: PreferenceStorage): boolean {
  try {
    const data: unknown = JSON.parse(storage.getItem(CONTEXT_PREFERENCE_KEY) ?? 'null');
    return typeof data === 'object' &&
      data !== null &&
      'version' in data &&
      data.version === 1 &&
      'expanded' in data &&
      typeof data.expanded === 'boolean'
      ? data.expanded
      : true;
  } catch {
    return true;
  }
}

export function writeContextPreference(storage: PreferenceStorage, expanded: boolean): boolean {
  try {
    storage.setItem(CONTEXT_PREFERENCE_KEY, JSON.stringify({ version: 1, expanded }));
    return true;
  } catch {
    return false;
  }
}
