// Chạy: npx tsx src/services/chatService.test.ts
import { parseChatTitle } from './chatService.js';

const titles = [
  '30A-12345 - Nguyễn Văn A',
  '51K-678.90 - Trần B - Ca sáng',
  '29A12345 - Lê C - Ca tối',
  'Xe 30A 123.45 - Phạm D',
  'Nhóm không có biển số',
];

for (const t of titles) {
  console.log(`"${t}"`);
  console.log('  ->', parseChatTitle(t));
}
