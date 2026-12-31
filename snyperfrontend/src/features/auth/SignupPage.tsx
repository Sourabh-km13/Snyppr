import React, { useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, AlertCircle, CheckCircle2, Lock, User, Phone } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { ApiError } from '../../api/http';
import { copilotSetupPath } from '../ai-copilot/onboarding/onboarding-entry';
import { completeSignup } from '../../state/useAuthStore';
import SEO from '../../components/seo/SEO';
import { meetsPasswordPolicy, passwordGroupCount, passwordMaxLength, passwordMinLength, passwordRequirements } from './passwordPolicy';

// ── Password strength ───────────────────────────────────────────────────────────
type Strength = 'weak' | 'fair' | 'good' | 'strong';
function pwStrength(pw: string): { level: Strength; score: number; tip: string } {
  const score = passwordGroupCount(pw) + Number(pw.length >= passwordMinLength);
  const tip =
    pw.length < passwordMinLength ? 'At least 8 characters' :
      !/[A-Z]/.test(pw) ? 'Add an uppercase letter' :
        !/\d/.test(pw) ? 'Add a number' :
          !/[^A-Za-z0-9]/.test(pw) ? 'Add a special character' : '';
  const level: Strength = score <= 1 ? 'weak' : score <= 2 ? 'fair' : score <= 3 ? 'good' : 'strong';
  return { level, score, tip };
}
const STR_COLOR: Record<Strength, string> = {
  weak: 'bg-[var(--color-danger)]', fair: 'bg-amber-400',
  good: 'bg-yellow-400', strong: 'bg-[var(--color-success)]',
};
const STR_LABEL: Record<Strength, string> = {
  weak: 'Weak', fair: 'Fair', good: 'Good', strong: 'Strong',
};

export default function SignupPage() {
  const location = useLocation();
  if (location.state?.signupVerified !== true) {
    return <Navigate to="/signup" replace state={{ notice: 'Verify your email to finish signup.' }} />;
  }
  return <SignupDetailsForm />;
}

