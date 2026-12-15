import type { ReactNode } from 'react';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';

const widths = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-xl', '2xl': 'max-w-2xl' };

export function Modal({ isOpen, onClose, title, children, maxWidth = 'md' }: {
  isOpen: boolean; onClose: () => void; title?: string; children: ReactNode; maxWidth?: keyof typeof widths;
}) {
  return <WorkspaceDialog open={isOpen} onOpenChange={open => { if (!open) onClose(); }} className={`legacy-modal ${widths[maxWidth]}`}>
    <DialogHeading title={title ?? 'Dialog'} />
    {children}
  </WorkspaceDialog>;
}
