import type { CopilotAnswers, CopilotSection } from '../../../api/copilot.ts';

export function activeSections(sections: CopilotSection[], answers: CopilotAnswers) {
  function matches(condition?: { question: string; value: string; not?: boolean }) {
    if (!condition) return true;
    const selected = answers[condition.question];
    const matched = Array.isArray(selected) ? selected.includes(condition.value) : selected === condition.value;
    return condition.not ? Boolean(selected) && !matched : matched;
  }
  return sections.filter(section => matches(section.when)).map(section => ({
    ...section, questions: section.questions.filter(question => matches(question.when)),
  })).filter(section => section.questions.length > 0);
}

export function nextChoices(previous: string[], choice: string) {
  if (previous.includes(choice)) return previous.filter(item => item !== choice);
  if (choice === 'unsure') return [choice];
  return [...previous.filter(item => item !== 'unsure'), choice];
}

export function pruneAnswers(sections: CopilotSection[], answers: CopilotAnswers) {
  const visible = new Set(activeSections(sections, answers).flatMap(section => section.questions.map(question => question.id)));
  return Object.fromEntries(Object.entries(answers).filter(([id]) => visible.has(id)));
}

export function missingAnswers(section: CopilotSection, answers: CopilotAnswers) {
  return section.questions.filter(question => !question.optional && !answers[question.id]?.length).map(question => question.id);
}
