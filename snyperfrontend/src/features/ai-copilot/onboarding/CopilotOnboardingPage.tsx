import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { deleteCopilotDraft, getCopilotBootstrap, getCopilotProfile, getCopilotQuestionnaire, type CopilotProfile } from '../../../api/copilot';
import { browserSessionId } from '../../../api/session-identity';
import { Logo } from '../../../components/ui/Logo';
import { Button } from '../../../components/workspace-ui/button';
import { CopilotChatPage } from '../chat/CopilotChatPage';
import SEO from '../../../components/seo/SEO';
import { useAuthStore } from '../../../state/useAuthStore';
import { CopilotOnboardingForm } from './CopilotOnboardingForm';
import { CopilotDeleteDialog, CopilotProfileView } from './CopilotProfileView';
import { copilotSetupPath, skipCopilotSetup } from './onboarding-entry';
import './copilot-onboarding.css';

function Loading() {
  return <div className="copilot-panel copilot-entry" role="status"><span className="copilot-loading-line" />Loading Co-pilot…</div>;
}

function Retry({ retry, exit }: { retry: () => void; exit: string }) {
  return <section className="copilot-panel copilot-entry">
    <h1>Co-pilot couldn’t load</h1>
    <p role="status">Check your connection and try again.</p>
    <div className="copilot-action-group"><Button onClick={retry}>Try again</Button>
      <Button asChild variant="ghost"><Link to={exit}>Go to workspace</Link></Button></div>
  </section>;
}

export default function CopilotOnboardingPage({ standalone = false }: { standalone?: boolean }) {
  const user = useAuthStore(state => state.currentUser);
  const token = useAuthStore(state => state.accessToken);
  const sessionId = browserSessionId(token, user?.id);
  const exit = user?.adminAccess ? '/admin' : '/dashboard';
  const content = user && sessionId
    ? <CopilotWorkspace key={user.id + ':' + sessionId} userId={user.id} sessionId={sessionId} standalone={standalone} exit={exit} />
    : <div className="copilot-workspace"><Loading /></div>;
  if (!standalone) return content;
  return <div className="trading-workspace copilot-standalone">
    <a href="#mentor-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:p-3">Skip to content</a>
    <header className="copilot-standalone-head">
      <Link to="/" aria-label="Snyprr home"><Logo className="h-8 w-auto" /></Link>
    </header>
    <main id="mentor-content" tabIndex={-1}>{content}</main>
  </div>;
}

