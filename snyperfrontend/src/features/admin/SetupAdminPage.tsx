import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ChevronDown, Eye, EyeOff, LoaderCircle, X } from 'lucide-react';
import { useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { loadAccount, useAuthStore } from '@/state/useAuthStore';
import { MarketChart } from '../charts/MarketChart';
import { InstrumentQuote } from '../charts/InstrumentControls';
import { SetupDetails } from '../charts/SetupDetails';
import { SetupTicket } from '../charts/SetupTicket';
import { SetupSkeleton } from '../charts/ChartLoading';
import { ThinkingStatus } from '../charts/ThinkingStatus';
import { AnimatedContent } from '@/components/motion/AnimatedContent';
import { intervals, markets, useMarketFeed, type Market } from '../charts/market';
import { recentMarketContext } from '../charts/setup-levels';
import { readableDate, setupLabels, setupReadRetry, setupRequest, type Setup, type SetupTerms, type WaitCall } from '../charts/setup-api';
import { WaitSetupForm } from './WaitSetupForm';
import { SetupDeadline } from './SetupDeadline';
import { setupPriceFields as fields, validateSetupPrices, type SetupPriceField } from './setup-price-validation';

const directions = [['LONG', 'Long'], ['SHORT', 'Short']] as const;
const deadlineDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const optionalFields = ['deadline', 'analysisInterval', 'invalidationNote'];
const empty = { entryLow: '', entryHigh: '', targetOne: '', targetTwo: '', stop: '' };
const control = 'min-h-11 w-full rounded-md border border-border bg-background px-3 py-2 text-base tabular-nums sm:text-sm';
type Preview = { symbol: string; terms: SetupTerms };
type Issue = { field: string; message: string };
type Attempt = { fingerprint: string; id: string };
type ManagementAttempt = Attempt & { version: number };
type ManagementAction = 'deadline' | 'cancel' | 'close' | 'release' | 'retry_analysis';

function focusField(form: HTMLFormElement, field: string) {
  const input = field === 'deadline' ? form.querySelector('[data-deadline-trigger]') : form.elements.namedItem(field);
  if (!(input instanceof HTMLElement)) return;
  const details = input.closest('details');
  if (details) details.open = true;
  input.focus();
}

function showIssue(error: unknown, form: HTMLFormElement, setIssue: (issue: Issue) => void) {
  const field = error instanceof ApiError ? error.code : '';
  setIssue({ field, message: setupErrorMessage(error, 'Could not save this setup.') });
  focusField(form, field);
}

function setupErrorMessage(error: unknown, fallback: string) {
  if ((error instanceof ApiError && error.status >= 500 && !error.code) ||
      (error instanceof Error && error.message === 'Could not reach Snyper. Try again.')) {
    return 'The setup service is unreachable. Retry when it reconnects.';
  }
  return error instanceof Error ? error.message : fallback;
}

function FieldError({ issue, field }: { issue?: Issue; field: string }) {
  return issue?.field === field
    ? <span id={'setup-error-' + field} role="status" className="block text-xs text-[var(--desk-down)]">{issue.message}</span>
    : null;
}

function errorProps(issue: Issue | undefined, field: string) {
  return issue?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'setup-error-' + field } : {};
}

