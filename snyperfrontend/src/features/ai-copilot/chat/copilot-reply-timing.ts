const phraseInterval = 145;
const sentencePause = 36;
const paragraphPause = 64;

export function copilotReplySteps(reply: string) {
  const words = Array.from(reply.matchAll(/\S+\s*/gu));
  const wordsPerStep = words.length > 180 ? 4 : 3;
  const steps: { end: number; delayAfter: number }[] = [];
  let wordsInStep = 0;

  for (const [index, word] of words.entries()) {
    const value = word[0];
    const paragraphEnd = /\n[ \t\r]*\n/.test(value);
    const sentenceEnd = /[.!?।！？。][)\]"'”’*_`]*\s*$/u.test(value);
    // Markdown markers travel with the text that follows them.
    if (!/^(?:[#>|*`~-]+|\d+[.)])\s*$/u.test(value)) wordsInStep++;
    const last = index === words.length - 1;
    if (!last && (!wordsInStep || (wordsInStep < wordsPerStep && !sentenceEnd && !paragraphEnd))) continue;
    steps.push({
      end: last ? reply.length : word.index + value.length,
      delayAfter: phraseInterval + (paragraphEnd ? paragraphPause : sentenceEnd ? sentencePause : 0),
    });
    wordsInStep = 0;
  }

  return steps;
}
