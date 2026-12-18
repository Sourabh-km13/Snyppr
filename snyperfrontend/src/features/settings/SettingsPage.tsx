import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';
import { Button } from '@/components/workspace-ui/button';

export default function SettingsPage() {
  const logout = useAuthStore(state => state.logout);
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [sessionError, setSessionError] = useState('');
  async function signOutAll() {
    setSigningOut(true);
    setSessionError('');
    try {
      await logout(true);
      navigate('/login', { replace: true });
    } catch (error) { setSessionError((error as Error).message); }
    finally { setSigningOut(false); }
  }
  return (
    <section className="profile" aria-labelledby="security-title">
      <header>
        <h1 id="security-title" className="account-title">Security</h1>
        <p className="account-lede">Password and signed-in devices.</p>
      </header>
      <div className="profile-panel">
        <h2>Sign-in</h2>
        <ul role="list" className="profile-actions">
          <li>
            <div><strong>Password</strong><p>Get a reset code by email to choose a new password.</p></div>
            <Link to="/forgot-password" className="profile-link">Reset password</Link>
          </li>
          <li>
            <div><strong>Signed-in devices</strong><p>Sign out every device using this account, including this one.</p></div>
            <Button variant="outline" className="min-h-10" loading={signingOut} loadingText="Signing out…" onClick={() => void signOutAll()}>Sign out all devices</Button>
          </li>
        </ul>
        {sessionError && <p role="alert" className="px-6 pb-4 text-sm text-[var(--desk-down)]">{sessionError}</p>}
      </div>
    </section>
  );
}
