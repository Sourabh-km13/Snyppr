import type { CopilotAnswers } from '../../../api/copilot.ts';

const starts: Record<string, { label: string; welcome: string; prompt: string }> = {
  basics: { label: 'Learn the basics', welcome: 'Start with one plain-language explanation and an example you can work through.', prompt: 'Based on my profile, where should I start learning crypto trading?' },
  discipline: { label: 'Practice sticking to my plan', welcome: 'Work through a decision you find hard to handle when the market moves fast.', prompt: 'Based on my profile, help me build a routine for sticking to my plan.' },
  risk: { label: 'Build my risk checklist', welcome: 'Build a short checklist you can use before making a trading decision.', prompt: 'Based on my profile, help me build a repeatable risk checklist.' },
  journal: { label: 'Review a past trade', welcome: 'Bring one trading decision you remember and work through what you learned from it.', prompt: 'Based on my profile, how should I review a trade I made?' },
  routine: { label: 'Plan my trading routine', welcome: 'Sketch a trading routine that leaves room for the rest of your day.', prompt: 'Based on my profile, help me build a sustainable trading routine.' },
};

export function mentorWelcome(answers?: CopilotAnswers) {
  if (!answers) return undefined;
  const goal = starts[String(answers.goal)];
  if (goal) return goal;
  const challenges = answers.challenges;
  if (Array.isArray(challenges) && challenges.some(value => ['fomo', 'revenge', 'overtrading'].includes(value))) {
    return { label: 'Slow down under pressure', welcome: 'Work through a situation where the market made you feel rushed.', prompt: 'Based on my profile, help me slow down when I feel pressure to trade.' };
  }
  if (answers.experience === 'new') return starts.basics;
  if (answers.experience) return {
    label: 'Find my starting point',
    welcome: 'We can use a recent trading decision to decide what to work on first.',
    prompt: 'Based on my profile, help me choose one part of my trading process to work on.',
  };
}
