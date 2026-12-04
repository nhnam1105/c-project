// Kiểm tra một module ESM có phải là file được chạy trực tiếp không.
// Xử lý đúng khác biệt đường dẫn Windows (file:///D:/...) vs Unix.
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function isMain(importMetaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const modulePath = path.resolve(fileURLToPath(importMetaUrl));
    const entryPath = path.resolve(entry);
    return modulePath === entryPath;
  } catch {
    return false;
  }
}
