import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getErrorMessage } from '../api';
import { MenuIcon } from '../ui';

// One lightweight toast system for the whole app.
//   const toast = useToast();  toast.success("Term 'Winter 2026/2027' created");  toast.error(message);
const ToastContext = createContext(null);
const DISMISS_AFTER_MS = 4000;
const MAX_VISIBLE = 5;
let nextId = 0;

export function useToast() {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error('useToast must be used inside <ToastProvider>');
  return toast;
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((kind, message) => {
    const id = ++nextId;
    setToasts((list) => [...list, { id, kind, message: String(message) }].slice(-MAX_VISIBLE));
    timers.current.set(id, setTimeout(() => dismiss(id), DISMISS_AFTER_MS));
    return id;
  }, [dismiss]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const value = useMemo(() => ({
    success: (message) => show('success', message),
    error: (message) => show('error', message),
    warning: (message) => show('warning', message),
    info: (message) => show('info', message),
    dismiss,
  }), [show, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region">
        {toasts.map((t) => (
          // Errors interrupt (role="alert"); everything else is announced politely.
          <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            <p className="toast-message">{t.message}</p>
            <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
              <MenuIcon name="close" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// Runs a create/save/update/delete and reports the outcome as a toast.
// success / error: a string, or a function of the response / error.
// Returns the response; rethrows the error so the caller can still show field errors.
export async function withToast(toast, action, { success, error } = {}) {
  try {
    const result = await action();
    if (success) toast.success(typeof success === 'function' ? success(result) : success);
    return result;
  } catch (err) {
    const fallback = typeof error === 'function' ? error(err) : error;
    toast.error(getErrorMessage(err, fallback));
    throw err;
  }
}
