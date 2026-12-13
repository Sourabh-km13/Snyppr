import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ChevronDown, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/http';
import { Button } from '@/components/workspace-ui/button';
import { loadAccount, useAuthStore } from '@/state/useAuthStore';
import { MarketChart } from '../charts/MarketChart';
import { InstrumentQuote } from '../charts/InstrumentControls';
import { SetupDetails } from '../charts/SetupDetails';
import { intervals, markets, useMarketFeed, type Market } from '../charts/market';
import { readableDate, setupRequest, type Setup, type SetupTerms } from '../charts/setup-api';
import { setupPriceFields as fields, validateSetupPrices, type SetupPriceField } from './setup-price-validation';

const directions = [['LONG', 'Long'], ['SHORT', 'Short']] as const;
const optionalFields = ['deadline', 'analysisInterval', 'invalidationNote'];
const empty = { entryLow: '', entryHigh: '', targetOne: '', targetTwo: '', stop: '' };
const control = 'min-h-11 w-full rounded-md border border-border bg-background px-3 py-2 text-base tabular-nums sm:text-sm';
type Preview = { symbol: string; terms: SetupTerms };
type Issue = { field: string; message: string };
type Attempt = { fingerprint: string; id: string };
type ManagementAttempt = Attempt & { version: number };
type ManagementAction = 'deadline' | 'cancel' | 'close' | 'release' | 'retry_analysis';

function focusField(form: HTMLFormElement, field: string) {
  const input = form.elements.namedItem(field);
  if (!(input instanceof HTMLElement)) return;
  const details = input.closest('details');
  if (details) details.open = true;
  input.focus();
}

function showIssue(error: unknown, form: HTMLFormElement, setIssue: (issue: Issue) => void) {
  const field = error instanceof ApiError ? error.code : '';
  setIssue({ field, message: error instanceof Error ? error.message : 'Could not save this setup.' });
  focusField(form, field);
}

function FieldError({ issue, field }: { issue?: Issue; field: string }) {
  return issue?.field === field
    ? <span id={'setup-error-' + field} role="status" className="block text-xs text-[var(--desk-down)]">{issue.message}</span>
    : null;
}

function errorProps(issue: Issue | undefined, field: string) {
  return issue?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'setup-error-' + field } : {};
}