function PublicationForm({ market, publish, previewChange, initialDirection = 'LONG' }: {
  market: Market; publish: (setup: Setup) => void; previewChange: (preview?: Preview) => void; initialDirection?: Setup['direction'];
}) {
  const [values, setValues] = useState<SetupTerms>(empty);
  const [direction, setDirection] = useState(initialDirection);
  const [deadline, setDeadline] = useState('');
  const [analysis, setAnalysis] = useState('');
  const [analysisInterval, setAnalysisInterval] = useState('');
  const [invalidationNote, setInvalidationNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [preview, setPreview] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<SetupPriceField, true>>>({});
  const [validateAll, setValidateAll] = useState(false);
  const attempt = useRef<Attempt | undefined>(undefined);
  const submitting = useRef(false);
  const stayOnDraft = useRef<HTMLButtonElement>(null);
  const priceIssues = validateSetupPrices(values, direction);
  const invalidPrice = fields.find(field => priceIssues[field]);
  const dirty = Object.values(values).some(value => value.trim()) || direction !== initialDirection
    || !!deadline || !!analysis.trim() || !!analysisInterval || !!invalidationNote.trim();
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!dirty || submitting.current) return false;
    const pair = (search: string) => new URLSearchParams(search).get('pair') ?? markets[0].symbol;
    const compose = (search: string) => new URLSearchParams(search).get('compose');
    return currentLocation.pathname !== nextLocation.pathname || pair(currentLocation.search) !== pair(nextLocation.search)
      || compose(currentLocation.search) !== compose(nextLocation.search);
  });
  useBeforeUnload(event => { if (dirty) event.preventDefault(); });
  useEffect(() => {
    if (blocker.state === 'blocked') stayOnDraft.current?.focus();
  }, [blocker.state]);
  useEffect(() => {
    previewChange(preview && !invalidPrice ? { symbol: market.symbol, terms: values } : undefined);
  }, [market.symbol, preview, previewChange, values, invalidPrice]);
  useEffect(() => () => previewChange(undefined), [previewChange]);

  function checkPrices(form: HTMLFormElement) {
    setValidateAll(true);
    if (!invalidPrice) return true;
    focusField(form, invalidPrice);
    return false;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    if (!checkPrices(form)) return;
    const date = deadline ? new Date(deadline) : undefined;
    const invalid = !analysis.trim() ? 'adminAnalysis' : date && !Number.isFinite(+date) ? 'deadline' : undefined;
    if (invalid) {
      setIssue({ field: invalid, message: invalid === 'adminAnalysis' ? 'Add a short analysis for this setup.'
        : 'Choose a valid entry deadline.' });
      focusField(form, invalid);
      return;
    }
    const payload = { ...values, symbol: market.symbol, direction, adminAnalysis: analysis.trim(), deadline: date?.toISOString(),
      analysisInterval: analysisInterval || undefined, invalidationNote: invalidationNote.trim() || undefined };
    const fingerprint = JSON.stringify(payload);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID() };
    submitting.current = true;
    setBusy(true);
    setIssue(undefined);
    try {
      publish(await setupRequest<Setup>('/admin/publish', { ...payload, requestId: attempt.current.id }));
    } catch (error) {
      showIssue(error, form, setIssue);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const clearIssue = (field: string) => {
    setIssue(current => current?.field === field ? undefined : current);
  };
  const priceField = (field: SetupPriceField, label: string, hideLabel = false) => {
    const message = validateAll || touched[field] ? priceIssues[field] : undefined;
    const fieldIssue = message ? { field, message } : issue;
    return <div className="setup-form-field">
      <label htmlFor={'setup-' + field} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <input id={'setup-' + field} name={field} inputMode="decimal" autoComplete="off" value={values[field]} required
        placeholder="0.00…" {...errorProps(fieldIssue, field)}
        onBlur={event => {
          if (event.currentTarget.value.trim()) setTouched(current => current[field] ? current : { ...current, [field]: true });
        }}
        onChange={event => {
          clearIssue(field);
          setValues(current => ({ ...current, [field]: event.target.value }));
        }} />
      <FieldError issue={fieldIssue} field={field} />
    </div>;
  };

  return <form noValidate onSubmit={submit} className="setup-publication" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && event.target instanceof HTMLTextAreaElement) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }}>
    <div className="setup-panel-body setup-publication-body">
      <fieldset className="setup-form-group">
        <legend>Direction</legend>
        <div className="setup-direction">
          {directions.map(([value, label]) => <label key={value} data-direction={value}>
            <input className="sr-only" type="radio" name="direction" value={value} checked={direction === value} onChange={() => setDirection(value)} />
            <span>{label}</span>
          </label>)}
        </div>
      </fieldset>
      <fieldset className="setup-form-group" data-level="entry">
        <legend><span className="setup-level-swatch" aria-hidden="true" />Entry zone</legend>
        <div className="setup-form-pair">{priceField('entryLow', 'Low')}{priceField('entryHigh', 'High')}</div>
      </fieldset>
      <fieldset className="setup-form-group" data-level="target">
        <legend><span className="setup-level-swatch" aria-hidden="true" />Targets</legend>
        <div className="setup-form-pair">{priceField('targetOne', 'TP1')}{priceField('targetTwo', 'TP2')}</div>
      </fieldset>
      <fieldset className="setup-form-group" data-level="stop">
        <legend><span className="setup-level-swatch" aria-hidden="true" />Stop-loss</legend>
        {priceField('stop', 'Stop-loss', true)}
      </fieldset>
      <div className="setup-form-field setup-thesis">
        <label htmlFor="setup-admin-analysis">Analyst notes <span className="setup-field-hint">· Private</span></label>
        <textarea id="setup-admin-analysis" name="adminAnalysis" rows={2} maxLength={800} autoComplete="off" required
          value={analysis} onChange={event => { clearIssue('adminAnalysis'); setAnalysis(event.target.value); }} placeholder="What supports this trade?…"
          aria-describedby={issue?.field === 'adminAnalysis' ? 'setup-error-adminAnalysis setup-analysis-help' : 'setup-analysis-help'}
          aria-invalid={issue?.field === 'adminAnalysis' || undefined} />
        <p id="setup-analysis-help" className="setup-field-hint">These notes help draft the customer analysis.</p>
        <FieldError issue={issue} field="adminAnalysis" />
      </div>
      <details className="setup-disclosure">
        <summary>Optional details <ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="setup-disclosure-content setup-optional-fields">
          <div className="setup-form-field">
            <label htmlFor="setup-analysis-interval">Analysis timeframe</label>
            <select id="setup-analysis-interval" name="analysisInterval" autoComplete="off" value={analysisInterval}
              onChange={event => { clearIssue('analysisInterval'); setAnalysisInterval(event.target.value); }} {...errorProps(issue, 'analysisInterval')}>
              <option value="">Select timeframe…</option>
              {intervals.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
            <FieldError issue={issue} field="analysisInterval" />
          </div>
          <div className="setup-form-field">
            <label htmlFor="setup-invalidation">Invalidation note <span className="setup-field-hint">· Private</span></label>
            <textarea id="setup-invalidation" name="invalidationNote" rows={2} maxLength={240} autoComplete="off"
              value={invalidationNote} onChange={event => { clearIssue('invalidationNote'); setInvalidationNote(event.target.value); }}
              placeholder="What would make you reconsider the trade?…" {...errorProps(issue, 'invalidationNote')} />
            <FieldError issue={issue} field="invalidationNote" />
          </div>
          <div className="setup-form-field">
            <label htmlFor="setup-deadline">Entry deadline</label>
            <SetupDeadline id="setup-deadline" value={deadline}
              onChange={value => { clearIssue('deadline'); setDeadline(value); }} {...errorProps(issue, 'deadline')} />
            <FieldError issue={issue} field="deadline" />
          </div>
        </div>
      </details>
    </div>
    <div className="setup-panel-footer setup-publication-footer">
      {blocker.state === 'blocked' ? <section className="setup-confirmation" aria-label="Leave this draft">
        <h4>Discard your changes?</h4>
        <p>Your draft has unsaved edits.</p>
        <div>
          <Button type="button" variant="ghost" ref={stayOnDraft} onClick={event => {
            const form = event.currentTarget.form;
            blocker.reset();
            window.requestAnimationFrame(() => form?.querySelector<HTMLButtonElement>('button[type=submit]')?.focus());
          }}>Keep editing</Button>
          <Button type="button" variant="destructive" onClick={blocker.proceed}>Discard and leave</Button>
        </div>
      </section> : <>
      {issue && !fields.some(field => field === issue.field) && !['adminAnalysis', ...optionalFields].includes(issue.field)
        && <p role="status" className="text-sm text-[var(--desk-down)]">{issue.message}</p>}
      <div className="setup-publication-actions">
        <Button type="button" variant="outline" className="min-h-11" aria-pressed={preview} onClick={event => {
          const form = event.currentTarget.form;
          if (preview) setPreview(false);
          else if (form && checkPrices(form)) setPreview(true);
        }}>
          {preview ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />} {preview ? 'Hide preview' : 'Preview levels'}
        </Button>
        <Button type="submit" className="min-h-11" disabled={busy} aria-busy={busy}>{busy && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />} Generate analysis</Button>
      </div>
      </>}
    </div>
  </form>;
}

