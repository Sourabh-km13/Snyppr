import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBeforeUnload, useBlocker, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Compass } from 'lucide-react';
import { ApiError } from '../../../api/http';
import { getCopilotProfile, getCopilotQuestionnaire, saveCopilotDraft, saveCopilotProfile,
  type CopilotAnswers, type CopilotDraft, type CopilotProfile, type CopilotQuestionnaire, type CopilotSection } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../../components/workspace-ui/dialog';
import { activeSections, missingAnswers, pruneAnswers } from './onboarding-flow';
import { OnboardingQuestion } from './OnboardingQuestion';
import { mentorWelcome } from './mentor-welcome';
import { AnimatedContent } from '../../../components/motion/AnimatedContent';

export function CopilotOnboardingForm({ questionnaire, editing, standalone, chatEnabled, exit, onExit, onDiscard, onDraftSaved, onComplete }: {
  questionnaire: CopilotQuestionnaire; editing?: CopilotProfile;
  standalone: boolean; chatEnabled: boolean; exit: string; onExit: () => void; onDiscard?: () => void;
  onDraftSaved: (draft: CopilotDraft) => void; onComplete: (profile: CopilotProfile) => void;
}) {
  const initial = editing ?? questionnaire.draft;
  const [answers, setAnswers] = useState<CopilotAnswers>(() => pruneAnswers(questionnaire.sections, initial?.answers ?? {}));
  const [revision, setRevision] = useState(initial?.revision ?? null);
  const [resumeStep, setResumeStep] = useState(questionnaire.draft?.step ?? 'eligibility');
  const [consent, setConsent] = useState(Boolean(initial));
  const [noteConsent, setNoteConsent] = useState(editing?.noteConsent ?? false);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<{ text: string; conflict?: boolean }>();
  const [pending, setPending] = useState<'continue' | 'save' | 'reload'>();
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController>(null);
  const leave = useRef(false);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const view = editing ? 'edit' : 'setup';
  const list = activeSections(questionnaire.sections, answers);
  const firstIncomplete = list.findIndex(section => missingAnswers(section, answers).length > 0);
  const requested = list.findIndex(section => section.id === (params.get('step') ?? (editing ? 'eligibility' : resumeStep)));
  const resume = requested < 0 ? Math.max(0, firstIncomplete) : requested;
  const current = firstIncomplete === -1 ? resume : Math.min(firstIncomplete, resume);
  const section = list[current]!;
  const last = current === list.length - 1;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !leave.current && dirty
    && (currentLocation.pathname !== nextLocation.pathname || new URLSearchParams(nextLocation.search).get('view') !== view));

  useBeforeUnload(event => {
    if (!dirty || leave.current) return;
    event.preventDefault();
    event.returnValue = '';
  });
  useEffect(() => () => request.current?.abort(), []);
  const focusKey = editing ? 'edit' : section.id;
  useEffect(() => { heading.current?.focus(); }, [focusKey]);
  useEffect(() => {
    if (!editing && params.get('step') !== section.id) setParams({ view, step: section.id }, { replace: true, preventScrollReset: true });
  }, [editing, params, section.id, setParams, view]);

  function go(id: string, replace = false) {
    setParams({ view, step: id }, { replace });
  }

  function change(id: string, value: string | string[]) {
    setAnswers(previous => pruneAnswers(questionnaire.sections, { ...previous, [id]: value }));
    setDirty(true);
    setErrors(previous => ({ ...previous, [id]: '' }));
    setFailure(undefined);
  }

  function validate(target: CopilotSection, requireAnswers: boolean) {
    const fields = requireAnswers ? (editing ? list.flatMap(item => missingAnswers(item, answers)) : missingAnswers(target, answers)) : [];
    const grandfathered = questionnaire.flow === 'mentor' && editing ? ['learningStyle', 'riskProcess', 'chatLanguage'] : [];
    const next = Object.fromEntries(fields.filter(id => !grandfathered.includes(id)).map(id => [id, 'Choose an answer to continue.']));
    if (answers.residence !== 'IN' && (!requireAnswers || answers.residence)) next.residence = 'The pilot is open to people who live in India.';
    if (answers.adult !== 'yes' && (!requireAnswers || answers.adult)) next.adult = 'You must be 18 or older to set up Co-pilot.';
    if (!consent) next.consent = 'Allow profile storage to save the setup.';
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      if (next.residence || next.adult || next.consent) go('eligibility');
      requestAnimationFrame(() => document.getElementById(`copilot-${first}-field`)?.querySelector<HTMLElement>('input, select')?.focus());
    }
    return !first;
  }

  function report(error: unknown) {
    setFailure({ text: error instanceof Error ? error.message : 'Could not save your changes. Try again.',
      conflict: error instanceof ApiError && error.status === 409 });
  }

  async function submit(action: 'continue' | 'save', proceed?: () => void) {
    if (request.current || !validate(section, action === 'continue')) return;
    setFailure(undefined);
    if (!editing && action === 'continue' && last && firstIncomplete >= 0) {
      go(list[firstIncomplete]!.id);
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    try {
      if (action === 'continue' && (editing || last) && revision) {
        const profile = await saveCopilotProfile(Boolean(editing), { revision, answers, bankVersion: questionnaire.bankVersion, noteConsent, flow: questionnaire.flow }, controller.signal);
        leave.current = true;
        onComplete(profile);
        return;
      }
      const step = action === 'save' || last ? section.id : list[current + 1]!.id;
      const saved = await saveCopilotDraft({ revision, answers, step, bankVersion: questionnaire.bankVersion,
        consentVersion: questionnaire.consentVersion, flow: questionnaire.flow }, controller.signal);
      setRevision(saved.revision);
      setAnswers(saved.answers);
      setResumeStep(saved.step);
      setDirty(false);
      onDraftSaved(saved);
      if (action === 'save') {
        leave.current = true;
        if (proceed) proceed();
        else {
          onExit();
          void navigate(exit, { replace: standalone });
        }
      } else go(saved.step);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (proceed) blocker.reset?.();
        report(error);
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(undefined);
    }
  }

  async function reloadSaved() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending('reload');
    try {
      const saved = editing ? await getCopilotProfile(controller.signal) : (await getCopilotQuestionnaire(controller.signal)).draft;
      const step = saved && 'step' in saved ? saved.step : 'eligibility';
      setAnswers(pruneAnswers(questionnaire.sections, saved?.answers ?? {}));
      setRevision(saved?.revision ?? null);
      setConsent(Boolean(saved));
      setNoteConsent(saved && 'noteConsent' in saved ? saved.noteConsent : false);
      setDirty(false);
      setFailure(undefined);
      setResumeStep(step);
      if (!editing) go(step, true);
    } catch (error) {
      if (!controller.signal.aborted) report(error);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(undefined);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submit('continue');
  }

  const title = editing ? 'Mentor preferences' : section.id === 'eligibility'
    ? 'Meet your trading mentor.' : questionnaire.flow === 'mentor' ? section.questions[0]!.label : section.title;
  const headingId = 'copilot-setup-heading';
  const total = (questionnaire.flow === 'mentor' ? questionnaire.sections : list).length - 1;
  const beginner = answers.experience === 'new';
  const psychology = Array.isArray(answers.challenges) && answers.challenges.some(value => ['fomo', 'revenge', 'overtrading'].includes(value));
  const preview = psychology ? 'We can work on slowing down decisions when the market feels urgent.'
    : beginner ? 'We’ll build from the basics and explain unfamiliar terms as we go.'
    : answers.experience ? 'We’ll build on what you know and focus on the decisions that shape your process.'
    : 'Your answers shape the examples, feedback, and starting points you’ll see in chat.';
  const instruction = section.id === 'eligibility'
    ? 'The pilot is open to adults who live in India.'
    : section.description;
  const canSave = consent && answers.residence === 'IN' && answers.adult === 'yes';
  const displayQuestions = editing
    ? list.filter(item => item.id !== 'eligibility').flatMap(item => item.questions)
    : section.questions;
  const starter = !editing && last && chatEnabled ? mentorWelcome(answers) : undefined;

  return <>
    <div className="copilot-mentor-layout" data-editing={Boolean(editing)}>
      <div className="copilot-mentor-masthead">
        <div className="copilot-mentor-brand"><Compass size={22} aria-hidden="true" /><span>Anchor <small>AI Co-pilot</small></span></div>
        {!editing && <p className="copilot-mentor-meta">About 2 minutes</p>}
      </div>
      <article className="copilot-panel copilot-form-panel" data-eligibility={!editing && section.id === 'eligibility'} aria-labelledby={headingId}>
        {!editing && <div className="copilot-mentor-progress">
          <p>{current === 0 ? 'Before we start' : <>Question {current} of {total}</>}</p>
          <div className="copilot-mentor-track" role="progressbar" aria-label="Mentor setup progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={current}>
            {Array.from({ length: total }, (_, index) => <span key={index} data-reached={index < current} />)}
          </div>
        </div>}
        <form onSubmit={handleSubmit} noValidate onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement && event.target.type !== 'text')) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }}>
          <AnimatedContent transitionKey={editing ? 'edit' : section.id} mode="rise">
            <header className="copilot-section-head">
              <h1 ref={heading} id={headingId} tabIndex={-1}>{title}</h1>
              {editing ? <p>Update any preference. Anchor will use your changes in future replies.</p> : <>
                {section.id === 'eligibility' ? <p>{preview}</p> : <p>{instruction ?? preview}</p>}
                {section.id === 'eligibility' && <p className="copilot-eligibility-note">{instruction}</p>}
              </>}
            </header>
            <fieldset className="copilot-fields" disabled={Boolean(pending)}>
              {displayQuestions.map(question => <OnboardingQuestion key={question.id} question={question} value={answers[question.id]}
                headingId={!editing && questionnaire.flow === 'mentor' && section.id !== 'eligibility' ? headingId : undefined}
                error={errors[question.id]} onChange={value => change(question.id, value)} />)}
              {section.id === 'eligibility' && !editing && <div id="copilot-consent-field" className="copilot-consent">
                <label><input type="checkbox" name="profileConsent" checked={consent} aria-invalid={Boolean(errors.consent)}
                  aria-describedby={errors.consent ? 'copilot-consent-help copilot-consent-error' : 'copilot-consent-help'}
                  onChange={event => { setConsent(event.target.checked); setDirty(true); setErrors(previous => ({ ...previous, consent: '' })); }} />
                  <span>Allow Snyprr to store my answers and use them to personalize my Co-pilot.</span></label>
                <p className="copilot-help" id="copilot-consent-help">Drafts expire 30 days after the last save. You can delete your profile in Co-pilot. <Link to="/privacy" target="_blank" rel="noreferrer">Privacy policy</Link></p>
                {errors.consent && <p id="copilot-consent-error" className="copilot-error" role="status">{errors.consent}</p>}
              </div>}
              {(last || editing) && questionnaire.notesEnabled && <div className="copilot-consent">
                <label><input type="checkbox" name="noteConsent" checked={noteConsent} onChange={event => { setNoteConsent(event.target.checked); setDirty(true); }} />
                  <span>Create an optional AI mentor note from selected answers.</span></label>
                <p className="copilot-help">Groq processes selected answers about your coaching preferences to create the note.</p>
              </div>}
            </fieldset>
          </AnimatedContent>
          {starter && <p className="copilot-first-conversation">Start your first chat with “{starter.label}”. You can edit the message before sending.</p>}
          {failure && <div className="copilot-message" role="status">
            <p className="copilot-error">{failure.text}</p>
            {failure.conflict && <Button type="button" variant="outline" loading={pending === 'reload'} onClick={() => void reloadSaved()}>Reload saved answers</Button>}
          </div>}
          <div className="copilot-form-actions">
            {editing ? <Button asChild variant="ghost"><Link to="?view=profile">Cancel</Link></Button>
              : current > 0 ? <Button type="button" variant="ghost" disabled={Boolean(pending)} onClick={() => go(list[current - 1]!.id)}>
                <ArrowLeft aria-hidden="true" /> Back
              </Button> : <Button asChild variant="ghost"><Link to={exit} replace={standalone} onClick={() => { if (!dirty) onExit(); }}>
                {standalone ? 'Skip for now' : 'Back to workspace'}
              </Link></Button>}
            <div className="copilot-action-group">
              {!editing && canSave && <Button type="button" variant="outline" disabled={Boolean(pending)} loading={pending === 'save'} onClick={() => void submit('save')}>Save and exit</Button>}
              <Button type="submit" disabled={Boolean(pending)} loading={pending === 'continue'}>
                {editing ? 'Save changes' : last ? chatEnabled ? 'Open chat' : 'Finish setup' : <>Continue <ArrowRight aria-hidden="true" /></>}
              </Button>
            </div>
          </div>
        </form>
      </article>
      {onDiscard && !editing && <Button type="button" variant="ghost" className="copilot-draft-control" disabled={Boolean(pending)} onClick={onDiscard}>Discard draft…</Button>}
    </div>
    <WorkspaceDialog open={blocker.state === 'blocked'} busy={pending === 'save'} onOpenChange={open => { if (!open && blocker.state === 'blocked') blocker.reset(); }} className="copilot-dialog">
      <DialogHeading title={editing ? 'Leave preferences?' : 'Leave setup?'} description={editing || !canSave
        ? 'Your latest changes will be lost if you leave.' : 'Save your latest answers before leaving, or come back to your last saved step.'} busy={pending === 'save'} />
      <div className="copilot-dialog-actions">
        <Button type="button" variant="outline" data-dialog-initial="preferred" disabled={Boolean(pending)} onClick={() => blocker.reset?.()}>Keep editing</Button>
        <Button type="button" variant="ghost" disabled={Boolean(pending)} onClick={() => {
          if (blocker.location?.pathname === exit) onExit();
          blocker.proceed?.();
        }}>Leave without saving</Button>
        {!editing && canSave && <Button type="button" loading={pending === 'save'} disabled={Boolean(pending)} onClick={() => {
          if (blocker.state !== 'blocked') return;
          void submit('save', () => {
            if (blocker.location.pathname === exit) onExit();
            blocker.proceed();
          });
        }}>Save and leave</Button>}
      </div>
    </WorkspaceDialog>
  </>;
}
