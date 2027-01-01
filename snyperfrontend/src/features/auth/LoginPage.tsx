import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { PageLoader } from '../../components/ui/PageLoader';
import { useAuthStore } from '../../state/useAuthStore';
import SEO from '../../components/seo/SEO';
import { calendarEventLink } from '../calendar/calendar-link';
import { postLoginDestination } from '../ai-copilot/onboarding/onboarding-entry';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const notice: string | undefined = location.state?.notice;
  const params = new URLSearchParams(location.search);
  const requestedPage = calendarEventLink(params.get('event')) ?? (params.has('copilot') ? '/ai-copilot' : undefined);
  const { login, isLoading, authError, clearError, currentUser, restoring, sessionNotice } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!email.trim() || !password) {
      setLocalError('Please enter your email and password.');
      return;
    }
    clearError();
    setLocalError('');
    try {
      const account = await login(email.trim(), password);
      const destination = postLoginDestination(account, requestedPage);
      navigate(destination, { replace: true });
    } catch { /* The store supplies the error message. */ }
  };

  if (restoring) return <PageLoader defer />;
  if (currentUser) {
    return <Navigate to={postLoginDestination(currentUser, requestedPage)} replace />;
  }

  const displayError = localError || authError;

  return (
    <div className="w-full flex flex-col items-stretch">
      <SEO title="Sign In" description="Sign in to your Snyprr.ai account." noindex />

      <div className="mb-8 space-y-2">
        <h1>Welcome back</h1>
        <p className="text-sm text-[var(--text-muted)]">Sign in to your Snyprr.ai account.</p>
      </div>

      <form onSubmit={handleLogin} className="flex flex-col gap-5">
        {(notice || sessionNotice) && <p role="status" className="text-sm">{notice || sessionNotice}</p>}

        {displayError && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] p-3 text-sm">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{displayError}</span>
          </div>
        )}

        <Input
          label="Email Address"
          name="email"
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setLocalError(''); }}
          autoComplete="email"
        />

        <Input
          label="Password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          placeholder="••••••••"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setLocalError(''); }}
          autoComplete="current-password"
          rightIcon={
            <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          }
        />

        <div className="flex items-center justify-end -mt-2">
          <Link to="/login/forgot-password" className="text-xs text-[var(--brand-primary)] hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={isLoading}>
          Sign In
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-[var(--text-muted)]">
        Don't have an account?{' '}
        <Link to="/signup" className="text-[var(--brand-primary)] font-medium hover:underline">
          Create account
        </Link>
      </p>
    </div>
  );
}
