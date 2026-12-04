// Điều phối bóc tách theo chiến lược hybrid:
//   1. Thử regex trước (nhanh, miễn phí).
//   2. Nếu regex không chắc chắn và AI bật -> dùng AI text.
//   3. Ảnh -> luôn dùng AI image (nếu bật).

import { config } from '../config.js';
import { parseWithRegex } from './regexParser.js';
import { parseTextWithAI, parseImageWithAI } from './aiParser.js';
import type { ParsedReport, ParseSourceType } from './types.js';

export interface ParseOutcome {
  report: ParsedReport;
  source: ParseSourceType;
}

export async function parseMessageText(text: string): Promise<ParseOutcome> {
  const regexResult = parseWithRegex(text);

  if (regexResult.confident) {
    return { report: regexResult, source: 'REGEX' };
  }

  // Regex chưa chắc chắn -> thử AI nếu bật
  if (config.ai.enabled && config.ai.anthropicApiKey) {
    const aiResult = await parseTextWithAI(text);
    if (aiResult && aiResult.confident) {
      return { report: aiResult, source: 'AI_TEXT' };
    }
    // AI cũng không chắc -> trả kết quả tốt hơn giữa hai
    if (aiResult) {
      return { report: aiResult, source: 'AI_TEXT' };
    }
  }

  // Trả regex kèm cảnh báo (để NEEDS_REVIEW)
  return { report: regexResult, source: 'REGEX' };
}

export async function parseMessageImage(
  buffer: Buffer,
  mimeType: string,
  caption?: string
): Promise<ParseOutcome | null> {
  if (!config.ai.enabled || !config.ai.anthropicApiKey) {
    return null;
  }
  const aiResult = await parseImageWithAI(buffer, mimeType, caption);
  if (!aiResult) return null;
  return { report: aiResult, source: 'AI_IMAGE' };
}

export type { ParsedReport, ParseSourceType } from './types.js';
export { parseWithRegex } from './regexParser.js';
