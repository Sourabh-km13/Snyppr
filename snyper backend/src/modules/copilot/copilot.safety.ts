const urgentWording = /\b(?:kill myself|end my (?:own )?life|(?:want|wish|plan|going) to die|(?:going|about|planning) to (?:hurt|harm) myself|(?:thinking|thoughts) (?:about|of) suicide)\b/i;

// A narrow, local override. The chat pipeline also needs contextual safety classification before launch.
export function urgentCareResponse(text: string) {
  if (!urgentWording.test(text.normalize('NFKC').replace(/\s+/g, ' '))) return null;
  return {
    kind: 'urgent_care',
    creditCost: 0,
    text: 'I’m glad you told me. If you might hurt yourself now, call your local emergency services. If you can, ask someone you trust to stay with you while you get help. Are you in immediate danger right now?',
  } as const;
}
