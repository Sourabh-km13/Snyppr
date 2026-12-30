import { CHATBOT_ACCOUNT_GUIDANCE, CHATBOT_CLARIFICATIONS, CHATBOT_FALLBACK, CHATBOT_KNOWLEDGE, CHATBOT_UNSUPPORTED, type ChatbotLinkId } from './landingChatbot.knowledge.ts';
import type { ChatbotMatch } from './landingChatbot.matcher.ts';

export function replyFor(match: ChatbotMatch) {
  const replies = [
    ...match.intents?.map(id => CHATBOT_KNOWLEDGE[id]) ?? [],
    ...match.declines?.flatMap(({ reason, selfService }) => selfService
      ? [CHATBOT_UNSUPPORTED[reason], CHATBOT_KNOWLEDGE[CHATBOT_ACCOUNT_GUIDANCE[selfService]]]
      : [CHATBOT_UNSUPPORTED[reason]]) ?? [],
  ];
  if (!replies.length && !match.clarification) replies.push(CHATBOT_FALLBACK);

  const text = [...new Set(replies.flatMap(reply => [reply.text, ...reply.details ?? []]))];
  if (match.clarification) text.push(CHATBOT_CLARIFICATIONS[match.clarification.prompt]);
  const links = new Set<ChatbotLinkId>(replies.flatMap(reply => reply.links ?? []));
  if (match.resetCodeConfirmed && match.intents?.includes('reset_code_entry')) links.add('password_reset');

  const suggestions = match.clarification
    ? match.clarification.options ?? []
    : [...new Set(replies.flatMap(reply => reply.suggestions ?? []))].slice(0, 3);
  return { text, links: [...links], suggestions };
}
