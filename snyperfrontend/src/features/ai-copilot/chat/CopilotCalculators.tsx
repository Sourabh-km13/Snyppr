import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Calculator, FlaskConical, RotateCcw } from 'lucide-react';
import { calculateCopilot } from '../../../api/copilot';
import { AnimatedContent } from '../../../components/motion/AnimatedContent';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading } from '../../../components/workspace-ui/dialog';
import { ReplyDetailLabel } from './CopilotAnalysisFigures';
import { formatCopilotNumber, formatExactCopilotNumber } from './copilot-display';
import { calculatorFieldValue, calculatorForms, calculatorGroups, calculatorScenarioError, parseCalculatorTimestamp,
  toLocalCalculatorTime, type CalculatorDefinition, type CalculatorId } from './copilot-calculator-fields';
import './copilot-calculators.css';

type Inputs = Record<string, number | string>;
type Result = Awaited<ReturnType<typeof calculateCopilot>>;
type ExampleBackup = { values: Inputs; explicitOffset: boolean };

export function CopilotCalculators() {
  const [id, select] = useState<CalculatorId>('drawdown');
  const picker = useId();
  return <>
    <DialogHeading title="Trading calculators" description="Explore how price, position size and fees change a result." />
    <div className="copilot-calculator-picker">
      <label htmlFor={picker}>Choose a calculator</label>
      <select id={picker} className="copilot-utility-input" name="calculator" value={id}
        onChange={event => select(event.target.value as CalculatorId)}>
        {calculatorGroups.map(group => <optgroup key={group.label} label={group.label}>
          {group.ids.map(id => <option value={id} key={id}>{calculatorForms[id].title}</option>)}
        </optgroup>)}
      </select>
    </div>
    <CalculatorForm key={id} id={id} />
  </>;
}

export function InlineCopilotCalculator({ id, initialValues }: { id: CalculatorId; initialValues?: Inputs }) {
  return <CalculatorForm key={id} id={id} initialValues={initialValues} inline />;
}

