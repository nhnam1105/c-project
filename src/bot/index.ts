// Telegram bot nhận báo cáo dòng tiền từ tài xế.
//
// Luồng:
//   - Tin nhắn text trong nhóm -> parse (regex/AI) -> lưu DB -> phản hồi xác nhận.
//   - Ảnh (kèm caption) -> AI đọc ảnh -> lưu DB -> phản hồi.
//   - Lệnh quản trị: /start, /help, /today, /me

import { Bot, type Context } from 'grammy';
import { config, assertBotConfig } from '../config.js';
import { log } from '../lib/logger.js';
import { resolveChat } from '../services/chatService.js';
import { resolveSender } from '../services/assignmentService.js';
import { saveReport } from '../services/reportService.js';
import { parseMessageText, parseMessageImage } from '../parser/index.js';
import { formatReportDateVN } from '../lib/date.js';
import { summarize } from '../services/reportService.js';
import { normalizeReportDate } from '../lib/date.js';
import { isMain } from '../lib/isMain.js';

export const bot = new Bot(config.telegram.botToken || 'MISSING_TOKEN');

const SHIFT_LABEL: Record<string, string> = {
  MORNING: 'Ca sáng',
  EVENING: 'Ca tối',
  FULL: 'Cả ngày',
};

function money(n: number): string {
  return n.toLocaleString('vi-VN');
}

// Tạo tin nhắn xác nhận gửi lại tài xế.
function buildConfirmation(opts: {
  isUpdate: boolean;
  date: Date;
  shift: string;
  carPlate?: string | null;
  driverName?: string | null;
  xanh: number;
  ngoai: number;
  vetc: number;
  chuyen: number | null;
  tong: number;
  ck: number;
  mdx: number;
  warnings: string[];
  source: string;
}): string {
  const lines: string[] = [];
  lines.push(opts.isUpdate ? '♻️ Đã cập nhật báo cáo:' : '✅ Đã ghi nhận báo cáo:');
  lines.push(`📅 Ngày: ${formatReportDateVN(opts.date)} — ${SHIFT_LABEL[opts.shift] ?? opts.shift}`);
  if (opts.carPlate) lines.push(`🚗 Xe: ${opts.carPlate}`);
  if (opts.driverName) lines.push(`👤 Tài xế: ${opts.driverName}`);
  lines.push('');
  lines.push(`• Xanh: ${money(opts.xanh)}`);
  lines.push(`• Ngoài: ${money(opts.ngoai)}`);
  lines.push(`• VETC: ${money(opts.vetc)}`);
  if (opts.chuyen !== null) lines.push(`• Chuyến: ${opts.chuyen}`);
  lines.push(`• Tổng: ${money(opts.tong)}`);
  lines.push(`• Ck: ${money(opts.ck)}`);
  lines.push(`• MĐX: ${money(opts.mdx)}`);
  if (opts.source !== 'REGEX') {
    lines.push('');
    lines.push(`🤖 (Đọc bằng ${opts.source === 'AI_IMAGE' ? 'AI từ ảnh' : 'AI'})`);
  }
  if (opts.warnings.length) {
    lines.push('');
    lines.push('⚠️ Lưu ý:');
    for (const w of opts.warnings) lines.push(`  - ${w}`);
  }
  return lines.join('\n');
}

// Nhắc người gửi chưa được admin gán tài xế/ca.
function withConfigHint(warnings: string[], configured: boolean): string[] {
  if (configured) return warnings;
  return [
    ...warnings,
    'Bạn chưa có ca nào đang hiệu lực cho ngày này — báo cáo đang chờ, nhờ admin cấu hình ở portal.',
  ];
}

// ===== Lệnh =====
bot.command('start', (ctx) =>
  ctx.reply(
    'Xin chào! Gửi báo cáo doanh thu hàng ngày theo cú pháp:\n\n' +
      '20-11\nXanh: 900\nNgoài: 0\nVETC: 50\nChuyến:\nTổng: 900\nCk: 850\nMĐX: 162\n\n' +
      'Hoặc gửi ảnh chụp màn hình doanh thu. Dùng /help để xem thêm.'
  )
);

bot.command('help', (ctx) =>
  ctx.reply(
    'Các lệnh:\n' +
      '/today - xem tổng doanh thu hôm nay của xe bạn đang chạy\n' +
      '/me - xem xe/tài xế/ca đang hiệu lực của bạn\n' +
      '/id - xem Telegram ID của bạn\n\n' +
      'Gửi báo cáo bằng text theo cú pháp, hoặc gửi ảnh chụp doanh thu.'
  )
);

// Cho lái xe tự xem Telegram ID của mình.
bot.command('id', (ctx) =>
  ctx.reply(`🆔 Telegram ID của bạn: ${ctx.from?.id ?? '(không xác định)'}`)
);

bot.command('me', async (ctx) => {
  const sender = await resolveSender(ctx.from, normalizeReportDate(new Date()));
  const parts = [
    `🚗 Xe: ${sender.carPlate ?? '(chưa xác định)'}`,
    `👤 Tài xế: ${sender.driver?.name ?? '(chưa có cấu hình)'}`,
    `🕐 Ca: ${SHIFT_LABEL[sender.shift] ?? sender.shift}`,
  ];
  if (!sender.configured) {
    parts.push('');
    parts.push(
      'ℹ️ Hôm nay bạn chưa có ca nào đang hiệu lực. Nhờ admin cấu hình ở portal (tab Cấu hình ca).'
    );
  }
  await ctx.reply(parts.join('\n'));
});

