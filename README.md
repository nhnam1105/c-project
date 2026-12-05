# Hệ thống quản lý dòng tiền tài xế

Nhận báo cáo doanh thu hàng ngày của tài xế qua **Telegram** (text hoặc ảnh),
tự động bóc tách, lưu vào database, xem trên **portal web** và **xuất Excel**.

Phù hợp mô hình: nhiều xe, mỗi xe có thể 2 ca (sáng/tối), tài xế linh hoạt đổi xe/ca.

---

## Tính năng

- **Bot Telegram** nhận tin nhắn báo cáo theo cú pháp, phản hồi xác nhận.
- **Bóc tách hybrid**: regex trước (nhanh, miễn phí); dùng **AI (Google Gemini)**
  khi tin nhắn lạ hoặc là **ảnh chụp màn hình**.
- **Nhận diện xe, tài xế & ca** theo **Telegram ID người gửi** + ngày báo cáo, dựa trên
  tab **Cấu hình ca** (admin nhập tay, có thêm/sửa/xoá). Một nhóm có thể có nhiều lái xe.
- **Database** (SQLite khi dev, chuyển Postgres khi deploy) qua Prisma.
- **Portal web**: lọc theo ngày / xe / tài xế / trạng thái, xem tổng hợp, **xuất Excel**.
- **Chống trùng**: mỗi (ngày + xe + tài xế + ca) chỉ một bản ghi; gửi lại sẽ cập nhật.

---

## Cú pháp báo cáo của tài xế

```
20-11
Xanh: 900
Ngoài: 0
VETC: 50
Chuyến:
Tổng: 900
Ck: 850
MĐX: 162
```

| Trường   | Ý nghĩa                                   |
| -------- | ----------------------------------------- |
| `20-11`  | Ngày báo cáo (20/11). Chấp nhận `20/11`, `20-11-2026`. |
| `Xanh`   | Doanh thu nền tảng XanhSM/GreenSM          |
| `Ngoài`  | Doanh thu khách bắt ngoài                  |
| `VETC`   | Phí thu phí đường bộ ETC/VETC              |
| `Chuyến` | Số chuyến (có thể để trống)                |
| `Tổng`   | Tổng doanh thu                            |
| `Ck`     | Số tiền tài xế chuyển khoản cho chủ xe     |
| `MĐX`    | Ưu đãi chương trình Mùa Đông Xanh          |

> Số tiền đơn vị **nghìn đồng** (giữ nguyên như tài xế nhắn). Hỗ trợ `900k`, `1tr2`...
> Tin nhắn không dấu (`xanh`, `ngoai`, `tong`...) vẫn đọc được.
> Có thể gửi **ảnh chụp màn hình** doanh thu — AI sẽ tự đọc (cần bật Gemini).

---

## Cài đặt

```bash
npm install
cp .env.example .env    # Windows: Copy-Item .env.example .env
```

