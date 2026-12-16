import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { loadAnalyticsConsent, saveAnalyticsConsent } from '@/services/analyticsConsentStorage';
import { setAnalyticsConsent } from '@/services/analytics';

type AnalyticsConsentContextValue = {
  granted: boolean;
  hydrated: boolean;
  saving: boolean;
  error: string | null;
  setGranted: (granted: boolean) => Promise<boolean>;
};

const AnalyticsConsentContext = createContext<AnalyticsConsentContextValue | null>(null);

export function AnalyticsConsentProvider({ children }: { children: React.ReactNode }) {
  const [granted, setGrantedState] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const writes = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    mounted.current = true;
    void loadAnalyticsConsent().then((saved) => {
      if (!mounted.current) return;
      setGrantedState(saved);
      setHydrated(true);
      if (saved) {
        void setAnalyticsConsent(true, 'app_startup').then((active) => {
          if (mounted.current && !active) {
            setError('Analytics could not start. Gameplay is unaffected.');
          }
        });
      }
    }).catch(() => {
      if (!mounted.current) return;
      setHydrated(true);
      setError('Your analytics choice could not be loaded. Analytics stayed off.');
    });
    return () => { mounted.current = false; };
  }, []);

  const setGranted = useCallback((next: boolean) => {
    if (!hydrated) return Promise.resolve(false);
    const request = ++sequence.current;
    setSaving(true);
    setError(null);

    if (!next) {
      setGrantedState(false);
      void setAnalyticsConsent(false);
    }

    const write = writes.current.catch(() => {}).then(() => saveAnalyticsConsent(next));
    writes.current = write.then(() => {}, () => {});
    return write.then(() => {
      if (!mounted.current || request !== sequence.current) return false;
      setGrantedState(next);
      setSaving(false);
      if (next) {
        void setAnalyticsConsent(true, 'user_action').then((active) => {
          if (mounted.current && request === sequence.current && !active) {
            setError('Analytics could not start. Gameplay is unaffected.');
          }
        });
      }
      return true;
    }).catch(() => {
      if (mounted.current && request === sequence.current) {
        setSaving(false);
        setError(next
          ? 'Your choice could not be saved. Analytics stayed off.'
          : 'Your opt-out could not be saved. Try again.');
      }
      return false;
    });
  }, [hydrated]);

  const value = useMemo<AnalyticsConsentContextValue>(
    () => ({ granted, hydrated, saving, error, setGranted }),
    [granted, hydrated, saving, error, setGranted],
  );

  return <AnalyticsConsentContext.Provider value={value}>{children}</AnalyticsConsentContext.Provider>;
}

export function useAnalyticsConsent(): AnalyticsConsentContextValue {
  const value = useContext(AnalyticsConsentContext);
  if (!value) throw new Error('useAnalyticsConsent must be used inside AnalyticsConsentProvider');
  return value;
}
