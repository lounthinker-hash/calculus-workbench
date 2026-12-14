import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { MathPlotFigure } from './MathPlotFigure';

interface MathMarkdownProps {
  content: string;
  emptyText?: string;
}

/**
 * Convert \[...\] and \(...\) LaTeX delimiters to $$...$$ and $...$ outside fenced code blocks
 * so both Codex and Antigravity outputs render cleanly with remark-math + KaTeX.
 */
function escapePipesInTableMath(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return line;
      return line.replace(/\$([^$\n]+)\$/g, (_m, inner: string) => {
        if (!inner.includes('|')) return `$${inner}$`;
        const fixed = inner.replace(/\\\|/g, '\\Vert ').replace(/\|/g, '\\vert ');
        return `$${fixed}$`;
      });
    })
    .join('\n');
}

function normalizeDisplayMathBlocks(text: string): string {
  return text
    .split(/(`+[^`\n]*`+)/g)
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(/\$\$([\s\S]*?)\$\$/g, (match, inner: string, offset: number, full: string) => {
        const trimmedInner = inner.trim();
        if (!trimmedInner) return match;
        const lineStart = full.lastIndexOf('\n', offset) + 1;
        const lineEndIdx = full.indexOf('\n', offset + match.length);
        const line = full.slice(lineStart, lineEndIdx === -1 ? full.length : lineEndIdx).trim();
        if (!match.includes('\n') && line.startsWith('|') && line.endsWith('|')) {
          return `$\\displaystyle ${trimmedInner}$`;
        }
        const before = full.slice(lineStart, offset);
        const after = full.slice(offset + match.length, lineEndIdx === -1 ? full.length : lineEndIdx);
        const quotePrefix = before.match(/^(\s*(?:>\s*)+)/)?.[1] ?? '';
        const listMarker = !quotePrefix ? before.match(/^(\s*)(?:[-+*]|\d+[.)])\s+/) : null;
        const indentPrefix = quotePrefix
          ? quotePrefix
          : listMarker
            ? `${listMarker[1]}  `
            : (before.match(/^(\s*)/)?.[1] ?? '');
        const bodyLines = trimmedInner
          .split(/\r?\n/)
          .map((l) => `${indentPrefix}${l.trimStart()}`)
          .join('\n');
        const hasTextBefore = before.replace(/^(\s*(?:>\s*)+)/, '').trim().length > 0;
        const hasTextAfter = after.trim().length > 0;
        const leading = hasTextBefore ? `\n${indentPrefix}` : '';
        const trailing = hasTextAfter ? `\n${indentPrefix}` : '';
        return `${leading}$$\n${bodyLines}\n${indentPrefix}$$${trailing}`;
      });
    })
    .join('');
}

function normalizeMathDelimiters(input: string): string {
  const segments = input.split(/(```[\s\S]*?```)/g);
  return segments
    .map((seg, i) => {
      if (i % 2 === 1) return seg;
      const cleaned = seg
        .replace(/<a\s+id="[^"]*">\s*<\/a>/gi, '')
        .replace(/\[sticker:([A-Za-z0-9_-]{2,32})\]/g, (_m, id) => `\n\n![Atri](/api/atri/sticker-id/${id})\n\n`)
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\((.+?)\\\)/g, (_m, inner) => `$${inner}$`);
      return normalizeDisplayMathBlocks(escapePipesInTableMath(cleaned));
    })
    .join('');
}

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractPlainText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node) && node.props?.children) {
    return extractPlainText(node.props.children);
  }
  return '';
}

function classifyCallout(text: string): { kind: 'preface' | 'principle' | 'warning' | 'default'; badge?: string } {
  const head = text.trim().slice(0, 24);
  if (/^(学习导读|本节导读|导读|本章导读|学习目标|本节目标)/.test(head)) {
    return { kind: 'preface' };
  }
  if (/^(一句话心法|心法|核心心法|口诀|核心结论|记忆口诀|方法总结|小结|定理|结论)/.test(head)) {
    return { kind: 'principle', badge: '核心心法' };
  }
  if (/^(易错|红线|避坑|勘误|注意|警示|警告|陷阱|自查)/.test(head)) {
    return { kind: 'warning', badge: '易错提醒' };
  }
  return { kind: 'default' };
}

export const MathMarkdown: React.FC<MathMarkdownProps> = React.memo(({ content, emptyText }) => {
  const normalized = useMemo(() => normalizeMathDelimiters(content || ''), [content]);

  if (!normalized.trim()) {
    return (
      <div className="empty-pane-hint">
        {emptyText || '暂无内容'}
      </div>
    );
  }

  return (
    <div className="math-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          h2: ({ children, ...props }) => {
            const rawText = extractPlainText(children);
            const slug = slugifyHeading(rawText);
            return (
              <h2 id={slug ? `sec-${slug}` : undefined} {...props}>
                {children}
              </h2>
            );
          },
          h3: ({ children, ...props }) => {
            const rawText = extractPlainText(children).trim();
            const isExample = /^(例\s*\d|示范例题|例题|典例)/.test(rawText);
            return (
              <h3 className={isExample ? 'example-heading' : undefined} {...props}>
                {children}
              </h3>
            );
          },
          blockquote: ({ children, ...props }) => {
            const text = extractPlainText(children);
            const { kind, badge } = classifyCallout(text);
            return (
              <blockquote className={`callout callout-${kind}`} {...props}>
                {badge && <div className="callout-kicker">{badge}</div>}
                {children}
              </blockquote>
            );
          },
          table: ({ children, ...props }) => (
            <div className="md-table-wrap">
              <table {...props}>{children}</table>
            </div>
          ),
          pre: ({ children, ...props }) => {
            if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(children)) {
              const cls = String(children.props?.className || '');
              if (/\blanguage-(?:math-plot|calc-plot)\b/.test(cls)) {
                const raw = extractPlainText(children.props.children).trim();
                return <MathPlotFigure rawJson={raw} />;
              }
            }
            return <pre {...props}>{children}</pre>;
          },
          img: ({ src, alt, ...props }) => {
            const isAtriSticker = typeof src === 'string' && src.startsWith('/api/atri/sticker-id/');
            return (
              <img
                src={src}
                alt={alt || (isAtriSticker ? 'Atri' : '')}
                loading="lazy"
                className={isAtriSticker ? 'atri-sticker-img' : undefined}
                {...props}
              />
            );
          },
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});
