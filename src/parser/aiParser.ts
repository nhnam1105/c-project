// Bóc tách bằng AI (Anthropic Claude) cho tin nhắn text không khớp cú pháp,
// hoặc ảnh chụp màn hình doanh thu.
//
// Gọi Claude yêu cầu trả JSON đúng schema để dễ xử lý.

import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { log } from '../lib/logger.js';
import type { ParsedReport } from './types.js';
import { makeReportDate } from '../lib/date.js';

interface AiRawResult {
  date?: string | null; // "YYYY-MM-DD" hoặc "DD-MM"
  xanh?: number | null;
  ngoai?: number | null;
  vetc?: number | null;
  chuyen?: number | null;
  tong?: number | null;
  ck?: number | null;
  mdx?: number | null;
}

const SYSTEM_PROMPT = `Bạn là trợ lý bóc tách dữ liệu doanh thu tài xế taxi điện (XanhSM/GreenSM) ở Việt Nam.
Nhiệm vụ: đọc tin nhắn hoặc ảnh chụp và trích xuất các trường sau, trả về JSON THUẦN (không markdown, không giải thích):

{
  "date": "ngày báo cáo dạng YYYY-MM-DD, suy ra năm hiện tại nếu chỉ có ngày-tháng; null nếu không có",
  "xanh": "doanh thu từ nền tảng XanhSM/GreenSM (số nguyên, đơn vị nghìn đồng)",
  "ngoai": "doanh thu khách bắt ngoài (số nguyên, nghìn đồng)",
  "vetc": "phí thu phí đường bộ ETC/VETC (số nguyên, nghìn đồng)",
  "chuyen": "số chuyến đi (số nguyên) hoặc null",
  "tong": "tổng doanh thu (số nguyên, nghìn đồng)",
  "ck": "số tiền tài xế chuyển khoản cho chủ xe (số nguyên, nghìn đồng)",
  "mdx": "ưu đãi Mùa Đông Xanh (số nguyên, nghìn đồng)"
}

Quy tắc:
- Tất cả số tiền quy về đơn vị NGHÌN ĐỒNG (vd '900' giữ là 900, '1tr2' = 1200, '850000đ' = 850).
- Nếu một trường không có, dùng 0 cho các trường tiền, null cho chuyen và date.
- Chỉ trả JSON, không kèm text khác.`;

function getClient(): Anthropic {
  if (!config.ai.anthropicApiKey) {
    throw new Error('Thiếu ANTHROPIC_API_KEY trong .env');
  }
  return new Anthropic({ apiKey: config.ai.anthropicApiKey });
}

function extractJson(text: string): AiRawResult | null {
  const cleaned = text
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

// Gộp các khối text trong phản hồi của Claude thành chuỗi.
function responseText(msg: Anthropic.Message): string {
  return msg.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
}

function toParsedReport(raw: AiRawResult): ParsedReport {
  const warnings: string[] = ['Bóc tách bằng AI — nên kiểm tra lại.'];

  let reportDate: Date | null = null;
  if (raw.date) {
    const m = String(raw.date).match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
      reportDate = makeReportDate(Number(m[1]), Number(m[2]), Number(m[3]));
    }
  }

  const num = (v: number | null | undefined) =>
    typeof v === 'number' && !Number.isNaN(v) ? Math.round(v) : 0;

  return {
    reportDate,
    xanh: num(raw.xanh),
    ngoai: num(raw.ngoai),
    vetc: num(raw.vetc),
    chuyen:
      typeof raw.chuyen === 'number' && !Number.isNaN(raw.chuyen)
        ? Math.round(raw.chuyen)
        : null,
    tong: num(raw.tong),
    ck: num(raw.ck),
    mdx: num(raw.mdx),
    confident: reportDate !== null && (num(raw.tong) > 0 || num(raw.xanh) > 0),
    warnings,
    rawFields: {},
  };
}

export async function parseTextWithAI(text: string): Promise<ParsedReport | null> {
  try {
    const client = getClient();
    const msg = await client.messages.create({
      model: config.ai.claudeModel,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: `Tin nhắn cần bóc tách:\n"""${text}"""`,
        },
      ],
    });
    const out = responseText(msg);
    const raw = extractJson(out);
    if (!raw) {
      log.warn('AI (text) không trả JSON hợp lệ:', out.slice(0, 200));
      return null;
    }
    return toParsedReport(raw);
  } catch (err) {
    log.error('Lỗi AI parse text:', err);
    return null;
  }
}

// Chuyển mime type sang kiểu Anthropic chấp nhận.
function toMediaType(
  mimeType: string
): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  const m = mimeType.toLowerCase();
  if (m.includes('png')) return 'image/png';
  if (m.includes('gif')) return 'image/gif';
  if (m.includes('webp')) return 'image/webp';
  return 'image/jpeg';
}

export async function parseImageWithAI(
  imageBuffer: Buffer,
  mimeType: string,
  caption?: string
): Promise<ParsedReport | null> {
  try {
    const client = getClient();
    const msg = await client.messages.create({
      model: config.ai.claudeModel,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: toMediaType(mimeType),
                data: imageBuffer.toString('base64'),
              },
            },
            {
              type: 'text',
              text: `${
                caption ? `Chú thích kèm ảnh: "${caption}"\n` : ''
              }Hãy đọc ảnh chụp màn hình doanh thu và trích xuất.`,
            },
          ],
        },
      ],
    });
    const out = responseText(msg);
    const raw = extractJson(out);
    if (!raw) {
      log.warn('AI (image) không trả JSON hợp lệ:', out.slice(0, 200));
      return null;
    }
    const parsed = toParsedReport(raw);
    parsed.warnings.unshift('Đọc từ ảnh bằng AI.');
    return parsed;
  } catch (err) {
    log.error('Lỗi AI parse image:', err);
    return null;
  }
}
