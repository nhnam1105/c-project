// Helper xử lý ngày báo cáo nhất quán trên toàn hệ thống.
//
// Quy ước: "ngày báo cáo" là một ngày lịch (không có giờ). Để tránh lệch
// timezone khi lưu vào DB và hiển thị, ta luôn neo về UTC midnight của ngày đó.
// Ví dụ ngày 20/11/2026 -> 2026-11-20T00:00:00.000Z.

import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);

// Tạo Date UTC-midnight từ năm/tháng/ngày.
export function makeReportDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

// Chuẩn hoá một Date bất kỳ về UTC-midnight của chính ngày (theo các thành phần UTC).
export function normalizeReportDate(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)
  );
}

// Định dạng ngày báo cáo thành "YYYY-MM-DD" (đọc theo thành phần UTC).
export function formatReportDate(d: Date): string {
  return dayjs(d).utc().format('YYYY-MM-DD');
}

// Định dạng kiểu VN "DD/MM/YYYY".
export function formatReportDateVN(d: Date): string {
  return dayjs(d).utc().format('DD/MM/YYYY');
}

// Parse chuỗi "YYYY-MM-DD" -> Date UTC-midnight. Trả null nếu sai.
export function parseYmd(s: string): Date | null {
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const d = makeReportDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
