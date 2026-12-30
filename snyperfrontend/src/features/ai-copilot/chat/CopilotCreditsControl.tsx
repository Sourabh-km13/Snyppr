import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { creditsQueryKey, getCredits, type GlobalCredits } from '../../../api/credits';
import { browserSessionId } from '../../../api/session-identity';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../../components/workspace-ui/dialog';
import { useAuthStore } from '../../../state/useAuthStore';

const creditsNumber = new Intl.NumberFormat();

function formatUtcDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { timeZone: 'UTC', dateStyle: 'medium' });
}

function planAllowanceCopy(data: GlobalCredits) {
  if (data.plan === 'FREE') {
    if (data.trialExpiresAt) {
      const expired = new Date(data.trialExpiresAt).getTime() <= Date.now();
      return expired
        ? `Free plan includes 20 credits valid for 7 days. Your free credits expired on ${formatUtcDate(data.trialExpiresAt)} UTC.`
        : `Free plan includes 20 credits, valid until ${formatUtcDate(data.trialExpiresAt)} UTC (7 days from signup).`;
    }
    return 'Free plan includes 20 credits, valid for 7 days from signup.';
  }
  if (data.plan === 'PREMIUM') {
    return data.includedExpiresAt
      ? `Premium plan includes 1,500 credits monthly. Next reset: ${formatUtcDate(data.includedExpiresAt)} UTC.`
      : 'Premium plan includes 1,500 credits monthly.';
  }
  if (data.plan === 'STANDARD') {
    return data.includedExpiresAt
      ? `Standard plan includes 500 credits monthly. Next reset: ${formatUtcDate(data.includedExpiresAt)} UTC.`
      : 'Standard plan includes 500 credits monthly.';
  }
  return data.includedExpiresAt
    ? `Monthly credits reset on ${formatUtcDate(data.includedExpiresAt)} UTC.`
    : null;
}

export function CreditsDetails({ data, isError, onReload }: {
  data?: GlobalCredits; isError: boolean; onReload: () => void;
}) {
  const allowance = data ? planAllowanceCopy(data) : null;
  const setupCost = data?.findSetupCost ?? 3;
  const replyCost = data?.copilotReplyCost ?? 1;
  const consultCost = data?.consultationCost ?? 100;
  return <>
    <DialogHeading title="Credits" description="One shared balance for Find Setup checks, Co-pilot replies, and consultations." />
    <div className="copilot-credit-details">
      {data && <p><strong>{creditsNumber.format(data.available)}</strong> credits available</p>}
      {allowance && <p>{allowance}</p>}
      <ul className="workspace-credit-rules">
        <li><strong>Find Setup:</strong> {setupCost} credits per completed check (including no-setup results). Reopening an unlocked setup is free.</li>
        <li><strong>Co-pilot:</strong> {replyCost} credit per completed reply.</li>
        <li><strong>Consultation:</strong> {consultCost} credits per request (up to 2 per month; refunded if rejected or cancelled).</li>
      </ul>
      <p>Online recharge is currently unavailable. During the pilot, credits can be granted by an administrator.</p>
      {isError && <p role="status">Couldn’t load your credit balance right now. Try reloading.</p>}
      {isError && <Button variant="outline" onClick={onReload}>Reload balance</Button>}
    </div>
  </>;
}

export function CopilotCreditsControl() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const token = useAuthStore(state => state.accessToken);
  const sessionId = browserSessionId(token, userId);
  if (!userId || !sessionId) return null;
  return <CreditsButton key={`${userId}:${sessionId}`} userId={userId} sessionId={sessionId} />;
}

function CreditsButton({ userId, sessionId }: { userId: string; sessionId: string }) {
  const [open, setOpen] = useState(false);
  const wallet = useQuery({
    queryKey: creditsQueryKey(userId, sessionId),
    queryFn: ({ signal }) => getCredits(signal),
    gcTime: 0,
    retry: 1,
  });

  return <>
    <Button
      variant="ghost"
      className="copilot-credit-chip"
      data-low={wallet.data && wallet.data.available <= 10 ? '' : undefined}
      aria-label={wallet.data ? creditsNumber.format(wallet.data.available) + ' credits. Open credits' : 'Open credits'}
      onClick={() => { setOpen(true); void wallet.refetch(); }}
    >
      {wallet.data ? <><strong>{creditsNumber.format(wallet.data.available)}</strong> credits</> : 'Credits'}
      <ChevronDown aria-hidden="true" />
    </Button>
    <WorkspaceDialog open={open} onOpenChange={setOpen} className="copilot-dialog copilot-utility-dialog">
      <CreditsDetails data={wallet.data} isError={wallet.isError} onReload={() => void wallet.refetch()} />
    </WorkspaceDialog>
  </>;
}
