import { explorerTrial, plans } from '../../features/account/plans.ts';

export const CHATBOT_BRAND = 'Snyprr';

export const CHATBOT_LINKS = {
  about: { label: 'About Snyprr', to: '/about' },
  dashboard: { label: 'Open dashboard', to: '/dashboard' },
  copilot: { label: 'Open AI Copilot', to: '/ai-copilot' },
  performance: { label: 'Open Performance', to: '/performance' },
  news: { label: 'Open News', to: '/news' },
  calendar: { label: 'Open Calendar', to: '/calendar' },
  signup: { label: 'Create an account', to: '/signup' },
  sign_in: { label: 'Sign in', to: '/login' },
  profile: { label: 'Open Profile', to: '/profile' },
  telegram: { label: 'Open Telegram settings', to: '/settings/telegram' },
  consultations: { label: 'Open Consultations', to: '/consultations' },
  public_contact: { label: 'Open Contact', to: '/contact-us' },
} as const;

export type ChatbotLinkId = keyof typeof CHATBOT_LINKS;

export type ChatbotIntentId =
  | 'about' | 'audience' | 'workflow' | 'features' | 'execution_limits' | 'browse'
  | 'dashboard' | 'copilot' | 'watchlist' | 'chat_capabilities'
  | 'signup' | 'signup_mobile' | 'signup_code' | 'sign_in' | 'sign_in_help'
  | 'password_reset' | 'reset_code_delivery' | 'reset_code_entry' | 'view_profile'
  | 'plans' | 'free_plan' | 'plan_details' | 'view_plan'
  | 'setup_credits' | 'telegram_setup' | 'consultation_booking' | 'plan_inquiry'
  | 'greeting' | 'acknowledgment' | 'farewell';

export type ChatbotUnsupportedReason =
  | 'financial_advice' | 'live_signal' | 'personal_account' | 'personal_information'
  | 'support_unavailable' | 'support_sla_unverified' | 'unverified_product' | 'off_topic';

export type ChatbotSelfService = 'subscriptions' | 'profile' | 'password_reset';

