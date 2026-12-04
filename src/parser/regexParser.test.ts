// Chạy nhanh: npx tsx src/parser/regexParser.test.ts
import { parseWithRegex } from './regexParser.js';
import { formatReportDate } from '../lib/date.js';

const samples: { label: string; text: string }[] = [
  {
    label: 'Tin nhắn mẫu gốc',
    text: `20-11
Xanh: 900
Ngoài: 0
VETC: 50
Chuyến: 
Tổng: 900
Ck: 850
MĐX: 162`,
  },
  {
    label: 'Có số chuyến + tổng khớp',
    text: `25/11
Xanh: 1200
Ngoài: 300
VETC: 80
Chuyến: 18
Tổng: 1500
Ck: 1400
MĐX: 210`,
  },
  {
    label: 'Không dấu, hậu tố k',
    text: `3-12
xanh: 900k
ngoai: 0
vetc: 50k
tong: 900k
ck: 850k
mdx: 162`,
  },
  {
    label: 'Tổng không khớp (cảnh báo)',
    text: `4-12
Xanh: 900
Ngoài: 100
Tổng: 900
Ck: 850`,
  },
];

for (const s of samples) {
  console.log('\n===', s.label, '===');
  const r = parseWithRegex(s.text);
  console.log({
    reportDate: r.reportDate ? formatReportDate(r.reportDate) : null,
    xanh: r.xanh,
    ngoai: r.ngoai,
    vetc: r.vetc,
    chuyen: r.chuyen,
    tong: r.tong,
    ck: r.ck,
    mdx: r.mdx,
    confident: r.confident,
  });
  if (r.warnings.length) console.log('  warnings:', r.warnings);
}
