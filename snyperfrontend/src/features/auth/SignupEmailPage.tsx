import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { requestOtp } from './requestOtp';

export default function SignupEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const notice = typeof location.state?.notice === 'string' ? location.state.notice : '';
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address || pending) return;
    setPending(true);
    setError('');
    try {
      const { delivery } = await requestOtp('signup', address);
      navigate('/verify-otp', { state: { email: address, codeSent: delivery === 'sent' } });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setPending(false);
    }
  }
  return <div className="space-y-6">
    <div className="space-y-2">
      <h1>Create your account</h1>
      <p className="text-sm text-[var(--text-muted)]">Enter your email to receive a verification code.</p>
    </div>
    <form onSubmit={submit} className="space-y-4">
      {notice && <p role="status" className="text-sm">{notice}</p>}
      <Input label="Email address" type="email" autoComplete="email" value={email} disabled={pending} onChange={e => {
        setEmail(e.target.value);
        setError('');
      }} required />
      {error && <p role="alert" className="text-[var(--color-danger)]">{error}</p>}
      <Button type="submit" className="w-full" isLoading={pending}>Send verification code</Button>
    </form>
    <p className="text-center text-sm text-[var(--text-muted)]">
      Already have an account?{' '}
      <Link to="/login" className="font-medium text-[var(--brand-primary)] hover:underline">Sign in</Link>
      {' · '}
      <Link to="/forgot-password" className="font-medium text-[var(--brand-primary)] hover:underline">Forgot password</Link>
    </p>
  </div>;
}
