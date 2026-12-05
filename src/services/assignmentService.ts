// Cấu hình ca do admin nhập tay: (Telegram ID, tài xế, xe, ca, từ ngày, đến ngày).
// Bot tra bảng này theo Telegram ID của người gửi + ngày báo cáo.

import type { Shift, ReportStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { log } from '../lib/logger.js';
import { normalizePlate } from './chatService.js';
import { formatReportDate, parseYmd } from '../lib/date.js';

// Cảnh báo do saveReport thêm khi thiếu tài xế/xe (bỏ đi khi gán lại).
const NO_DRIVER_WARNING = 'Chưa xác định được tài xế.';
const NO_CAR_WARNING = 'Chưa xác định được xe.';

export interface AssignmentInput {
  telegramUserId: string;
  driverName: string;
  carPlate: string;
  shift: Shift;
  startDate: string; // YYYY-MM-DD
  endDate?: string | null; // YYYY-MM-DD, trống = chưa kết thúc
}

export type SaveOutcome =
  | { ok: true; id: string; backfilled: number; skipped: number }
  | { ok: false; status: 400 | 404 | 409; error: string };

interface Validated {
  telegramUserId: string;
  driverName: string;
  plate: string;
  shift: Shift;
  start: Date;
  end: Date | null;
}

function validate(input: AssignmentInput): Validated | { error: string } {
  const telegramUserId = input.telegramUserId.trim();
  if (!/^\d{3,20}$/.test(telegramUserId)) {
    return { error: 'Telegram ID phải là số (vd 123456789).' };
  }
  const driverName = input.driverName.trim();
  if (!driverName || driverName.length > 100) {
    return { error: 'Tên tài xế không được để trống (tối đa 100 ký tự).' };
  }
  const plate = normalizePlate(input.carPlate);
  if (!plate) return { error: 'Biển số xe không hợp lệ (vd 29B-63427).' };

  const start = parseYmd(input.startDate);
  if (!start) return { error: 'Ngày bắt đầu không hợp lệ.' };
  let end: Date | null = null;
  if (input.endDate) {
    end = parseYmd(input.endDate);
    if (!end) return { error: 'Ngày kết thúc không hợp lệ.' };
    if (end < start) return { error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' };
  }
  return { telegramUserId, driverName, plate, shift: input.shift, start, end };
}

// Mỗi Telegram ID chỉ có 1 cấu hình hiệu lực tại 1 thời điểm -> bot tra không mơ hồ.
async function findOverlap(v: Validated, excludeId?: string) {
  return prisma.shiftAssignment.findFirst({
    where: {
      telegramUserId: v.telegramUserId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(v.end ? { startDate: { lte: v.end } } : {}),
      OR: [{ endDate: null }, { endDate: { gte: v.start } }],
    },
    include: { driver: true, car: true },
  });
}

function describeRange(a: { startDate: Date; endDate: Date | null }): string {
  return `${formatReportDate(a.startDate)} → ${a.endDate ? formatReportDate(a.endDate) : 'chưa kết thúc'}`;
}

async function resolveDriverAndCar(v: Validated) {
  const found = await prisma.driver.findFirst({ where: { name: v.driverName } });
  const driver = found ?? (await prisma.driver.create({ data: { name: v.driverName } }));
  const car = await prisma.car.upsert({
    where: { plate: v.plate },
    update: {},
    create: { plate: v.plate },
  });
  return { driver, car };
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === 'P2002';
}

// Gán lại các báo cáo "chờ gán" của người này trong khoảng ngày của cấu hình
// (họ đã báo trước khi admin cấu hình).
async function backfill(a: {
  telegramUserId: string;
  driverId: string;
  carId: string;
  shift: Shift;
  startDate: Date;
  endDate: Date | null;
}) {
  const pending = await prisma.dailyReport.findMany({
    where: {
      senderId: a.telegramUserId,
      driverId: null,
      reportDate: { gte: a.startDate, ...(a.endDate ? { lte: a.endDate } : {}) },
    },
  });

  let backfilled = 0;
  let skipped = 0;
  for (const r of pending) {
    const carId = r.carId ?? a.carId;
    const notes = (r.parseNote ?? '')
      .split(' | ')
      .filter((w) => w && w !== NO_DRIVER_WARNING && w !== NO_CAR_WARNING);
    const status: ReportStatus =
      notes.length > 0 || (r.tong === 0 && r.xanh === 0) ? 'NEEDS_REVIEW' : 'PARSED';
    try {
      await prisma.dailyReport.update({
        where: { id: r.id },
        data: {
          driverId: a.driverId,
          carId,
          shift: a.shift,
          status,
          parseNote: notes.length ? notes.join(' | ') : null,
        },
      });
      backfilled++;
    } catch (err) {
      // Trùng với báo cáo đã có (cùng ngày + xe + tài xế + ca) -> bỏ qua.
      if (!isUniqueViolation(err)) log.error('Lỗi gán lại báo cáo', err);
      skipped++;
    }
  }
  return { backfilled, skipped };
}

export async function createAssignment(input: AssignmentInput): Promise<SaveOutcome> {
  const v = validate(input);
  if ('error' in v) return { ok: false, status: 400, error: v.error };

  const clash = await findOverlap(v);
  if (clash) {
    return {
      ok: false,
      status: 409,
      error: `Trùng thời gian với cấu hình của ${clash.driver.name} / xe ${clash.car.plate} (${describeRange(clash)}).`,
    };
  }

  const { driver, car } = await resolveDriverAndCar(v);
  const created = await prisma.shiftAssignment.create({
    data: {
      telegramUserId: v.telegramUserId,
      driverId: driver.id,
      carId: car.id,
      shift: v.shift,
      startDate: v.start,
      endDate: v.end,
    },
  });
  const { backfilled, skipped } = await backfill(created);
  return { ok: true, id: created.id, backfilled, skipped };
}

export async function updateAssignment(
  id: string,
  input: AssignmentInput
): Promise<SaveOutcome> {
  const existing = await prisma.shiftAssignment.findUnique({ where: { id } });
  if (!existing) return { ok: false, status: 404, error: 'Không tìm thấy cấu hình.' };

  const v = validate(input);
  if ('error' in v) return { ok: false, status: 400, error: v.error };

  const clash = await findOverlap(v, id);
  if (clash) {
    return {
      ok: false,
      status: 409,
      error: `Trùng thời gian với cấu hình của ${clash.driver.name} / xe ${clash.car.plate} (${describeRange(clash)}).`,
    };
  }

  const { driver, car } = await resolveDriverAndCar(v);
  const updated = await prisma.shiftAssignment.update({
    where: { id },
    data: {
      telegramUserId: v.telegramUserId,
      driverId: driver.id,
      carId: car.id,
      shift: v.shift,
      startDate: v.start,
      endDate: v.end,
    },
  });
  const { backfilled, skipped } = await backfill(updated);
  return { ok: true, id: updated.id, backfilled, skipped };
}

// Xoá cấu hình. Báo cáo đã ghi giữ nguyên tài xế/ca; chỉ ảnh hưởng tin nhắn mới.
export async function deleteAssignment(id: string): Promise<boolean> {
  const res = await prisma.shiftAssignment.deleteMany({ where: { id } });
  return res.count > 0;
}

export async function listAssignments() {
  const rows = await prisma.shiftAssignment.findMany({
    include: { driver: true, car: true },
    orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map((a) => ({
    id: a.id,
    telegramUserId: a.telegramUserId,
    driverName: a.driver.name,
    carPlate: a.car.plate,
    shift: a.shift,
    startDate: formatReportDate(a.startDate),
    endDate: a.endDate ? formatReportDate(a.endDate) : null,
  }));
}

// ===== Tra cứu cho bot =====

export interface ResolvedSender {
  telegramUserId: string | null;
  driverId: string | null;
  driver: { id: string; name: string } | null;
  carId: string | null;
  carPlate: string | null;
  shift: Shift;
  configured: boolean; // có cấu hình ca hiệu lực cho ngày báo cáo này
}

export interface SenderInfo {
  id: number | string;
  is_bot?: boolean;
}

// Tìm cấu hình hiệu lực của người gửi vào ngày báo cáo.
// Không có cấu hình -> không có tài xế/xe, báo cáo ở trạng thái "chờ gán"
// và được gán lại khi admin thêm cấu hình. Tên nhóm không được dùng.
export async function resolveSender(
  from: SenderInfo | undefined,
  reportDate: Date
): Promise<ResolvedSender> {
  const fallback: ResolvedSender = {
    telegramUserId: from && !from.is_bot ? String(from.id) : null,
    driverId: null,
    driver: null,
    carId: null,
    carPlate: null,
    shift: 'FULL',
    configured: false,
  };
  if (!from || from.is_bot) return fallback;

  const telegramUserId = String(from.id);
  const rows = await prisma.shiftAssignment.findMany({
    where: {
      telegramUserId,
      startDate: { lte: reportDate },
      OR: [{ endDate: null }, { endDate: { gte: reportDate } }],
    },
    include: { driver: true, car: true },
    orderBy: { startDate: 'desc' },
  });
  const a = rows[0];
  if (!a) return fallback;

  return {
    telegramUserId,
    driverId: a.driverId,
    driver: { id: a.driver.id, name: a.driver.name },
    carId: a.carId,
    carPlate: a.car.plate,
    shift: a.shift,
    configured: true,
  };
}