function ManageSetup({ setup, updated, refresh }: { setup: Setup; updated: (setup: Setup) => void; refresh: () => void }) {
  const [pendingAction, setPendingAction] = useState<ManagementAction>();
  const [issue, setIssue] = useState<Issue & { action?: ManagementAction }>();
  const [deadline, setDeadline] = useState('');
  const [confirming, setConfirming] = useState<{ action: 'release' | 'cancel' | 'close'; value: string; form: HTMLFormElement }>();
  const keepButton = useRef<HTMLButtonElement>(null);
  const attempt = useRef<ManagementAttempt | undefined>(undefined);
  const submitting = useRef(false);
  const waiting = setup.state === 'WAITING';
  const privateDraft = setup.releasedAt === null;
  const exitAction = waiting || privateDraft ? 'cancel' : 'close';
  const reviewAction = setup.releasedAt === null && !setup.closedAt
    ? setup.explanation ? 'release' : (setup.analysisStatus === 'EXHAUSTED' || setup.analysisDelayed) ? 'retry_analysis' : undefined
    : undefined;
  const reviewIssue = issue && (issue.action === 'release' || issue.action === 'retry_analysis') ? issue : undefined;
  const exitLabel = privateDraft ? 'Discard draft' : waiting ? 'Cancel setup' : 'Close setup';
  useEffect(() => { if (confirming) keepButton.current?.focus(); }, [confirming]);

  function manage(event: FormEvent<HTMLFormElement>, action: ManagementAction) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const value = action === 'deadline' ? deadline : String(fields.get('reason') ?? '').trim();
    const date = action === 'deadline' ? new Date(value) : undefined;
    if ((date && !Number.isFinite(+date)) || (action === 'close' && !value)) {
      const field = date ? 'deadline' : 'reason';
      setIssue({ field, message: date ? 'Choose a valid entry deadline.' : 'Enter the reason for closing this setup.' });
      focusField(form, field);
      return;
    }
    if (action === 'release' || action === 'cancel' || action === 'close') {
      setIssue(undefined);
      setConfirming({ action, value, form });
      return;
    }
    void save(action, date?.toISOString() ?? value, form);
  }

  async function save(action: ManagementAction, value: string, form: HTMLFormElement) {
    if (submitting.current) return;
    const input = { action, value };
    const fingerprint = JSON.stringify(input);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID(), version: setup.version };
    const command = attempt.current;
    // A transport retry keeps both the request identity and the original state version.
    submitting.current = true;
    setPendingAction(action);
    setIssue(undefined);
    try {
      updated(await setupRequest<Setup>('/admin/' + setup.id + '/manage', { ...input, requestId: command.id, expectedVersion: command.version }));
      attempt.current = undefined;
      setConfirming(undefined);
      if (action === 'deadline') setDeadline('');
    } catch (error) {
      showIssue(error, form, next => setIssue({ ...next, action }));
      if (error instanceof ApiError && [400, 409].includes(error.status)) attempt.current = undefined;
      refresh();
    } finally {
      submitting.current = false;
      setPendingAction(undefined);
    }
  }

  if (setup.closedAt) return null;
  const onConfirm = confirming?.action === 'release' ? 'Publish setup' : exitLabel;
  return <>
    {reviewAction && <form onSubmit={event => manage(event, reviewAction)} className="setup-review-primary">
      <Button type="submit" className="min-h-11 w-full" variant={reviewAction === 'release' ? 'default' : 'outline'}
        disabled={!!pendingAction || !!confirming || (reviewAction === 'retry_analysis' && !!setup.analysisRetryAvailableAt)}>
        {pendingAction === reviewAction && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />}
        {reviewAction === 'release' ? 'Approve and publish' : 'Retry analysis'}
      </Button>
      {reviewIssue && !confirming && <p role="status" className="text-sm text-[var(--desk-down)]">{reviewIssue.message}</p>}
    </form>}
    {waiting && !privateDraft && <form noValidate onSubmit={event => manage(event, 'deadline')} className="setup-management-section">
      <div>
        <h4>Entry deadline</h4>
        <p>{setup.deadline ? 'Current deadline · ' + deadlineDateFormat.format(new Date(setup.deadline)) : 'This setup has no entry deadline.'}</p>
      </div>
      <SetupDeadline id="manage-deadline" value={deadline} onChange={setDeadline} inDialog dateOnly {...errorProps(issue, 'deadline')} />
      <FieldError issue={issue} field="deadline" />
      <Button type="submit" variant="outline" className="min-h-11 justify-self-start" disabled={!!pendingAction || !!confirming}>
        {pendingAction === 'deadline' && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />} Save deadline
      </Button>
    </form>}
    <form noValidate onSubmit={event => manage(event, exitAction)} className={privateDraft ? 'setup-review-exit' : 'setup-management-section setup-management-exit'}>
      {!privateDraft && <div>
        <h4>{waiting ? 'Cancel before entry' : 'Close active setup'}</h4>
        <p>{waiting ? 'End tracking and remove this setup from discovery.' : 'End tracking and record the outcome in Performance.'}</p>
      </div>}
      {exitAction === 'close' && <label className="setup-closure-label text-sm"><span>Closure reason <span className="text-muted-foreground">(shown in Performance)</span></span>
        <textarea name="reason" maxLength={500} autoComplete="off" className={control} {...errorProps(issue, 'reason')}
          onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        <FieldError issue={issue} field="reason" />
      </label>}
      <Button type="submit" variant={privateDraft ? 'ghost' : 'outline'} className="min-h-11 justify-self-start" disabled={!!pendingAction || !!confirming}>{exitLabel}</Button>
    </form>
    {confirming && <section className="setup-confirmation" aria-label={onConfirm}>
      <h4>{onConfirm}?</h4>
      <p>{confirming.action === 'release' ? 'Customers can open this setup once you publish your review.'
        : privateDraft ? 'The draft will be removed from this workspace.' : 'This closes tracking for the setup and records the change in Performance.'}</p>
      {issue?.action === confirming.action && <p role="status" className="text-[var(--desk-down)]">{issue.message}</p>}
      <div>
        <Button type="button" variant="ghost" ref={keepButton} disabled={!!pendingAction} onClick={() => {
          setConfirming(undefined);
          setIssue(undefined);
          const trigger = confirming.form.querySelector<HTMLButtonElement>('button[type=submit]');
          window.requestAnimationFrame(() => trigger?.focus());
        }}>Go back</Button>
        <Button type="button" variant={confirming.action === 'release' ? 'default' : 'destructive'} disabled={!!pendingAction} aria-busy={pendingAction === confirming.action}
          onClick={() => { void save(confirming.action, confirming.value, confirming.form); }}>
          {pendingAction === confirming.action && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />}
          {onConfirm}
        </Button>
      </div>
    </section>}
    {issue && !confirming && !reviewIssue && !['deadline', 'reason'].includes(issue.field) && <p role="status" className="text-sm text-[var(--desk-down)]">{issue.message}</p>}
  </>;
}

