import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { RadioGroup, Tabs } from 'radix-ui';
import { motion } from 'motion/react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { motionTokens } from '@/lib/motion/tokens';

type TabItem<T extends string> = { value: T; label: ReactNode; icon?: ReactNode; count?: ReactNode; disabled?: boolean };
type BaseProps<T extends string> = {
  value: T;
  label: string;
  variant?: 'pill' | 'underline' | 'segmented';
  className?: string;
};
type Props<T extends string> = BaseProps<T> & (
  | { kind: 'navigation'; items: (TabItem<T> & { to: string })[] }
  | { kind: 'choice'; items: TabItem<T>[]; onValueChange: (value: T) => void }
  | { kind?: 'tabs'; items: TabItem<T>[]; onValueChange: (value: T) => void; children: ReactNode; panelClassName?: string }
);

export function AnimatedTabs<T extends string>(props: Props<T>) {
  const scope = useId();
  const reduced = useReducedMotion();
  const { value, label, variant = 'pill', className } = props;
  const listClass = ['motion-tabs', className].filter(Boolean).join(' ');

  function content(item: TabItem<T>) {
    return <>
      {item.value === value && (reduced
        ? <span aria-hidden="true" className="motion-tab-indicator" />
        : <motion.span aria-hidden="true" className="motion-tab-indicator"
            layoutId={`${scope}-indicator`} transition={motionTokens.spring.responsive} />)}
      {item.icon && <span className="motion-tab-icon" aria-hidden="true">{item.icon}</span>}
      <span className="motion-tab-label">{item.label}</span>
      {item.count != null && <span className="motion-tab-count">{item.count}</span>}
    </>;
  }

  if (props.kind === 'navigation') {
    return <nav className={listClass} aria-label={label} data-variant={variant}>
      {props.items.map(item => item.disabled
        ? <span key={item.value} className="motion-tab" role="link" aria-disabled="true">{content(item)}</span>
        : <Link key={item.value} to={item.to} preventScrollReset className="motion-tab"
            aria-current={item.value === value ? 'page' : undefined}>{content(item)}</Link>)}
    </nav>;
  }

  const change = (next: string) => {
    const item = props.items.find(item => item.value === next);
    if (item && !item.disabled && item.value !== value) props.onValueChange(item.value);
  };

  if (props.kind === 'choice') {
    return <RadioGroup.Root className={listClass} data-variant={variant} aria-label={label}
      value={value} onValueChange={change} orientation="horizontal" loop>
      {props.items.map(item => <RadioGroup.Item key={item.value} value={item.value} type="button"
        className="motion-tab" disabled={item.disabled}>{content(item)}</RadioGroup.Item>)}
    </RadioGroup.Root>;
  }

  return <Tabs.Root value={value} onValueChange={change} activationMode="manual">
    <Tabs.List className={listClass} data-variant={variant} aria-label={label}>
      {props.items.map(item => <Tabs.Trigger key={item.value} value={item.value} className="motion-tab"
        disabled={item.disabled}>{content(item)}</Tabs.Trigger>)}
    </Tabs.List>
    {props.items.filter(item => item.value !== value).map(item => <Tabs.Content key={`inactive-${item.value}`} value={item.value} />)}
    <Tabs.Content key="active-panel" value={value} className={props.panelClassName}>{props.children}</Tabs.Content>
  </Tabs.Root>;
}
