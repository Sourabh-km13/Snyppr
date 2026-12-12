export const CHATBOT_BRAND = 'Snyperr';

export const CHATBOT_LINKS = {
  about: { label: 'About Snyperr', to: '/about' },
  dashboard: { label: 'Open dashboard', to: '/dashboard' },
  copilot: { label: 'Open AI Copilot', to: '/ai-copilot' },
  watchlist: { label: 'Open Watchlist', to: '/watchlist' },
  signup: { label: 'Create an account', to: '/signup' },
  sign_in: { label: 'Sign in', to: '/login' },
  password_reset: { label: 'Forgot password', to: '/forgot-password' },
  reset_form: { label: 'Enter reset code', to: '/reset-password' },
  subscriptions: { label: 'Open Subscriptions', to: '/subscriptions' },
  profile: { label: 'Open Profile', to: '/profile' },
} as const;

export type ChatbotLinkId = keyof typeof CHATBOT_LINKS;

export type ChatbotIntentId =
  | 'about' | 'audience' | 'workflow' | 'features' | 'execution_limits' | 'browse'
  | 'dashboard' | 'copilot' | 'watchlist' | 'chat_capabilities'
  | 'signup' | 'signup_mobile' | 'signup_code' | 'sign_in' | 'sign_in_help'
  | 'password_reset' | 'reset_code_delivery' | 'reset_code_entry' | 'view_profile'
  | 'plans' | 'free_plan' | 'plan_details' | 'view_plan'
  | 'greeting' | 'acknowledgment' | 'farewell';

export type ChatbotUnsupportedReason =
  | 'financial_advice' | 'live_signal' | 'personal_account' | 'personal_information'
  | 'support_unavailable' | 'support_sla_unverified' | 'unverified_product' | 'off_topic';

export type ChatbotSelfService = 'subscriptions' | 'profile' | 'password_reset';

export interface ChatbotReply {
  readonly text: string;
  readonly links?: readonly ChatbotLinkId[];
  readonly suggestions?: readonly ChatbotIntentId[];
}

type ChatbotTopic = 'product' | 'plans' | 'signup' | 'recovery' | 'signin' | 'profile' | 'chat';

interface ChatbotEntry extends ChatbotReply {
  readonly question: string;
  readonly choice?: string;
  readonly topic?: ChatbotTopic;
  readonly refines?: readonly ChatbotIntentId[];
  readonly aliases?: readonly string[];
  readonly phrases?: readonly string[];
  readonly tokenGroups?: readonly (readonly string[])[];
  readonly sources: readonly string[];
}

const ROUTES = 'snyperfrontend/src/app/router/Router.tsx';
const AUTH_DECISIONS = 'snyper backend/docs/AUTH.md#decision-register';
const AUTH_FLOWS = 'snyper backend/docs/AUTH.md#auth-flows';
const ABOUT = 'snyperfrontend/src/features/landing/AboutPage.tsx';
const PREVIEWS = 'snyperfrontend/README.md';
const PLAN_NAMES = 'snyper backend/src/db/seeds/catalog.seed.ts';
const SCOPE = 'snyperfrontend/README.md#landing-chat';
const DASHBOARD_SOURCE = 'snyperfrontend/src/hooks/usePredictionsQuery.ts';

