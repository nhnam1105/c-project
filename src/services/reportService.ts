// Dịch vụ lưu & truy vấn báo cáo dòng tiền.

import type { Shift, ReportStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import type { ParsedReport, ParseSourceType } from '../parser/index.js';
import { normalizeReportDate } from '../lib/date.js';

export interface SaveReportInput {
  parsed: ParsedReport;
  source: ParseSourceType;
  chatId?: string | null; // TelegramChat.id (nội bộ)
  carId?: string | null;
  driverId?: string | null;
  shift: Shift;
  rawText?: string | null;
  imageUrl?: string | null;
  telegramMsgId?: string | null;
  senderId?: string | null; // Telegram user id người gửi
}

export interface SaveReportResult {
  id: string;
  status: ReportStatus;
  isUpdate: boolean;
  warnings: string[];
}

export async function saveReport(
  input: SaveReportInput
): Promise<SaveReportResult> {
  const { parsed } = input;

  const warnings = [...parsed.warnings];

  // Xác định trạng thái
  let status: ReportStatus = 'PARSED';
  if (!input.carId || !input.driverId) {
    status = 'PENDING';
    if (!input.carId) warnings.push('Chưa xác định được xe.');
    if (!input.driverId) warnings.push('Chưa xác định được tài xế.');
  }
  if (!parsed.confident || parsed.warnings.length > 0) {
    if (status === 'PARSED') status = 'NEEDS_REVIEW';
  }

  // Ngày: nếu thiếu, dùng hôm nay (UTC-midnight)
  const reportDate = parsed.reportDate
    ? normalizeReportDate(parsed.reportDate)
    : normalizeReportDate(new Date());

  const data = {
    reportDate,
    shift: input.shift,
    xanh: parsed.xanh,
    ngoai: parsed.ngoai,
    vetc: parsed.vetc,
    chuyen: parsed.chuyen,
    tong: parsed.tong,
    ck: parsed.ck,
    mdx: parsed.mdx,
    carId: input.carId ?? null,
    driverId: input.driverId ?? null,
    chatId: input.chatId ?? null,
    status,
    parseSource: input.source,
    rawText: input.rawText ?? null,
    imageUrl: input.imageUrl ?? null,
    parseNote: warnings.length ? warnings.join(' | ') : null,
    telegramMsgId: input.telegramMsgId ?? null,
    senderId: input.senderId ?? null,
  };

  // Chống trùng: nếu đã có báo cáo cùng ngày+xe+tài xế+ca -> cập nhật.
  let existing = null;
  if (input.carId && input.driverId) {
    existing = await prisma.dailyReport.findFirst({
      where: {
        reportDate,
        carId: input.carId,
        driverId: input.driverId,
        shift: input.shift,
      },
    });
  }

  if (existing) {
    const updated = await prisma.dailyReport.update({
      where: { id: existing.id },
      data,
    });
    return {
      id: updated.id,
      status: updated.status,
      isUpdate: true,
      warnings,
    };
  }

  const created = await prisma.dailyReport.create({ data });
  return { id: created.id, status: created.status, isUpdate: false, warnings };
}

// ===== Truy vấn báo cáo cho portal / export =====

export interface ReportFilter {
  from?: Date;
  to?: Date;
  carId?: string;
  driverId?: string;
  status?: ReportStatus;
}

export async function listReports(filter: ReportFilter) {
  return prisma.dailyReport.findMany({
    where: {
      ...(filter.from || filter.to
        ? {
            reportDate: {
              ...(filter.from ? { gte: filter.from } : {}),
              ...(filter.to ? { lte: filter.to } : {}),
            },
          }
        : {}),
      ...(filter.carId ? { carId: filter.carId } : {}),
      ...(filter.driverId ? { driverId: filter.driverId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    include: { car: true, driver: true },
    orderBy: [{ reportDate: 'desc' }, { createdAt: 'desc' }],
  });
}

// Tổng hợp số liệu theo bộ lọc.
export async function summarize(filter: ReportFilter) {
  const rows = await listReports(filter);
  const totals = rows.reduce(
    (acc, r) => {
      acc.xanh += r.xanh;
      acc.ngoai += r.ngoai;
      acc.vetc += r.vetc;
      acc.tong += r.tong;
      acc.ck += r.ck;
      acc.mdx += r.mdx;
      acc.chuyen += r.chuyen ?? 0;
      acc.count += 1;
      return acc;
    },
    { xanh: 0, ngoai: 0, vetc: 0, tong: 0, ck: 0, mdx: 0, chuyen: 0, count: 0 }
  );
  return { rows, totals };
}
