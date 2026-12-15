const TYPING_DELAYS = [600, 900, 1100, 1200] as const;
const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined;

export function createChatbotPlayback(text: string, random = Math.random()) {
  const delay = TYPING_DELAYS[Math.floor(random * TYPING_DELAYS.length)];
  const characters = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment)
    : Array.from(text);

  let end = 0;
  const characterEnds = characters.map(character => {
    end += character.length;
    return end;
  });
  const duration = Math.min(3400, Math.max(180, characterEnds.length * 8));

  return {
    delay,
    text,
    reveal(elapsed: number) {
      if (elapsed >= duration || characterEnds.length <= 1) return text;
      const index = Math.floor(elapsed / duration * (characterEnds.length - 1));
      return text.slice(0, characterEnds[index]);
    },
  };
}
