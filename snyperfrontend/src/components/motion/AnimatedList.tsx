import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import type { ReactNode } from 'react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { motionTransitions, motionVariants } from '@/lib/motion/variants';
import { AnimatedContent } from './AnimatedContent';

type RecordWithId = { id: string };
type Update = { id: string; revision: number; exitScope?: string };

function ListItem({ id, updated, layout, children }: {
  id: string; updated?: Update; layout: boolean; children: ReactNode;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const highlight = id === updated?.id;
  return <motion.li className="motion-list-item" inert={!present} aria-hidden={present ? undefined : true}
    layout={layout && !reduced ? 'position' : false}
    initial={highlight && !reduced ? motionVariants.listItem.hidden : false}
    animate={motionVariants.listItem.visible}
    variants={{
      exit: (changedId: string) => id === changedId && !reduced ? motionVariants.listItem.exit : { transition: motionTransitions.immediate },
    }} exit="exit">
    <AnimatedContent className="motion-list-highlight" mode="highlight" ready={highlight}
      transitionKey={updated?.revision ?? 0} animateOnMount aria-hidden="true" />
    {children}
  </motion.li>;
}

export function AnimatedList<T extends RecordWithId>({ items, children, className, scope, updated, layout = false }: {
  items: readonly T[]; children: (item: T) => ReactNode; className?: string;
  scope: string; updated?: Update; layout?: boolean;
}) {
  return <ul className={className}>
    <AnimatePresence key={scope} custom={updated?.exitScope === scope ? updated.id : undefined}>
      {items.map(item => <ListItem key={item.id} id={item.id} updated={updated} layout={layout}>{children(item)}</ListItem>)}
    </AnimatePresence>
  </ul>;
}
