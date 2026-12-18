import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../state/useAuthStore';
import { ArrowRight, Send, Shield } from 'lucide-react';
import { GlassCard } from '../../components/ui/GlassCard';
import { Button } from '../../components/ui/Button';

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
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">Platform Settings</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">
          Telegram alerts and account security.
        </p>
      </div>

      <div className="space-y-5">

        <GlassCard hoverEffect={false} className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Send className="w-4 h-4 text-[var(--brand-primary)]" /> Telegram alerts
          </h3>
          <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">Trade setup alerts</p>
              <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                Get a Telegram message when a new setup is published. Link your chat and choose whether to receive alerts.
              </p>
            </div>
            <Link to="/settings/telegram" className="inline-flex items-center gap-1.5 flex-shrink-0 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]">
              Manage <ArrowRight className="w-3.5 h-3.5" aria-hidden />
            </Link>
          </div>
        </GlassCard>

        {/* ── Security ───────────────────────────────────────────────────── */}
        <GlassCard hoverEffect={false} className="p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--brand-primary)]" /> Security
          </h3>
          <div className="space-y-3">

            {/* ── Change Password ── */}
            <Link className="underline text-sm" to="/forgot-password">Reset password by email</Link>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">Active Sessions</p>
                <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                  Sign out every device using this account.
                </p>
              </div>
              <Button variant="secondary" size="sm" isLoading={signingOut} onClick={() => void signOutAll()}>
                Sign out all devices
              </Button>
            </div>
            {sessionError && <p role="alert">{sessionError}</p>}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
