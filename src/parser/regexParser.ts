// Bóc tách tin nhắn báo cáo của tài xế bằng regex.
//
// Cú pháp chuẩn (các trường có thể thiếu, thứ tự linh hoạt):
//   20-11
//   Xanh: 900
//   Ngoài: 0
//   VETC: 50
//   Chuyến:
//   Tổng: 900
//   Ck: 850
//   MĐX: 162
//
// Số tiền đơn vị: nghìn đồng (giữ nguyên như tài xế nhắn).

import dayjs from 'dayjs';
import type { ParsedReport } from './types.js';
import { makeReportDate } from '../lib/date.js';

// Bỏ dấu tiếng Việt để so khớp nhãn linh hoạt (vd "Ngoài" ~ "ngoai").
function removeDiacritics(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

// Lấy số nguyên từ chuỗi giá trị. Hỗ trợ dấu phẩy/chấm phân tách nghìn,
// hậu tố "k"/"tr", và các ký tự rác.
function parseAmount(raw: string): number | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  if (!s) return null;

  // "1tr2" / "1.2tr" -> triệu
  const trMatch = s.match(/^([\d.,]+)\s*tr(\d*)$/);
  if (trMatch) {
    const whole = Number(trMatch[1].replace(/[.,]/g, ''));
    const frac = trMatch[2] ? Number(trMatch[2]) : 0;
    if (!Number.isNaN(whole)) {
      // Giữ đơn vị nghìn: 1tr2 = 1200 (nghìn)
      return whole * 1000 + frac * 100;
    }
  }

  // Bỏ hậu tố "k" (nghìn) vì toàn bộ đơn vị đã là nghìn
  s = s.replace(/k$/i, '');

  // Giữ lại số và dấu phân tách, bỏ ký tự khác
  const cleaned = s.replace(/[^\d.,-]/g, '');
  if (!cleaned) return null;

  // Bỏ dấu phân tách nghìn
  const num = Number(cleaned.replace(/[.,]/g, ''));
  return Number.isNaN(num) ? null : num;
}

// Nhận diện ngày từ một dòng dạng "20-11", "20/11", "20-11-2026".
function parseDateLine(line: string): Date | null {
  const t = line.trim();
  const m = t.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})(?:\s*[-/.]\s*(\d{2,4}))?$/);
  if (!m) return null;

  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : dayjs().year();
  if (year < 100) year += 2000;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const d = makeReportDate(year, month, day);
  if (Number.isNaN(d.getTime())) return null;
  // Kiểm tra ngày hợp lệ thật (vd 31/02 bị tràn tháng)
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d;
}

// Bảng ánh xạ nhãn (đã bỏ dấu, viết thường) -> tên trường chuẩn.
const FIELD_ALIASES: Record<string, keyof ParsedReport | 'date'> = {
  xanh: 'xanh',
  xanhsm: 'xanh',
  'xanh sm': 'xanh',
  green: 'xanh',
  ngoai: 'ngoai',
  khachngoai: 'ngoai',
  'khach ngoai': 'ngoai',
  ngoaile: 'ngoai',
  vetc: 'vetc',
  etc: 'vetc',
  phivetc: 'vetc',
  chuyen: 'chuyen',
  sochuyen: 'chuyen',
  'so chuyen': 'chuyen',
  tong: 'tong',
  tongcong: 'tong',
  'tong cong': 'tong',
  ck: 'ck',
  chuyenkhoan: 'ck',
  'chuyen khoan': 'ck',
  mdx: 'mdx',
  muadongxanh: 'mdx',
  'mua dong xanh': 'mdx',
};

export function parseWithRegex(text: string): ParsedReport {
  const warnings: string[] = [];
  const rawFields: Record<string, string> = {};

  const result: ParsedReport = {
    reportDate: null,
    xanh: 0,
    ngoai: 0,
    vetc: 0,
    chuyen: null,
    tong: 0,
    ck: 0,
    mdx: 0,
    confident: false,
    warnings,
    rawFields,
  };

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seen = new Set<string>();

  for (const line of lines) {
    // Dòng ngày (không có nhãn)
    if (result.reportDate === null && !line.includes(':')) {
      const d = parseDateLine(line);
      if (d) {
        result.reportDate = d;
        rawFields['date'] = line;
        continue;
      }
    }

    // Dòng dạng "Nhãn: giá trị"
    const idx = line.indexOf(':');
    if (idx === -1) continue;

    const labelRaw = line.slice(0, idx);
    const valueRaw = line.slice(idx + 1).trim();
    const labelKey = removeDiacritics(labelRaw).toLowerCase().replace(/\s+/g, ' ').trim();

    const field =
      FIELD_ALIASES[labelKey] ?? FIELD_ALIASES[labelKey.replace(/\s/g, '')];
    if (!field || field === 'date') continue;

    rawFields[field] = valueRaw;
    seen.add(field);

    if (field === 'chuyen') {
      result.chuyen = parseAmount(valueRaw);
    } else {
      const amount = parseAmount(valueRaw) ?? 0;
      // field ở đây là một trong các trường tiền (number)
      const moneyField = field as 'xanh' | 'ngoai' | 'vetc' | 'tong' | 'ck' | 'mdx';
      result[moneyField] = amount;
    }
  }

  // Đánh giá độ tin cậy: cần ít nhất có "tong" hoặc ("xanh" + "ck")
  const hasKey = seen.has('tong') || (seen.has('xanh') && seen.has('ck'));
  result.confident = hasKey && result.reportDate !== null;

  if (result.reportDate === null) {
    warnings.push('Không đọc được ngày báo cáo.');
  }
  if (!hasKey) {
    warnings.push('Không đọc được các trường tiền chính (Tổng / Xanh / Ck).');
  }

  // Kiểm tra tổng có khớp không (xanh + ngoai nên ~ tong)
  if (seen.has('tong') && (seen.has('xanh') || seen.has('ngoai'))) {
    const computed = result.xanh + result.ngoai;
    if (computed !== result.tong) {
      warnings.push(
        `Tổng khai báo (${result.tong}) khác Xanh+Ngoài (${computed}).`
      );
    }
  }

  return result;
}