export const CHATBOT_KNOWLEDGE: Readonly<Record<ChatbotIntentId, ChatbotEntry>> = {
  about: {
    question: 'What is Snyperr?',
    text: 'Snyperr is a market analysis and chart education platform. You can read about its approach before creating an account.',
    links: ['about'],
    suggestions: ['workflow', 'audience', 'features'],
    topic: 'product',
    aliases: ['about snyperr', 'snyperr overview', 'what does snyperr do'],
    phrases: ['what is snyperr', 'what snyperr does', 'what snyperr is', 'what does snyperr'],
    tokenGroups: [['snyperr', 'overview'], ['snyperr', 'explain', 'platform']],
    sources: [ABOUT, ROUTES],
  },
  audience: {
    question: 'Who is Snyperr for?',
    text: 'Snyperr is designed for retail traders and people learning to study charts and structured market setups. Beginners can read about the approach on the public About page.',
    links: ['about'],
    suggestions: ['workflow', 'browse'],
    topic: 'product',
    refines: ['about'],
    phrases: ['who is this for', 'who is snyperr for', 'who is it for', 'new to reading charts', 'new to charting', 'suitable for beginners'],
    tokenGroups: [['snyperr', 'beginners'], ['charts', 'beginner'], ['snyperr', 'audience'], ['snyperr', 'retail', 'traders']],
    sources: [ABOUT, ROUTES],
  },
  workflow: {
    question: 'How does chart study work?',
    text: 'Start with a chart setup and look at its marked zones and the reasoning behind them. Review the example outcome to see how that setup played out. The signed-in dashboard uses example data in this preview.',
    links: ['dashboard'],
    suggestions: ['dashboard', 'browse'],
    topic: 'product',
    refines: ['about', 'dashboard'],
    aliases: ['how does snyperr work', 'educational workflow'],
    phrases: ['how snyperr works', 'how does chart study work', 'study a setup', 'dashboard preview work', 'learn from a chart', 'how to read an example'],
    tokenGroups: [['chart', 'setup', 'snyperr'], ['chart', 'example', 'study'], ['marked', 'zones'], ['chart', 'setup', 'study']],
    sources: [ABOUT, 'snyperfrontend/src/features/landing/LandingPage.tsx', DASHBOARD_SOURCE, ROUTES],
  },
  features: {
    question: 'What can I explore in the previews?',
    text: 'After signing in, you can explore chart examples on Dashboard, sample material in AI Copilot, and a Watchlist for example setups. These screens are previews.',
    links: ['dashboard', 'copilot', 'watchlist'],
    suggestions: ['workflow', 'execution_limits'],
    topic: 'product',
    refines: ['about'],
    aliases: ['snyperr features', 'product features', 'what features are available', 'what tools are available'],
    phrases: ['explore in the current version', 'what can i explore', 'features does snyperr', 'features are on offer'],
    tokenGroups: [['snyperr', 'features'], ['snyperr', 'tools']],
    sources: [ROUTES, PREVIEWS, DASHBOARD_SOURCE, 'snyperfrontend/src/preview/copilot.ts', 'snyperfrontend/src/features/watchlist/WatchlistPage.tsx'],
  },
  execution_limits: {
    question: 'Can Snyperr execute trades?',
    text: 'Snyperr is for market study. It does not execute trades, offer brokerage services, or manage funds.',
    suggestions: ['workflow', 'features'],
    topic: 'product',
    refines: ['about'],
    phrases: ['does the app execute trades', 'does snyperr execute trades', 'does snyperr place orders', 'can you place trades'],
    tokenGroups: [['snyperr', 'execute', 'trades'], ['snyperr', 'place', 'broker'], ['snyperr', 'manage', 'funds'], ['app', 'execute', 'trades'], ['snyperr', 'brokerage']],
    sources: ['snyperfrontend/src/features/landing/TermsPage.tsx', ABOUT],
  },
  browse: {
    question: 'Can I look around without signing up?',
    text: 'Yes. Signup is optional for browsing the public landing page, this chat, and About Snyperr. You can read about the product and how it uses chart examples. The dashboard and account pages require sign-in.',
    links: ['about'],
    suggestions: ['about', 'workflow'],
    topic: 'product',
    refines: ['signup'],
    aliases: ['browse as a guest', 'is signup optional'],
    phrases: ['look around before', 'just browsing', 'browse without signing up', 'not interested in signing up', 'dont want to sign up', 'do not want to sign up', 'only looking around', 'look around without signing up'],
    tokenGroups: [['explore', 'without', 'signup'], ['browse', 'without', 'account'], ['look', 'around', 'account'], ['signup', 'optional']],
    sources: [ABOUT, ROUTES],
  },
  dashboard: {
    question: 'Where is the dashboard?',
    text: 'Sign in to open the Snyperr dashboard. This preview uses example data for chart setups.',
    links: ['dashboard'],
    suggestions: ['sign_in', 'workflow'],
    topic: 'product',
    aliases: ['dashboard', 'open dashboard', 'open the dashboard'],
    phrases: ['find the dashboard', 'open the dashboard', 'go to dashboard', 'take me to the dashboard'],
    tokenGroups: [['dashboard', 'open'], ['dashboard', 'find'], ['dashboard', 'where'], ['dashboard', 'access'], ['dashboard', 'without', 'account'], ['dashboard', 'interested']],
    sources: [ROUTES, PREVIEWS, DASHBOARD_SOURCE],
  },
  copilot: {
    question: 'Where can I find AI Copilot?',
    text: 'Sign in to open AI Copilot. This preview uses sample material.',
    links: ['copilot'],
    suggestions: ['sign_in', 'features'],
    topic: 'product',
    aliases: ['ai copilot', 'copilot', 'open ai copilot', 'where is ai copilot'],
    phrases: ['open ai copilot', 'find ai copilot', 'where is ai copilot', 'where is the copilot'],
    tokenGroups: [['copilot', 'open'], ['copilot', 'find'], ['copilot', 'where'], ['copilot', 'access'], ['copilot', 'preview'], ['copilot', 'get']],
    sources: [ROUTES, PREVIEWS, 'snyperfrontend/src/preview/copilot.ts'],
  },
  watchlist: {
    question: 'Where is the Watchlist?',
    text: 'Sign in and open Watchlist to see the example setups marked for review. Watchlist uses preview data.',
    links: ['watchlist'],
    suggestions: ['dashboard', 'features'],
    topic: 'product',
    aliases: ['watchlist', 'open watchlist'],
    tokenGroups: [['watchlist', 'where'], ['watchlist', 'open'], ['watchlist', 'preview'], ['watchlist', 'snyperr']],
    sources: [ROUTES, 'snyperfrontend/src/features/watchlist/WatchlistPage.tsx', DASHBOARD_SOURCE],
  },
  chat_capabilities: {
    question: 'What can this chat help with?',
    text: 'This is automated help for Snyperr. Ask about the product, its previews, plan names, or account steps. This chat runs locally and cannot see your account details or give financial advice.',
    suggestions: ['about', 'features', 'sign_in_help'],
    topic: 'chat',
    aliases: ['what can you do', 'what can this chat do', 'chat help'],
    phrases: ['what can this chat help', 'what can you help', 'is this chat a live person', 'are you a real person', 'automatic help', 'how does this chat work'],
    tokenGroups: [['chat', 'help', 'what'], ['chat', 'automated'], ['chatbot', 'capabilities']],
    sources: [SCOPE],
  },
  signup: {
    question: 'How do I create an account?',
    text: 'Open Create an account and start with your email address. Verify the email code, then complete signup with your name, an Indian mobile number, and a password. New accounts start on Free.',
    links: ['signup'],
    suggestions: ['signup_mobile', 'signup_code', 'sign_in'],
    topic: 'signup',
    aliases: ['sign up', 'signup', 'register', 'create an account', 'how do i sign up'],
    phrases: ['sign me up', 'sign up', 'create an account', 'create a snyperr account', 'open a snyperr account', 'register an account', 'register for snyperr', 'want an account', 'account registration'],
    tokenGroups: [['create', 'account'], ['register', 'snyperr'], ['signup', 'start'], ['signup', 'page'], ['register', 'account']],
    sources: [AUTH_FLOWS, AUTH_DECISIONS, ROUTES],
  },
  signup_mobile: {
    question: 'Do I need an Indian mobile number for signup?',
    text: 'Yes. Snyperr requires a 10-digit Indian mobile number to finish signup. You enter it after verifying your email.',
    links: ['signup'],
    suggestions: ['signup', 'browse'],
    topic: 'signup',
    refines: ['signup'],
    phrases: ['indian mobile number', 'need an indian number'],
    tokenGroups: [['signup', 'phone', 'number'], ['register', 'mobile', 'number']],
    sources: [AUTH_FLOWS, 'snyperfrontend/src/features/auth/SignupPage.tsx'],
  },
  signup_code: {
    question: 'How do I get or use my signup code?',
    choice: 'Signup email or code',
    text: 'Use the latest email code on the signup verification screen. If it didn’t arrive, check your inbox and spam folder, then use Resend when the screen allows it. If the email address was wrong, restart signup with the correct address.',
    links: ['signup'],
    suggestions: ['signup', 'sign_in'],
    topic: 'signup',
    refines: ['signup'],
    aliases: ['signup code', 'signup otp', 'registration code'],
    phrases: ['signup code', 'signup otp', 'signup verification', 'code for signup', 'verify my email'],
    tokenGroups: [['signup', 'code'], ['signup', 'otp'], ['wrong', 'email', 'registering'], ['verify', 'new', 'account'], ['verification', 'email', 'signup']],
    sources: [AUTH_FLOWS, 'snyperfrontend/src/features/auth/OTPVerificationPage.tsx', ROUTES],
  },
  sign_in: {
    question: 'How do I sign in?',
    text: 'Open Sign in and enter the email address and password for your Snyperr account.',
    links: ['sign_in'],
    suggestions: ['password_reset', 'signup'],
    topic: 'signin',
    aliases: ['sign in', 'signin', 'log in', 'login', 'how do i log in', 'login page'],
    phrases: ['how do i sign in', 'how do i log in', 'where do i sign in', 'where do i log in', 'how can i sign in', 'need to log in', 'sign in page', 'log in page', 'login page'],
    tokenGroups: [['login', 'page'], ['login', 'where'], ['where', 'log', 'in'], ['where', 'signin']],
    sources: [AUTH_FLOWS, ROUTES],
  },
  sign_in_help: {
    question: 'What if I’m having trouble signing in?',
    text: 'Check that you’re using the email address and password for your Snyperr account. If you need a new password, start with Forgot password. If you’re still creating an account, check whether you’ve completed email verification.',
    links: ['sign_in', 'password_reset'],
    suggestions: ['signup_code', 'password_reset'],
    topic: 'signin',
    refines: ['sign_in'],
    phrases: ['cant get into my account', 'cant log in', 'cant sign in', 'trouble signing in', 'details are wrong', 'wrong login details', 'login keeps failing'],
    tokenGroups: [['login', 'error'], ['login', 'failing'], ['login', 'wrong']],
    sources: [AUTH_FLOWS, 'snyperfrontend/src/features/auth/LoginPage.tsx', ROUTES],
  },
  password_reset: {
    question: 'How do I reset my password?',
    choice: 'Start password recovery',
    text: 'Open Forgot password to request an email code. Follow the recovery flow to enter the code and set a new password.',
    links: ['password_reset'],
    suggestions: ['reset_code_delivery', 'sign_in'],
    topic: 'recovery',
    aliases: ['forgot password', 'password reset', 'reset password', 'i forgot my password', 'account recovery'],
    phrases: ['forgot password', 'forgot my password', 'forgot the password', 'no longer remember the password', 'password reset', 'reset password', 'reset my password', 'recover my password', 'account recovery', 'forgot my pw', 'reset my pw'],
    tokenGroups: [['password', 'forgotten'], ['password', 'recover'], ['password', 'reset'], ['pw', 'reset'], ['remember', 'password', 'recover']],
    sources: [AUTH_FLOWS, ROUTES],
  },
  reset_code_delivery: {
    question: 'What if my reset email didn’t arrive?',
    choice: 'Find or request the reset email',
    text: 'Check the email address you entered, your inbox, and your spam folder. If you need a fresh reset code, request one through Forgot password.',
    links: ['password_reset'],
    suggestions: ['password_reset', 'sign_in'],
    topic: 'recovery',
    refines: ['password_reset'],
    aliases: ['missing reset email', 'resend reset code'],
    phrases: ['reset email didnt arrive', 'resend reset code', 'reset code never came'],
    tokenGroups: [['reset', 'email', 'didnt'], ['reset', 'code', 'resend'], ['reset', 'code', 'missing'], ['reset', 'email', 'arrive'], ['reset', 'code', 'not', 'received'], ['reset', 'code', 'never']],
    sources: [AUTH_FLOWS, 'snyperfrontend/src/features/auth/ForgotPasswordPage.tsx', ROUTES],
  },
  reset_code_entry: {
    question: 'I already have a password reset code. Where do I enter it?',
    choice: 'I already have a reset code',
    text: 'On the reset form, enter the same email address, your reset code, and a new password. Then sign in with your new password.',
    suggestions: ['sign_in', 'reset_code_delivery'],
    topic: 'recovery',
    refines: ['password_reset'],
    phrases: ['have a reset code', 'got my reset code', 'got the password reset code', 'already have a password reset code'],
    sources: [AUTH_FLOWS, 'snyperfrontend/src/features/auth/ResetPasswordPage.tsx', ROUTES],
  },
  view_profile: {
    question: 'Where can I view my profile?',
    text: 'Sign in and open Profile to view your registered email address and phone number.',
    links: ['profile'],
    suggestions: ['view_plan', 'sign_in'],
    topic: 'profile',
    aliases: ['profile', 'open profile', 'wheres profile'],
    phrases: ['wheres profile', 'open my profile', 'view my profile'],
    tokenGroups: [['profile', 'where'], ['profile', 'find'], ['registered', 'phone', 'see'], ['registered', 'email', 'see']],
    sources: [ROUTES, 'snyperfrontend/src/features/profile/ProfilePage.tsx'],
  },
  plans: {
    question: 'What plans does Snyperr have?',
    text: 'The Snyperr plans are Free, Standard, and Premium. New accounts start on Free.',
    suggestions: ['plan_details', 'view_plan', 'free_plan'],
    topic: 'plans',
    aliases: ['plans', 'subscription tiers', 'snyperr plans'],
    phrases: ['snyperr plans', 'plan options', 'subscription tiers', 'available plans', 'subscription options'],
    tokenGroups: [['snyperr', 'plans'], ['snyperr', 'tiers'], ['plans', 'available'], ['subscription', 'options']],
    sources: [AUTH_DECISIONS, PLAN_NAMES],
  },
  free_plan: {
    question: 'Can I start on the Free plan?',
    text: 'New Snyperr accounts start on Free. To create one, start with your email address.',
    links: ['signup'],
    suggestions: ['signup', 'plans'],
    topic: 'plans',
    refines: ['plans'],
    aliases: ['free plan', 'is snyperr free', 'what is the free plan'],
    phrases: ['start on free', 'start on the free plan', 'is snyperr free', 'start on the free tier'],
    tokenGroups: [['free', 'signup'], ['free', 'register'], ['free', 'snyperr']],
    sources: [AUTH_DECISIONS, AUTH_FLOWS, ROUTES],
  },
  plan_details: {
    question: 'What are the prices and plan benefits?',
    text: 'I don’t have verified prices, trial terms, or plan benefits to compare.',
    suggestions: ['plans', 'free_plan', 'view_plan'],
    topic: 'plans',
    refines: ['plans'],
    aliases: ['pricing', 'how much does snyperr cost', 'is there a free trial', 'premium plan benefits', 'standard plan benefits', 'how much is standard', 'how much is premium'],
    phrases: ['plan benefits', 'subscription cost', 'premium include', 'standard include', 'premium plan include', 'standard plan include'],
    tokenGroups: [['snyperr', 'cost'], ['snyperr', 'price'], ['trial', 'snyperr'], ['plan', 'cost'], ['plans', 'price'], ['trial', 'price']],
    sources: [AUTH_DECISIONS, SCOPE],
  },
  view_plan: {
    question: 'Where can I view my plan?',
    text: 'Sign in and open Subscriptions to view your current plan.',
    links: ['subscriptions'],
    suggestions: ['plans', 'sign_in'],
    topic: 'plans',
    aliases: ['where is subscriptions', 'open subscriptions', 'view my plan', 'how can i check my plan'],
    phrases: ['view my plan', 'check my plan', 'find my plan', 'open subscriptions', 'open the subscriptions', 'subscriptions page', 'see my tier', 'subs page'],
    tokenGroups: [['where', 'subscriptions'], ['see', 'my', 'plan'], ['view', 'current', 'subscription'], ['see', 'subscription', 'have'], ['my', 'plan', 'myself']],
    sources: [ROUTES, 'snyperfrontend/src/features/subscriptions/SubscriptionsPage.tsx'],
  },
  greeting: {
    question: 'Say hello',
    text: 'Hi! What would you like to know about Snyperr?',
    suggestions: ['about', 'features', 'chat_capabilities'],
    sources: [SCOPE],
  },
  acknowledgment: {
    question: 'Say thanks',
    text: 'You’re welcome!',
    sources: [SCOPE],
  },
  farewell: {
    question: 'Say goodbye',
    text: 'Take care! Feel free to come back if you have another question.',
    sources: [SCOPE],
  },
};

