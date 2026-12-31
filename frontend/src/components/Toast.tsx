import { CircleAlert, CircleCheck, Info, Sparkles } from 'lucide-react';
import type { ToastMessage } from '../hooks/useToasts';

export function Toast({ toast }: { toast: ToastMessage | null }) {
  if (!toast) return null;
  const Icon =
    toast.tone === 'error'
      ? CircleAlert
      : toast.tone === 'success'
        ? CircleCheck
        : toast.tone === 'info'
          ? Info
          : Sparkles;
  return (
    <div
      key={toast.id}
      className={`toast toast-${toast.tone}`}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <Icon size={16} aria-hidden="true" />
      <span>{toast.text}</span>
    </div>
  );
}
