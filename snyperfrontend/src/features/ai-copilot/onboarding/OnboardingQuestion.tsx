import type { CopilotQuestion } from '../../../api/copilot';
import { nextChoices } from './onboarding-flow';

export function OnboardingQuestion({ question, value, error, onChange, headingId }: {
  question: CopilotQuestion;
  value?: string | string[];
  error?: string;
  onChange: (value: string | string[]) => void;
  headingId?: string;
}) {
  const id = `copilot-${question.id}`;
  const description = error ? `${id}-error` : undefined;
  const selected = Array.isArray(value) ? value : [];
  const label = <>{question.label}{question.optional && <span className="copilot-optional">Optional</span>}</>;

  if (question.kind === 'text') return <div className="copilot-question" id={`${id}-field`}>
    <label className="copilot-prompt" htmlFor={id}>{label}</label>
    <input id={id} name={question.id} type="text" value={typeof value === 'string' ? value : ''} maxLength={question.maxLength}
      aria-invalid={Boolean(error)} aria-describedby={`${id}-help${description ? ` ${description}` : ''}`} autoComplete="off"
      placeholder={question.placeholder} onChange={event => onChange(event.target.value)} />
    <span className="copilot-help" id={`${id}-help`}>{question.help}</span>
    {error && <p id={description} className="copilot-error" role="status">{error}</p>}
  </div>;

  if (question.kind === 'select') return <div className="copilot-question" id={`${id}-field`}>
    <label className="copilot-prompt" htmlFor={id}>{label}</label>
    <select id={id} name={question.id} value={typeof value === 'string' ? value : ''} aria-required={!question.optional}
      aria-invalid={Boolean(error)} aria-describedby={description} onChange={event => onChange(event.target.value)}>
      <option value="">Choose an answer…</option>
      {question.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    {error && <p id={description} className="copilot-error" role="status">{error}</p>}
  </div>;

  return <fieldset className="copilot-question" id={`${id}-field`} aria-describedby={description} aria-labelledby={headingId}>
    {!headingId && <legend className="copilot-prompt">{label}</legend>}
    <div className="copilot-options">
      {question.options.map(option => {
        const multiple = question.kind === 'multiple';
        const checked = multiple ? selected.includes(option.value) : value === option.value;
        return <label className="copilot-option" key={option.value}>
          <input type={multiple ? 'checkbox' : 'radio'} name={question.id} value={option.value} checked={checked}
            aria-invalid={Boolean(error)} aria-describedby={description} onChange={() => onChange(multiple ? nextChoices(selected, option.value) : option.value)} />
          <span>{option.label}</span>
        </label>;
      })}
    </div>
    {error && <p id={description} className="copilot-error" role="status">{error}</p>}
  </fieldset>;
}
