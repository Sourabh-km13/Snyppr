import type { CopilotAnswers, CopilotSection } from '../../../api/copilot.ts';

export function activeSections(sections: CopilotSection[], answers: CopilotAnswers) {
  function matches(condition?: { question: string; value: string }) {
    if (!condition) return true;
    const selected = answers[condition.question];
    return Array.isArray(selected) ? selected.includes(condition.value) : selected === condition.value;
  }
  return sections.filter(section => matches(section.when)).map(section => ({
    ...section, questions: section.questions.filter(question => matches(question.when)),
  })).filter(section => section.questions.length > 0);
}

export function pruneAnswers(sections: CopilotSection[], answers: CopilotAnswers) {
  const visible = new Set(activeSections(sections, answers).flatMap(section => section.questions.map(question => question.id)));
  return Object.fromEntries(Object.entries(answers).filter(([id]) => visible.has(id)));
}

export function missingAnswers(section: CopilotSection, answers: CopilotAnswers) {
  return section.questions.filter(question => !question.optional && !answers[question.id]?.length).map(question => question.id);
}
