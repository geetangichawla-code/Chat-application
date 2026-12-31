import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastTone = 'default' | 'success' | 'error' | 'info';

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

const DEFAULT_DURATION = 2400;
const ERROR_DURATION = 3600;

export function useToasts() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timerRef = useRef<number | null>(null);
  const nextIdRef = useRef(0);

  const dismissToast = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((text: string, tone: ToastTone = 'default') => {
    const id = (nextIdRef.current += 1);
    setToast({ id, text, tone });
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(
      () => {
        timerRef.current = null;
        setToast(null);
      },
      tone === 'error' ? ERROR_DURATION : DEFAULT_DURATION,
    );
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return { toast, showToast, dismissToast };
}