Database dùng **PostgreSQL**. Cách nhanh nhất: tạo một DB miễn phí trên
[Neon](https://neon.tech), copy connection string vào `DATABASE_URL` trong `.env`,
rồi khởi tạo bảng:

```bash
npm run db:generate
npm run db:migrate      # lần đầu đặt tên "init"
npm run db:seed         # (tuỳ chọn) tạo dữ liệu mẫu để xem portal
```

### Cấu hình `.env`

| Biến                  | Bắt buộc | Mô tả |
| --------------------- | -------- | ----- |
| `DATABASE_URL`        | **Có** | Chuỗi kết nối Postgres (Neon) |
| `TELEGRAM_BOT_TOKEN`  | Để chạy bot | Token từ [@BotFather](https://t.me/BotFather) |
| `TELEGRAM_MODE`       | Không | `polling` (local) hoặc `webhook` (Cloud Run). Mặc định `polling` |
| `GEMINI_API_KEY`      | Để đọc ảnh / tin lạ | Lấy tại https://aistudio.google.com/apikey |
| `AI_ENABLED`          | Không | `true`/`false` – tắt để chỉ dùng regex |
| `PORT`                | Không | Cổng portal (mặc định 3000) |
| `PORTAL_PASSWORD`     | Không | Đặt mật khẩu để bảo vệ portal (Basic Auth) |
| `ADMIN_TELEGRAM_IDS`  | Không | ID Telegram của chủ xe |

> **Deploy lên cloud**: xem hướng dẫn chi tiết trong [`DEPLOY.md`](./DEPLOY.md)
> (Google Cloud Run + Neon, gần như miễn phí, không cần tên miền).

---

## Chạy

```bash
# Chạy cả bot + portal
npm run dev

# Chỉ chạy portal (xem báo cáo, xuất Excel)
npx tsx src/server/index.ts

# Chỉ chạy bot
npm run bot:dev
```

Portal: http://localhost:3000

---

## Thiết lập Telegram

1. Tạo bot với [@BotFather](https://t.me/BotFather), lấy token, điền vào `.env`.
2. Tạo **nhóm chat** cho mỗi xe và thêm bot vào nhóm. Tên nhóm tuỳ ý (nên để biển
   số cho dễ nhìn) — bot **không** đọc tên nhóm để biết xe/tài xế/ca.
   Tắt Group Privacy của bot trong @BotFather để bot đọc được tin nhắn thường.
3. Trên portal, vào tab **Cấu hình ca** và nhập cho từng lái xe: tên, biển số xe,
   **Telegram ID**, ca (sáng/tối/cả ngày), từ ngày, đến ngày (trống = chưa kết thúc).
   Lái xe gõ `/id` trong nhóm để biết Telegram ID của mình.
4. Tài xế gửi báo cáo theo cú pháp (hoặc ảnh). Bot tra cấu hình theo Telegram ID của
   người gửi và ngày trong báo cáo, rồi phản hồi xác nhận. Người chưa có cấu hình
   hiệu lực cho ngày đó: báo cáo ở trạng thái "Chờ gán" và tự được gán lại khi admin
   thêm cấu hình.

Mỗi Telegram ID chỉ có một cấu hình hiệu lực tại một thời điểm (không cho trùng
khoảng ngày).

Lệnh trong nhóm: `/me` (xe/tài xế/ca của bạn), `/today` (tổng hôm nay của xe bạn
đang chạy), `/id` (Telegram ID của bạn), `/help`.

---

## Xuất Excel

- Trên portal: bấm **Xuất Excel** (theo bộ lọc hiện tại).
- Qua API: `GET /api/export.xlsx?from=2026-11-01&to=2026-11-30&carId=...`

File xuất ra là **workbook quản lý đầy đủ 6 sheet có công thức tự tính**, giống
hệt mẫu của chủ xe:

| Sheet | Nội dung |
| ----- | -------- |
| **Hướng dẫn** | Cách sử dụng workbook |
| **Tổng hợp** | Tổng hợp theo tháng, theo xe: doanh thu, chia chủ xe/tài xế, lãi ròng |
| **Danh mục xe** | Biển số, tài xế ca ngày/đêm, tỷ lệ chia (mặc định 50/50) |
| **Tổng kết lái xe** | Tiền công từng tài xế để trả cuối tháng |
| **Lệnh hàng ngày** | Dữ liệu từ DB đổ vào đây (mỗi dòng = 1 ca/xe/ngày) |
| **Chi phí sửa chữa** | Bảng trống để nhập chi phí sửa (chủ xe chịu) |

Ánh xạ dữ liệu (DB → Excel): `Xanh`→DT app, `Ngoài`→khách vẫy, `VETC`→cầu đường
không khách, `Ck`→đã chuyển khoản, `MĐX`→thưởng Mùa đông xanh.

> **Đơn vị tiền**: DB lưu nghìn đồng (900), export **nhân 1000** ra VNĐ đầy đủ
> (900.000) cho khớp với mẫu. Trên sheet "Tổng hợp", đổi ô **B2** (ngày đầu tháng)
> để xem số liệu của tháng khác.

---

## Chuyển sang Postgres khi deploy

1. Sửa `prisma/schema.prisma`: đổi `provider = "postgresql"`.
2. Đặt `DATABASE_URL="postgresql://user:pass@host:5432/db"` trong `.env`.
3. `npm run db:migrate`.

Code không đổi vì dùng Prisma.

---

## Cấu trúc dự án

```
prisma/
  schema.prisma        # Mô hình dữ liệu (Car, Driver, TelegramChat, DailyReport)
  seed.ts              # Dữ liệu mẫu
src/
  config.ts            # Đọc .env
  index.ts             # Entry point: chạy bot + portal
  lib/                 # prisma, logger, date, isMain
  parser/              # Bóc tách tin nhắn (regex + AI, hybrid)
  services/            # chatService, reportService, excelService
  bot/                 # Telegram bot
  server/              # API + portal web (public/)
```

---

## Ghi chú

- Đơn vị tiền toàn hệ thống là **nghìn đồng** (900 = 900.000đ), đúng như tài xế nhắn.
- Báo cáo parse không chắc chắn được đánh dấu **Cần kiểm tra** trên portal (di chuột
  vào nhãn để xem lý do).
- Chưa gán được xe/tài xế thì báo cáo ở trạng thái **Chờ gán xe/TX** nhưng vẫn lưu đủ số liệu.
```
