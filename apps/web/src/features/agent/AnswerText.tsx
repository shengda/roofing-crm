import { Fragment, type ReactNode } from "react";

/**
 * Renders the agent's answer: paragraphs, "- " / "* " / "1. " lists, "#" headings, **bold** and
 * `code`. Builds React elements (no HTML injection), so model output can't add markup.
 */
export function AnswerText({ text, className }: { text: string; className?: string }) {
  type Item = { text: string; sub: string[] };
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; start: number; items: Item[] } | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(" "))}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((it, i) => (
      <li key={i}>
        {inline(it.text)}
        {it.sub.length > 0 && (
          <ul>
            {it.sub.map((t, j) => (
              <li key={j}>{inline(t)}</li>
            ))}
          </ul>
        )}
      </li>
    ));
    blocks.push(
      list.ordered ? (
        <ol key={blocks.length} start={list.start === 1 ? undefined : list.start}>
          {items}
        </ol>
      ) : (
        <ul key={blocks.length}>{items}</ul>
      ),
    );
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^(\s*)[-*•]\s+(.*)$/.exec(line);
    const numbered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const last = list?.items[list.items.length - 1];
    if (last && (bullet ?? numbered) && (bullet ?? numbered)![1]!.length >= 2) {
      // An indented item under the current one: a sub-item, so the outer numbering continues.
      last.sub.push(bullet ? bullet[2]! : numbered![3]!);
    } else if (bullet || numbered) {
      flushPara();
      const ordered = !bullet;
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, start: numbered ? Number(numbered[2]) : 1, items: [] };
      list.items.push({ text: bullet ? bullet[2]! : numbered![3]!, sub: [] });
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push(
        <p key={blocks.length}>
          <strong>{inline(heading[1]!)}</strong>
        </p>,
      );
    } else if (!line.trim()) {
      // A blank line ends a paragraph; between items of one list (a "loose" list) it does not end the list.
      flushPara();
    } else if (last && /^\s{2,}\S/.test(raw)) {
      if (last.sub.length) last.sub[last.sub.length - 1] += ` ${line.trim()}`;
      else last.text += ` ${line.trim()}`;
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <div className={className}>{blocks}</div>;
}

/** **bold** and `code` inside a line. */
function inline(s: string): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={i}>{p.slice(2, -2)}</strong>
    ) : p.startsWith("`") && p.endsWith("`") && p.length > 2 ? (
      <code key={i}>{p.slice(1, -1)}</code>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    ),
  );
}