export interface ChatbotReply {
  readonly text: string;
  readonly details?: readonly string[];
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
const PLAN_NAMES = 'snyperfrontend/src/features/account/plans.ts';
const SETUP_ACCESS = 'snyper backend/docs/TRADE_SETUPS.md#access-and-operations';
const PROFILE = 'snyperfrontend/src/features/profile/ProfilePage.tsx';
const LANDING = 'snyperfrontend/src/features/landing/LandingPage.tsx';
const SCOPE = 'snyperfrontend/README.md#landing-chat';
const DASHBOARD_SOURCE = 'snyperfrontend/src/features/dashboard/UserDashboardPage.tsx';

const FREE_SETUP_CREDITS = 'Explorer includes 20 credits valid for 7 days from signup. A new check costs 3 credits, even if no setup is available. If it finds one, you unlock the full details. You can also browse closed setup summaries and revisit the details you unlocked.';
const PLAN_COMPARISON = [
  FREE_SETUP_CREDITS,
  `Edge is ${plans.STANDARD.price} per month with ${plans.STANDARD.credits}. Elite is ${plans.PREMIUM.price} per month with ${plans.PREMIUM.credits}, Telegram setup alerts and one-on-one consultations. Completed Find Setup checks cost 3 credits on both paid plans.`,
  'Sign in and open Profile to see your current plan. When a paid term ends, your account returns to Explorer.',
] as const;

export const CHATBOT_KNOWLEDGE: Readonly<Record<ChatbotIntentId, ChatbotEntry>> = {
  about: {
    question: 'What is Snyprr?',
    text: 'Snyprr helps you study markets through charts and trade-setup examples. A setup brings the marked zones and the reasoning behind them together so you can follow the original idea and review what happened afterward.',
    details: ['Start with About for the public overview. Create an Explorer account to try the workspace and explore the examples.'],
    links: ['about'],
    suggestions: ['workflow', 'audience', 'features'],
    topic: 'product',
    aliases: ['about snyperr', 'snyperr overview', 'what does snyperr do'],
    phrases: ['what is snyperr', 'what snyperr does', 'what snyperr is', 'what does snyperr'],
    tokenGroups: [['snyperr', 'overview'], ['snyperr', 'explain', 'platform']],
    sources: [ABOUT, ROUTES, AUTH_DECISIONS, DASHBOARD_SOURCE],
  },
  audience: {
    question: 'Who is Snyprr for?',
    text: 'Snyprr is designed for retail traders and people learning to study charts and structured market setups. Beginners can read about the approach on the public About page.',
    details: ['If you’re new to setups, pick one example and look at why its marked zones matter. Reviewing that example after the outcome is a practical way to see how the original reasoning held up.'],
    links: ['about'],
    suggestions: ['workflow', 'browse'],
    topic: 'product',
    refines: ['about'],
    phrases: ['who is this for', 'who is snyperr for', 'who is it for', 'new to reading charts', 'new to charting', 'suitable for beginners'],
    tokenGroups: [['snyperr', 'beginners'], ['charts', 'beginner'], ['snyperr', 'audience'], ['snyperr', 'retail', 'traders']],
    sources: [ABOUT, ROUTES, DASHBOARD_SOURCE],
  },
  workflow: {
    question: 'How does chart study work?',
    text: 'Open a setup on the Dashboard and start with the marked zones. Read the explanation alongside the chart so each zone has some context.',
    details: ['Next, review the example outcome against the original idea. Look at which levels the market reached and where the setup would have stopped making sense. The Dashboard uses example data for this walkthrough.'],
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
    question: 'What features does Snyprr have?',
    text: 'Snyprr brings chart study, market context and alerts together in one workspace.',
    details: [
      'Charts and Performance: open trade setups to see their marked zones and reasoning, then review how closed setups played out.',
      'News and Calendar: follow headlines from the Fed, ECB and Bank of Canada, and check the economic calendar with forecasts and FX session hours.',
      'AI Copilot and Telegram alerts: explore sample Copilot conversations. Elite includes Telegram setup alerts and private consultations.',
      'Everything is available from the signed-in workspace.',
    ],
    links: ['dashboard', 'news', 'calendar', 'copilot'],
    suggestions: ['workflow', 'plans', 'execution_limits'],
    topic: 'product',
    refines: ['about'],
    aliases: ['snyperr features', 'product features', 'what features are available', 'what tools are available'],
    phrases: ['explore in the current version', 'what can i explore', 'features does snyperr', 'features are on offer', 'what can i do in snyperr'],
    tokenGroups: [['snyperr', 'features'], ['snyperr', 'tools']],
    sources: [ROUTES, PREVIEWS, DASHBOARD_SOURCE, 'snyperfrontend/src/layouts/Topbar.tsx', 'snyperfrontend/src/features/news/NewsPage.tsx', 'snyperfrontend/src/features/calendar/CalendarPage.tsx', 'snyperfrontend/src/features/settings/TelegramSetupPage.tsx', 'snyperfrontend/src/features/consultations/ConsultationsPage.tsx'],
  },
  execution_limits: {
    question: 'Can Snyprr execute trades?',
    text: 'Snyprr is for market study. It does not execute trades, offer brokerage services, or manage funds.',
    suggestions: ['workflow', 'features'],
    topic: 'product',
    refines: ['about'],
    phrases: ['does the app execute trades', 'does snyperr execute trades', 'does snyperr place orders', 'can you place trades'],
    tokenGroups: [['snyperr', 'execute', 'trades'], ['snyperr', 'place', 'broker'], ['snyperr', 'manage', 'funds'], ['app', 'execute', 'trades'], ['snyperr', 'brokerage']],
    sources: ['snyperfrontend/src/features/landing/TermsPage.tsx', ABOUT],
  },
  browse: {
    question: 'Can I look around without signing up?',
    text: 'Yes. Signup is optional for browsing the public landing page, this chat, and About Snyprr. You can read about the product and how it uses chart examples. The dashboard and account pages require sign-in.',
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
    text: 'Sign in to open the Snyprr dashboard. This preview uses example data for chart setups.',
    details: ['Once inside, open a setup to see its marked zones and read the accompanying explanation. Use the examples to get familiar with the workspace.'],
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
    text: 'The Watchlist preview has been retired. Sign in and open Performance to review closed setups and their outcomes.',
    links: ['performance'],
    suggestions: ['dashboard', 'features'],
    topic: 'product',
    aliases: ['watchlist', 'open watchlist'],
    tokenGroups: [['watchlist', 'where'], ['watchlist', 'open'], ['watchlist', 'preview'], ['watchlist', 'snyperr']],
    sources: [ROUTES, 'snyperfrontend/src/features/performance/PerformancePage.tsx'],
  },
  chat_capabilities: {
    question: 'What can this chat help with?',
    text: 'This is automated help for Snyprr. Ask about the product, its previews, plan names, or account steps. This chat runs locally and cannot see your account details or give financial advice.',
    suggestions: ['about', 'features', 'sign_in_help'],
    topic: 'chat',
    aliases: ['what can you do', 'what can this chat do', 'chat help'],
    phrases: ['what can this chat help', 'what can you help', 'is this chat a live person', 'are you a real person', 'automatic help', 'how does this chat work'],
    tokenGroups: [['chat', 'help', 'what'], ['chat', 'automated'], ['chatbot', 'capabilities']],
    sources: [SCOPE],
  },
  signup: {
    question: 'How do I create an account?',
    text: 'Open Create an account and enter your email address. Enter the code from your inbox on the verification screen.',
    details: ['Once your email is verified, enter your name, a 10-digit Indian mobile number, and a password to finish signup. Your account starts on Explorer.', 'If the code hasn’t arrived, check spam and use Resend when it’s available on the verification screen.'],
    links: ['signup'],
    suggestions: ['signup_mobile', 'signup_code', 'sign_in'],
    topic: 'signup',
    aliases: ['sign up', 'signup', 'register', 'create an account', 'how do i sign up'],
    phrases: ['sign me up', 'sign up', 'create an account', 'create a snyperr account', 'open a snyperr account', 'register an account', 'register for snyperr', 'want an account', 'account registration'],
    tokenGroups: [['create', 'account'], ['register', 'snyperr'], ['signup', 'start'], ['signup', 'page'], ['register', 'account']],
    sources: [AUTH_FLOWS, AUTH_DECISIONS, ROUTES, 'snyperfrontend/src/features/auth/OTPVerificationPage.tsx'],
  },
  signup_mobile: {
    question: 'Do I need an Indian mobile number for signup?',
    text: 'Yes. Snyprr requires a 10-digit Indian mobile number to finish signup. You enter it after verifying your email.',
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
    text: 'Open Sign in and enter the email address and password for your Snyprr account.',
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
    text: 'Check that you’re using the email address and password for your Snyprr account. If you need a new password, choose Forgot password on the sign-in page. If you’re still creating an account, check whether you’ve completed email verification.',
    links: ['sign_in'],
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
    text: 'On the sign-in page, choose Forgot password and request a code using the email address you signed up with.',
    details: ['Verify the code on the Forgot password page, then choose a new password. Sign in with the new password afterward.', 'If the email hasn’t arrived, check the address you entered and look in spam before requesting a fresh code.'],
    links: ['sign_in'],
    suggestions: ['reset_code_delivery', 'sign_in'],
    topic: 'recovery',
    aliases: ['forgot password', 'password reset', 'reset password', 'i forgot my password', 'account recovery'],
    phrases: ['forgot password', 'forgot my password', 'forgot the password', 'no longer remember the password', 'password reset', 'reset password', 'reset my password', 'recover my password', 'account recovery', 'forgot my pw', 'reset my pw'],
    tokenGroups: [['password', 'forgotten'], ['password', 'recover'], ['password', 'reset'], ['pw', 'reset'], ['remember', 'password', 'recover']],
    sources: [AUTH_FLOWS, ROUTES, 'snyperfrontend/src/features/auth/ForgotPasswordPage.tsx'],
  },
  reset_code_delivery: {
    question: 'What if my reset email didn’t arrive?',
    choice: 'Find or request the reset email',
    text: 'Check the email address you entered, your inbox, and your spam folder. If you need a fresh reset code, open Forgot password from the sign-in page.',
    links: ['sign_in'],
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
    text: 'Enter your code on the Forgot password page before choosing a new password. If you have left that page, return to Sign in, choose Forgot password, and request a fresh code.',
    links: ['sign_in'],
    suggestions: ['sign_in', 'reset_code_delivery'],
    topic: 'recovery',
    refines: ['password_reset'],
    phrases: ['have a reset code', 'got my reset code', 'got the password reset code', 'already have a password reset code'],
    sources: [AUTH_FLOWS, 'snyperfrontend/src/features/auth/ForgotPasswordPage.tsx', ROUTES],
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
    sources: [ROUTES, PROFILE],
  },
  plans: {
    question: 'What plans does Snyprr have?',
    text: explorerTrial,
    details: PLAN_COMPARISON,
    links: ['profile'],
    suggestions: ['plan_details', 'view_plan', 'free_plan'],
    topic: 'plans',
    aliases: ['plans', 'subscription tiers', 'snyperr plans', 'which plan is right for me'],
    phrases: ['snyperr plans', 'plan options', 'subscription tiers', 'available plans', 'subscription options'],
    tokenGroups: [['snyperr', 'plans'], ['snyperr', 'tiers'], ['plans', 'available'], ['subscription', 'options']],
    sources: [AUTH_DECISIONS, PLAN_NAMES, SETUP_ACCESS, PROFILE, ROUTES],
  },
  free_plan: {
    question: 'Can I start with Explorer?',
    text: 'New Snyprr accounts start with a one-time Explorer trial. To create an account, start with your email address.',
    details: [FREE_SETUP_CREDITS],
    links: ['signup'],
    suggestions: ['signup', 'plans'],
    topic: 'plans',
    refines: ['plans'],
    aliases: ['free plan', 'is snyperr free', 'what is the free plan', 'what is explorer', 'explorer plan'],
    phrases: ['start on free', 'start on the free plan', 'is snyperr free', 'start on the free tier'],
    tokenGroups: [['free', 'signup'], ['free', 'register'], ['free', 'snyperr']],
    sources: [AUTH_DECISIONS, AUTH_FLOWS, SETUP_ACCESS, ROUTES],
  },
  plan_details: {
    question: 'What are the prices and plan benefits?',
    text: 'Explorer is the only free trial. Online checkout for Edge and Elite is currently unavailable.',
    details: PLAN_COMPARISON,
    links: ['profile'],
    suggestions: ['plans', 'free_plan', 'view_plan'],
    topic: 'plans',
    refines: ['plans'],
    aliases: [
      'pricing', 'how much does snyperr cost', 'is there a free trial',
      'premium plan benefits', 'standard plan benefits', 'how much is standard', 'how much is premium',
      'tell me about standard', 'tell me about premium', 'what is the standard plan', 'what is the premium plan',
      'how much is edge', 'how much is elite', 'edge plan benefits', 'elite plan benefits', 'what is the edge plan', 'what is the elite plan',
    ],
    phrases: ['plan benefits', 'subscription cost', 'premium include', 'standard include', 'premium plan include', 'standard plan include', 'edge plan', 'elite plan'],
    tokenGroups: [['snyperr', 'cost'], ['snyperr', 'price'], ['trial', 'snyperr'], ['plan', 'cost'], ['plans', 'price'], ['trial', 'price']],
    sources: [AUTH_DECISIONS, PLAN_NAMES, SETUP_ACCESS, PROFILE, LANDING, ROUTES],
  },
  setup_credits: {
    question: 'How do Find Setup credits and unlocks work?',
    choice: 'Find Setup credits',
    text: 'A completed Find Setup check uses 3 credits, including when no setup is available. If you unlock a setup, reopening that same unlock uses no extra credits.',
    details: ['Explorer’s 20 trial credits expire 7 days after signup. Edge receives 500 monthly credits and Elite receives 1,500 monthly credits. Open Profile to check your allowance.'],
    links: ['profile', 'dashboard'],
    suggestions: ['view_plan', 'plan_details'],
    topic: 'plans',
    aliases: ['find setup credits', 'how many credits does find setup use', 'do i pay again to open an unlocked setup', 'when do explorer credits expire'],
    sources: [AUTH_DECISIONS, PLAN_NAMES, DASHBOARD_SOURCE, ROUTES],
  },
  telegram_setup: {
    question: 'How do I turn on Telegram setup alerts?',
    choice: 'Set up Telegram alerts',
    text: 'On Elite, sign in and open Settings → Telegram. Follow the instructions to link and verify a private Telegram chat, then enable Setup alerts.',
    details: ['If alerts stop, check that Elite is active and Telegram still shows your chat as linked with Setup alerts enabled. Keep the verification code on the Telegram settings screen.'],
    links: ['telegram'],
    suggestions: ['plan_details', 'setup_credits'],
    topic: 'product',
    aliases: ['connect telegram', 'telegram settings', 'set up telegram alerts', 'why am i not receiving telegram alerts'],
    sources: [PREVIEWS, 'snyper backend/docs/TRADE_SETUPS.md#telegram-setup-alerts', ROUTES],
  },
  consultation_booking: {
    question: 'How do I request a consultation?',
    choice: 'Request a consultation',
    text: 'With an active Elite plan, open Consultations and submit a request. The team reviews the request and arranges a meeting time.',
    details: ['A request uses 100 credits, with a limit of two per month. Credits are refunded if the request is rejected or cancelled. Check Consultations or Notifications for updates.'],
    links: ['consultations'],
    suggestions: ['plan_details', 'setup_credits'],
    topic: 'product',
    aliases: ['book a consultation', 'request a consultation', 'consultation booking', 'how many credits does a consultation use'],
    sources: [AUTH_DECISIONS, 'snyperfrontend/docs/CONSULTATIONS.md', 'snyperfrontend/src/features/consultations/ConsultationsPage.tsx', ROUTES],
  },
  plan_inquiry: {
    question: 'How can I ask about upgrading to Edge or Elite?',
    choice: 'Ask about upgrading',
    text: 'Online checkout is currently unavailable. The landing page’s pricing section opens a plan inquiry in Contact. If you’re signed in, you can also open Support from the account menu.',
    details: ['The current contact forms are previews. A message you enter stays in the current page session.'],
    links: ['public_contact'],
    suggestions: ['plan_details', 'view_plan'],
    topic: 'plans',
    aliases: ['how do i upgrade my plan', 'how do i buy edge', 'how do i buy elite', 'paid plan inquiry', 'is there online checkout for elite'],
    sources: [PREVIEWS, LANDING, 'snyperfrontend/src/features/contact/ContactForm.tsx', ROUTES],
  },
  view_plan: {
    question: 'Where can I view my plan?',
    text: 'Sign in and open Profile to view your current plan.',
    details: ['Plan changes are managed outside the app. Edge and Elite access applies while the paid term is active. When it expires, your account returns to Explorer.'],
    links: ['profile'],
    suggestions: ['plans', 'sign_in'],
    topic: 'plans',
    aliases: ['where is subscriptions', 'open subscriptions', 'view my plan', 'how can i check my plan'],
    phrases: ['view my plan', 'check my plan', 'find my plan', 'open subscriptions', 'open the subscriptions', 'subscriptions page', 'see my tier', 'subs page'],
    tokenGroups: [['where', 'subscriptions'], ['see', 'my', 'plan'], ['view', 'current', 'subscription'], ['see', 'subscription', 'have'], ['my', 'plan', 'myself']],
    sources: [ROUTES, AUTH_DECISIONS, PROFILE],
  },
  greeting: {
    question: 'Say hello',
    text: 'Hi! What would you like to know about Snyprr?',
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
  text: 'Ask about features, plans, or getting started with your account.',
  suggestions: ['about', 'features', 'plans'],
};

export const CHATBOT_FALLBACK: ChatbotReply = {
  text: 'I can help with Snyprr’s chart examples, plans, and account steps. Try asking a specific question about one of those, such as “Where do I enter my signup code?”',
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
  setup: 'Do you mean how to study a chart setup, or how to get into a Snyprr account?',
  plan_study: 'Are you asking about Snyprr plans or how to use chart examples for study?',
  chat: 'What would you like to know about what this chat can see?',
  more_requests: 'Which question would you like to start with?',
  mixed: 'Which part of your question about Snyprr would you like help with?',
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
  off_topic: { text: 'I can help with the Snyprr part of your question. The other request is outside this chat’s scope.' },
};

export const CHATBOT_ACCOUNT_GUIDANCE: Readonly<Record<ChatbotSelfService, ChatbotIntentId>> = {
  subscriptions: 'view_plan',
  profile: 'view_profile',
  password_reset: 'password_reset',
};
