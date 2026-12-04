// Tạo dữ liệu mẫu để test portal mà chưa cần bot thật.
// Chạy: npm run db:seed

import { PrismaClient } from '@prisma/client';
import { parseWithRegex } from '../src/parser/regexParser.js';
import { normalizeReportDate, makeReportDate } from '../src/lib/date.js';

const prisma = new PrismaClient();

const CARS = ['30A-12345', '30A-23456', '51K-67890'];
const DRIVERS = [
  { name: 'Nguyễn Văn A', shift: 'MORNING' as const },
  { name: 'Trần Văn B', shift: 'EVENING' as const },
  { name: 'Lê Văn C', shift: 'MORNING' as const },
];

function rnd(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function main() {
  console.log('Đang tạo dữ liệu mẫu...');

  // Tạo xe
  const cars = [];
  for (const plate of CARS) {
    cars.push(
      await prisma.car.upsert({
        where: { plate },
        update: {},
        create: { plate },
      })
    );
  }

  // Tạo tài xế
  const drivers = [];
  for (const d of DRIVERS) {
    const existing = await prisma.driver.findFirst({ where: { name: d.name } });
    drivers.push(
      existing ?? (await prisma.driver.create({ data: { name: d.name } }))
    );
  }

  // Tạo báo cáo 7 ngày gần nhất cho mỗi cặp xe-tài xế
  const today = new Date();
  for (let i = 0; i < 3; i++) {
    const car = cars[i];
    const driver = drivers[i];
    const shift = DRIVERS[i].shift;

    for (let d = 0; d < 7; d++) {
      const date = makeReportDate(
        today.getUTCFullYear(),
        today.getUTCMonth() + 1,
        today.getUTCDate() - d
      );
      const xanh = rnd(600, 1400);
      const ngoai = rnd(0, 400);
      const vetc = rnd(0, 120);
      const tong = xanh + ngoai;
      const ck = Math.round(tong * 0.92);
      const mdx = rnd(100, 250);

      await prisma.dailyReport.upsert({
        where: {
          uniq_report: {
            reportDate: date,
            carId: car.id,
            driverId: driver.id,
            shift,
          },
        },
        update: {},
        create: {
          reportDate: date,
          shift,
          xanh,
          ngoai,
          vetc,
          chuyen: rnd(8, 22),
          tong,
          ck,
          mdx,
          carId: car.id,
          driverId: driver.id,
          status: 'PARSED',
          parseSource: 'MANUAL',
          rawText: '[dữ liệu mẫu]',
        },
      });
    }
  }

  const count = await prisma.dailyReport.count();
  console.log(`Xong. Tổng số báo cáo trong DB: ${count}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
