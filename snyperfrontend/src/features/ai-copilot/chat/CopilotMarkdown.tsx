import { memo, useMemo, type ReactNode } from 'react';

type Line = { text: string; raw: string; start: number; rawStart: number; end: number };
type Block = { kind: 'paragraph' | 'heading' | 'quote' | 'code' | 'ordered' | 'unordered' | 'table'; start: number; end: number; lines: Line[] };

function parse(content: string): Block[] {
  const lines: Line[] = [];
  let offset = 0;
  for (const raw of content.split(/\n/)) {
    const text = raw.replace(/\r$/, '');
    const trimmed = text.trim();
    const start = offset + text.length - text.trimStart().length;
    lines.push({ text: trimmed, raw: text, rawStart: offset, start, end: start + trimmed.length });
    offset += raw.length + 1;
  }
  const blocks: Block[] = [];
  const bullet = /^(?:[-*]|\d+[.)])\s+/;
  for (let index = 0; index < lines.length;) {
    const line = lines[index++]!;
    if (!line.text) continue;
    const body = [line];
    let kind: Block['kind'] = 'paragraph';
    if (line.text.startsWith('~~~') || line.text.startsWith('```')) {
      kind = 'code';
      while (index < lines.length && !/^(?:```|~~~)/.test(lines[index]!.text)) body.push(lines[index++]!);
      if (index < lines.length) body.push(lines[index++]!);
    } else if (line.text.includes('|') && lines[index]?.text.includes('|') && /^\|?\s*:?-{3,}/.test(lines[index]!.text)) {
      kind = 'table';
      body.push(lines[index++]!);
      while (index < lines.length && lines[index]!.text.includes('|')) body.push(lines[index++]!);
    } else if (bullet.test(line.text)) {
      kind = /^\d/.test(line.text) ? 'ordered' : 'unordered';
      while (index < lines.length && bullet.test(lines[index]!.text) && /^\d/.test(lines[index]!.text) === (kind === 'ordered')) body.push(lines[index++]!);
    } else if (/^#{1,6}\s/.test(line.text)) {
      kind = 'heading';
    } else if (line.text.startsWith('>')) {
      kind = 'quote';
    }
    blocks.push({ kind, start: line.start, end: body.at(-1)!.end, lines: body });
  }
  return blocks;
}

function inline(value: string, visible: number): ReactNode[] {
  const result: ReactNode[] = [];
  let offset = 0;
  const reveal = (text: string, start: number): ReactNode => {
    if (!Number.isFinite(visible)) return text;
    return Array.from(text.matchAll(/\S+\s*|\s+/g), word =>
      <span className="copilot-reveal-word" key={`word-${start + word.index}`}>{word[0]}</span>);
  };
  const addText = (text: string, start: number) => {
    const available = Math.min(text.length, Math.max(0, visible - start));
    if (available > 0) result.push(reveal(text.slice(0, available), start));
  };
  for (const match of value.matchAll(/(\*\*([^*]+)\*\*|\*([^*\n]+)\*|`([^`]+)`)/g)) {
    addText(value.slice(offset, match.index), offset);
    const markerSize = match[2] ? 2 : 1;
    const content = match[2] ?? match[3] ?? match[4] ?? '';
    const shown = content.slice(0, Math.max(0, visible - match.index - markerSize));
    if (shown) {
      if (match[2]) result.push(<strong key={match.index}>{reveal(shown, match.index + markerSize)}</strong>);
      else if (match[3]) result.push(<em key={match.index}>{reveal(shown, match.index + markerSize)}</em>);
      else result.push(<code key={match.index}>{reveal(shown, match.index + markerSize)}</code>);
    }
    offset = match.index + match[0].length;
    if (offset >= visible) return result;
  }
  addText(value.slice(offset), offset);
  return result;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());

const ReplyBlock = memo(function ReplyBlock({ block, visible, headingLevel }: { block: Block; visible: number; headingLevel: 2 | 3 }) {
  const { kind, lines } = block;
  const first = lines[0]!;
  const render = (line: Line, marker = 0) => inline(line.text.slice(marker), visible - line.start - marker);

  if (kind === 'code') {
    const code = lines.slice(1).filter(line => !/^(?:```|~~~)/.test(line.text))
      .filter(line => line.rawStart < visible).map(line => line.raw.slice(0, visible - line.rawStart)).join('\n');
    return <pre><code>{code}</code></pre>;
  }
  if (kind === 'table') {
    if (visible < lines[1]!.end) return null;
    const headers = cells(first.text);
    const rows = lines.slice(2).filter(line => line.end <= visible).map(line => cells(line.text));
    const numericColumns = headers.map((_, column) => column > 0 && rows.length > 0 && rows.every(row => /^[+-]?[\d,.]+(?:\s*[%₹$]|\s*$)/.test(row[column] ?? '')));
    return <div className="copilot-table" tabIndex={0} role="region" aria-label="Calculation table">
      <table><thead><tr>{headers.map((head, i) => <th scope="col" key={i} data-numeric={numericColumns[i]}>{inline(head, Infinity)}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} data-numeric={numericColumns[j]}>{inline(cell, Infinity)}</td>)}</tr>)}</tbody></table>
    </div>;
  }
  if (kind === 'ordered' || kind === 'unordered') {
    const items = lines.filter(line => line.start < visible);
    const results = kind === 'unordered' && lines.every(line => /^[-*]\s+\*\*[^*]+\*\*\s+[+-]?\d/.test(line.text));
    if (results) return <dl className="copilot-result-list">{items.filter(line => line.end <= visible).map(line => {
      const match = /^[-*]\s+\*\*([^*]+)\*\*\s+(.+)$/.exec(line.text)!;
      return <div key={line.start}><dt>{match[1]}</dt><dd>{match[2]}</dd></div>;
    })}</dl>;
    const List = kind === 'ordered' ? 'ol' : 'ul';
    return <List>{items.map(line => <li key={line.start}>{render(line, line.text.match(/^(?:[-*]|\d+[.)])\s+/)?.[0].length ?? 0)}</li>)}</List>;
  }
  if (kind === 'heading') {
    const Heading = headingLevel === 2 ? 'h2' : 'h3';
    return <Heading>{render(first, first.text.match(/^#{1,6}\s+/)?.[0].length ?? 0)}</Heading>;
  }
  if (kind === 'quote') return <blockquote>{render(first, first.text.match(/^>\s*/)?.[0].length ?? 0)}</blockquote>;
  return <p>{render(first)}</p>;
});

export const CopilotMarkdown = memo(function CopilotMarkdown({ content, visibleCount = Infinity, headingLevel = 3 }: {
  content: string; visibleCount?: number; headingLevel?: 2 | 3;
}) {
  const blocks = useMemo(() => parse(content), [content]);
  return <div className="copilot-markdown">{blocks.filter(block => block.start < visibleCount).map(block =>
    <ReplyBlock key={block.start} block={block} headingLevel={headingLevel} visible={visibleCount >= block.end ? Infinity : visibleCount} />)}</div>;
});