function CalculatorForm({ id, initialValues, inline = false }: { id: CalculatorId; initialValues?: Inputs; inline?: boolean }) {
  const tool: CalculatorDefinition = calculatorForms[id];
  const baseId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const pending = useRef(false);
  const revision = useRef(0);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState<{ data: Result; version: number }>();
  const [backup, setBackup] = useState<ExampleBackup>();
  const [announcement, announce] = useState('');
  const [inputDefaults, setInputDefaults] = useState({ values: initialValues ?? {}, version: 0 });
  const [marginMode, setMarginMode] = useState(String(initialValues?.mode ?? ''));
  const [explicitOffset, setExplicitOffset] = useState(false);
  const [times, setTimes] = useState(() => ({
    start: toLocalCalculatorTime(String(initialValues?.start ?? '')),
    end: toLocalCalculatorTime(String(initialValues?.end ?? '')),
  }));
  const fields = tool.fields.filter(field => field.key !== 'otherExposure' || marginMode === 'cross');

  useEffect(() => {
    const region = resultRef.current;
    const form = formRef.current;
    const scrollArea = form?.closest('.copilot-transcript, .copilot-utility-dialog');
    if (!result || dirty || !region || !form || !scrollArea) return;
    if (document.activeElement !== document.body && !form.contains(document.activeElement)) return;
    if (region.getBoundingClientRect().top <= scrollArea.getBoundingClientRect().bottom - 80) return;
    region.focus({ preventScroll: true });
    region.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [result, dirty]);

  function changed() {
    revision.current++;
    if (result) setDirty(true);
    setError('');
  }

  function focusError(key: string) {
    formRef.current?.querySelector<HTMLElement>(`[name="${key}"]`)?.focus();
  }

  function toggleExample() {
    const form = formRef.current;
    if (!form) return;
    const values = backup?.values ?? tool.example;
    const useOffset = backup?.explicitOffset ?? explicitOffset;
    const { otherExposure } = form.elements as HTMLFormControlsCollection & { otherExposure?: HTMLSelectElement };
    if (!backup) setBackup({ values: { ...Object.fromEntries(new FormData(form).entries()) as Inputs,
      ...(otherExposure && { otherExposure: otherExposure.value }) }, explicitOffset });
    else setBackup(undefined);
    setInputDefaults(previous => ({ values, version: previous.version + 1 }));
    setMarginMode(String(values.mode ?? ''));
    setExplicitOffset(useOffset);
    const sessionInput = (key: 'start' | 'end') => {
      const raw = String(values[key] ?? '');
      return backup || useOffset ? raw : toLocalCalculatorTime(raw);
    };
    setTimes({ start: sessionInput('start'), end: sessionInput('end') });
    setFieldErrors({});
    setResult(undefined);
    setDirty(false);
    setError('');
    announce(backup ? 'Your inputs were restored.' : 'Example loaded. Choose Calculate to see the result.');
    revision.current++;
  }

  function toggleTimeFormat() {
    const start = times.start ? parseCalculatorTimestamp(times.start, explicitOffset) : '';
    const end = times.end ? parseCalculatorTimestamp(times.end, explicitOffset) : '';
    if (start === undefined || end === undefined) {
      const key = start === undefined ? 'start' : 'end';
      setFieldErrors({ [key]: 'Enter a valid time or clear this field to switch formats.' });
      focusError(key);
      return;
    }
    const next = explicitOffset ? { start: toLocalCalculatorTime(start), end: toLocalCalculatorTime(end) } : { start, end };
    if (explicitOffset) {
      const ambiguous = (['start', 'end'] as const).find(key => next[key] && parseCalculatorTimestamp(next[key], false) !== (key === 'start' ? start : end));
      if (ambiguous) {
        setFieldErrors({ [ambiguous]: 'This local time occurs twice. Keep its UTC offset to preserve the exact time.' });
        focusError(ambiguous);
        return;
      }
    }
    setTimes(next);
    setExplicitOffset(!explicitOffset);
    setFieldErrors({});
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const data = new FormData(event.currentTarget);
    const values: Inputs = {};
    const errors: Record<string, string> = {};
    for (const field of fields) {
      const parsed = calculatorFieldValue(field, String(data.get(field.key) ?? '').trim(), explicitOffset);
      if ('error' in parsed) errors[field.key] = parsed.error;
      else values[field.key] = parsed.value;
    }
    if (!Object.keys(errors).length) {
      const scenario = calculatorScenarioError(id, values);
      if (scenario) errors[scenario.key] = scenario.error;
    }
    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      setError('');
      focusError(first);
      return;
    }
    const submitted = revision.current;
    pending.current = true;
    setError('');
    setWorking(true);
    try {
      const data = await calculateCopilot(id, values);
      setResult(previous => ({ data, version: (previous?.version ?? 0) + 1 }));
      setDirty(revision.current !== submitted);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The calculation couldn’t run. Try again.'); }
    finally { pending.current = false; setWorking(false); }
  }

  return <form ref={formRef} className="copilot-calculator-form" data-calculator={id} data-inline={inline}
    data-dense={tool.fields.length >= 6} onSubmit={calculate}
    noValidate aria-labelledby={`${baseId}-title`} onChange={event => {
      if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) return;
      const key = event.target.name;
      if (fieldErrors[key]) setFieldErrors(previous => ({ ...previous, [key]: '' }));
      changed();
    }}>
    <header className="copilot-calculator-header">
      {inline && <span className="copilot-calculator-icon"><Calculator size={17} aria-hidden="true" /></span>}
      <div>
        {inline ? <h3 id={`${baseId}-title`}>{tool.title}</h3> : <h3 id={`${baseId}-title`} className="sr-only">{tool.title}</h3>}
        <p>{tool.description}</p>
      </div>
    </header>

    {id === 'session' && <div className="copilot-calculator-time-options">
      <p id={`${baseId}-zone`}>{explicitOffset ? 'Include the UTC offset for each time, such as +05:30.' : `Time zone · ${Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')}`}</p>
      <Button type="button" variant="ghost" className="copilot-calculator-text-button" onClick={toggleTimeFormat}>
        {explicitOffset ? 'Use local time' : 'Enter UTC offsets'}
      </Button>
    </div>}

    <fieldset className="copilot-calculator-fields" aria-label="Inputs">
      {tool.fields.map(field => {
        const { key, label, help } = field;
        const elementId = `${baseId}-${key}`;
        const fieldError = fieldErrors[key];
        const unit = field.kind === 'number' && field.unit && !label.endsWith(`(${field.unit})`) ? field.unit : undefined;
        const description = [unit && `${elementId}-unit`, help && `${elementId}-help`, field.kind === 'time' && `${baseId}-zone`,
          fieldError && `${elementId}-error`].filter(Boolean).join(' ');
        const props = { id: elementId, name: key, required: true, 'aria-invalid': Boolean(fieldError) || undefined,
          'aria-describedby': description || undefined, className: 'copilot-utility-input' };
        const timeKey = key === 'start' ? 'start' : 'end';
        const hidden = key === 'otherExposure' && marginMode !== 'cross';
        return <div className="copilot-calculator-field" key={`${inputDefaults.version}-${key}`} hidden={hidden}>
          <label htmlFor={elementId}>{label}</label>
          {field.kind === 'choice' ? <select {...props} disabled={hidden} defaultValue={inputDefaults.values[key] ?? ''}
            onChange={key === 'mode' ? event => setMarginMode(event.target.value) : undefined}>
            <option value="">Select…</option>
            {Object.entries(field.options).map(([option, label]) => <option key={option} value={option}>{label}</option>)}
          </select> : field.kind === 'time' ? <input {...props} type={explicitOffset ? 'text' : 'datetime-local'} step="0.001"
            value={times[timeKey]} onChange={event => setTimes(previous => ({ ...previous, [timeKey]: event.target.value }))}
            autoComplete="off" spellCheck={false} placeholder={explicitOffset ? '2026-01-15T09:00:00+05:30…' : undefined} /> :
            <div className="copilot-calculator-number" data-unit={Boolean(unit)}>
              <input {...props} type="text" inputMode={field.whole ? 'numeric' : 'decimal'} defaultValue={inputDefaults.values[key]}
                autoComplete="off" spellCheck={false} />
              {unit && <><span aria-hidden="true">{unit}</span><span className="sr-only" id={`${elementId}-unit`}>
                {unit === '%' ? 'Percentage' : 'Multiplier'}</span></>}
            </div>}
          {fieldError && <p id={`${elementId}-error`} className="copilot-error" role="status">{fieldError}</p>}
          {help && <p id={`${elementId}-help`} className="copilot-calculator-help">{help}</p>}
        </div>;
      })}
    </fieldset>

    <div className="copilot-calculator-actions">
      <Button type="submit" loading={working}>Calculate</Button>
      <Button type="button" variant="ghost" className="copilot-calculator-text-button" onClick={toggleExample} disabled={working}>
        {backup ? <RotateCcw aria-hidden="true" /> : <FlaskConical aria-hidden="true" />}
        {backup ? 'Restore my inputs' : 'Try an example'}
      </Button>
    </div>
    <p className="sr-only" role="status">{announcement}</p>
    {backup && <p className="copilot-calculator-help">Example inputs are editable.</p>}
    {error && <p className="copilot-error" role="status">{error}</p>}
    <section ref={resultRef} className="copilot-calculator-result-region" tabIndex={-1} aria-label="Calculation result"
      aria-live="polite" aria-atomic="true">
      {result && <CalculatorResult result={result.data} primary={tool.primary} version={result.version} id={id} dirty={dirty} />}
    </section>
  </form>;
}

