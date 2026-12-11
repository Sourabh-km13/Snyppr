import React, { useState } from 'react';
import { post } from '../../api/http';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft, AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';


export default function ForgotPasswordPage() {
    const [email, setEmail] = useState('');
    const [submitted, setSubmitted] = useState(false);
    const [isLoading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!email.trim()) return;

        setLoading(true);
        setError('');
        try {
            await post('/auth/forgot-password', { email });
            setSubmitted(true);
        } catch (error) { setError((error as Error).message); }
        finally { setLoading(false); }
    };

    return (
        <div className="w-full max-w-sm mx-auto space-y-6">
            <div className="text-center space-y-1.5">
                <h2 className="text-2xl font-bold text-[var(--text-primary)]">Reset Password</h2>
                <p className="text-sm text-[var(--text-muted)]">
                    {submitted
                        ? 'If the address is eligible, a reset code will be sent.'
                        : "Enter your email address to request a reset code."}
                </p>
            </div>

            {submitted ? (
                <div className="p-4 rounded-2xl bg-[var(--color-success-bg)] border border-[var(--color-success)]/30 text-center">
                    <p className="text-sm font-semibold text-[var(--color-success)] mb-1">Check your email</p>
                    <p className="text-xs text-[var(--text-muted)]">
                        Continue to the <Link to="/reset-password" state={{ email }} className="underline">reset form</Link>.
                    </p>
                </div>
            ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                    <Input
                        type="email"
                        label="Email address" placeholder="your@email.com"
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); setError(''); }}
                        leftIcon={<Mail className="w-4 h-4" />}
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
                        Send reset code
                    </Button>
                </form>
            )}

            <div className="text-center">
                <Link
                    to="/login"
                    className="inline-flex items-center gap-1.5 text-sm text-[var(--brand-primary)] hover:underline"
                >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                </Link>
            </div>
        </div>
    );
}
