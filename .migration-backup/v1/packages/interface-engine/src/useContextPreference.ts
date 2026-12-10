import { useCallback, useEffect, useState } from 'react';
import {
  CONTEXT_PREFERENCE_KEY,
  readContextPreference,
  writeContextPreference,
} from './preferences';

export function useContextPreference() {
  const [expanded, setExpanded] = useState(() => {
    try {
      return readContextPreference(window.localStorage);
    } catch {
      return true;
    }
  });
  const [storageAvailable, setStorageAvailable] = useState(true);
  const update = useCallback((value: boolean) => {
    setExpanded(value);
    try {
      setStorageAvailable(writeContextPreference(window.localStorage, value));
    } catch {
      setStorageAvailable(false);
    }
  }, []);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === CONTEXT_PREFERENCE_KEY || event.key === null) {
        try {
          setExpanded(readContextPreference(window.localStorage));
        } catch {
          /* Keep current UI. */
        }
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return { expanded, setExpanded: update, storageAvailable };
}
