import React from 'react';
import { parseInlineTokens, parseSimpleMarkdown } from '../lib/promptUtils';

interface MarkdownOutputProps {
  content: string;
  isStreaming: boolean;
}

function renderInline(text: string, accentCode: boolean = false) {
  const tokens = parseInlineTokens(text);
  return tokens.map((token, idx) => {
    if (token.type === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-light-on-surface dark:text-dark-on-surface">
          {token.value}
        </strong>
      );
    }
    if (token.type === 'code') {
      return (
        <code
          key={idx}
          className={`font-mono text-mono-md px-1 py-0.5 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container-high ${
            accentCode
              ? 'text-light-primary dark:text-dark-primary'
              : 'text-light-on-surface dark:text-dark-on-surface'
          }`}
        >
          {token.value}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token.value}</React.Fragment>;
  });
}

export const MarkdownOutput: React.FC<MarkdownOutputProps> = ({ content, isStreaming }) => {
  const blocks = parseSimpleMarkdown(content);

  return (
    <div
      dir="ltr"
      className="flex flex-col gap-3 font-body text-body-lg text-light-on-surface dark:text-dark-on-surface max-w-prose text-left"
      data-testid="enhanced-output"
    >
      {blocks.map((block, index) => {
        const isFirst = index === 0;
        const isLast = index === blocks.length - 1;

        if (block.type === 'heading') {
          return (
            <h2
              key={index}
              className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface pt-0.5"
            >
              {renderInline(block.text)}
              {isLast && isStreaming && <StreamingCaret />}
            </h2>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              key={index}
              className="p-3 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface leading-relaxed"
            >
              <code>{block.code}</code>
              {isLast && isStreaming && <StreamingCaret />}
            </pre>
          );
        }

        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={index}
              className={
                block.ordered
                  ? 'list-decimal pl-4 flex flex-col gap-1 text-body-md text-light-on-surface dark:text-dark-on-surface'
                  : 'list-disc pl-4 flex flex-col gap-1 text-body-md text-light-on-surface dark:text-dark-on-surface marker:text-light-outline dark:marker:text-dark-outline'
              }
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="text-pretty">
                  {renderInline(item)}
                  {isLast && itemIdx === block.items.length - 1 && isStreaming && <StreamingCaret />}
                </li>
              ))}
            </ListTag>
          );
        }

        return (
          <p
            key={index}
            className={`text-pretty ${isFirst ? 'font-body text-body-lg' : 'font-body text-body-md'}`}
          >
            {renderInline(block.text, isFirst)}
            {isLast && isStreaming && <StreamingCaret />}
          </p>
        );
      })}
      {blocks.length === 0 && isStreaming && (
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Enhancing prompt into standardized English
          <StreamingCaret />
        </p>
      )}
    </div>
  );
};

const StreamingCaret: React.FC = () => (
  <span aria-hidden="true" className="streaming-caret bg-accent ml-1" />
);
