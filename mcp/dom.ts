/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

// The BPMN parser/editor use the browser's DOMParser / XMLSerializer. In Node (MCP server) we
// provide them through jsdom. Import this module BEFORE using any of src/src/utils/*.
import { JSDOM } from 'jsdom';

const g = globalThis as any;
if (!g.DOMParser) {
  const { window } = new JSDOM('');
  g.DOMParser = window.DOMParser;
  g.XMLSerializer = window.XMLSerializer;
}