const resultLabels: Record<string, string> = {
  'Gain required to return to starting balance': 'Gain needed to break even',
  'Expected outcome per trade after costs': 'Average result per trade',
  'Average win required to break even': 'Average win to break even',
  'Reward per unit of loss before costs': 'Win size compared with loss',
  'Modeled net P&L': 'Estimated profit or loss',
  'Gross P&L': 'Before fees',
  'Initial notional': 'Full position value',
  'Initial collateral': 'Starting collateral',
  'Rounded quantity': 'Estimated position size',
  'Modeled change relative to collateral': 'Return on starting collateral',
  'Combined change relative to collateral': 'Return after funding',
  'Funding cash flow': 'Funding received or paid',
  'Illustrative liquidation mark price': 'Estimated liquidation mark price',
  'Fee-adjusted break-even price': 'Break-even exit price',
};

const units: Record<string, string> = { 'quote currency': '', 'base units': 'units', 'quote per base unit': 'per unit' };

function CalculatorResult({ result, primary, version, id, dirty }: {
  result: Result; primary?: string; version: number; id: CalculatorId; dirty: boolean;
}) {
  const values = result.values.map(item => ({ ...item, title: resultLabels[item.label] ?? item.label,
    display: formatCopilotNumber(item.value), full: formatExactCopilotNumber(item.value), unit: units[item.unit] ?? item.unit }));
  const main = values.length === 1 ? values[0] : values.find(item => item.label === primary);
  const secondary = values.filter(item => item !== main);
  const exact = values.filter(item => item.display !== item.full);
  const noEstimate = id === 'liquidation' && !values.length;
  const explanation = id === 'drawdown' && values.length ? 'This gain is measured from the smaller balance left after the loss.' : result.assumption;
  const render = (item: typeof values[number], digits: string, label = item.title) => <div key={item.label}>
    <dt>{label}</dt><dd>{digits}{item.unit && <small>{['%', '×'].includes(item.unit) ? '' : ' '}{item.unit}</small>}</dd>
  </div>;
  return <AnimatedContent className="copilot-calculator-result" animateOnMount mode="fade" transitionKey={version} data-stale={dirty}>
    {dirty && <p className="copilot-calculator-stale">Inputs changed. Calculate to update these results.</p>}
    {main && <dl className="copilot-calculator-primary">{render(main, main.display)}</dl>}
    {noEstimate && <p className="copilot-calculator-no-estimate">These inputs produce no positive liquidation price in this model.</p>}
    {id === 'dca' ? <div className="copilot-calculator-scenarios">
      {['Planned scenario', 'Unplanned scenario'].map((scenario, index) => <div key={scenario}>
        <h4>{index === 0 ? 'Planned addition' : 'Alternative addition'}</h4>
        <dl className="copilot-calculator-metrics">{secondary.filter(item => item.label.startsWith(scenario)).map(item =>
          render(item, item.display, item.label.replace(`${scenario} `, '').replace('outlay', 'Total spent').replace('breakeven', 'Break-even price')
            .replace('P&L at the adverse price', 'Result if price falls')))}</dl>
      </div>)}
    </div> : secondary.length > 0 && <dl className="copilot-calculator-metrics">{secondary.map(item => render(item, item.display))}</dl>}
    <p className="copilot-calculator-assumptions">{explanation}{values.some(item => item.unit === '' || item.unit === 'per unit') &&
      ' Amounts use the currency you entered.'}</p>
    {exact.length > 0 && <details className="copilot-figure-details copilot-calculator-exact">
      <ReplyDetailLabel>View full numbers</ReplyDetailLabel>
      <dl className="copilot-calculator-metrics">{exact.map(item => render(item, item.full))}</dl>
    </details>}
  </AnimatedContent>;
}