bot.command('today', async (ctx) => {
  const today = normalizeReportDate(new Date());
  const sender = await resolveSender(ctx.from, today);
  if (!sender.carId) {
    await ctx.reply(
      'ℹ️ Hôm nay bạn chưa có ca nào đang hiệu lực nên chưa biết xe nào. Nhờ admin cấu hình ở portal (tab Cấu hình ca).'
    );
    return;
  }
  // Tổng của cả xe trong ngày (gồm cả hai ca).
  const { totals } = await summarize({ from: today, to: today, carId: sender.carId });
  await ctx.reply(
    `📊 Xe ${sender.carPlate} — hôm nay (${formatReportDateVN(today)}):\n` +
      `• Tổng: ${money(totals.tong)}\n` +
      `• Ck: ${money(totals.ck)}\n` +
      `• Xanh: ${money(totals.xanh)} | Ngoài: ${money(totals.ngoai)}\n` +
      `• Số báo cáo: ${totals.count}`
  );
});

// ===== Xử lý ảnh =====
bot.on('message:photo', async (ctx) => {
  try {
    const chat = await resolveChat(String(ctx.chat.id), ctx.chat.title);
    const caption = ctx.message.caption;

    // Lấy ảnh độ phân giải cao nhất
    const photos = ctx.message.photo;
    const largest = photos[photos.length - 1];
    const file = await ctx.api.getFile(largest.file_id);
    const url = `https://api.telegram.org/file/bot${config.telegram.botToken}/${file.file_path}`;
    const res = await fetch(url);
    const buffer = Buffer.from(await res.arrayBuffer());

    await ctx.replyWithChatAction('typing');
    const outcome = await parseMessageImage(buffer, 'image/jpeg', caption);
    if (!outcome) {
      await ctx.reply(
        '⚠️ Chưa bật AI đọc ảnh (thiếu GEMINI_API_KEY) hoặc không đọc được ảnh. Vui lòng gửi báo cáo bằng text.'
      );
      return;
    }

    const reportDate = outcome.report.reportDate ?? normalizeReportDate(new Date());
    const sender = await resolveSender(ctx.from, reportDate);

    const saved = await saveReport({
      parsed: outcome.report,
      source: outcome.source,
      chatId: chat.id,
      carId: sender.carId,
      driverId: sender.driverId,
      shift: sender.shift,
      rawText: caption ?? null,
      imageUrl: url,
      telegramMsgId: String(ctx.message.message_id),
      senderId: sender.telegramUserId,
    });

    await ctx.reply(
      buildConfirmation({
        isUpdate: saved.isUpdate,
        date: reportDate,
        shift: sender.shift,
        carPlate: sender.carPlate,
        driverName: sender.driver?.name,
        ...outcome.report,
        warnings: withConfigHint(saved.warnings, sender.configured),
        source: outcome.source,
      })
    );
  } catch (err) {
    log.error('Lỗi xử lý ảnh:', err);
    await ctx.reply('❌ Có lỗi khi xử lý ảnh. Vui lòng thử lại.');
  }
});

// ===== Xử lý text =====
bot.on('message:text', async (ctx) => {
  const text = ctx.message.text;
  // Bỏ qua lệnh (đã xử lý ở trên)
  if (text.startsWith('/')) return;

  // Chỉ xử lý tin trông giống báo cáo (có số + nhãn hoặc nhiều dòng)
  const looksLikeReport =
    /(\bxanh\b|\bngoài\b|\bngoai\b|\btổng\b|\btong\b|\bck\b|\bvetc\b|\bmđx\b|\bmdx\b)/i.test(
      text
    );
  if (!looksLikeReport) return;

  try {
    const chat = await resolveChat(String(ctx.chat.id), ctx.chat.title);
    const outcome = await parseMessageText(text);
    const reportDate = outcome.report.reportDate ?? normalizeReportDate(new Date());
    const sender = await resolveSender(ctx.from, reportDate);

    const saved = await saveReport({
      parsed: outcome.report,
      source: outcome.source,
      chatId: chat.id,
      carId: sender.carId,
      driverId: sender.driverId,
      shift: sender.shift,
      rawText: text,
      telegramMsgId: String(ctx.message.message_id),
      senderId: sender.telegramUserId,
    });

    await ctx.reply(
      buildConfirmation({
        isUpdate: saved.isUpdate,
        date: reportDate,
        shift: sender.shift,
        carPlate: sender.carPlate,
        driverName: sender.driver?.name,
        ...outcome.report,
        warnings: withConfigHint(saved.warnings, sender.configured),
        source: outcome.source,
      })
    );
  } catch (err) {
    log.error('Lỗi xử lý text:', err);
    await ctx.reply('❌ Có lỗi khi xử lý báo cáo. Vui lòng thử lại.');
  }
});

bot.catch((err) => {
  log.error('Bot error:', err.error);
});

// Khởi động bot ở chế độ polling (dùng khi chạy local, bot kết nối trực tiếp).
export function startPolling() {
  assertBotConfig();
  log.info('Đang khởi động Telegram bot (polling)...');
  bot.start({
    onStart: (info) => log.info(`Bot @${info.username} đã sẵn sàng.`),
  });
}

// Khởi động nếu chạy trực tiếp file này.
if (isMain(import.meta.url)) {
  startPolling();
}
