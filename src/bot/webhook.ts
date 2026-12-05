// Tích hợp webhook Telegram vào Express (dùng khi deploy Cloud Run).
//
// Telegram gửi POST tới /webhook/<token-path>. Ta xác thực bằng header bí mật
// rồi chuyển cho grammy xử lý. Khác với polling, webhook không giữ kết nối
// thường trực nên hợp với môi trường serverless.

import express, { type Express } from 'express';
import { webhookCallback } from 'grammy';
import { bot } from './index.js';
import { config } from '../config.js';
import { log } from '../lib/logger.js';

// Đường dẫn webhook dùng token làm bí mật (không lộ ra ngoài log thường).
export function webhookPath(): string {
  const token = config.telegram.botToken;
  return `/webhook/${token}`;
}

export function registerWebhook(app: Express) {
  if (config.telegram.mode !== 'webhook') return;
  if (!config.telegram.botToken) {
    log.warn('TELEGRAM_MODE=webhook nhưng thiếu TELEGRAM_BOT_TOKEN — bỏ qua.');
    return;
  }

  const path = webhookPath();
  // grammy cần body JSON đã parse cho đúng route này.
  app.post(
    path,
    express.json(),
    webhookCallback(bot, 'express', {
      secretToken: config.telegram.webhookSecret || undefined,
    })
  );
  log.info('Webhook Telegram đã đăng ký tại /webhook/<token>');
}

// Đăng ký URL webhook với Telegram (gọi 1 lần sau khi deploy).
// Cloud Run cung cấp WEBHOOK_URL; ta ghép với webhookPath.
export async function setWebhook() {
  if (!config.telegram.botToken) {
    throw new Error('Thiếu TELEGRAM_BOT_TOKEN.');
  }
  if (!config.telegram.webhookUrl) {
    throw new Error('Thiếu WEBHOOK_URL (URL công khai của Cloud Run).');
  }
  const url = config.telegram.webhookUrl.replace(/\/$/, '') + webhookPath();
  await bot.api.setWebhook(url, {
    secret_token: config.telegram.webhookSecret || undefined,
  });
  log.info(`Đã đặt webhook: ${config.telegram.webhookUrl.replace(/\/$/, '')}/webhook/<token>`);
}
