/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

export type Lang = 'en' | 'vi';
const KEY = 'flowlens.lang';

export function loadLang(): Lang {
  const saved = localStorage.getItem(KEY);
  if (saved === 'en' || saved === 'vi') return saved;
  return navigator.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}
export const saveLang = (l: Lang) => localStorage.setItem(KEY, l);

/** Vietnamese is recognised by its diacritics / common words; everything else is treated as English. */
export function detectLang(text: string): Lang | null {
  if (/[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(text)) return 'vi';
  if (/\b(là gì|giải thích|hãy|không|của|cho tôi|các|những|bước|luồng|nút)\b/i.test(text)) return 'vi';
  return /[a-z]/i.test(text) ? 'en' : null;
}

const STR = {
  en: {
    title: 'AI Assistant',
    scopeAll: 'Whole flow',
    scopeSel: (n: number) => `Selection (${n})`,
    placeholder: 'Ask about the flow, a node or a connection, or ask for a change…',
    send: 'Send',
    thinking: 'Thinking…',
    clear: 'Clear chat',
    empty: 'Select nodes/connections (Shift+click for several) or ask about the whole flow. I can explain, review, recommend, find things and edit the flow.',
    quick: {
      explain: 'Explain',
      issues: 'Find issues',
      improve: 'Improve',
      diagnose: 'Diagnose run',
      testData: 'Test data',
      document: 'Document',
    },
    quickPrompt: {
      explain: 'Explain what this does and how it works, step by step, in a short summary.',
      issues: 'Review this for problems: missing default flows, dead ends, missing end events, wrong conditions, risky configuration. List each issue with the element id and a fix.',
      improve: 'Recommend improvements (reliability, error handling, readability, performance). Do not change anything yet.',
      diagnose: 'Look at the last run (trace, failed jobs, variables) and explain what went wrong or what it is waiting for, and how to fix it.',
      testData: 'Suggest start variables (JSON) to test the main paths of this flow, and say which path each one triggers.',
      document: 'Write short documentation for this flow: purpose, inputs (variables), steps and outcomes.',
    },
    proposed: 'Proposed changes',
    apply: 'Apply',
    dismiss: 'Dismiss',
    applied: 'Applied',
    undo: 'Undo',
    startVars: 'Suggested start variables',
    copy: 'Copy',
    needsLlm: 'No LLM configured on the dev server. Set LLM_API_KEY (see README) to use the assistant.',
    noEdits: 'Nothing to apply.',
    updNode: 'Update node',
    updFlow: 'Update connection',
    del: 'Delete',
    add: 'Add nodes',
  },
  vi: {
    title: 'Trợ lý AI',
    scopeAll: 'Toàn bộ luồng',
    scopeSel: (n: number) => `Đã chọn (${n})`,
    placeholder: 'Hỏi về luồng, một nút hoặc một kết nối, hoặc yêu cầu chỉnh sửa…',
    send: 'Gửi',
    thinking: 'Đang suy nghĩ…',
    clear: 'Xóa hội thoại',
    empty: 'Chọn nút/kết nối (Shift+click để chọn nhiều) hoặc hỏi về toàn bộ luồng. Tôi có thể giải thích, rà soát, đề xuất, tìm kiếm và chỉnh sửa luồng.',
    quick: {
      explain: 'Giải thích',
      issues: 'Tìm lỗi',
      improve: 'Cải thiện',
      diagnose: 'Chẩn đoán lần chạy',
      testData: 'Dữ liệu test',
      document: 'Viết tài liệu',
    },
    quickPrompt: {
      explain: 'Hãy giải thích phần này làm gì và hoạt động như thế nào, theo từng bước, tóm tắt ngắn gọn.',
      issues: 'Hãy rà soát các vấn đề: thiếu luồng mặc định, ngõ cụt, thiếu sự kiện kết thúc, điều kiện sai, cấu hình rủi ro. Liệt kê từng vấn đề kèm id phần tử và cách sửa.',
      improve: 'Hãy đề xuất cải tiến (độ tin cậy, xử lý lỗi, dễ đọc, hiệu năng). Chưa thay đổi gì cả.',
      diagnose: 'Hãy xem lần chạy gần nhất (trace, job lỗi, biến) và giải thích điều gì đã xảy ra sai hoặc đang chờ gì, cùng cách khắc phục.',
      testData: 'Hãy gợi ý các biến khởi tạo (JSON) để test các nhánh chính của luồng này và nói mỗi bộ dữ liệu đi vào nhánh nào.',
      document: 'Hãy viết tài liệu ngắn cho luồng này: mục đích, đầu vào (biến), các bước và kết quả.',
    },
    proposed: 'Thay đổi đề xuất',
    apply: 'Áp dụng',
    dismiss: 'Bỏ qua',
    applied: 'Đã áp dụng',
    undo: 'Hoàn tác',
    startVars: 'Biến khởi tạo gợi ý',
    copy: 'Sao chép',
    needsLlm: 'Chưa cấu hình LLM trên dev server. Hãy đặt LLM_API_KEY (xem README) để dùng trợ lý.',
    noEdits: 'Không có gì để áp dụng.',
    updNode: 'Cập nhật nút',
    updFlow: 'Cập nhật kết nối',
    del: 'Xóa',
    add: 'Thêm nút',
  },
} as const;

export type Strings = (typeof STR)['en'];
export const strings = (l: Lang): Strings => STR[l] as unknown as Strings;
