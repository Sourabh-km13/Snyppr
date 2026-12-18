import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDownRight, ArrowUpRight, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import { useBeforeUnload, useBlocker } from 'react-router-dom';
import { Button } from '@/components/workspace-ui/button';
import { WaitCard } from '../charts/WaitCard';
import { setupRequest, type Setup, type WaitCall, type WaitDraft, type WaitZone } from '../charts/setup-api';
import type { Market } from '../charts/market';

const colors = ['yellow', 'purple', 'green', 'red'] as const;
const emptyZone = (): WaitZone => ({ name: '', low: '', high: '', color: 'yellow' });
const validPrice = (value: string) => /^\d{1,12}(\.\d{1,8})?$/.test(value.trim()) && Number(value) > 0;

export function WaitSetupForm({ market, wait, onChange, onTrade }: {
  market: Market; wait: WaitCall | null; onChange: (wait: WaitCall) => void;
  onTrade: (direction: Setup['direction']) => void;
}) {
  const [notes, setNotes] = useState('');
  const [zones, setZones] = useState<WaitZone[]>([]);
  const [revising, setRevising] = useState(false);
  const [pending, setPending] = useState<string>();
  const [issue, setIssue] = useState<{ field?: string; message: string }>();
  const [confirm, setConfirm] = useState<'discard' | 'clear'>();
  const request = useRef<{ id: string; fingerprint: string }>(undefined);
  const lock = useRef(false);
  const draft = wait?.draft;
  const published = wait?.published;
  const focused = useRef<HTMLButtonElement>(null);
  const notesField = useRef<HTMLTextAreaElement>(null);
  const dirty = !draft && (!!notes.trim() || zones.length > 0);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

  useBeforeUnload(event => {
    if (dirty) { event.preventDefault(); event.returnValue = ''; }
  });
  useEffect(() => { if (confirm || blocker.state === 'blocked') focused.current?.focus(); }, [confirm, blocker.state]);
  useEffect(() => { if (revising) notesField.current?.focus(); }, [revising]);

  function validate(form: HTMLFormElement) {
    const invalidZone = zones.findIndex(zone => !validPrice(zone.low) || !validPrice(zone.high) || Number(zone.high) <= Number(zone.low));
    const error = !notes.trim() ? { field: 'wait-notes', message: 'Enter the private analyst notes.' }
      : invalidZone >= 0 ? { field: `wait-low-${invalidZone}`, message: 'Enter a positive low price below the high price.' } : undefined;
    setIssue(error);
    if (error) form.querySelector<HTMLElement>(`#${error.field}`)?.focus();
    return !error;
  }

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !validate(event.currentTarget)) return;
    const payload = { notes: notes.trim(), zones: zones.map(zone => ({ ...zone, name: zone.name.trim(), low: zone.low.trim(), high: zone.high.trim() })) };
    const fingerprint = JSON.stringify(payload);
    if (request.current?.fingerprint !== fingerprint) request.current = { id: crypto.randomUUID(), fingerprint };
    lock.current = true;
    setPending('prepare');
    try {
      const saved = await setupRequest<WaitDraft>(`/admin/wait/${market.symbol}/prepare`, { ...payload, requestId: request.current.id });
      setNotes('');
      setZones([]);
      setRevising(false);
      onChange({ draft: saved, published: published ?? null });
    } catch (error) {
      setIssue({ message: error instanceof Error ? error.message : 'Could not prepare the Wait draft.' });
    } finally { lock.current = false; setPending(undefined); }
  }

  async function manage(action: 'publish' | 'discard' | 'clear') {
    const id = action === 'clear' ? published?.id : draft?.id;
    if (!id || lock.current) return;
    lock.current = true;
    setPending(action);
    setIssue(undefined);
    try {
      onChange(await setupRequest<WaitCall>(`/admin/wait/${market.symbol}/manage`, { id, action }));
      setConfirm(undefined);
      request.current = undefined;
    } catch (error) {
      setIssue({ message: error instanceof Error ? error.message : 'Could not update the Wait call.' });
    } finally { lock.current = false; setPending(undefined); }
  }

  function changeZone(index: number, change: Partial<WaitZone>) {
    setZones(current => current.map((zone, position) => position === index ? { ...zone, ...change } : zone));
    setIssue(undefined);
  }

  return <div className="setup-panel-body wait-editor">
    {published && <section aria-label="Published Wait call"><WaitCard wait={published} market={market} />
      <div className="wait-signal-actions">
        <h3>Change signal</h3>
        <div className="wait-actions">
          <Button type="button" variant="outline" data-direction="LONG" disabled={!!pending} onClick={() => onTrade('LONG')}><ArrowUpRight size={16} aria-hidden="true" />Prepare Long</Button>
          <Button type="button" variant="outline" data-direction="SHORT" disabled={!!pending} onClick={() => onTrade('SHORT')}><ArrowDownRight size={16} aria-hidden="true" />Prepare Short</Button>
        </div>
        <div className="wait-actions">
          {!draft && !revising && <Button type="button" variant="ghost" disabled={!!pending} onClick={() => {
            setNotes(published.notes);
            setZones(published.zones);
            setRevising(true);
          }}>Revise Wait…</Button>}
          <Button type="button" variant="ghost" disabled={!!pending} onClick={() => setConfirm('clear')}>Clear Wait…</Button>
        </div>
      </div>
    </section>}
    {draft ? <section aria-label="Wait draft" className="wait-editor">
      <h3>Review Wait draft</h3>
      <WaitCard wait={draft} market={market} />
      <details className="setup-disclosure"><summary>Private analyst notes</summary><p className="setup-disclosure-content whitespace-pre-wrap break-words">{draft.notes}</p></details>
      {published && <p className="setup-description">Publishing this revision ends the current Wait. Readers can unlock the new signal separately.</p>}
      <div className="wait-actions">
        <Button type="button" disabled={!!pending} aria-busy={pending === 'publish'} onClick={() => { void manage('publish'); }}>
          {pending === 'publish' && <LoaderCircle className="motion-safe:animate-spin" size={16} aria-hidden="true" />} Approve and publish Wait
        </Button>
        <Button type="button" variant="ghost" disabled={!!pending} onClick={() => setConfirm('discard')}>Discard draft…</Button>
      </div>
    </section> : (!published || revising) && <form noValidate className="wait-editor" onSubmit={prepare}>
      <div className="setup-form-field">
        <label htmlFor="wait-notes">Analyst notes <span className="setup-field-hint">· Private</span></label>
        <textarea ref={notesField} id="wait-notes" name="notes" value={notes} maxLength={800} rows={3} placeholder="What would confirm your view?…" autoComplete="off"
          aria-invalid={issue?.field === 'wait-notes' || undefined} aria-describedby={issue?.field === 'wait-notes' ? 'wait-notes-error' : undefined}
          onChange={event => { setNotes(event.target.value); setIssue(undefined); }}
          onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        {issue?.field === 'wait-notes' && <p id="wait-notes-error" className="wait-error" role="status">{issue.message}</p>}
      </div>
      <div className="wait-zones-heading"><h3>Chart zones <span className="setup-field-hint">· Optional</span></h3><span>{zones.length}/4</span></div>
      {zones.map((zone, index) => <fieldset className="wait-zone-fields" key={index}>
        <legend>Zone {index + 1}</legend>
        <div className="setup-form-field"><label htmlFor={`wait-name-${index}`}>Name</label><input id={`wait-name-${index}`} name={`zoneName${index}`}
          value={zone.name} maxLength={48} placeholder="Sell Wall…" autoComplete="off" onChange={event => changeZone(index, { name: event.target.value })} /></div>
        <div className="setup-form-pair">
          {(['low', 'high'] as const).map(edge => <div className="setup-form-field" key={edge}><label htmlFor={`wait-${edge}-${index}`}>{edge === 'low' ? 'Low' : 'High'}</label>
            <input id={`wait-${edge}-${index}`} name={`zone${edge}${index}`} inputMode="decimal" autoComplete="off" value={zone[edge]} placeholder="0.00…"
              aria-invalid={issue?.field === `wait-low-${index}` || undefined} aria-describedby={issue?.field === `wait-low-${index}` ? `wait-zone-error-${index}` : undefined}
              onChange={event => changeZone(index, { [edge]: event.target.value })} /></div>)}
        </div>
        {issue?.field === `wait-low-${index}` && <p id={`wait-zone-error-${index}`} className="wait-error" role="status">{issue.message}</p>}
        <div className="wait-actions">
          <div className="setup-form-field"><label htmlFor={`wait-color-${index}`}>Color</label><select id={`wait-color-${index}`} name={`zoneColor${index}`} value={zone.color}
            onChange={event => changeZone(index, { color: event.target.value as WaitZone['color'] })}>
            {colors.map(color => <option key={color} value={color}>{color[0]!.toUpperCase() + color.slice(1)}</option>)}
          </select></div>
          <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Remove zone ${index + 1}`}
            onClick={() => { setZones(current => current.filter((_, position) => position !== index)); setIssue(undefined); }}><Trash2 size={16} aria-hidden="true" /></Button>
        </div>
      </fieldset>)}
      {zones.length < 4 && <Button type="button" variant="outline" className="min-h-11 justify-self-start" onClick={() => setZones(current => current.length < 4 ? [...current, emptyZone()] : current)}><Plus size={16} aria-hidden="true" /> Add zone</Button>}
      <Button type="submit" className="min-h-11" disabled={!!pending} aria-busy={pending === 'prepare'}>
        {pending === 'prepare' && <LoaderCircle className="motion-safe:animate-spin" size={16} aria-hidden="true" />} Generate Wait analysis
      </Button>
    </form>}
    {issue && !issue.field && <p className="wait-error" role="status">{issue.message}</p>}
    {(confirm || blocker.state === 'blocked') && <section className="setup-confirmation" aria-label="Confirm Wait change">
      <h3>{blocker.state === 'blocked' ? 'Discard unsaved changes?' : confirm === 'clear' ? 'Clear the published Wait call?' : 'Discard the private draft?'}</h3>
      <div>
        <Button ref={focused} type="button" variant="ghost" disabled={!!pending} onClick={() => { setConfirm(undefined); blocker.reset?.(); }}>Go back</Button>
        <Button type="button" variant="destructive" disabled={!!pending} onClick={() => {
          if (blocker.state === 'blocked') blocker.proceed();
          else if (confirm) void manage(confirm);
        }}>{blocker.state === 'blocked' || confirm === 'discard' ? 'Discard changes' : 'Clear Wait'}</Button>
      </div>
    </section>}
  </div>;
}