function PublishedSetupActions({ setup, updated, refresh }: {
  setup: Setup; updated: (setup: Setup) => void; refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dialog.current?.open) return;
      if (event.target instanceof Element && event.target.closest('.setup-deadline-popover')) return;
      event.preventDefault();
      event.stopPropagation();
      dialog.current.close();
    };
    // Give the top-layer dialog priority over the chart SDK's Escape handler.
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, []);
  return <>
    <Button type="button" variant="outline" className="min-h-11 w-full" aria-haspopup="dialog"
      onClick={() => { dialog.current?.showModal(); setOpen(true); }}>Manage setup</Button>
    <dialog ref={dialog} onClose={() => setOpen(false)} className="setup-manage-dialog" aria-labelledby="setup-manage-title">
      <header>
        <div><h3 id="setup-manage-title">Manage {setup.symbol.replace(/USDT$/, '/USDT')}</h3>
          <p>{setup.direction === 'LONG' ? 'Long' : 'Short'} · {setupLabels[setup.state]}</p></div>
        <form method="dialog"><Button type="submit" variant="ghost" size="icon" className="size-11" aria-label="Close dialog"><X size={18} aria-hidden="true" /></Button></form>
      </header>
      <div className="setup-manage-fields">
        {open && <ManageSetup setup={setup} updated={updated} refresh={refresh} />}
      </div>
    </dialog>
  </>;
}

