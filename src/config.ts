import dotenv from 'dotenv';

// .env.local (do `neon env pull` tạo ra) được ưu tiên trước .env
dotenv.config({ path: ['.env.local', '.env'] });

function parseIds(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'file:./dev.db',

  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
    adminIds: parseIds(process.env.ADMIN_TELEGRAM_IDS),
    // Chế độ nhận cập nhật: 'polling' (chạy local) hoặc 'webhook' (Cloud Run).
    mode: (process.env.TELEGRAM_MODE ?? 'polling').toLowerCase() as
      | 'polling'
      | 'webhook',
    // URL công khai của Cloud Run (vd https://xxx.run.app). Chỉ cần cho webhook.
    webhookUrl: process.env.WEBHOOK_URL ?? '',
    // Chuỗi bí mật xác thực webhook đến từ Telegram.
    webhookSecret: process.env.WEBHOOK_SECRET ?? '',
  },

  ai: {
    enabled: (process.env.AI_ENABLED ?? 'true').toLowerCase() === 'true',
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    geminiModel: process.env.GEMINI_MODEL ?? 'gemini-3.8-flash',
  },

  server: {
    port: Number(process.env.PORT ?? 3000),
    portalPassword: process.env.PORTAL_PASSWORD ?? '',
  },

  tz: process.env.TZ ?? 'Asia/Ho_Chi_Minh',
};

export function assertBotConfig() {
  if (!config.telegram.botToken) {
    throw new Error(
      'Thiếu TELEGRAM_BOT_TOKEN trong .env. Lấy token từ @BotFather rồi điền vào.'
    );
  }
}
