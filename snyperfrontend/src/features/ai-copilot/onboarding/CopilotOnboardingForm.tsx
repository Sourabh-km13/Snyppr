import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBeforeUnload, useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { ApiError } from '../../../api/http';
import { getCopilotProfile, getCopilotQuestionnaire, saveCopilotDraft, saveCopilotProfile,
  type CopilotAnswers, type CopilotDraft, type CopilotProfile, type CopilotQuestionnaire, type CopilotSection } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../../components/workspace-ui/dialog';
import { activeSections, missingAnswers, pruneAnswers } from './onboarding-flow';
import { OnboardingQuestion } from './OnboardingQuestion';

export function CopilotOnboardingForm({ questionnaire, editing, onDraftSaved, onComplete }: {
  questionnaire: CopilotQuestionnaire; editing?: CopilotProfile;
  onDraftSaved: (draft: CopilotDraft) => void; onComplete: (profile: CopilotProfile) => void;
}) {
  const initial = editing ?? questionnaire.draft;
  const [answers, setAnswers] = useState<CopilotAnswers>(initial?.answers ?? {});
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
  const location = useLocation();
  const navigate = useNavigate();
  const view = editing ? 'edit' : 'setup';
  const list = activeSections(questionnaire.sections, answers);
  const firstIncomplete = list.findIndex(section => missingAnswers(section, answers).length > 0);
  const requested = list.findIndex(section => section.id === (params.get('step') ?? (editing ? 'eligibility' : resumeStep)));
  const current = editing || firstIncomplete === -1 ? Math.max(0, requested) : Math.min(firstIncomplete, Math.max(0, requested));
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
  useEffect(() => { heading.current?.focus(); }, [section.id]);
  useEffect(() => {
    if (params.get('step') !== section.id) setParams({ view, step: section.id }, { replace: true, preventScrollReset: true });
  }, [params, section.id, setParams, view]);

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
    const fields = requireAnswers ? missingAnswers(target, answers) : [];
    const next = Object.fromEntries(fields.map(id => [id, 'Choose an answer to continue.']));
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

  async function submit(action: 'continue' | 'save') {
    if (request.current || !validate(section, action === 'continue')) return;
    setFailure(undefined);
    if (editing && !last) {
      go(list[current + 1]!.id);
      return;
    }
    if (action === 'continue' && last && firstIncomplete >= 0) {
      go(list[firstIncomplete]!.id);
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    try {
      if (action === 'continue' && last && revision) {
        const profile = await saveCopilotProfile(Boolean(editing), { revision, answers, bankVersion: questionnaire.bankVersion, noteConsent }, controller.signal);
        leave.current = true;
        onComplete(profile);
        return;
      }
      const step = action === 'save' || last ? section.id : list[current + 1]!.id;
      const saved = await saveCopilotDraft({ revision, answers, step, bankVersion: questionnaire.bankVersion,
        consentVersion: questionnaire.consentVersion }, controller.signal);
      setRevision(saved.revision);
      setAnswers(saved.answers);
      setResumeStep(saved.step);
      setDirty(false);
      onDraftSaved(saved);
      if (action === 'save') {
        leave.current = true;
        void navigate('/dashboard');
      } else go(saved.step);
    } catch (error) {
      if (!controller.signal.aborted) report(error);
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
      setAnswers(saved?.answers ?? {});
      setRevision(saved?.revision ?? null);
      setConsent(Boolean(saved));
      setNoteConsent(saved && 'noteConsent' in saved ? saved.noteConsent : false);
      setDirty(false);
      setFailure(undefined);
      go(step, true);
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

  return <>
    <div className="copilot-setup-grid">
      <aside className="copilot-rail" aria-label="Setup progress">
        <p className="copilot-progress-count">Step {current + 1} of {list.length}</p>
        <progress max={list.length} value={current + 1} aria-label="Setup progress" />
        <ol>
          {list.map((item, index) => <li key={item.id} aria-current={index === current ? 'step' : undefined}>
            <span className="copilot-step-marker" aria-hidden="true">{index < current ? <Check size={14} /> : index + 1}</span>
            <span>{item.title}</span>
          </li>)}
        </ol>
      </aside>
      <article className="copilot-panel copilot-form-panel">
        <header className="copilot-section-head">
          <h2 ref={heading} tabIndex={-1}>{section.title}</h2>
          {section.description && <p>{section.description}</p>}
        </header>
        <form onSubmit={handleSubmit} noValidate onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement && event.target.type !== 'text')) {
            event.preventDefault(); event.currentTarget.requestSubmit();
          }
        }}>
          <fieldset className="copilot-fields" disabled={Boolean(pending)}>
            {section.questions.map(question => <OnboardingQuestion key={question.id} question={question} value={answers[question.id]}
              error={errors[question.id]} onChange={value => change(question.id, value)} />)}
            {section.id === 'results' && answers.majorLoss === 'yes' && <p className="copilot-help">
              If a loss feels overwhelming, it’s okay to step away from trading and talk to someone you trust.
            </p>}
            {section.id === 'eligibility' && !editing && <div id="copilot-consent-field" className="copilot-consent">
              <label><input type="checkbox" name="profileConsent" checked={consent} aria-invalid={Boolean(errors.consent)}
                aria-describedby={errors.consent ? 'copilot-consent-help copilot-consent-error' : 'copilot-consent-help'}
                onChange={event => { setConsent(event.target.checked); setDirty(true); setErrors(previous => ({ ...previous, consent: '' })); }} />
                <span>Allow Snyppr to store my answers and use them to personalize my Co-pilot.</span></label>
              <p className="copilot-help" id="copilot-consent-help">Your saved draft stays available for 30 days after your last save. You can delete your profile in Co-pilot. <Link to="/privacy" target="_blank" rel="noreferrer">Privacy policy</Link></p>
              {errors.consent && <p id="copilot-consent-error" className="copilot-error" role="status">{errors.consent}</p>}
            </div>}
            {last && questionnaire.notesEnabled && <div className="copilot-consent">
              <label><input type="checkbox" name="noteConsent" checked={noteConsent} onChange={event => { setNoteConsent(event.target.checked); setDirty(true); }} />
                <span>Create an optional AI mentor note from selected answers.</span></label>
              <p className="copilot-help">Groq helps select which coaching preferences to highlight. Your free-text goal is kept out of that request.</p>
            </div>}
          </fieldset>
          {failure && <div className="copilot-message" role="status">
            <p className="copilot-error">{failure.text}</p>
            {failure.conflict && <Button type="button" variant="outline" loading={pending === 'reload'} onClick={() => void reloadSaved()}>Reload saved answers</Button>}
          </div>}
          <div className="copilot-form-actions">
            {current > 0 ? <Button type="button" variant="ghost" disabled={Boolean(pending)} onClick={() => go(list[current - 1]!.id)}>
              <ArrowLeft aria-hidden="true" /> Back
            </Button> : <Button asChild variant="ghost"><Link to={location.pathname + (editing ? '?view=profile' : '')}>Cancel</Link></Button>}
            <div className="copilot-action-group">
              {!editing && <Button type="button" variant="outline" disabled={Boolean(pending)} loading={pending === 'save'} onClick={() => void submit('save')}>Save and exit</Button>}
              <Button type="submit" disabled={Boolean(pending)} loading={pending === 'continue'}>
                {last ? editing ? 'Save changes' : 'Finish setup' : <>Continue <ArrowRight aria-hidden="true" /></>}
              </Button>
            </div>
          </div>
        </form>
      </article>
    </div>
    <WorkspaceDialog open={blocker.state === 'blocked'} onOpenChange={open => { if (!open && blocker.state === 'blocked') blocker.reset(); }} className="copilot-dialog">
      <DialogHeading title="Leave without saving?" description="Your last saved answers will still be available. Any unsaved changes will be lost." />
      <div className="copilot-dialog-actions">
        <Button type="button" variant="outline" data-dialog-initial="preferred" onClick={() => blocker.reset?.()}>Keep editing</Button>
        <Button type="button" variant="destructive" onClick={() => blocker.proceed?.()}>Leave without saving</Button>
      </div>
    </WorkspaceDialog>
  </>;
}
