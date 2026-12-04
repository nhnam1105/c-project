// Sinh file Excel mẫu để kiểm tra: npx tsx src/services/excelService.test.ts
import { buildExcelBuffer } from './excelService.js';
import { writeFile } from 'node:fs/promises';

const buffer = await buildExcelBuffer({});
await writeFile('exports/test-export.xlsx', buffer);
console.log(`Đã ghi exports/test-export.xlsx (${buffer.length} bytes)`);
