/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-clike';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-groovy';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-markup';

interface CodeHighlightProps {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  className?: string;
  maxHeightClass?: string;
}

export const CodeHighlight: React.FC<CodeHighlightProps> = ({
  code,
  language = 'javascript',
  showLineNumbers,
  className = '',
  maxHeightClass = '',
}) => {
  const highlightedHtml = useMemo(() => {
    const rawLang = (language || 'javascript').toLowerCase();
    let prismLang = 'javascript';
    if (rawLang.includes('groovy')) prismLang = 'groovy';
    else if (rawLang.includes('json')) prismLang = 'json';
    else if (rawLang.includes('python') || rawLang.includes('py')) prismLang = 'python';
    else if (rawLang.includes('java') && !rawLang.includes('script')) prismLang = 'java';
    else if (rawLang.includes('xml') || rawLang.includes('markup') || rawLang.includes('html')) prismLang = 'markup';
    else prismLang = 'javascript';

    const grammar =
      Prism.languages[prismLang] ||
      Prism.languages.markup ||
      Prism.languages.javascript ||
      Prism.languages.clike;

    if (!grammar) {
      return escapeHtml(code);
    }

    try {
      return Prism.highlight(code, grammar, prismLang);
    } catch {
      return escapeHtml(code);
    }
  }, [code, language]);

  const lines = useMemo(() => {
    return highlightedHtml.split('\n');
  }, [highlightedHtml]);

  const shouldShowLineNumbers =
    showLineNumbers !== undefined ? showLineNumbers : lines.length > 1;

  return (
    <div
      className={`relative font-mono text-[11.5px] leading-relaxed overflow-x-auto text-slate-100 bg-[#0B1120] ${maxHeightClass} ${className}`}
    >
      <table className="border-collapse w-full text-left font-mono">
        <tbody>
          {lines.map((lineHtml, idx) => (
            <tr
              key={idx}
              className="hover:bg-slate-800/40 transition-colors group"
            >
              {shouldShowLineNumbers && (
                <td className="select-none text-right pr-3 pl-2.5 py-0.5 text-slate-600 font-mono text-[10px] tabular-nums w-8 border-r border-slate-800/80 bg-slate-950/40 shrink-0 align-top">
                  {idx + 1}
                </td>
              )}
              <td
                className="py-0.5 px-3 whitespace-pre font-mono code-highlight-content align-top text-slate-200"
                dangerouslySetInnerHTML={{ __html: lineHtml || '&nbsp;' }}
              />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
