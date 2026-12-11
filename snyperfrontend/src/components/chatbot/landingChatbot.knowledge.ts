export const CHATBOT_BRAND = 'Snyperr';

export const CHATBOT_LINKS = {
  about: { label: `About ${CHATBOT_BRAND}`, to: '/about' },
  dashboard: { label: 'Open dashboard', to: '/dashboard' },
  copilot: { label: 'Open AI Copilot', to: '/ai-copilot' },
  signup: { label: 'Create an account', to: '/signup' },
  sign_in: { label: 'Sign in', to: '/login' },
  password_reset: { label: 'Forgot password', to: '/forgot-password' },
  subscriptions: { label: 'Open subscriptions', to: '/subscriptions' },
} as const;

export type ChatbotLinkId = keyof typeof CHATBOT_LINKS;

export type ChatbotIntentId =
  | 'about'
  | 'dashboard'
  | 'copilot'
  | 'signup'
  | 'sign_in'
  | 'password_reset'
  | 'plans'
  | 'free_plan'
  | 'plan_details'
  | 'view_plan';

export type ChatbotUnsupportedReason =
  | 'financial_advice'
  | 'live_signal'
  | 'personal_account'
  | 'personal_information'
  | 'support_unavailable';

export interface ChatbotReply {
  readonly text: string;
  readonly links?: readonly ChatbotLinkId[];
  readonly suggestions: readonly ChatbotIntentId[];
}

export interface ChatbotEvidence {
  readonly phrases: readonly string[];
  readonly tokenGroups: readonly (readonly string[])[];
}

interface ChatbotEntry extends ChatbotReply, ChatbotEvidence {
  readonly question: string;
  readonly aliases: readonly string[];
  readonly sources: readonly string[];
  readonly followUps?: readonly ChatbotIntentId[];
}

const ROUTES = 'snyperfrontend/src/app/router/Router.tsx';
const AUTH_DECISIONS = 'snyper backend/docs/AUTH.md#decision-register';
const AUTH_FLOWS = 'snyper backend/docs/AUTH.md#auth-flows';

