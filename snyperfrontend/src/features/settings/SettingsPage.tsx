import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';
import { Button } from '@/components/workspace-ui/button';
import { ApiError } from '../../api/http';
import { PasswordRecoveryForm } from '../auth/ForgotPasswordPage';
import { requestPasswordResetCode } from '../auth/requestOtp';

export default function SettingsPage() {
  const logout = useAuthStore(state => state.logout);
  const user = useAuthStore(state => state.currentUser);
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [sendingCode, setSendingCode] = useState(false);
  const [resetError, setResetError] = useState('');
  const [reset, setReset] = useState<{ accountId: string; attempt: number; open: boolean; sendError: string }>();
  const resetButton = useRef<HTMLButtonElement>(null);

  async function startReset() {
    if (!user || sendingCode) return;
    setSendingCode(true);
    setResetError('');
    let sendError = '';
    try {
      await requestPasswordResetCode();
    } catch (error) {
      sendError = (error as Error).message;
      if (!(error instanceof ApiError && error.status === 429)) {
        setResetError(sendError);
        return;
      }
    } finally { setSendingCode(false); }
    if (useAuthStore.getState().currentUser?.id === user.id) {
      setReset(previous => ({ accountId: user.id, attempt: (previous?.attempt ?? 0) + 1, open: true, sendError }));
    }
  }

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
        <p className="account-lede">Manage your sign-in and signed-in devices.</p>
      </header>
      <div className="profile-panel">
        <h2>Sign-in</h2>
        <ul role="list" className="profile-actions">
          {user?.role === 'USER' && <li>
            <div><strong>Password</strong><p>Verify your email to choose a new password.</p></div>
            <Button ref={resetButton} variant="outline" className="min-h-10" disabled={signingOut}
              loading={sendingCode} loadingText="Sending code…" onClick={() => void startReset()}>Reset password</Button>
          </li>}
          <li>
            <div><strong>Signed-in devices</strong><p>Sign out every device using this account, including this one.</p></div>
            <Button variant="outline" className="min-h-10" disabled={sendingCode} loading={signingOut}
              loadingText="Signing out…" onClick={() => void signOutAll()}>Sign out all devices</Button>
          </li>
        </ul>
        {sessionError && <p role="alert" className="px-6 pb-4 text-sm text-[var(--desk-down)]">{sessionError}</p>}
        {resetError && <p role="alert" className="px-6 pb-4 text-sm text-[var(--desk-down)]">{resetError}</p>}
      </div>
      {user && reset?.accountId === user.id && <PasswordRecoveryForm key={reset.attempt} reset={{
        email: user.email,
        sendError: reset.sendError,
        open: reset.open,
        onOpenChange: open => setReset({ ...reset, open }),
        returnFocus: resetButton,
      }} />}
    </section>
  );
}