export default function SetupAdminPage() {
  const [params, setParams] = useSearchParams();
  const [preview, setPreview] = useState<Preview>();
  const [terminal, setTerminal] = useState<Setup>();
  const setupHeading = useRef<HTMLHeadingElement>(null);
  const focusSetupHeading = useRef(false);
  const userId = useAuthStore(state => state.currentUser?.id);
  const client = useQueryClient();
  const market = markets.find(entry => entry.symbol === params.get('pair')) ?? markets[0];
  const interval = intervals.find(value => value === params.get('interval')) ?? '1h';
  const detailed = params.get('analysis') === 'details';
  const journey = !detailed && params.get('journey') === '1';
  function setPanelOption(key: string, value?: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (value && key === 'journey') next.delete('analysis');
      if (value && key === 'analysis') next.delete('journey');
      return next;
    }, { preventScrollReset: true });
  }
  const key = ['setup-admin', userId, market.symbol];
  const result = useQuery({
    queryKey: key, queryFn: ({ signal }) => setupRequest<{ setup: Setup | null; wait?: WaitCall | null }>('/admin/pairs/' + market.symbol, undefined, signal),
    ...setupReadRetry,
    refetchInterval: query => query.state.error ? 15_000 : 5000,
  });
  const accessDenied = result.error instanceof ApiError && [401, 403].includes(result.error.status);
  const reconnecting = result.failureCount > 0 && !result.isError;
  useEffect(() => { if (accessDenied) void loadAccount().catch(() => undefined); }, [accessDenied]);
  const setup = !accessDenied ? result.data?.setup ?? (terminal?.symbol === market.symbol ? terminal : undefined) : undefined;
  const wait = accessDenied ? null : result.data?.wait ?? null;
  const compose = params.get('compose');
  const waitMode = !setup && (compose === 'wait' || (!compose && !!(wait?.draft || wait?.published)));
  const canSwitchToWait = !setup && !!result.data && !accessDenied;
  useEffect(() => {
    if (!focusSetupHeading.current) return;
    focusSetupHeading.current = false;
    setupHeading.current?.focus();
  }, [compose, setup?.id, setup?.closedAt, setup?.releasedAt, setup?.analysisStatus, setup?.analysisDelayed]);
  const terms = setup ? (!setup.closedAt ? setup : undefined) : preview?.symbol === market.symbol ? preview.terms : undefined;
  const feed = useMarketFeed(market, interval);
  const current = feed.stream?.price ?? feed.stream?.candle?.close ?? feed.history.data?.at(-1)?.close;
  const at = feed.stream?.tickerAt ?? feed.stream?.at;
  const freshness = feed.stream?.state === 'live' ? 'Live' : feed.stream?.state === 'stale' ? 'Reconnecting' : 'Connecting';
  const bars = feed.history.data;
  const candleTime = feed.stream?.candle?.time;
  const context = useMemo(() => detailed && freshness === 'Live'
    ? recentMarketContext(bars, interval, candleTime) : null, [detailed, freshness, bars, interval, candleTime]);
  const refresh = () => { void result.refetch(); };
  const updated = (next: Setup) => {
    if (!setup || next.closedAt || setup.releasedAt !== next.releasedAt
      || ((setup.analysisStatus === 'EXHAUSTED' || setup.analysisDelayed) && next.analysisStatus === 'PENDING')) {
      focusSetupHeading.current = true;
    }
    if (next.closedAt) setTerminal(next);
    void client.cancelQueries({ queryKey: key }).then(() => {
      client.setQueryData(key, { setup: next.closedAt ? null : next, wait: next.releasedAt ? null : wait });
      void client.invalidateQueries({ queryKey: ['setup-archive', userId] });
      refresh();
    });
  };
  const selectMarket = useCallback((pair: Market['symbol']) => setParams(previous => { const next = new URLSearchParams(previous); next.set('pair', pair); next.delete('analysis'); next.delete('journey'); next.delete('levels'); next.delete('compose'); return next; }, { preventScrollReset: true }), [setParams]);
  const selectInterval = useCallback((value: string) => setParams(previous => {
    const next = new URLSearchParams(previous);
    next.set('interval', value);
    return next;
  }, { preventScrollReset: true }), [setParams]);
  const { retryStream, history: { refetch: refetchHistory } } = feed;
  const retryChart = useCallback(() => { retryStream(); void refetchHistory(); }, [retryStream, refetchHistory]);
  const showDraftActions = setup?.releasedAt === null && !setup.closedAt;
  const analysisNeedsAttention = setup?.analysisStatus === 'EXHAUSTED' || setup?.analysisDelayed;
  const analysisStage = setup?.closedAt ? 'closed' : setup?.explanation ? 'ready'
    : analysisNeedsAttention ? 'error' : 'working';
  return <div className="analysis-workspace">
    <h1 className="sr-only">Admin Charts</h1>
    <div className="analysis-chart-grid">
      <MarketChart quoteInRail market={market} interval={interval} current={current} change={feed.stream?.change} freshness={freshness} at={at}
        onMarketChange={selectMarket}
        onIntervalChange={selectInterval}
        bars={feed.history.data} tick={feed.stream?.candle} terms={terms} termsKey={setup && setup.id + ':' + setup.termsRevision}
        waitZones={!terms ? (waitMode ? wait?.draft?.zones : undefined) ?? wait?.published?.zones : undefined}
        onLoadEarlier={feed.loadEarlier} loading={feed.history.isPending} error={feed.history.isError}
        onRetry={retryChart} />
      <a className="analysis-jump" href="#admin-setup">View trade setup <ArrowDown size={16} aria-hidden="true" /></a>
      <aside id="admin-setup" className="analysis-rail analysis-admin-rail" aria-label="Market quote and setup management">
        <section className="analysis-panel analysis-market-summary">
          <InstrumentQuote market={market} current={current} change={feed.stream?.change} freshness={freshness} at={at} />
        </section>
        <section className="analysis-panel analysis-setup-panel">
          <header className={`setup-panel-heading${canSwitchToWait ? ' setup-compose-heading' : ''}`}>
            <h2 ref={setupHeading} tabIndex={-1}>{setup?.closedAt ? setup.releasedAt ? 'Closed setup' : 'Draft closed' : setup ? setup.releasedAt === null ? 'Setup review' : 'Published setup' : waitMode ? 'Wait call' : compose === 'short' ? 'New Short setup' : compose === 'long' ? 'New Long setup' : 'New trade setup'}</h2>
            {canSwitchToWait && (!waitMode || !wait?.published) && <Button type="button" variant="ghost" className="min-h-11"
              onClick={() => { focusSetupHeading.current = true; setPanelOption('compose', waitMode ? 'trade' : 'wait'); }}>{waitMode ? 'Long or Short' : wait?.published ? 'Back to Wait' : 'Set Wait…'}</Button>}
          </header>
          {result.data && !accessDenied && (reconnecting || result.isError) && <p className="setup-compose-note" role="status">
            {reconnecting ? 'Reconnecting to the setup service. Showing the last saved status.'
              : setupErrorMessage(result.error, 'Could not refresh this setup.')}
          </p>}
          {!result.isPending && !accessDenied && result.data && !setup
            ? <>
              {waitMode ? <WaitSetupForm key={market.symbol} market={market} wait={wait}
                onTrade={direction => { focusSetupHeading.current = true; setPanelOption('compose', direction.toLowerCase()); }}
                onChange={next => { client.setQueryData(key, { setup: null, wait: next }); refresh(); }} />
              : <>
                {wait?.published && <p className="setup-compose-note">Wait stays published until you approve a Long or Short.</p>}
                <PublicationForm key={`${market.symbol}:${compose ?? ''}`} market={market} publish={updated} previewChange={setPreview}
                  initialDirection={compose === 'short' ? 'SHORT' : 'LONG'} />
              </>}
            </>
            : <div className="setup-panel-body" data-stage={setup ? analysisStage : undefined}>
              <AnimatedContent className="setup-stage-content space-y-3.5" mode="fade"
                transitionKey={setup ? `${setup.id}:${analysisStage}:${setup.releasedAt ?? ''}` : 'loading'} animateOnMount={!!setup}>
              {result.isPending ? <SetupSkeleton label={reconnecting ? 'Reconnecting to the setup service…' : 'Loading setup workspace…'} />
              : accessDenied || !result.data ? <div role="status"><p>{setupErrorMessage(result.error, 'Could not load this pair’s setup.')}</p><Button variant="outline" className="mt-2 min-h-11" onClick={refresh}>Retry</Button></div>
                : setup ? <>
                  {setup.releasedAt === null && !setup.closedAt && wait?.published && <p className="setup-description">Wait stays published until this setup is approved.</p>}
                  {setup.releasedAt === null && !setup.closedAt && <div role="status" className="space-y-1 text-sm">
                    {setup.explanation ? <div className="setup-review-intro">
                      <p>Customer preview <span>Private draft</span></p>
                      <p>Review the thesis and evidence before publishing.</p>
                    </div> : analysisNeedsAttention ? <>
                      <p className="font-semibold text-[var(--desk-down)]">Analysis needs attention</p>
                      <p className="text-muted-foreground">{setup.analysisConfigurationIssue
                        ? 'Check the Groq configuration, then retry the analysis.'
                        : setup.analysisRetryAvailableAt
                          ? `Groq is rate-limiting requests. You can retry after ${readableDate(setup.analysisRetryAvailableAt)}.`
                          : setup.analysisDelayed
                          ? 'Analysis is overdue. The private draft is saved and can be retried or discarded.'
                          : 'The private draft is saved. Select Retry analysis to run it again.'}</p>
                    </> : null}
                  </div>}
                  {setup.explanation && !setup.closedAt ? <SetupTicket key={setup.id} setup={setup} market={market} quote={feed.stream?.price}
                    interval={interval} context={context} selectInterval={selectInterval}
                    detailed={detailed} toggleDetails={() => setPanelOption('analysis', detailed ? undefined : 'details')}
                    journey={setup.releasedAt !== null && journey}
                    toggleJourney={setup.releasedAt !== null ? () => setPanelOption('journey', journey ? undefined : '1') : undefined} />
                    : !setup.closedAt && !analysisNeedsAttention
                      ? <ThinkingStatus key="analysis" mode="working" label="Drafting setup analysis…">Review the AI draft before publishing it to customers.</ThinkingStatus>
                      : <SetupDetails setup={setup} market={market} performancePath="/admin/performance" />}
                  {setup.closedAt && <Button variant="outline" onClick={() => setTerminal(undefined)}>New setup</Button>}
                </> : null}
              </AnimatedContent>
            </div>}
          {setup && !setup.closedAt && <footer className="setup-publication-footer setup-draft-actions">
            {showDraftActions ? <ManageSetup key={setup.id} setup={setup} updated={updated} refresh={refresh} /> :
              <PublishedSetupActions key={setup.id} setup={setup} updated={updated} refresh={refresh} />}
          </footer>}
        </section>
      </aside>
    </div>
  </div>;
}