export const CHATBOT_KNOWLEDGE: Readonly<Record<ChatbotIntentId, ChatbotEntry>> = {
  about: {
    question: `What is ${CHATBOT_BRAND}?`,
    text: `${CHATBOT_BRAND} is a market analysis and chart education platform. Visit About ${CHATBOT_BRAND} for an overview.`,
    links: ['about'],
    suggestions: ['dashboard', 'signup', 'plans'],
    aliases: ['about snyperr', 'what does snyperr do', 'how does snyperr work'],
    phrases: ['what is snyperr', 'about snyperr', 'what snyperr does', 'what snyperr is about', 'snyperr overview', 'how snyperr works'],
    tokenGroups: [['snyperr', 'overview'], ['snyperr', 'platform', 'explain'], ['snyperr', 'offer', 'features']],
    sources: ['snyperfrontend/src/features/landing/AboutPage.tsx', ROUTES],
  },
  dashboard: {
    question: 'Where is the dashboard?',
    text: `Sign in to open the ${CHATBOT_BRAND} dashboard.`,
    links: ['dashboard'],
    suggestions: ['sign_in', 'copilot'],
    aliases: ['dashboard', 'open dashboard', 'open the dashboard'],
    phrases: ['where is the dashboard', 'find the dashboard', 'open the dashboard', 'go to dashboard'],
    tokenGroups: [['dashboard', 'open'], ['dashboard', 'find'], ['dashboard', 'where'], ['dashboard', 'access']],
    sources: [ROUTES],
  },
  copilot: {
    question: 'Where can I find AI Copilot?',
    text: 'Sign in to open the AI Copilot screen.',
    links: ['copilot'],
    suggestions: ['sign_in', 'dashboard'],
    aliases: ['ai copilot', 'copilot', 'open ai copilot', 'where is ai copilot'],
    phrases: ['open ai copilot', 'find ai copilot', 'where is ai copilot', 'where is the copilot'],
    tokenGroups: [['copilot', 'open'], ['copilot', 'find'], ['copilot', 'where'], ['copilot', 'access']],
    sources: [ROUTES],
  },
  signup: {
    question: 'How do I create an account?',
    text: 'Open Create an account and enter your email address. Verify the email code, then complete the signup form.',
    links: ['signup'],
    suggestions: ['sign_in', 'free_plan'],
    aliases: ['sign up', 'signup', 'register', 'create an account', 'how do i sign up'],
    phrases: ['sign me up', 'sign up', 'create an account', 'create a snyperr account', 'register an account'],
    tokenGroups: [['create', 'account'], ['register', 'snyperr'], ['signup', 'start'], ['signup', 'page']],
    sources: [AUTH_FLOWS, ROUTES],
  },
  sign_in: {
    question: 'How do I sign in?',
    text: 'Open Sign in and enter your email address and password.',
    links: ['sign_in'],
    suggestions: ['password_reset', 'signup'],
    aliases: ['sign in', 'signin', 'log in', 'login', 'how do i log in'],
    phrases: [
      'how do i sign in', 'how do i log in', 'where do i sign in', 'where do i log in',
      'how can i sign in', 'help signing in', 'sign in page', 'log in page',
    ],
    tokenGroups: [['login', 'page'], ['login', 'where'], ['cant', 'log', 'in'], ['cant', 'sign', 'in']],
    sources: [AUTH_FLOWS, ROUTES],
  },
  password_reset: {
    question: 'How do I reset my password?',
    text: 'Open Forgot password to request an email code. Use the code and the reset form to set a new password.',
    links: ['password_reset'],
    suggestions: ['sign_in'],
    aliases: ['forgot password', 'password reset', 'reset password', 'i forgot my password'],
    phrases: ['forgot password', 'forgot my password', 'password reset', 'reset password', 'reset my password', 'recover my password'],
    tokenGroups: [['password', 'forgotten'], ['password', 'recover'], ['password', 'reset']],
    sources: [AUTH_FLOWS, ROUTES],
  },
  plans: {
    question: `What plans does ${CHATBOT_BRAND} have?`,
    text: `${CHATBOT_BRAND} has Free, Standard, and Premium plans. New accounts start on Free.`,
    suggestions: ['free_plan', 'plan_details', 'view_plan'],
    aliases: ['pricing', 'plans', 'subscription tiers', 'snyperr plans', 'compare plans'],
    phrases: ['snyperr plans', 'plan options', 'subscription tiers', 'compare plans', 'compare the plans', 'available plans'],
    tokenGroups: [['snyperr', 'plans'], ['snyperr', 'tiers'], ['plans', 'available'], ['subscription', 'options']],
    followUps: ['free_plan', 'plan_details', 'view_plan'],
    sources: [AUTH_DECISIONS, 'snyper backend/src/db/seeds/catalog.seed.ts'],
  },
  free_plan: {
    question: 'Can I start on the Free plan?',
    text: `New ${CHATBOT_BRAND} accounts start on the Free plan. Start registration with your email address.`,
    links: ['signup'],
    suggestions: ['signup', 'plans'],
    aliases: ['free plan', 'is snyperr free', 'what is the free plan'],
    phrases: ['start on free', 'start on the free plan', 'is snyperr free', 'free tier'],
    tokenGroups: [['free', 'signup'], ['free', 'register'], ['free', 'account']],
    followUps: ['plan_details'],
    sources: [AUTH_DECISIONS, AUTH_FLOWS, ROUTES],
  },
  plan_details: {
    question: 'What are the prices and plan benefits?',
    text: 'I don’t have verified prices, trial terms, or plan benefits to share here.',
    suggestions: ['plans', 'free_plan', 'view_plan'],
    aliases: ['how much does snyperr cost', 'is there a free trial', 'premium plan benefits', 'standard plan benefits'],
    phrases: ['free trial', 'how much is premium', 'how much is standard', 'how much does snyperr cost', 'plan benefits', 'subscription cost'],
    tokenGroups: [
      ['snyperr', 'cost'], ['snyperr', 'price'], ['premium', 'cost'], ['standard', 'cost'],
      ['premium', 'price'], ['standard', 'price'], ['premium', 'include'], ['standard', 'include'],
      ['premium', 'features'], ['standard', 'features'], ['trial', 'snyperr'],
    ],
    followUps: ['free_plan', 'view_plan'],
    sources: [AUTH_DECISIONS],
  },
  view_plan: {
    question: 'Where can I view my plan?',
    text: 'Sign in and open Subscriptions to view your current plan.',
    links: ['subscriptions'],
    suggestions: ['sign_in', 'plans'],
    aliases: ['where is subscriptions', 'open subscriptions', 'view my plan', 'how can i check my plan'],
    phrases: [
      'view my plan', 'check my plan', 'find my plan', 'how do i change my plan',
      'open subscriptions', 'open the subscriptions', 'subscriptions page',
    ],
    tokenGroups: [['where', 'subscriptions'], ['see', 'my', 'plan'], ['view', 'current', 'subscription']],
    sources: [ROUTES, AUTH_FLOWS],
  },
};

export const CHATBOT_WELCOME: ChatbotReply = {
  text: `Ask me about ${CHATBOT_BRAND}, its plans, or how to sign in or reset your password.`,
  suggestions: ['about', 'plans', 'password_reset'],
};

export const CHATBOT_FALLBACK: ChatbotReply = {
  text: `I couldn’t match that to a ${CHATBOT_BRAND} question. Try one of these topics.`,
  suggestions: CHATBOT_WELCOME.suggestions,
};

export const CHATBOT_CLARIFICATION = `Which of these ${CHATBOT_BRAND} topics did you mean?`;

export const CHATBOT_UNSUPPORTED: Readonly<Record<ChatbotUnsupportedReason, ChatbotReply>> = {
  financial_advice: {
    text: `This chat can help with ${CHATBOT_BRAND} navigation and account questions. It doesn’t provide market predictions, trading recommendations, or financial advice.`,
    suggestions: ['about', 'dashboard'],
  },
  live_signal: {
    text: `Live trading signals are outside the scope of this chat. I can help you find your way around ${CHATBOT_BRAND}.`,
    suggestions: ['about', 'dashboard'],
  },
  personal_account: {
    text: 'This chat can’t see your account details. Sign in to review your account, or open Subscriptions to see your current plan.',
    links: ['sign_in', 'subscriptions'],
    suggestions: ['view_plan', 'password_reset'],
  },
  personal_information: {
    text: 'Leave out personal details such as email addresses and phone numbers, then try your question again.',
    suggestions: ['sign_in', 'password_reset'],
  },
  support_unavailable: {
    text: 'I don’t have a verified support destination to share here. I can help you find the sign-in and password recovery pages.',
    suggestions: ['sign_in', 'password_reset'],
  },
};
