import React from 'react';
import { ButtonFeedback } from '@/components/motion/LoadingIndicator';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  loading?: boolean;
  loadingText?: string;
  showSpinner?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading,
  loading,
  loadingText,
  showSpinner = true,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  ...props
}) => {
  const pending = loading ?? isLoading ?? false;
  const baseStyle =
    'motion-button inline-flex items-center justify-center font-medium rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none';

  const sizes = {
    sm: 'px-3 py-1.5 text-xs gap-1.5',
    md: 'px-4 py-2 text-sm gap-2',
    lg: 'px-6 py-3 text-base gap-2.5',
  };

  const variants = {
    primary:
      'bg-[var(--brand-primary)] text-white enabled:hover:bg-[var(--brand-vivid)] shadow-lg shadow-[var(--brand-glow)]',
    secondary:
      'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-subtle)] enabled:hover:border-[var(--brand-primary)] enabled:hover:bg-[var(--bg-surface)]',
    outline:
      'bg-transparent text-[var(--brand-primary)] border border-[var(--brand-primary)] enabled:hover:bg-[var(--bg-secondary)]',
    danger:
      'bg-[var(--color-danger)] text-white enabled:hover:brightness-95',
    ghost:
      'bg-transparent text-[var(--text-secondary)] enabled:hover:text-[var(--text-primary)] enabled:hover:bg-[var(--bg-secondary)]',
  };

  return (
    <button
      className={`${baseStyle} ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
      disabled={disabled || pending}
      aria-busy={pending || props['aria-busy']}
    >
      {loading !== undefined || isLoading !== undefined || loadingText !== undefined
        ? <ButtonFeedback loading={pending} loadingText={loadingText} showSpinner={showSpinner}>
          {leftIcon}<span>{children}</span>{rightIcon}
        </ButtonFeedback>
        : <>{leftIcon}<span>{children}</span>{rightIcon}</>}
    </button>
  );
};
