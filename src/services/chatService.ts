// Dịch vụ nhóm chat Telegram.
//
// Tên nhóm KHÔNG còn được dùng để suy ra xe / tài xế / ca. Tất cả lấy từ
// "Cấu hình ca" admin nhập ở portal (xem assignmentService). Ở đây chỉ còn:
//   - normalizePlate: chuẩn hoá biển số admin nhập.
//   - resolveChat: ghi nhận nhóm (chatId + tên nhóm để tham khảo).

import { prisma } from '../lib/prisma.js';

// Regex nhận diện biển số xe Việt Nam.
// Khớp: 30A-12345, 51K-678.90, 29A12345, 30A 123.45
const PLATE_RE = /(\d{2}[A-Za-z]{1,2})[\s-]?(\d{3}[.\s]?\d{2}|\d{4,5})/;

// Chuẩn hoá biển số người dùng nhập (vd "29b 634.27" -> "29B-63427").
// Trả null nếu không giống biển số xe Việt Nam.
export function normalizePlate(input: string): string | null {
  const trimmed = input.trim();
  const m = trimmed.match(PLATE_RE);
  // Phải khớp toàn bộ chuỗi, tránh nhận nhầm văn bản dài có chứa biển số.
  if (!m || m[0].length !== trimmed.length) return null;
  const head = m[1].toUpperCase();
  const tail = m[2].replace(/[.\s]/g, '');
  return `${head}-${tail}`;
}

// Lấy (hoặc tạo) bản ghi TelegramChat. Chỉ lưu id + tên nhóm để tham khảo;
// không tạo xe/tài xế từ tên nhóm.
export async function resolveChat(chatId: string, title: string | undefined) {
  return prisma.telegramChat.upsert({
    where: { chatId },
    update: { title },
    create: { chatId, title },
  });
}
