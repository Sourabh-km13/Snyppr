import { AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Toast } from 'radix-ui';
import { type ToastItem, useUIStore } from '@/state/useUIStore';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { Button } from '@/components/workspace-ui/button';
import { SuccessMark } from '@/components/motion/SuccessIndicator';
import { LoadingIndicator } from '@/components/motion/LoadingIndicator';

const icons = { warning: AlertTriangle, info: Info, danger: XCircle, success: SuccessMark, loading: LoadingIndicator };

function ToastCard({ toast }: { toast: ToastItem }) {
  const reduced = useReducedMotion();
  const Icon = icons[toast.type];
  const { id, open } = toast;
  const displayed = useRef(false);
  const dismiss = () => useUIStore.getState().removeToast(id);
  useEffect(() => {
    if (!open && (reduced || !displayed.current)) useUIStore.getState().clearToast(id);
  }, [reduced, open, id]);

  return <Toast.Root key={toast.type} open={open} className="motion-toast" data-tone={toast.type}
    ref={node => { if (node) displayed.current = true; }}
    onOpenChange={next => { if (!next) dismiss(); }}
    type={toast.type === 'danger' || toast.type === 'warning' ? 'foreground' : 'background'}
    duration={toast.type === 'loading' ? Infinity : toast.type === 'danger' || toast.type === 'warning' ? 7000 : 5000}
    onAnimationEnd={event => {
      if (event.target === event.currentTarget && event.animationName === 'motion-toast-out') useUIStore.getState().clearToast(id);
    }}>
    <span className="motion-toast-icon" aria-hidden="true"><Icon /></span>
    <div>
      <Toast.Title className="motion-toast-title">{toast.title ?? toast.message}</Toast.Title>
      {toast.title && toast.message && <Toast.Description className="motion-toast-description">{toast.message}</Toast.Description>}
    </div>
    <Toast.Close asChild><Button type="button" variant="ghost" size="icon" aria-label="Dismiss notification"><X aria-hidden="true" /></Button></Toast.Close>
  </Toast.Root>;
}

export function ToastContainer() {
  const toasts = useUIStore(state => state.toasts);
  return <Toast.Provider label="Notification">
    {toasts.map(toast => <ToastCard key={toast.id} toast={toast} />)}
    <Toast.Viewport className="motion-toast-viewport" label="Notifications ({hotkey})" />
  </Toast.Provider>;
}
