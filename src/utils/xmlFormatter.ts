/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

/**
 * Utility to format / pretty-print XML snippets for clean node inspection.
 */
export function prettyPrintXml(rawXml: string): string {
  if (!rawXml || typeof rawXml !== 'string') return '';

  const clean = rawXml.trim();
  // If already multi-line with indentation, return directly if cleanly spaced
  let formatted = '';
  let indent = 0;
  const tab = '  ';

  // Normalize by placing newlines between tags, but protecting CDATA blocks
  const cdataTokens: string[] = [];
  const withCdataTokens = clean.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, (match) => {
    cdataTokens.push(match);
    return `___CDATA_TOKEN_${cdataTokens.length - 1}___`;
  });

  const xmlWithNewlines = withCdataTokens
    .replace(/>\s*</g, '>\n<')
    .replace(/\r\n/g, '\n');

  const lines = xmlWithNewlines.split('\n');

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;

    // Restore CDATA token if any
    line = line.replace(/___CDATA_TOKEN_(\d+)___/g, (_, idx) => cdataTokens[Number(idx)] || '');

    // Check if this line is a closing tag e.g. </userTask> or </bpmn:process>
    const isClosing = /^<\/[^>]+>/.test(line);
    // Check if this line is self-closing e.g. <startEvent id="..." />
    const isSelfClosing = /\/>$/.test(line);
    // Check if this line opens and closes on same line e.g. <documentation>text</documentation>
    const isSingleLineTag = /^<([a-zA-Z0-9_:-]+)[^>]*>.*<\/\1>$/.test(line);
    // Check if comment or declaration <?xml ... ?> or <!DOCTYPE ...>
    const isSpecial = /^<\?|^<!/.test(line);

    if (isClosing) {
      if (indent > 0) indent--;
    }

    formatted += tab.repeat(indent) + line + '\n';

    if (!isClosing && !isSelfClosing && !isSingleLineTag && !isSpecial && /^<[a-zA-Z0-9_:-]+/.test(line)) {
      indent++;
    }
  }

  return formatted.trim();
}
