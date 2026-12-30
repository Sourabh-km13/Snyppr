import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, LockKeyhole } from 'lucide-react';
import { deleteCopilotDraft, getCopilotBootstrap, getCopilotProfile, getCopilotQuestionnaire, type CopilotProfile } from '../../../api/copilot';
import { browserSessionId } from '../../../api/session-identity';
import { Button } from '../../../components/workspace-ui/button';
import { CopilotChatPage } from '../chat/CopilotChatPage';
import SEO from '../../../components/seo/SEO';
import { useAuthStore } from '../../../state/useAuthStore';
import { CopilotOnboardingForm } from './CopilotOnboardingForm';
import { CopilotDeleteDialog, CopilotProfileView } from './CopilotProfileView';
import './copilot-onboarding.css';

function Loading() {
  return <div className="copilot-panel copilot-entry" role="status"><span className="copilot-loading-line" />Loading Co-pilot…</div>;
}

function Retry({ retry }: { retry: () => void }) {
  return <section className="copilot-panel copilot-entry">
    <h2>Co-pilot couldn’t load</h2>
    <p role="status">Check your connection and try again.</p>
    <div className="copilot-action-group"><Button onClick={retry}>Try again</Button>
      <Button asChild variant="ghost"><Link to="/dashboard">Back to charts</Link></Button></div>
  </section>;
}

export default function CopilotOnboardingPage() {
  const userId = useAuthStore(state => state.currentUser?.id);
  const token = useAuthStore(state => state.accessToken);
  const sessionId = browserSessionId(token, userId);
  if (!userId || !sessionId) return <div className="copilot-workspace"><Loading /></div>;
  return <CopilotWorkspace key={`${userId}:${sessionId}`} userId={userId} sessionId={sessionId} />;
}

