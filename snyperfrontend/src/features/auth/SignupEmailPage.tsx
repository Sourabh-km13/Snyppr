import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { post } from '../../api/http';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';

export default function SignupEmailPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      await post('/auth/signup', { email });
      navigate('/verify-otp', { state: { email } });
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
      <Input label="Email address" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
      {error && <p role="alert" className="text-[var(--color-danger)]">{error}</p>}
      <Button type="submit" className="w-full" isLoading={pending}>Send verification code</Button>
    </form>
    <p className="text-center text-sm text-[var(--text-muted)]">
      Already have an account?{' '}
      <Link to="/login" className="font-medium text-[var(--brand-primary)] hover:underline">Sign in</Link>
    </p>
  </div>;
}