function SignupDetailsForm() {
  const navigate = useNavigate();
  const [authError, setAuthError] = useState('');
  const phoneInput = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [terms, setTerms] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [showCpw, setShowCpw] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const isLoading = submitting;

  const str = password ? pwStrength(password) : null;

  function validate() {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Full name is required';
    if (!phone.trim()) e.phone = 'Contact number is required';
    else if (!/^\d{10}$/.test(phone.replace(/[\s\-()]/g, ''))) e.phone = 'Enter a valid 10-digit mobile number';
    if (!password) e.password = 'Password is required';
    else if (!meetsPasswordPolicy(password)) e.password = passwordRequirements;
    if (!confirmPw) e.confirmPw = 'Please confirm your password';
    else if (confirmPw !== password) e.confirmPw = 'Passwords do not match';
    if (!terms) e.terms = 'Accept the Terms & Conditions to continue';
    return e;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAuthError('');
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      await completeSignup({ fullName: name.trim(), phone, password });
      navigate(copilotSetupPath, { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_SIGNUP_GRANT') {
        navigate('/signup', { replace: true, state: { notice: 'Verify your email again to finish signup.' } });
      } else if (error instanceof ApiError && error.code === 'PHONE_ALREADY_IN_USE') {
        setErrors(previous => ({ ...previous, phone: error.message }));
        phoneInput.current?.focus();
      } else setAuthError((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = authError;

  return (
    <div className="w-full flex flex-col items-stretch">
      <SEO title="Create Account" description="Finish creating your Snyprr account." noindex />
      <div className="mb-6 space-y-2">
        <h1>Create your account</h1>
        <p className="text-sm text-[var(--text-muted)]">Your email is verified. Enter your account details.</p>
      </div>

      {displayError && (
        <div className="flex items-start gap-2 p-3 mb-4 rounded-xl bg-[var(--color-danger-bg)] border border-[var(--color-danger)]/30 text-[var(--color-danger)] text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span role="alert">{displayError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>

        {/* Full Name */}
        <div className="space-y-1">
          <label htmlFor="signup-name" className="text-xs font-medium text-[var(--text-secondary)] tracking-wide">
            Full Name <span className="text-[var(--color-danger)]">*</span>
          </label>
          <div className="relative">
            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
            <input id="signup-name" type="text" value={name} onChange={e => { setName(e.target.value); setErrors(p => ({ ...p, name: '' })); }}
              aria-label="Full name" maxLength={120} placeholder="Your full name" autoComplete="name"
              className={`w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] transition-all ${errors.name ? 'border-[var(--color-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--brand-primary)]'}`} />
          </div>
          {errors.name && <p className="text-xs text-[var(--color-danger)] flex items-center gap-1"><AlertCircle className="w-3 h-3" />{errors.name}</p>}
        </div>

        {/* Phone Number */}
        <div className="space-y-1">
          <label htmlFor="signup-phone" className="text-xs font-medium text-[var(--text-secondary)] tracking-wide">
            Contact Number <span className="text-[var(--color-danger)]">*</span>
          </label>
          <div className="relative">
            <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
            <input ref={phoneInput} id="signup-phone" type="tel" value={phone} readOnly={submitting} onChange={e => { setPhone(e.target.value.replace(/\D/g, '')); setErrors(p => ({ ...p, phone: '' })); }}
              aria-label="Indian mobile number" placeholder="10-digit mobile number" autoComplete="tel" maxLength={10}
              aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'signup-phone-error' : undefined}
              className={`w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] transition-all ${errors.phone ? 'border-[var(--color-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--brand-primary)]'}`} />
          </div>
          {errors.phone && <p id="signup-phone-error" role="alert" className="text-xs text-destructive flex items-center gap-1"><AlertCircle className="w-3 h-3" aria-hidden="true" />{errors.phone}</p>}
        </div>

        {/* Password */}
        <div className="space-y-1">
          <label htmlFor="signup-password" className="text-xs font-medium text-[var(--text-secondary)] tracking-wide">
            Password <span className="text-[var(--color-danger)]">*</span>
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
            <input id="signup-password" type={showPw ? 'text' : 'password'} value={password} onChange={e => { setPassword(e.target.value); setErrors(p => ({ ...p, password: '' })); }}
              aria-label="Password" maxLength={passwordMaxLength} placeholder="Min. 8 characters" autoComplete="new-password"
              className={`w-full pl-10 pr-11 py-2.5 rounded-xl bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] transition-all ${errors.password ? 'border-[var(--color-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--brand-primary)]'}`} />
            <button type="button" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(!showPw)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {password && str && (
            <div className="space-y-1 mt-1">
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map(i => (
                  <div key={i} className={`flex-1 h-1 rounded-full transition-all ${i <= str.score ? STR_COLOR[str.level] : 'bg-[var(--bg-secondary)]'}`} />
                ))}
              </div>
              <div className="flex justify-between text-[10px]">
                <span className={str.level === 'strong' ? 'text-[var(--color-success)] font-semibold' : str.level === 'weak' ? 'text-[var(--color-danger)] font-semibold' : 'text-amber-400 font-semibold'}>
                  {STR_LABEL[str.level]}
                </span>
                {str.tip && <span className="text-[var(--text-muted)]">{str.tip}</span>}
              </div>
            </div>
          )}
          {errors.password && <p className="text-xs text-[var(--color-danger)] flex items-center gap-1"><AlertCircle className="w-3 h-3" />{errors.password}</p>}
        </div>

        {/* Confirm Password */}
        <div className="space-y-1">
          <label htmlFor="signup-confirm-password" className="text-xs font-medium text-[var(--text-secondary)] tracking-wide">
            Confirm Password <span className="text-[var(--color-danger)]">*</span>
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
            <input id="signup-confirm-password" type={showCpw ? 'text' : 'password'} value={confirmPw} onChange={e => { setConfirmPw(e.target.value); setErrors(p => ({ ...p, confirmPw: '' })); }}
              aria-label="Confirm password" maxLength={passwordMaxLength} placeholder="Re-enter password" autoComplete="new-password"
              className={`w-full pl-10 pr-11 py-2.5 rounded-xl bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] transition-all ${errors.confirmPw ? 'border-[var(--color-danger)]' : confirmPw && confirmPw === password ? 'border-[var(--color-success)]' : 'border-[var(--border-subtle)] focus:border-[var(--brand-primary)]'}`} />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {confirmPw && confirmPw === password && <CheckCircle2 className="w-4 h-4 text-[var(--color-success)]" />}
              <button type="button" aria-label={showCpw ? 'Hide password confirmation' : 'Show password confirmation'} onClick={() => setShowCpw(!showCpw)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                {showCpw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          {errors.confirmPw && <p className="text-xs text-[var(--color-danger)] flex items-center gap-1"><AlertCircle className="w-3 h-3" />{errors.confirmPw}</p>}
        </div>

        {/* Terms */}
        <label className="flex items-start gap-2.5 cursor-pointer group">
          <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} className="mt-0.5" />
          <span className="text-xs text-[var(--text-muted)] leading-relaxed">
            I agree to{' '}
            <Link to="/terms" className="text-[var(--brand-primary)] hover:underline">Terms & Conditions</Link>
            {' '}and{' '}
            <Link to="/privacy" className="text-[var(--brand-primary)] hover:underline">Privacy Policy</Link>.
            Nothing on this platform constitutes financial advice.
          </span>
        </label>
        {errors.terms && <p className="text-xs text-[var(--color-danger)] flex items-center gap-1 -mt-2"><AlertCircle className="w-3 h-3" />{errors.terms}</p>}

        <Button type="submit" variant="primary" size="lg" className="w-full mt-1" isLoading={isLoading}>
          Create Account →
        </Button>
      </form>

      <p className="text-center text-sm text-[var(--text-muted)] mt-5">
        Already have an account?{' '}
        <Link to="/login" className="text-[var(--brand-primary)] font-medium hover:underline">Sign in</Link>
      </p>
    </div>
  );
}