function CopilotWorkspace({ userId, sessionId }: { userId: string; sessionId: string }) {
  const queryClient = useQueryClient();
  const rootKey = ['copilot', userId, sessionId];
  const bootstrapKey = [...rootKey, 'bootstrap'];
  const draftKey = [...rootKey, 'draft'];
  const profileKey = [...rootKey, 'profile'];
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('view');
  const fromSignup = params.has('welcome');
  const [discard, setDiscard] = useState(false);
  const [status, setStatus] = useState('');
  const titleFocus = useRef<HTMLHeadingElement>(null);
  const bootstrap = useQuery({ queryKey: bootstrapKey, queryFn: ({ signal }) => getCopilotBootstrap(signal), retry: false,
    gcTime: 0, refetchOnWindowFocus: true });
  const complete = bootstrap.data?.onboardingStatus === 'complete';
  const inProgress = bootstrap.data?.onboardingStatus === 'in_progress';
  const chatAvailable = bootstrap.data?.chatAccess === 'available';
  const view = complete ? (requested === 'edit' || requested === 'profile' ? requested : chatAvailable ? 'chat' : 'home') : requested === 'setup' ? 'setup' : 'home';
  const questionnaire = useQuery({ queryKey: draftKey, queryFn: ({ signal }) => getCopilotQuestionnaire(signal),
    enabled: Boolean(bootstrap.data) && view !== 'home' && view !== 'chat', retry: false, gcTime: 0 });
  const profile = useQuery({ queryKey: profileKey, queryFn: ({ signal }) => getCopilotProfile(signal), retry: false, gcTime: 0,
    enabled: complete && (view === 'profile' || view === 'edit'),
    refetchInterval: query => query.state.data?.noteStatus === 'pending' && questionnaire.data?.notesEnabled ? 5_000 : false });
  const title = view === 'setup' ? 'Set up your Co-pilot' : view === 'edit' ? 'Edit your trading profile' : view === 'profile' ? 'Your trading profile' : 'AI Co-pilot';
  const previousView = useRef(view);
  useEffect(() => {
    if (previousView.current !== view && view !== 'setup' && view !== 'edit') titleFocus.current?.focus();
    previousView.current = view;
  }, [view]);

  function updateStatus(onboardingStatus: 'required' | 'in_progress' | 'complete') {
    if (bootstrap.data) queryClient.setQueryData(bootstrapKey, { ...bootstrap.data, onboardingStatus,
      chatAccess: onboardingStatus === 'complete' ? (bootstrap.data.chatEnabled ? 'available' : 'unavailable') : 'onboarding_required' });
  }

  function savedProfile(next: CopilotProfile) {
    updateStatus('complete');
    queryClient.setQueryData(profileKey, next);
    if (questionnaire.data) queryClient.setQueryData(draftKey, { ...questionnaire.data, draft: null });
    setStatus(view === 'edit' ? 'Profile updated.' : 'Setup complete. Your trading profile is ready.');
    void navigate('?view=profile', { replace: true });
  }

  function deletedProfile() {
    updateStatus('required');
    queryClient.removeQueries({ queryKey: profileKey });
    queryClient.removeQueries({ queryKey: draftKey });
    queryClient.removeQueries({ queryKey: [...rootKey, 'chats'] });
    queryClient.removeQueries({ queryKey: [...rootKey, 'chat'] });
    setStatus('Profile deleted.');
    void navigate('/ai-copilot', { replace: true });
  }

  return <div className={view === 'chat' ? 'copilot-workspace copilot-chat-workspace' : 'copilot-workspace'}>
    <SEO title={title} description="Your crypto education and coaching profile." noindex />
    {view !== 'chat' && <header className="copilot-page-head">
      <h1 ref={titleFocus} tabIndex={-1}>{title}</h1>
      {view === 'profile' && chatAvailable ? <Button asChild variant="outline"><Link to="?view=chat">Open chat</Link></Button>
          : <p>AI mentor for crypto education and trading habits.</p>}
    </header>}
    <p className={view === 'chat' ? 'sr-only' : 'copilot-success'} role="status">{status}</p>
    {bootstrap.isPending ? <Loading /> : bootstrap.isError ? <Retry retry={() => void bootstrap.refetch()} />
      : !bootstrap.data ? <section className="copilot-panel copilot-entry">
        <h2>Co-pilot is unavailable</h2><p>You can continue using your charts and other workspace features.</p>
        <Button asChild variant="outline"><Link to="/dashboard">Back to charts</Link></Button>
      </section> : view === 'chat' ? <CopilotChatPage queryKey={rootKey} /> : view === 'home' ? <>
        <section className="copilot-panel copilot-entry">
          <div className="copilot-entry-icon">{complete ? <Check aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}</div>
          <div><h2>{complete ? 'Your trading profile is ready' : inProgress ? 'Resume your trading profile' : 'Create your trading profile'}</h2>
            <p>{complete ? 'Co-pilot conversations will be available in a later release. You can review or update your answers now.'
              : 'Tell us how you trade and what you’d like to change. A completed profile is required for Co-pilot chat.'}</p></div>
          {!complete && <p className="copilot-entry-time">About 5–8 minutes. You can save your place and come back.</p>}
          <div className="copilot-entry-actions">
            <Button asChild><Link to={complete ? '?view=profile' : '?view=setup'}>{complete ? 'View profile' : inProgress ? 'Resume setup' : 'Start setup'} <ArrowRight aria-hidden="true" /></Link></Button>
            <Button asChild variant="outline"><Link to="/dashboard">{fromSignup ? 'Skip for now' : 'Back to charts'}</Link></Button>
            {inProgress && <Button type="button" variant="ghost" onClick={() => setDiscard(true)}>Discard draft</Button>}
          </div>
        </section>
        <p className="copilot-disclaimer">Co-pilot provides general education. For personalized investment or tax advice, speak with a qualified professional.</p>
        {inProgress && <CopilotDeleteDialog open={discard} onOpenChange={setDiscard} title="Discard saved setup?"
          description="Your draft answers will be deleted. You can start setup again whenever you’re ready."
          remove={async signal => {
            const { draft } = await getCopilotQuestionnaire(signal);
            if (draft) await deleteCopilotDraft(draft.revision, signal);
            updateStatus('required'); setDiscard(false); setStatus('Draft deleted.');
          }} />}
      </> : questionnaire.isError || (view !== 'setup' && profile.isError) ? <Retry retry={() => {
        void bootstrap.refetch(); void questionnaire.refetch(); if (view !== 'setup') void profile.refetch();
      }} /> : !questionnaire.data || (view !== 'setup' && !profile.data) ? <Loading />
        : view === 'profile' && profile.data ? <CopilotProfileView profile={profile.data} questionnaire={questionnaire.data} onDeleted={deletedProfile} />
          : <CopilotOnboardingForm key={view} questionnaire={questionnaire.data} editing={view === 'edit' ? profile.data : undefined}
            onDraftSaved={draft => { updateStatus('in_progress'); queryClient.setQueryData(draftKey, { ...questionnaire.data, draft }); }} onComplete={savedProfile} />}
  </div>;
}
