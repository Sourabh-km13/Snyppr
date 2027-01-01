import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Mail } from 'lucide-react';
import { ApiError, post } from '../../api/http';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { PageLoader } from '../../components/ui/PageLoader';
import { DialogHeading, WorkspaceDialog } from '@/components/workspace-ui/dialog';
import { Button as WorkspaceButton } from '@/components/workspace-ui/button';
import { notify } from '@/components/feedback/notify';
import { authenticatedRequest, clearSessionAfterPasswordReset, useAuthStore } from '../../state/useAuthStore';
import { meetsPasswordPolicy, passwordMaxLength, passwordRequirements } from './passwordPolicy';
import { requestOtp, requestPasswordResetCode } from './requestOtp';

type RecoveryStep =
    | { kind: 'email' }
    | { kind: 'code'; email: string; sent: boolean }
    | { kind: 'password'; email: string };

export default function ForgotPasswordPage() {
    const location = useLocation();
    const restoring = useAuthStore(state => state.restoring);
    const currentUser = useAuthStore(state => state.currentUser);
    if (restoring) return <PageLoader defer />;
    if (currentUser) return <Navigate to="/login" replace />;
    return <PasswordRecoveryForm initialEmail={typeof location.state?.email === 'string' ? location.state.email : ''} />;
}

type ResetDialog = {
    email: string;
    sendError: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    returnFocus: RefObject<HTMLButtonElement | null>;
};

function PasswordVisibilityButton({ field, visible, onToggle }: {
    field: string;
    visible: boolean;
    onToggle: () => void;
}) {
    return (
        <WorkspaceButton type="button" variant="ghost" size="icon" className="-mr-2"
            aria-label={`${visible ? 'Hide' : 'Show'} ${field}`} onClick={onToggle}>
            {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </WorkspaceButton>
    );
}

export function PasswordRecoveryForm({ initialEmail = '', reset }: { initialEmail?: string; reset?: ResetDialog }) {
    const navigate = useNavigate();
    const [email, setEmail] = useState(initialEmail);
    const [step, setStep] = useState<RecoveryStep>(() => reset
        ? { kind: 'code', email: reset.email, sent: !reset.sendError }
        : { kind: 'email' });
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmation, setShowConfirmation] = useState(false);
    const [pending, setPending] = useState<'send' | 'verify' | 'complete' | null>(null);
    const [error, setError] = useState(reset?.sendError ?? '');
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
        setShowConfirmation(false);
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
            let sent = true;
            if (reset) await requestPasswordResetCode();
            else sent = (await requestOtp('forgot-password', address)).delivery === 'sent';
            setEmail(address);
            setCode('');
            setStep({ kind: 'code', email: address, sent });
            if (step.kind === 'code') {
                setNotice(sent ? 'A new code was sent. Use the latest code.' : 'New code request received.');
            }
        } catch (error) {
            if (!reset && step.kind === 'code' && error instanceof ApiError && error.code === 'OTP_DELIVERY_FAILED') {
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
            if (reset) {
                await authenticatedRequest('/auth/reset-password/verify', { method: 'POST', body: JSON.stringify({ code }) });
            } else {
                await post('/auth/forgot-password/verify', { email: step.email, code });
            }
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
            if (reset) {
                await authenticatedRequest('/auth/reset-password/complete', {
                    method: 'POST', body: JSON.stringify({ newPassword: password }),
                });
            } else {
                await post('/auth/forgot-password/complete', { email: step.email, newPassword: password });
            }
            const message = 'Password updated. Sign in with your new password.';
            if (reset) notify.success(message);
            clearSessionAfterPasswordReset(step.email);
            if (!reset) navigate('/login', { replace: true, state: { notice: message } });
        } catch (error) {
            if (error instanceof ApiError && error.code === 'INVALID_RECOVERY_GRANT') {
                if (reset) {
                    setStep({ kind: 'code', email: reset.email, sent: false });
                    setPassword('');
                    setConfirmPassword('');
                    setShowPassword(false);
                    setShowConfirmation(false);
                    setError(error.message);
                } else returnToEmail(error.message);
            } else setError((error as Error).message);
        } finally {
            setPending(null);
        }
    }

    const Heading = reset ? 'h3' : 'h1';
    const form = (
        <div className="w-full space-y-6">
            <div className="space-y-2">
                <Heading ref={headingRef} tabIndex={step.kind === 'email' ? undefined : -1}
                    data-dialog-initial={reset ? 'preferred' : undefined}
                    className={reset ? 'text-base font-semibold' : undefined}>
                    {step.kind === 'email' ? 'Forgot your password?' : step.kind === 'code' ? 'Verify your email' : 'Choose a new password'}
                </Heading>
                <p className="text-sm text-[var(--text-muted)]">
                    {step.kind === 'email' && 'Enter the email address you use to sign in.'}
                    {step.kind === 'code' && reset && !step.sent && <>
                        Enter the latest code for <strong className="break-all">{step.email}</strong> or request another.
                    </>}
                    {step.kind === 'code' && (!reset || step.sent) && <>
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
                        {!reset && <Button type="button" variant="ghost" disabled={pending !== null} onClick={() => returnToEmail()}>Change email</Button>}
                    </form>
                </div>
            )}

            {step.kind === 'password' && (
                <form onSubmit={savePassword} className="space-y-4">
                    <Input type={showPassword ? 'text' : 'password'} label="New password"
                        maxLength={passwordMaxLength} value={password} autoComplete="new-password" required disabled={pending !== null}
                        aria-describedby="recovery-password-requirements" onChange={event => setPassword(event.target.value)}
                        rightIcon={
                            <PasswordVisibilityButton field="new password" visible={showPassword}
                                onToggle={() => setShowPassword(value => !value)} />
                        } />
                    <p id="recovery-password-requirements" className="text-xs text-[var(--text-muted)]">{passwordRequirements}</p>
                    <Input type={showConfirmation ? 'text' : 'password'} label="Confirm new password"
                        maxLength={passwordMaxLength} value={confirmPassword} autoComplete="new-password" required disabled={pending !== null}
                        onChange={event => setConfirmPassword(event.target.value)} rightIcon={
                            <PasswordVisibilityButton field="password confirmation" visible={showConfirmation}
                                onToggle={() => setShowConfirmation(value => !value)} />
                        } />
                    <Button type="submit" className="w-full" isLoading={pending === 'complete'}>Update password</Button>
                </form>
            )}

            {!reset && <div className="text-center">
                <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-[var(--brand-primary)] hover:underline">
                    <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" /> Back to Sign In
                </Link>
            </div>}
        </div>
    );
    if (!reset) return form;
    return (
        <WorkspaceDialog open={reset.open} onOpenChange={reset.onOpenChange} busy={pending !== null} returnFocus={reset.returnFocus} className="account-shell">
            <DialogHeading title="Reset password" description="Updating your password signs you out on every device." busy={pending !== null} />
            {form}
        </WorkspaceDialog>
    );
}
