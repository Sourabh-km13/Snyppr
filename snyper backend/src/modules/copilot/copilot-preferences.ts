import { memoryChange, type MemoryChange, type ReplyBlock, type SavedPreference } from './copilot-reply.ts';
import type { ReplyLanguage } from './copilot-conversation.ts';

const memoryRequest = /\b(?:remember|save my preference|update my preference|yaad rakho|actually|from now on)\b|याद रखो/iu;
const deleteRequest = /\b(?:forget|delete|erase|clear|disable|show|view|manage|remove)\b|भूल|हटाओ/iu;

export function explicitMemoryRequest(text: string) {
  return /^\s*(?:please\s+)?(?:remember\b|yaad rakho\b|याद रखो|(?:forget|delete|erase|manage|view)\s+(?:my|saved|all)\s+(?:memory|saved preferences|preferences|memories)\b)/iu.test(text)
    || /^\s*actually\b/i.test(text) && /\b(?:i now trade|now i trade|i also trade)\b/i.test(text)
      && /\b(?:spot|futures|perps|options)\b/i.test(text);
}

export function forgetFinancialDetails(text: string) {
  return /\b(?:trading capital|loss(?:es)?|position size|exchange balance)\b|ट्रेडिंग कैपिटल|नुकसान|घाटा/iu.test(text)
    && /(?:^|[.!?]\s*)(?:please\s+)?(?:forget|delete|erase|don['’]t (?:remember|retain|save))\b|\byaad\s+(?:mat rakhna|nahi rakhna)\b|याद (?:मत|न) रख/iu.test(text);
}

export function financialMemoryControl(language: ReplyLanguage) {
  if (language === 'hi') return 'ये बातें आगे की chats के लिए saved preferences में नहीं रखी जातीं। इस chat में आपकी पुरानी messages अभी मौजूद हैं। उन्हें हटाने के लिए chat menu से conversation delete कर सकते हैं।';
  if (language === 'hinglish') return 'Ye details future chats ki saved preferences mein store nahi hoti. Is chat mein aapke purane messages abhi bhi hain. Unhe hatana ho toh chat menu se conversation delete kar sakte hain.';
  return 'These details aren’t stored as saved preferences for future chats. Your earlier messages are still in this conversation. You can remove them by deleting the conversation from the chat menu.';
}

export function preferenceRequest(text: string, saved: readonly SavedPreference[]): MemoryChange | null {
  if (!memoryRequest.test(text) || /\b(?:don't|do not|never|forget|delete)\b/i.test(text)) return null;
  const presentMarkets = [
    /\bspot\b/i.test(text) ? 'spot' : null,
    /\b(?:futures|perps|perpetuals)\b/i.test(text) ? 'futures' : null,
    /\boptions\b/i.test(text) ? 'options' : null,
  ].filter(Boolean);
  if (presentMarkets.length && /\b(?:i trade|i only trade|i also trade|i now trade|now i trade|trade karta|trade karti|trade karte)\b/i.test(text)
    && !/\b(?:no longer|stopped|avoid|don't trade|do not trade|used to)\b/i.test(text)) {
    const previous = saved.find(item => item.field === 'markets')?.value ?? [];
    const value = /\b(?:too|also|as well)\b/i.test(text) && !/\bonly\b/i.test(text) ? [...new Set([...previous, ...presentMarkets])] : presentMarkets;
    return memoryChange.parse({ field: 'markets', value });
  }
  const language = /\bhinglish\b/i.test(text) ? 'hinglish' : /\bhindi\b|हिंदी/iu.test(text) ? 'hi' : /\benglish\b/i.test(text) ? 'en' : null;
  if (language && /\b(?:prefer|answer|reply|speak|language|use)\b/i.test(text)) return { field: 'language', value: language };
  const experience = /\b(beginner|intermediate|advanced)\b/i.exec(text)?.[1]?.toLowerCase();
  if (experience && /\b(?:i am|i'm|my experience)\b/i.test(text)) return memoryChange.parse({ field: 'experience', value: experience });
  const focus = /\b(risk|discipline|strategy)\b/i.exec(text)?.[1]?.toLowerCase();
  if (focus && /\b(?:my focus|my goal|i want to focus)\b/i.test(text)) return memoryChange.parse({ field: 'focus', value: focus });
  return null;
}

export function memoryReply(text: string, language: ReplyLanguage, enabled: boolean, saved: readonly SavedPreference[]) {
  const hi = language === 'hi';
  const roman = language === 'hinglish';
  const blocks: ReplyBlock[] = [];
  if (deleteRequest.test(text)) {
    blocks.push({ kind: 'memory_settings', title: hi ? 'सहेजी गई पसंद' : 'Saved preferences' });
    return { blocks, text: hi ? 'आप नीचे अपनी सहेजी गई पसंद देख सकते हैं या उसे हटा सकते हैं।'
      : roman ? 'Aap neeche purani saved preferences dekh ya hata sakte hain.'
        : 'You can review or remove saved preferences below.' };
  }
  if (!enabled) return { blocks, text: hi ? 'अलग चैट के लिए पसंद सहेजने की सुविधा उपलब्ध नहीं है।'
    : roman ? 'Alag chats ke liye preferences save karna abhi available nahi hai.' : 'Saving preferences across chats is currently unavailable.' };
  const change = preferenceRequest(text, saved);
  if (change) {
    blocks.push({ kind: 'memory', title: hi ? 'पसंद सहेजें' : roman ? 'Preference save karo' : 'Save this preference', change });
    return { blocks, text: hi ? 'पुष्टि करने के बाद मैं इस पसंद को अगली चैट में इस्तेमाल कर सकूँगा।'
      : roman ? 'Confirm karne ke baad main is preference ko agli chats mein use kar sakta hoon.' : 'Confirm below to use this preference in future conversations.' };
  }
  return { blocks, text: hi ? 'आप कौन-सी पसंद सहेजना चाहते हैं? भाषा, ट्रेडिंग बाज़ार, अनुभव या सीखने का लक्ष्य चुनें।'
    : roman ? 'Kaunsi preference save karni hai? Language, market, experience ya learning goal batao.' : 'What would you like to remember? You can save a language, trading market, experience level, or learning focus.' };
}
