-- CreateEnum
CREATE TYPE "Shift" AS ENUM ('MORNING', 'EVENING', 'FULL');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('PENDING', 'PARSED', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "ParseSource" AS ENUM ('REGEX', 'AI_TEXT', 'AI_IMAGE', 'MANUAL');

-- CreateTable
CREATE TABLE "Car" (
    "id" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "name" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Car_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Driver" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "telegramId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramChat" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "title" TEXT,
    "shift" "Shift" NOT NULL DEFAULT 'FULL',
    "carId" TEXT,
    "driverId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReport" (
    "id" TEXT NOT NULL,
    "reportDate" TIMESTAMP(3) NOT NULL,
    "shift" "Shift" NOT NULL DEFAULT 'FULL',
    "xanh" INTEGER NOT NULL DEFAULT 0,
    "ngoai" INTEGER NOT NULL DEFAULT 0,
    "vetc" INTEGER NOT NULL DEFAULT 0,
    "chuyen" INTEGER,
    "tong" INTEGER NOT NULL DEFAULT 0,
    "ck" INTEGER NOT NULL DEFAULT 0,
    "mdx" INTEGER NOT NULL DEFAULT 0,
    "carId" TEXT,
    "driverId" TEXT,
    "chatId" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'PARSED',
    "parseSource" "ParseSource" NOT NULL DEFAULT 'REGEX',
    "rawText" TEXT,
    "imageUrl" TEXT,
    "parseNote" TEXT,
    "telegramMsgId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Car_plate_key" ON "Car"("plate");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramChat_chatId_key" ON "TelegramChat"("chatId");

-- CreateIndex
CREATE INDEX "DailyReport_reportDate_idx" ON "DailyReport"("reportDate");

-- CreateIndex
CREATE INDEX "DailyReport_carId_idx" ON "DailyReport"("carId");

-- CreateIndex
CREATE INDEX "DailyReport_driverId_idx" ON "DailyReport"("driverId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReport_reportDate_carId_driverId_shift_key" ON "DailyReport"("reportDate", "carId", "driverId", "shift");

-- AddForeignKey
ALTER TABLE "TelegramChat" ADD CONSTRAINT "TelegramChat_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramChat" ADD CONSTRAINT "TelegramChat_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "TelegramChat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
