// API server + portal web (MVP).
//   GET  /api/reports      - danh sách báo cáo (lọc theo ngày/xe/tài xế/trạng thái)
//   GET  /api/summary      - tổng hợp
//   GET  /api/cars         - danh sách xe
//   GET  /api/drivers      - danh sách tài xế
//   GET    /api/config/assignments      - danh sách cấu hình ca
//   POST   /api/config/assignments      - thêm cấu hình ca
//   PUT    /api/config/assignments/:id  - sửa cấu hình ca
//   DELETE /api/config/assignments/:id  - xoá cấu hình ca
//   GET  /api/export.xlsx  - xuất Excel theo bộ lọc
//   GET  /                 - trang portal

import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from '../config.js';
import { log } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { summarize, type ReportFilter } from '../services/reportService.js';
import { buildExcelBuffer } from '../services/excelService.js';
import { parseYmd, formatReportDate } from '../lib/date.js';
import { isMain } from '../lib/isMain.js';
import { registerWebhook } from '../bot/webhook.js';
import {
  listAssignments,
  createAssignment,
  updateAssignment,
  deleteAssignment,
} from '../services/assignmentService.js';
import { z } from 'zod';
import type { ReportStatus } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const app = express();

// Health check cho Cloud Run (phải đứng trước auth).
app.get('/healthz', (_req, res) => res.status(200).send('ok'));

// Webhook Telegram (đứng trước auth để Telegram gọi được).
// Chỉ kích hoạt khi TELEGRAM_MODE=webhook và có token.
registerWebhook(app);

// Basic auth đơn giản nếu đặt PORTAL_PASSWORD
if (config.server.portalPassword) {
  app.use((req, res, next) => {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Basic ')) {
      const decoded = Buffer.from(auth.slice(6), 'base64').toString();
      const pass = decoded.split(':')[1];
      if (pass === config.server.portalPassword) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Portal"');
    res.status(401).send('Cần đăng nhập');
  });
}

// Xây bộ lọc từ query string
function buildFilter(q: Record<string, unknown>): ReportFilter {
  const filter: ReportFilter = {};
  if (typeof q.from === 'string') {
    const d = parseYmd(q.from);
    if (d) filter.from = d;
  }
  if (typeof q.to === 'string') {
    const d = parseYmd(q.to);
    if (d) filter.to = d;
  }
  if (typeof q.carId === 'string' && q.carId) filter.carId = q.carId;
  if (typeof q.driverId === 'string' && q.driverId) filter.driverId = q.driverId;
  if (typeof q.status === 'string' && q.status)
    filter.status = q.status as ReportStatus;
  return filter;
}

app.get('/api/reports', async (req, res) => {
  try {
    const filter = buildFilter(req.query as Record<string, unknown>);
    const { rows, totals } = await summarize(filter);
    res.json({
      totals,
      reports: rows.map((r) => ({
        id: r.id,
        date: formatReportDate(r.reportDate),
        shift: r.shift,
        car: r.car?.plate ?? null,
        driver: r.driver?.name ?? null,
        xanh: r.xanh,
        ngoai: r.ngoai,
        vetc: r.vetc,
        chuyen: r.chuyen,
        tong: r.tong,
        ck: r.ck,
        mdx: r.mdx,
        status: r.status,
        parseSource: r.parseSource,
        note: r.parseNote,
      })),
    });
  } catch (err) {
    log.error('GET /api/reports', err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  }
});

app.get('/api/cars', async (_req, res) => {
  const cars = await prisma.car.findMany({ orderBy: { plate: 'asc' } });
  res.json(cars.map((c) => ({ id: c.id, plate: c.plate, name: c.name })));
});

app.get('/api/drivers', async (_req, res) => {
  const drivers = await prisma.driver.findMany({ orderBy: { name: 'asc' } });
  res.json(drivers.map((d) => ({ id: d.id, name: d.name, phone: d.phone })));
});

// ===== Cấu hình ca (admin nhập tay) =====
const assignmentSchema = z.object({
  telegramUserId: z.string().trim().min(1).max(30),
  driverName: z.string().trim().min(1).max(100),
  carPlate: z.string().trim().min(1).max(30),
  shift: z.enum(['MORNING', 'EVENING', 'FULL']),
  startDate: z.string().min(1),
  endDate: z.string().nullish(),
});

app.get('/api/config/assignments', async (_req, res) => {
  try {
    res.json(await listAssignments());
  } catch (err) {
    log.error('GET /api/config/assignments', err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  }
});

app.post('/api/config/assignments', express.json(), async (req, res) => {
  const parsed = assignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Vui lòng điền đủ các trường bắt buộc.' });
    return;
  }
  try {
    const result = await createAssignment(parsed.data);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json(result);
  } catch (err) {
    log.error('POST /api/config/assignments', err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  }
});

app.put('/api/config/assignments/:id', express.json(), async (req, res) => {
  const parsed = assignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Vui lòng điền đủ các trường bắt buộc.' });
    return;
  }
  try {
    const result = await updateAssignment(req.params.id, parsed.data);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    log.error('PUT /api/config/assignments', err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  }
});

app.delete('/api/config/assignments/:id', async (req, res) => {
  try {
    const ok = await deleteAssignment(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Không tìm thấy cấu hình.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    log.error('DELETE /api/config/assignments', err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  }
});

app.get('/api/export.xlsx', async (req, res) => {
  try {
    const filter = buildFilter(req.query as Record<string, unknown>);
    const buffer = await buildExcelBuffer(filter);
    const fname = `bao-cao-${formatReportDate(new Date())}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buffer);
  } catch (err) {
    log.error('GET /api/export.xlsx', err);
    res.status(500).json({ error: 'Lỗi xuất Excel' });
  }
});

// Trang portal
app.use(express.static(path.join(__dirname, 'public')));

export function startServer() {
  // Cloud Run yêu cầu lắng nghe 0.0.0.0 và đọc PORT từ env.
  app.listen(config.server.port, '0.0.0.0', () => {
    log.info(`Portal chạy tại cổng ${config.server.port}`);
  });
}

if (isMain(import.meta.url)) {
  startServer();
}
