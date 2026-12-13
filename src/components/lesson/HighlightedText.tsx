import React from 'react';
import type { KeyTermEntry } from '../../types/curriculum';
import { MathText } from '../MathText';

interface HighlightedTextProps {
  text: string;
  keyTerms?: KeyTermEntry[];
  onTermClick?: (term: KeyTermEntry) => void;
  className?: string;
}

const DATE_PATTERN = /\b\d{3,4}(?:\s*(?:م|هـ|ق\.م))?\b|\b\d{1,2}\s+(?:جانفي|فيفري|مارس|أفريل|ماي|جوان|جويلية|أوت|سبتمبر|أكتوبر|نوفمبر|ديسمبر)\s+\d{3,4}\b/g;

/**
 * Renders prose safely with KaTeX math support (`$...$`) while highlighting key dates
 * and clickable textbook key terms for faster visual scanning and memory retention.
 */
export const HighlightedText: React.FC<HighlightedTextProps> = ({
  text,
  keyTerms = [],
  onTermClick,
  className = '',
}) => {
  // If math expressions exist, delegate cleanly to MathText so LaTeX stays intact
  if (text.includes('$')) {
    return <MathText text={text} className={className} />;
  }

  // Build regex for key terms (longest first so multi-word phrases match before substrings)
  const validTerms = keyTerms
    .filter((t) => t.term && t.term.trim().length >= 3)
    .sort((a, b) => b.term.length - a.term.length);

  const termMap = new Map<string, KeyTermEntry>();
  validTerms.forEach((t) => termMap.set(t.term.trim(), t));

  const escapedTerms = validTerms.map((t) =>
    t.term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  );

  const combinedPattern =
    escapedTerms.length > 0
      ? new RegExp(`(${DATE_PATTERN.source}|${escapedTerms.join('|')})`, 'g')
      : new RegExp(`(${DATE_PATTERN.source})`, 'g');

  const parts = text.split(combinedPattern);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;
        const matchedTerm = termMap.get(part.trim());
        if (matchedTerm) {
          if (onTermClick) {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onTermClick(matchedTerm)}
                className="inline px-1.5 py-0.5 mx-0.5 rounded-lg bg-amber-100/90 dark:bg-amber-900/50 text-amber-950 dark:text-amber-200 font-bold underline decoration-amber-400 decoration-dotted underline-offset-4 hover:bg-amber-200 dark:hover:bg-amber-800/60 transition-colors"
              >
                {part}
              </button>
            );
          }
          return (
            <mark
              key={idx}
              className="px-1.5 py-0.5 mx-0.5 rounded-lg bg-amber-100/90 dark:bg-amber-900/50 text-amber-950 dark:text-amber-200 font-bold"
            >
              {part}
            </mark>
          );
        }

        if (/^\d/.test(part.trim())) {
          return (
            <span
              key={idx}
              className="inline-block px-1.5 py-0.5 mx-0.5 rounded-lg bg-sky-100/90 dark:bg-sky-900/50 text-sky-900 dark:text-sky-200 font-extrabold tabular-nums"
            >
              {part}
            </span>
          );
        }

        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};
