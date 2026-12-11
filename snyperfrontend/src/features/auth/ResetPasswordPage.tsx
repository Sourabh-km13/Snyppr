import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { post } from '../../api/http';
import { KeyRound, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';

export default function ResetPasswordPage() {
    const navigate = useNavigate();
    const [email, setEmail] = useState(useLocation().state?.email ?? '');
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPw, setConfirmPw] = useState('');
    const [showPw, setShowPw] = useState(false);
    const [isLoading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        if (password.length < 8) {
            setError('Password must be at least 8 characters.');
            return;
        }
        if (password !== confirmPw) {
            setError('Passwords do not match.');
            return;
        }

        setLoading(true);
        try {
            await post('/auth/reset-password', { email, code, newPassword: password });
            navigate('/login', { replace: true, state: { notice: 'Password updated. Sign in with your new password.' } });
        } catch (error) { setError((error as Error).message); }
        finally { setLoading(false); }
    };

    return (
        <div className="w-full max-w-sm mx-auto space-y-6">
            <div className="text-center space-y-1.5">
                <h2 className="text-2xl font-bold text-[var(--text-primary)]">Set New Password</h2>
                <p className="text-sm text-[var(--text-muted)]">
                    Choose a strong password for your account.
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <Input label="Email address" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
                <Input label="Reset code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} required />
                <Input
                    type={showPw ? 'text' : 'password'}
                    label="New password" maxLength={256} autoComplete="new-password" placeholder="New password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    leftIcon={<KeyRound className="w-4 h-4" />}
                    rightIcon={
                        <button
                            type="button"
                            onClick={() => setShowPw(!showPw)}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                            tabIndex={-1}
                        >
                            {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                    }
                    required
                    disabled={isLoading}
                />
                <Input
                    type={showPw ? 'text' : 'password'}
                    label="Confirm new password" maxLength={256} autoComplete="new-password" placeholder="Confirm new password"
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    leftIcon={<KeyRound className="w-4 h-4" />}
                    required
                    disabled={isLoading}
                />
                {error && (
                    <p className="text-xs text-[var(--color-danger)] flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                        {error}
                    </p>
                )}
                <Button
                    type="submit"
                    variant="primary"
                    className="w-full justify-center"
                    isLoading={isLoading}
                >
                    Update Password
                </Button>
            </form>
        </div>
    );
}