function CopilotWorkspace({ userId, sessionId, standalone, exit }: {
  userId: string; sessionId: string; standalone: boolean; exit: string;
}) {
  const queryClient = useQueryClient();
  const rootKey = ['copilot', userId, sessionId];
  const bootstrapKey = [...rootKey, 'bootstrap'];
  const draftKey = [...rootKey, 'draft'];
  const profileKey = [...rootKey, 'profile'];
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const requested = params.get('view');
  const [discard, setDiscard] = useState(false);
  const [status, setStatus] = useState('');
  const titleFocus = useRef<HTMLHeadingElement>(null);
  const finishingStandalone = useRef(false);
  const bootstrap = useQuery({ queryKey: bootstrapKey, queryFn: ({ signal }) => getCopilotBootstrap(signal), retry: false,
    gcTime: 0, refetchOnWindowFocus: true });
  const complete = bootstrap.data?.onboardingStatus === 'complete';
  const chatAvailable = bootstrap.data?.chatAccess === 'available';
  const view = complete ? (requested === 'edit' || requested === 'profile' ? requested : chatAvailable ? 'chat' : 'home') : 'setup';
  const questionnaire = useQuery({ queryKey: draftKey, queryFn: ({ signal }) => getCopilotQuestionnaire(signal),
    enabled: Boolean(bootstrap.data) && (!standalone || !complete) && (view === 'setup' || view === 'edit' || view === 'profile'),
    retry: false, gcTime: 0 });
  const profile = useQuery({ queryKey: profileKey, queryFn: ({ signal }) => getCopilotProfile(signal), retry: false, gcTime: 0,
    enabled: complete && !standalone && view !== 'home',
    refetchInterval: query => view === 'profile' && query.state.data?.noteStatus === 'pending' && questionnaire.data?.notesEnabled ? 5_000 : false });
  const title = view === 'setup' ? 'Personalize your Co-pilot' : view === 'edit' ? 'Mentor preferences' : view === 'profile' ? 'Your trading profile' : 'AI Co-pilot';
  const previousView = useRef(view);
  useEffect(() => {
    if (previousView.current !== view && (view === 'profile' || view === 'home')) titleFocus.current?.focus();
    previousView.current = view;
  }, [view]);

  function updateStatus(onboardingStatus: 'required' | 'in_progress' | 'complete') {
    if (bootstrap.data) queryClient.setQueryData(bootstrapKey, { ...bootstrap.data, onboardingStatus,
      chatAccess: onboardingStatus === 'complete' ? (bootstrap.data.chatEnabled ? 'available' : 'unavailable') : 'onboarding_required' });
  }

  function savedProfile(next: CopilotProfile) {
    finishingStandalone.current = standalone;
    updateStatus('complete');
    queryClient.setQueryData(profileKey, next);
    if (questionnaire.data) queryClient.setQueryData(draftKey, { ...questionnaire.data, draft: null });
    setStatus(view === 'edit' ? 'Preferences updated.' : 'Your Co-pilot is ready.');
    const search = view === 'edit' || !bootstrap.data?.chatEnabled ? '?view=profile' : '?view=chat';
    void navigate('/ai-copilot' + search, { replace: true, state: { fromSetup: view === 'setup' } });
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

  if (standalone && (complete || bootstrap.data === null)) {
    return finishingStandalone.current ? <div className="copilot-workspace"><Loading /></div> : <Navigate to={exit} replace />;
  }
  if (!standalone && params.has('welcome')) return <Navigate to={copilotSetupPath} replace />;

  return <div className={view === 'chat' ? 'copilot-workspace copilot-chat-workspace' : 'copilot-workspace'}>
    <SEO title={title} description="Personalize Anchor, your AI trading mentor." noindex />
    {bootstrap.data && (view === 'profile' || view === 'home') && <header className="copilot-page-head">
      <h1 ref={titleFocus} tabIndex={-1}>{title}</h1>
      {view === 'profile' && chatAvailable && <Button asChild variant="outline"><Link to="?view=chat">Open chat</Link></Button>}
    </header>}
    <p className="sr-only" role="status">{status}</p>
    {bootstrap.isPending ? <Loading /> : bootstrap.isError ? <Retry exit={exit} retry={() => void bootstrap.refetch()} />
      : !bootstrap.data ? <section className="copilot-panel copilot-entry">
        <h1>Co-pilot is unavailable</h1><p>You can continue using charts and the rest of your workspace.</p>
        <Button asChild variant="outline"><Link to={exit}>Go to workspace</Link></Button>
      </section> : view === 'chat' ? <CopilotChatPage queryKey={rootKey} answers={profile.data?.answers} focusHeading={location.state?.fromSetup === true} /> : view === 'home' ?
        <section className="copilot-panel copilot-entry">
          <h2>Your trading profile is ready</h2>
          <p>Chat is currently unavailable. You can review or update your mentor preferences.</p>
          <Button asChild><Link to="?view=profile">View profile <ArrowRight aria-hidden="true" /></Link></Button>
        </section>
      : questionnaire.isError || ((view === 'edit' || view === 'profile') && profile.isError) ? <Retry exit={exit} retry={() => {
        void questionnaire.refetch(); if (view !== 'setup') void profile.refetch();
      }} /> : !questionnaire.data || (view !== 'setup' && !profile.data) ? <Loading />
        : view === 'profile' && profile.data ? <CopilotProfileView profile={profile.data} questionnaire={questionnaire.data} onDeleted={deletedProfile} />
        : <>
          <CopilotOnboardingForm key={view + ':' + status} questionnaire={questionnaire.data} editing={view === 'edit' ? profile.data : undefined}
            exit={exit} standalone={standalone} chatEnabled={bootstrap.data.chatEnabled} onExit={() => { if (standalone) skipCopilotSetup(userId); }}
            onDiscard={questionnaire.data.draft ? () => setDiscard(true) : undefined}
            onDraftSaved={draft => { updateStatus('in_progress'); queryClient.setQueryData(draftKey, { ...questionnaire.data, draft }); }} onComplete={savedProfile} />
          <CopilotDeleteDialog open={discard} onOpenChange={setDiscard} title="Discard saved setup?"
            description="Your draft answers will be deleted. You can start again whenever you’re ready."
            remove={async signal => {
              const { draft } = await getCopilotQuestionnaire(signal);
              if (draft) await deleteCopilotDraft(draft.revision, signal);
              updateStatus('required');
              queryClient.setQueryData(draftKey, { ...questionnaire.data, draft: null });
              setDiscard(false);
              setStatus('Draft deleted.');
            }} />
        </>}
  </div>;
}
