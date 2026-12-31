import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Mail } from 'lucide-react';
import { ApiError, post } from '../../api/http';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { clearSessionAfterPasswordReset, useAuthStore } from '../../state/useAuthStore';
import { meetsPasswordPolicy, passwordMaxLength, passwordRequirements } from './passwordPolicy';
import { requestOtp } from './requestOtp';

type RecoveryStep =
    | { kind: 'email' }
    | { kind: 'code'; email: string; sent: boolean }
    | { kind: 'password'; email: string };

export default function ForgotPasswordPage() {
    const location = useLocation();
    const navigate = useNavigate();
    const restoring = useAuthStore(state => state.restoring);
    const currentUser = useAuthStore(state => state.currentUser);
    const [email, setEmail] = useState<string>(() => typeof location.state?.email === 'string' ? location.state.email : '');
    const [step, setStep] = useState<RecoveryStep>({ kind: 'email' });
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [pending, setPending] = useState<'send' | 'verify' | 'complete' | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const headingRef = useRef<HTMLHeadingElement>(null);
    const emailRef = useRef<HTMLInputElement>(null);
    const focusEmail = useRef(false);

    useEffect(() => {
        if (step.kind !== 'email') headingRef.current?.focus();
        else if (focusEmail.current) {
            focusEmail.current = false;
            emailRef.current?.focus();
        }
    }, [step.kind]);

    function returnToEmail(message = '') {
        focusEmail.current = true;
        setStep({ kind: 'email' });
        setCode('');
        setPassword('');
        setConfirmPassword('');
        setShowPassword(false);
        setNotice('');
        setError(message);
    }

    async function sendCode(event: FormEvent) {
        event.preventDefault();
        if (pending || step.kind === 'password') return;
        const address = step.kind === 'code' ? step.email : email.trim().toLowerCase();
        if (!address) return;
        setPending('send');
        setError('');
        setNotice('');
        try {
            const { delivery } = await requestOtp('forgot-password', address);
            setEmail(address);
            setCode('');
            setStep({ kind: 'code', email: address, sent: delivery === 'sent' });
            if (step.kind === 'code') {
                setNotice(delivery === 'sent' ? 'A new code was sent. Use the latest code.' : 'New code request received.');
            }
        } catch (error) {
            if (step.kind === 'code' && error instanceof ApiError && error.code === 'OTP_DELIVERY_FAILED') {
                returnToEmail(error.message);
            } else {
                setError((error as Error).message);
            }
        } finally {
            setPending(null);
        }
    }

    async function verifyCode(event: FormEvent) {
        event.preventDefault();
        if (pending || step.kind !== 'code') return;
        setPending('verify');
        setError('');
        setNotice('');
        try {
            await post('/auth/forgot-password/verify', { email: step.email, code });
            setCode('');
            setStep({ kind: 'password', email: step.email });
        } catch (error) {
            setError((error as Error).message);
        } finally {
            setPending(null);
        }
    }

    async function savePassword(event: FormEvent) {
        event.preventDefault();
        if (pending || step.kind !== 'password') return;
        setError('');
        if (!meetsPasswordPolicy(password)) {
            setError(passwordRequirements);
            return;
        }
        if (password !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }
        setPending('complete');
        try {
            await post('/auth/forgot-password/complete', { email: step.email, newPassword: password });
            clearSessionAfterPasswordReset(step.email);
            navigate('/login', { replace: true, state: { notice: 'Password updated. Sign in with your new password.' } });
        } catch (error) {
            if (error instanceof ApiError && error.code === 'INVALID_RECOVERY_GRANT') returnToEmail(error.message);
            else setError((error as Error).message);
        } finally {
            setPending(null);
        }
    }

    if (restoring) return <p role="status">Checking your session…</p>;
    if (currentUser) return <Navigate to="/login" replace />;

    return (
        <div className="w-full space-y-6">
            <div className="space-y-2">
                <h1 ref={headingRef} tabIndex={step.kind === 'email' ? undefined : -1}>
                    {step.kind === 'email' ? 'Forgot your password?' : step.kind === 'code' ? 'Verify your email' : 'Choose a new password'}
                </h1>
                <p className="text-sm text-[var(--text-muted)]">
                    {step.kind === 'email' && 'Enter the email address you use to sign in.'}
                    {step.kind === 'code' && <>
                        {step.sent ? 'Code sent to ' : 'Code requested for '}
                        <strong className="break-all">{step.email}</strong>.
                        {step.sent ? ' Enter the code within five minutes.' : ' Check your inbox and spam folder for the code.'}
                    </>}
                    {step.kind === 'password' && <>
                        Email verified for <strong className="break-all">{step.email}</strong>.
                    </>}
                </p>
            </div>

            {error && (
                <p role="alert" className="flex items-center gap-1.5 text-xs text-[var(--color-danger)]">
                    <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    {error}
                </p>
            )}
            {notice && <p role="status" className="text-sm text-[var(--text-muted)]">{notice}</p>}

            {step.kind === 'email' && (
                <form onSubmit={sendCode} className="space-y-4">
                    <Input ref={emailRef} type="email" autoComplete="email" label="Email address" value={email}
                        onChange={event => { setEmail(event.target.value); setError(''); }}
                        leftIcon={<Mail className="h-4 w-4" />} required disabled={pending !== null} />
                    <Button type="submit" className="w-full" isLoading={pending === 'send'}>Send code</Button>
                </form>
            )}

            {step.kind === 'code' && (
                <div className="space-y-4">
                    <form onSubmit={verifyCode} className="space-y-4">
                        <Input label="Verification code" inputMode="numeric" autoComplete="one-time-code"
                            pattern="[0-9]{6}" maxLength={6} value={code} required disabled={pending !== null}
                            onChange={event => { setCode(event.target.value.replace(/\D/g, '')); setError(''); }} />
                        <Button type="submit" className="w-full" disabled={pending === 'send'} isLoading={pending === 'verify'}>Verify code</Button>
                    </form>
                    <form onSubmit={sendCode} className="flex flex-wrap justify-center gap-x-6 gap-y-2">
                        <Button type="submit" variant="ghost" disabled={pending === 'verify'} isLoading={pending === 'send'}>Request another code</Button>
                        <Button type="button" variant="ghost" disabled={pending !== null} onClick={() => returnToEmail()}>Change email</Button>
                    </form>
                </div>
            )}

            {step.kind === 'password' && (
                <form onSubmit={savePassword} className="space-y-4">
                    <Input type={showPassword ? 'text' : 'password'} label="New password"
                        maxLength={passwordMaxLength} value={password} autoComplete="new-password" required disabled={pending !== null}
                        aria-describedby="recovery-password-requirements" onChange={event => setPassword(event.target.value)}
                        rightIcon={
                            <button type="button" aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
                                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                onClick={() => setShowPassword(!showPassword)}>
                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                        } />
                    <p id="recovery-password-requirements" className="text-xs text-[var(--text-muted)]">{passwordRequirements}</p>
                    <Input type={showPassword ? 'text' : 'password'} label="Confirm new password"
                        maxLength={passwordMaxLength} value={confirmPassword} autoComplete="new-password" required disabled={pending !== null}
                        onChange={event => setConfirmPassword(event.target.value)} />
                    <Button type="submit" className="w-full" isLoading={pending === 'complete'}>Update password</Button>
                </form>
            )}

            <div className="text-center">
                <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-[var(--brand-primary)] hover:underline">
                    <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" /> Back to Sign In
                </Link>
            </div>
        </div>
    );
}
