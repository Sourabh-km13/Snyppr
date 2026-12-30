import { memo, useMemo, type ReactNode } from 'react';

type Line = { text: string; raw: string; start: number; rawStart: number; end: number };
type Block = { kind: 'paragraph' | 'heading' | 'quote' | 'code' | 'ordered' | 'unordered' | 'table'; start: number; end: number; lines: Line[] };
const listMarker = /^(?:[-*+]|\d+[.)])\s+/;
const headingMarker = /^(#{1,6})\s+/;
const fenceMarker = /^(?:`{3,}|~{3,})/;
const quoteMarker = /^>\s*/;
const tableRule = /^:?-{3,}:?$/;
const inlineMarker = /\\(?<escaped>[\\*`])|\*\*(?<bold>[^*]+)\*\*|\*(?<italic>[^*\n]+)\*|`(?<code>[^`]+)`/g;
const cells = (line: string) => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
const numericCell = /^[+−-]?\s*\p{Sc}?\s*\d[\d.,]*(?:\s*(?:%|\p{Sc}|[A-Z]{3}))?$/u;

function isTable(line: Line, rule?: Line) {
  if (!line.text.includes('|') || !rule?.text.includes('|')) return false;
  const columns = cells(rule.text);
  return columns.length === cells(line.text).length && columns.every(cell => tableRule.test(cell));
}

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
  for (let index = 0; index < lines.length;) {
    const line = lines[index++]!;
    if (!line.text) continue;
    const body = [line];
    let kind: Block['kind'] = 'paragraph';
    const fence = line.text.match(fenceMarker)?.[0];
    if (fence) {
      kind = 'code';
      while (index < lines.length && !lines[index]!.text.startsWith(fence)) body.push(lines[index++]!);
      if (index < lines.length) body.push(lines[index++]!);
    } else if (isTable(line, lines[index])) {
      kind = 'table';
      body.push(lines[index++]!);
      while (index < lines.length && lines[index]!.text.includes('|')) body.push(lines[index++]!);
    } else if (listMarker.test(line.text)) {
      kind = /^\d/.test(line.text) ? 'ordered' : 'unordered';
      while (index < lines.length && listMarker.test(lines[index]!.text) && /^\d/.test(lines[index]!.text) === (kind === 'ordered')) body.push(lines[index++]!);
    } else if (headingMarker.test(line.text)) {
      kind = 'heading';
    } else if (quoteMarker.test(line.text)) {
      kind = 'quote';
      while (lines[index] && quoteMarker.test(lines[index]!.text)) body.push(lines[index++]!);
    } else {
      while (lines[index]?.text) {
        const next = lines[index]!;
        if (headingMarker.test(next.text) || listMarker.test(next.text) || fenceMarker.test(next.text)
          || quoteMarker.test(next.text) || isTable(next, lines[index + 1])) break;
        body.push(next);
        index++;
      }
    }
    blocks.push({ kind, start: line.start, end: body.at(-1)!.end, lines: body });
  }
  return blocks;
}

function inline(value: string, visible: number, fadeFrom = Infinity): ReactNode[] {
  const result: ReactNode[] = [];
  let offset = 0;
  const reveal = (text: string, start: number): ReactNode => {
    const settled = Math.max(0, fadeFrom - start);
    if (settled >= text.length) return text;
    return [text.slice(0, settled), <span className="copilot-reveal-phrase" key={start + settled}>{text.slice(settled)}</span>];
  };
  const addText = (text: string, start: number) => {
    const available = Math.min(text.length, Math.max(0, visible - start));
    if (available > 0) result.push(reveal(text.slice(0, available), start));
  };
  for (const match of value.matchAll(inlineMarker)) {
    addText(value.slice(offset, match.index), offset);
    const { escaped, bold, italic, code } = match.groups!;
    if (escaped) addText(escaped, match.index + 1);
    else {
      const start = match.index + (bold ? 2 : 1);
      const content = bold ?? italic ?? code ?? '';
      const shown = content.slice(0, Math.max(0, visible - start));
      if (shown) {
        if (bold) result.push(<strong key={match.index}>{reveal(shown, start)}</strong>);
        else if (italic) result.push(<em key={match.index}>{reveal(shown, start)}</em>);
        else result.push(<code key={match.index}>{reveal(shown, start)}</code>);
      }
    }
    offset = match.index + match[0].length;
    if (offset >= visible) return result;
  }
  addText(value.slice(offset), offset);
  return result;
}

const headingTags = ['h2', 'h3', 'h4', 'h5', 'h6'] as const;

const ReplyBlock = memo(function ReplyBlock({ block, visible, fadeFrom, headingLevel }: {
  block: Block; visible: number; fadeFrom: number; headingLevel: 2 | 3;
}) {
  const { kind, lines } = block;
  const first = lines[0]!;
  const render = (line: Line, marker = 0) => {
    const start = line.start + marker;
    return inline(line.text.slice(marker), visible - start, fadeFrom - start);
  };

  if (kind === 'code') {
    const closing = lines.length > 1 && lines.at(-1)!.text.startsWith(first.text.match(fenceMarker)![0]);
    const code = lines.slice(1, closing ? -1 : undefined)
      .filter(line => line.rawStart < visible).map(line => line.raw.slice(0, visible - line.rawStart)).join('\n');
    return code ? <pre><code>{code}</code></pre> : null;
  }
  if (kind === 'table') {
    if (visible < (lines[2] ?? lines[1]!).end) return null;
    const headers = cells(first.text);
    const rules = cells(lines[1]!.text);
    const rows = lines.slice(2).map(line => ({ end: line.end, values: cells(line.text) }));
    const numericColumns = headers.map((_, column) => rules[column]?.endsWith(':') && !rules[column]?.startsWith(':')
      || (column > 0 && rows.length > 0 && rows.every(row => numericCell.test(row.values[column] ?? ''))));
    return <div className="copilot-table" tabIndex={0} role="region" aria-label="Reply table">
      <table style={{ minInlineSize: `${headers.length * 4.5}rem` }}><thead><tr>{headers.map((head, i) => <th scope="col" key={i} data-numeric={numericColumns[i]}>{inline(head, Infinity)}</th>)}</tr></thead>
        <tbody>{rows.filter(row => row.end <= visible).map(row => <tr key={row.end}>{headers.map((_, column) =>
          <td key={column} data-numeric={numericColumns[column]}>{inline(row.values[column] ?? '', Infinity)}</td>)}</tr>)}</tbody></table>
    </div>;
  }
  if (kind === 'ordered' || kind === 'unordered') {
    const items = lines.filter(line => line.start + line.text.match(listMarker)![0].length < visible);
    const resultPattern = /^[-*+]\s+\*\*([^*]+)\*\*\s+([+−-]?\s*\p{Sc}?\s*\d.*)$/u;
    const results = kind === 'unordered' && lines.every(line => resultPattern.test(line.text));
    if (results) return visible >= first.end ? <dl className="copilot-result-list">{items.filter(line => line.end <= visible).map(line => {
      const match = resultPattern.exec(line.text)!;
      return <div key={line.start}><dt>{match[1]}</dt><dd>{match[2]}</dd></div>;
    })}</dl> : null;
    const List = kind === 'ordered' ? 'ol' : 'ul';
    return items.length > 0 ? <List>{items.map(line => <li key={line.start}>{render(line, line.text.match(listMarker)![0].length)}</li>)}</List> : null;
  }
  if (kind === 'heading') {
    const marker = first.text.match(headingMarker)!;
    const Heading = headingTags[Math.min(4, headingLevel - 2 + Math.max(0, marker[1]!.length - 2))]!;
    return visible > first.start + marker[0].length ? <Heading>{render(first, marker[0].length)}</Heading> : null;
  }
  const prose = lines.filter(line => line.start < visible).map((line, index) =>
    <span key={line.start}>{index > 0 && ' '}{render(line, kind === 'quote' ? line.text.match(quoteMarker)![0].length : 0)}</span>);
  if (kind === 'quote') return <blockquote>{prose}</blockquote>;
  return <p>{prose}</p>;
});

export const CopilotMarkdown = memo(function CopilotMarkdown({ content, visibleCount = Infinity, fadeFrom = Infinity, headingLevel = 3 }: {
  content: string; visibleCount?: number; fadeFrom?: number; headingLevel?: 2 | 3;
}) {
  const blocks = useMemo(() => parse(content), [content]);
  return <div className="copilot-markdown">{blocks.filter(block => block.start < visibleCount).map(block =>
    <ReplyBlock key={block.start} block={block} headingLevel={headingLevel} visible={visibleCount >= block.end ? Infinity : visibleCount}
      fadeFrom={fadeFrom >= block.end ? Infinity : fadeFrom} />)}</div>;
});
