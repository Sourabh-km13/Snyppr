import { Suspense, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Logo } from '../components/ui/Logo';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AnimatedAuthBackground } from '../features/auth/AnimatedAuthBackground';
import './auth.css';

export function AuthLayout() {
  const { pathname } = useLocation();
  const lastTypedAt = useRef(-Infinity);

  return (
    <div className="auth-layout">
      <div className="auth-panel">
        <header className="auth-header">
          <Link to="/" aria-label="Snyprr.ai home">
            <Logo className="h-10 w-auto object-contain" />
          </Link>
          <ThemeToggle />
        </header>
        <main
          className="auth-main"
          onInputCapture={({ target }) => {
            if (target instanceof HTMLInputElement && target.type !== 'checkbox') {
              lastTypedAt.current = performance.now();
            }
          }}
        >
          <Suspense fallback={<p className="auth-form" role="status">Loading…</p>}>
            <div className="auth-form" key={pathname}><Outlet /></div>
          </Suspense>
        </main>
        <footer className="auth-footer">
          © {new Date().getFullYear()} Snyprr.ai · Predictions only. Not financial advice.
        </footer>
      </div>
      <aside className="auth-visual" aria-label="About Snyprr.ai">
        <AnimatedAuthBackground lastTypedAt={lastTypedAt} />
        <div className="auth-visual-copy">
          <p className="auth-visual-headline">Find your edge.<br /><span>Stay ahead.</span></p>
          <p className="auth-visual-description">One place for your market insights and alerts.</p>
        </div>
      </aside>
    </div>
  );
}
