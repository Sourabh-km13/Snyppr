import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { post } from '../../api/http';
import { GlassCard } from '../../components/ui/GlassCard';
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
  return <GlassCard className="p-6 space-y-5" hoverEffect={false}>
    <h1 className="text-2xl font-bold">Create your account</h1>
    <form onSubmit={submit} className="space-y-4">
      <Input label="Email address" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
      {error && <p role="alert" className="text-[var(--color-danger)]">{error}</p>}
      <Button type="submit" className="w-full" isLoading={pending}>Send verification code</Button>
    </form>
    <Link to="/login" className="underline">Already have an account? Sign in</Link>
  </GlassCard>;
}
