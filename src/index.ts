// Entry point: chạy portal server, và bot Telegram theo chế độ cấu hình.
//   - TELEGRAM_MODE=polling (mặc định): bot kết nối trực tiếp (chạy local).
//   - TELEGRAM_MODE=webhook: bot nhận qua HTTP (Cloud Run), webhook đăng ký ở server.

import { config } from './config.js';
import { log } from './lib/logger.js';
import { startServer } from './server/index.js';

async function main() {
  // Luôn chạy portal (đã gắn sẵn route webhook nếu mode=webhook).
  startServer();

  if (!config.telegram.botToken) {
    log.warn(
      'Chưa có TELEGRAM_BOT_TOKEN — chỉ chạy portal. Điền token vào .env để bật bot.'
    );
    return;
  }

  if (config.telegram.mode === 'webhook') {
    // Webhook đã được đăng ký trong Express. Đặt URL với Telegram nếu có WEBHOOK_URL.
    if (config.telegram.webhookUrl) {
      try {
        const { setWebhook } = await import('./bot/webhook.js');
        await setWebhook();
      } catch (err) {
        log.error('Không đặt được webhook:', err);
      }
    } else {
      log.warn(
        'TELEGRAM_MODE=webhook nhưng thiếu WEBHOOK_URL — webhook chưa được đăng ký với Telegram.'
      );
    }
  } else {
    // Chế độ polling (local).
    const { startPolling } = await import('./bot/index.js');
    startPolling();
  }
}

main().catch((err) => {
  log.error('Lỗi khởi động:', err);
  process.exit(1);
});
