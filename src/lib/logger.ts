// Logger đơn giản, có timestamp theo giờ VN.
import dayjs from 'dayjs';

function ts() {
  return dayjs().format('YYYY-MM-DD HH:mm:ss');
}

export const log = {
  info: (...args: unknown[]) => console.log(`[${ts()}] [INFO]`, ...args),
  warn: (...args: unknown[]) => console.warn(`[${ts()}] [WARN]`, ...args),
  error: (...args: unknown[]) => console.error(`[${ts()}] [ERROR]`, ...args),
  debug: (...args: unknown[]) => console.log(`[${ts()}] [DEBUG]`, ...args),
};