function PublicationForm({ market, publish, previewChange }: { market: Market; publish: (setup: Setup) => void; previewChange: (preview?: Preview) => void }) {
  const [values, setValues] = useState<SetupTerms>(empty);
  const [direction, setDirection] = useState<Setup['direction']>('LONG');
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
  const priceIssues = validateSetupPrices(values, direction);
  const invalidPrice = fields.find(field => priceIssues[field]);
  const dirty = Object.values(values).some(value => value.trim()) || direction !== 'LONG'
    || !!deadline || !!analysis.trim() || !!analysisInterval || !!invalidationNote.trim();
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!dirty || submitting.current) return false;
    const pair = (search: string) => new URLSearchParams(search).get('pair') ?? markets[0].symbol;
    return currentLocation.pathname !== nextLocation.pathname || pair(currentLocation.search) !== pair(nextLocation.search);
  });
  useBeforeUnload(event => { if (dirty) event.preventDefault(); });
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Discard this unpublished setup?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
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
          {directions.map(([value, label]) => <label key={value}>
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
        <label htmlFor="setup-admin-analysis">Short analysis</label>
        <textarea id="setup-admin-analysis" name="adminAnalysis" rows={2} maxLength={800} autoComplete="off" required
          value={analysis} onChange={event => { clearIssue('adminAnalysis'); setAnalysis(event.target.value); }} placeholder="What supports this trade?…"
          aria-describedby={issue?.field === 'adminAnalysis' ? 'setup-error-adminAnalysis setup-analysis-help' : 'setup-analysis-help'}
          aria-invalid={issue?.field === 'adminAnalysis' || undefined} />
        <p id="setup-analysis-help" className="setup-field-hint">You’ll review the AI draft before publishing.</p>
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
            <label htmlFor="setup-invalidation">Invalidation note</label>
            <textarea id="setup-invalidation" name="invalidationNote" rows={2} maxLength={240} autoComplete="off"
              value={invalidationNote} onChange={event => { clearIssue('invalidationNote'); setInvalidationNote(event.target.value); }}
              placeholder="What would make you reconsider the trade?…" {...errorProps(issue, 'invalidationNote')} />
            <FieldError issue={issue} field="invalidationNote" />
          </div>
          <div className="setup-form-field">
            <label htmlFor="setup-deadline">Entry deadline</label>
            <input id="setup-deadline" name="deadline" type="datetime-local" autoComplete="off" value={deadline}
              onChange={event => { clearIssue('deadline'); setDeadline(event.target.value); }} {...errorProps(issue, 'deadline')} />
            <FieldError issue={issue} field="deadline" />
          </div>
        </div>
      </details>
    </div>
    <div className="setup-panel-footer setup-publication-footer">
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
        <Button type="submit" className="min-h-11" disabled={busy}>{busy && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />} Generate analysis</Button>
      </div>
    </div>
  </form>;
}

function ManageSetup({ setup, updated, refresh }: { setup: Setup; updated: (setup: Setup) => void; refresh: () => void }) {
  const [pendingAction, setPendingAction] = useState<ManagementAction>();
  const [issue, setIssue] = useState<Issue & { action?: ManagementAction }>();
  const attempt = useRef<ManagementAttempt | undefined>(undefined);
  const submitting = useRef(false);
  const waiting = setup.state === 'WAITING';
  const reviewAction = setup.releasedAt === null && !setup.closedAt
    ? setup.explanation ? 'release' : setup.analysisStatus === 'EXHAUSTED' ? 'retry_analysis' : undefined
    : undefined;
  const reviewIssue = issue && (issue.action === 'release' || issue.action === 'retry_analysis') ? issue : undefined;

  async function manage(event: FormEvent<HTMLFormElement>, action: ManagementAction) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const value = String(fields.get(action === 'deadline' ? 'deadline' : 'reason') ?? '').trim();
    const date = action === 'deadline' ? new Date(value) : undefined;
    if ((date && !Number.isFinite(+date)) || (action === 'close' && !value)) {
      const field = date ? 'deadline' : 'reason';
      setIssue({ field, message: date ? 'Choose a valid entry deadline.' : 'Enter the reason for closing this setup.' });
      const target = form.elements.namedItem(field);
      if (target instanceof HTMLElement) target.focus();
      return;
    }
    if (action === 'release' && !window.confirm('Publish this reviewed setup and analysis to customers?')) return;
    if ((action === 'cancel' || action === 'close') && !window.confirm(waiting ? 'Cancel this waiting setup?' : 'Close this active setup?')) return;
    const input = { action, value: date?.toISOString() ?? value };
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
  return <>
    {reviewAction && <form onSubmit={event => { void manage(event, reviewAction); }} className="space-y-2">
      <Button type="submit" className="min-h-11 w-full" variant={reviewAction === 'release' ? 'default' : 'outline'} disabled={!!pendingAction}>
        {pendingAction === reviewAction && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />}
        {reviewAction === 'release' ? 'Approve and publish' : 'Retry analysis'}
      </Button>
      {reviewIssue && <p role="status" className="text-sm text-[var(--desk-down)]">{reviewIssue.message}</p>}
    </form>}
    {waiting && <form noValidate onSubmit={event => { void manage(event, 'deadline'); }} className="space-y-2">
      <label className="block space-y-1.5 text-sm"><span>Entry deadline {setup.deadline && <span className="text-muted-foreground">· {readableDate(setup.deadline)}</span>}</span>
        <input name="deadline" type="datetime-local" autoComplete="off" className={control} {...errorProps(issue, 'deadline')} />
        <FieldError issue={issue} field="deadline" />
      </label>
      <Button type="submit" variant="outline" className="min-h-11" disabled={!!pendingAction}>
        {pendingAction === 'deadline' && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />} Set deadline
      </Button>
    </form>}
    <form noValidate onSubmit={event => { void manage(event, waiting ? 'cancel' : 'close'); }} className="space-y-2">
      {!waiting && <label className="block space-y-1.5 text-sm"><span>Closure reason <span className="text-muted-foreground">(shown in Performance)</span></span>
        <textarea name="reason" maxLength={500} autoComplete="off" className={control} {...errorProps(issue, 'reason')}
          onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        <FieldError issue={issue} field="reason" />
      </label>}
      <Button type="submit" variant="destructive" className="min-h-11" disabled={!!pendingAction}>
        {(pendingAction === 'cancel' || pendingAction === 'close') && <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />} {waiting ? 'Cancel setup' : 'Close setup'}
      </Button>
    </form>
    {issue && !reviewIssue && !['deadline', 'reason'].includes(issue.field) && <p role="status" className="text-sm text-[var(--desk-down)]">{issue.message}</p>}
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
  const key = ['setup-admin', userId, market.symbol];
  const result = useQuery({
    queryKey: key, queryFn: ({ signal }) => setupRequest<{ setup: Setup | null }>('/admin/pairs/' + market.symbol, undefined, signal),
    refetchInterval: query => query.state.error ? 15_000 : 5000,
  });
  const accessDenied = result.error instanceof ApiError && [401, 403].includes(result.error.status);
  useEffect(() => { if (accessDenied) void loadAccount().catch(() => undefined); }, [accessDenied]);
  const setup = !accessDenied ? result.data?.setup ?? (terminal?.symbol === market.symbol ? terminal : undefined) : undefined;
  useEffect(() => {
    if (!focusSetupHeading.current) return;
    focusSetupHeading.current = false;
    setupHeading.current?.focus();
  }, [setup?.id, setup?.releasedAt, setup?.analysisStatus]);
  const terms = setup ?? (preview?.symbol === market.symbol ? preview.terms : undefined);
  const feed = useMarketFeed(market, interval);
  const current = feed.stream?.price ?? feed.stream?.candle?.close ?? feed.history.data?.at(-1)?.close;
  const at = feed.stream?.tickerAt ?? feed.stream?.at;
  const freshness = feed.stream?.state === 'live' ? 'Live' : feed.stream?.state === 'stale' ? 'Reconnecting' : 'Connecting';
  const refresh = () => { void result.refetch(); };
  const updated = (next: Setup) => {
    if (!setup || setup.releasedAt !== next.releasedAt || (setup.analysisStatus === 'EXHAUSTED' && next.analysisStatus === 'PENDING')) {
      focusSetupHeading.current = true;
    }
    if (next.closedAt) setTerminal(next);
    void client.cancelQueries({ queryKey: key }).then(() => {
      client.setQueryData(key, { setup: next.closedAt ? null : next });
      void client.invalidateQueries({ queryKey: ['setup-archive', userId] });
      refresh();
    });
  };
  return <div className="analysis-workspace">
    <h1 className="sr-only">Admin Charts</h1>
    <div className="analysis-chart-grid">
      <MarketChart quoteInRail market={market} interval={interval} current={current} change={feed.stream?.change} freshness={freshness} at={at}
        onMarketChange={pair => setParams(previous => { const next = new URLSearchParams(previous); next.set('pair', pair); return next; }, { preventScrollReset: true })}
        onIntervalChange={value => setParams(previous => { const next = new URLSearchParams(previous); next.set('interval', value); return next; }, { preventScrollReset: true })}
        bars={feed.history.data} tick={feed.stream?.candle} terms={terms} termsKey={setup && setup.id + ':' + setup.termsRevision}
        onLoadEarlier={feed.loadEarlier} loading={feed.history.isPending} error={feed.history.isError}
        onRetry={() => { feed.retryStream(); void feed.history.refetch(); }} />
      <a className="analysis-jump" href="#admin-setup">View trade setup <ArrowDown size={16} aria-hidden="true" /></a>
      <aside id="admin-setup" className="analysis-rail analysis-admin-rail" aria-label="Market quote and setup management">
        <section className="analysis-panel analysis-market-summary">
          <InstrumentQuote market={market} current={current} change={feed.stream?.change} freshness={freshness} at={at} />
        </section>
        <section className="analysis-panel analysis-setup-panel">
          <header className="setup-panel-heading">
            <h2 ref={setupHeading} tabIndex={-1}>{setup ? setup.releasedAt === null ? 'Setup review' : 'Published setup' : 'New trade setup'}</h2>
          </header>
          {!result.isPending && !accessDenied && result.data && !setup
            ? <PublicationForm key={market.symbol} market={market} publish={updated} previewChange={setPreview} />
            : <div className="setup-panel-body space-y-3.5">
              {result.isPending ? <p role="status">Loading setup workspace…</p>
              : accessDenied || !result.data ? <div role="status"><p>Could not load this pair’s setup.</p><Button variant="outline" className="mt-2" onClick={refresh}>Retry</Button></div>
                : setup ? <>
                  {setup.releasedAt === null && !setup.closedAt && <div role="status" className="space-y-1 text-sm">
                    {setup.explanation ? <>
                      <p className="font-semibold">Ready for approval</p>
                      <p className="text-muted-foreground">Review the AI analysis and setup details below. Customers will see this draft after you approve and publish it.</p>
                    </> : setup.analysisStatus === 'EXHAUSTED' ? <>
                      <p className="font-semibold text-[var(--desk-down)]">Analysis needs attention</p>
                      <p className="text-muted-foreground">{setup.analysisConfigurationIssue
                        ? 'Check the Groq configuration, then retry the analysis.'
                        : 'The AI workflow used all its retries. You can retry this setup.'}</p>
                    </> : <>
                      <p className="font-semibold">{setup.analysisRetryAt ? 'Analysis retry scheduled' : 'Preparing AI analysis…'}</p>
                      <p className="text-muted-foreground">{setup.analysisRetryAt
                        ? `Next attempt ${readableDate(setup.analysisRetryAt)}.`
                        : 'This setup stays private until you approve it.'}</p>
                    </>}
                  </div>}
                  <SetupDetails setup={setup} market={market} performancePath="/admin/performance"
                    showDetails={setup.releasedAt !== null || Boolean(setup.explanation)} />
                  <ManageSetup key={setup.id} setup={setup} updated={updated} refresh={refresh} />
                  {setup.closedAt && <Button variant="outline" onClick={() => setTerminal(undefined)}>New setup</Button>}
                </> : null}
            </div>}
        </section>
      </aside>
    </div>
  </div>;
}