export const CHATBOT_WELCOME: ChatbotReply = {
  text: 'Ask me about Snyperr, what you can try, or how to get started.',
  suggestions: ['about', 'features', 'plans'],
};

export const CHATBOT_FALLBACK: ChatbotReply = {
  text: 'Could you rephrase that as a question about Snyperr? Here are a few things I can help with.',
  suggestions: CHATBOT_WELCOME.suggestions,
};

export const CHATBOT_CLARIFICATIONS = {
  topic: 'Which of these did you mean?',
  general: 'What would you like help with?',
  plan_location: 'Do you want to see the available plans or where to find your current plan?',
  plan_repair: 'What would you like to know about the plans?',
  recovery: 'Are you trying to find the reset email, or do you already have the code and need the form?',
  verification: 'Is this a signup code or a password reset code?',
  account: 'Do you already have an account to recover, or are you trying to create one?',
  setup: 'Do you mean how to study a chart setup, or how to get into a Snyperr account?',
  plan_study: 'Are you asking about Snyperr plans or how to use chart examples for study?',
  chat: 'What would you like to know about what this chat can see?',
  more_requests: 'Which question would you like to start with?',
  mixed: 'Which part of your question about Snyperr would you like help with?',
} as const;

export type ChatbotClarificationId = keyof typeof CHATBOT_CLARIFICATIONS;

export const CHATBOT_UNSUPPORTED: Readonly<Record<ChatbotUnsupportedReason, ChatbotReply>> = {
  financial_advice: { text: 'I can’t give financial advice, trade recommendations, or market predictions.' },
  live_signal: { text: 'I can’t provide live trading signals.' },
  personal_account: { text: 'I can’t look up or change your personal account details from this chat.' },
  personal_information: { text: 'Please ask again without including contact details, passwords, or codes.' },
  support_unavailable: { text: 'I don’t have a verified support destination or callback option to share.' },
  support_sla_unverified: { text: 'I don’t have a verified support response time or service-level agreement (SLA) to share.' },
  unverified_product: { text: 'I don’t have verified information about that feature or its availability.' },
  off_topic: { text: 'I can help with the Snyperr part of your question. The other request is outside this chat’s scope.' },
};

export const CHATBOT_ACCOUNT_GUIDANCE: Readonly<Record<ChatbotSelfService, ChatbotIntentId>> = {
  subscriptions: 'view_plan',
  profile: 'view_profile',
  password_reset: 'password_reset',
};
