// Every answer lands 1.5 s after sending: a short typing pause, then an even stream.
export const CHATBOT_REPLY_MS = 1500;
const TYPING_DELAY_MS = 400;
const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined;

export function createChatbotPlayback(text: string) {
  const characters = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment)
    : Array.from(text);

  let end = 0;
  const characterEnds = characters.map(character => {
    end += character.length;
    return end;
  });
  const duration = CHATBOT_REPLY_MS - TYPING_DELAY_MS;

  return {
    delay: TYPING_DELAY_MS,
    duration,
    text,
    reveal(elapsed: number) {
      if (elapsed >= duration || characterEnds.length <= 1) return text;
      const index = Math.floor(elapsed / duration * (characterEnds.length - 1));
      return text.slice(0, characterEnds[index]);
    },
  };
}
