// Dịch vụ xử lý nhóm chat Telegram: map tên nhóm -> xe + tài xế + ca.
//
// Quy ước tên nhóm: "<biển số> - <tên tài xế>" (có thể kèm ca).
// Ví dụ:  "30A-12345 - Nguyễn Văn A"
//         "51K-678.90 - Trần B - Ca sáng"

import type { Shift } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { log } from '../lib/logger.js';

export interface ChatMeta {
  plate: string | null;
  driverName: string | null;
  shift: Shift;
}

// Nhận diện ca từ chuỗi.
function detectShift(text: string): Shift {
  const t = text.toLowerCase();
  if (/(ca\s*sáng|ca\s*sang|sáng|sang|morning)/.test(t)) return 'MORNING';
  if (/(ca\s*tối|ca\s*toi|tối|toi|đêm|dem|evening|night)/.test(t))
    return 'EVENING';
  return 'FULL';
}

// Regex nhận diện biển số xe Việt Nam.
// Khớp: 30A-12345, 51K-678.90, 29A12345, 30A 123.45
const PLATE_RE = /(\d{2}[A-Za-z]{1,2})[\s-]?(\d{3}[.\s]?\d{2}|\d{4,5})/;

interface PlateMatch {
  plate: string;
  raw: string; // chuỗi gốc đã khớp (để cắt khỏi tiêu đề)
}

function detectPlate(text: string): PlateMatch | null {
  const m = text.match(PLATE_RE);
  if (!m) return null;
  const head = m[1].toUpperCase();
  const tail = m[2].replace(/[.\s]/g, '');
  return { plate: `${head}-${tail}`, raw: m[0] };
}

// Bóc tách thông tin từ tiêu đề nhóm.
export function parseChatTitle(title: string): ChatMeta {
  const plateMatch = detectPlate(title);
  const shift = detectShift(title);

  // Cắt biển số khỏi tiêu đề để không lẫn vào tên tài xế.
  let rest = title;
  if (plateMatch) {
    rest = rest.replace(plateMatch.raw, ' ');
  }

  // Loại các cụm từ chỉ ca và từ thừa như "Xe", "Nhóm".
  const shiftWords =
    /(ca\s*sáng|ca\s*sang|ca\s*tối|ca\s*toi|buổi\s*sáng|buổi\s*tối|sáng|tối|đêm|morning|evening|night)/gi;

  // Tên tài xế: phần còn lại, tách theo dấu gạch, bỏ cụm ca/rác.
  let driverName: string | null = null;
  const parts = rest
    .split(/[-–—]/)
    .map((p) => p.replace(shiftWords, '').replace(/\b(xe|nhóm|nhom)\b/gi, '').trim())
    .filter(Boolean);
  if (parts.length) {
    driverName = parts.join(' - ').replace(/\s{2,}/g, ' ').trim() || null;
  }

  return { plate: plateMatch?.plate ?? null, driverName, shift };
}

// Lấy (hoặc tạo) bản ghi TelegramChat gắn với xe + tài xế.
// Tự động tạo Car/Driver nếu chưa có (dựa trên tên nhóm).
export async function resolveChat(chatId: string, title: string | undefined) {
  const existing = await prisma.telegramChat.findUnique({
    where: { chatId },
    include: { car: true, driver: true },
  });

  if (existing && existing.carId && existing.driverId) {
    return existing;
  }

  const meta = title ? parseChatTitle(title) : { plate: null, driverName: null, shift: 'FULL' as Shift };

  // Tìm/tạo xe
  let carId = existing?.carId ?? null;
  if (!carId && meta.plate) {
    const car = await prisma.car.upsert({
      where: { plate: meta.plate },
      update: {},
      create: { plate: meta.plate },
    });
    carId = car.id;
  }

  // Tìm/tạo tài xế
  let driverId = existing?.driverId ?? null;
  if (!driverId && meta.driverName) {
    const existingDriver = await prisma.driver.findFirst({
      where: { name: meta.driverName },
    });
    const driver =
      existingDriver ??
      (await prisma.driver.create({ data: { name: meta.driverName } }));
    driverId = driver.id;
  }

  const chat = await prisma.telegramChat.upsert({
    where: { chatId },
    update: {
      title,
      shift: meta.shift,
      ...(carId ? { carId } : {}),
      ...(driverId ? { driverId } : {}),
    },
    create: {
      chatId,
      title,
      shift: meta.shift,
      carId,
      driverId,
    },
    include: { car: true, driver: true },
  });

  if (!carId || !driverId) {
    log.warn(
      `Nhóm "${title}" (chat ${chatId}) chưa map đủ xe/tài xế. plate=${meta.plate} driver=${meta.driverName}`
    );
  }

  return chat;
}
