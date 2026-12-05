// Chạy: npx tsx src/services/chatService.test.ts
import { normalizePlate } from './chatService.js';

const cases: [string, string | null][] = [
  ['30A-12345', '30A-12345'],
  ['51k 678.90', '51K-67890'],
  ['29A12345', '29A-12345'],
  ['29b 634.27', '29B-63427'],
  ['  30a-123.45  ', '30A-12345'],
  ['xyz', null],
  ['Xe 30A-12345 của anh A', null],
];

let failed = 0;
for (const [input, expected] of cases) {
  const got = normalizePlate(input);
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} "${input}" -> ${got} (expected ${expected})`);
}
process.exit(failed ? 1 : 0);
