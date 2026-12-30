import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/utils/shadcn';

export function WorkspaceDialog({
  open, onOpenChange, busy = false, placement = 'center', returnFocus, fallbackFocus, className, children,
}: {
  open: boolean; onOpenChange: (open: boolean) => void; busy?: boolean;
  placement?: 'center' | 'left' | 'right' | 'bottom'; className?: string;
  returnFocus?: RefObject<HTMLElement | null>; fallbackFocus?: () => HTMLElement | null; children: ReactNode;
}) {
  const trigger = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  return <Dialog.Root open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="motion-overlay" />
      <Dialog.Content ref={content} className={cn('motion-dialog', className)} data-placement={placement} inert={!open}
        onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
        onPointerDownOutside={event => { if (busy) event.preventDefault(); }}
        onOpenAutoFocus={event => {
          trigger.current = returnFocus?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
          const initial = content.current?.querySelector<HTMLElement>('[data-dialog-initial="preferred"]')
            ?? content.current?.querySelector<HTMLElement>('[data-dialog-initial]');
          if (initial) { event.preventDefault(); initial.focus({ preventScroll: true }); }
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const target = returnFocus?.current ?? trigger.current;
          const fallback = fallbackFocus?.() ?? document.getElementById('workspace-content');
          if (target?.isConnected && target.getClientRects().length && !target.closest(':disabled, [inert]')) {
            target.focus({ preventScroll: true });
          } else {
            fallback?.focus({ preventScroll: true });
          }
        }}>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function DialogHeading({ title, description, busy, focusOnMount = false }: {
  title: ReactNode; description?: ReactNode; busy?: boolean; focusOnMount?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (focusOnMount) heading.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  return <header className="motion-dialog-heading">
    <div><Dialog.Title ref={heading} tabIndex={-1} data-dialog-initial>{title}</Dialog.Title><Dialog.Description className={description ? undefined : 'sr-only'}>
      {description ?? title}
    </Dialog.Description></div>
    <Dialog.Close asChild>
      <Button type="button" size="icon" variant="ghost" aria-label="Close dialog" disabled={busy}><X aria-hidden="true" /></Button>
    </Dialog.Close>
  </header>;
}
