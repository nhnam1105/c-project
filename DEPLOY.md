# Hướng dẫn deploy lên Google Cloud Run + Neon (miễn phí/giá rẻ)

Kiến trúc: **Cloud Run** (chạy app, có HTTPS URL sẵn — không cần tên miền) +
**Neon Postgres** (database miễn phí) + **Telegram webhook**.

```
Tài xế (Telegram)
   │  (Telegram gọi webhook qua HTTPS)
   ▼
Cloud Run  ──►  Portal web (https://xxx.run.app)
   │
   ▼
Neon Postgres (database)
```

> Ước tính chi phí: với ~20 tài xế, vài chục tin/ngày → **gần như miễn phí**
> (Cloud Run free tier + Neon free tier). Chỉ phát sinh phí AI khi gọi Gemini (có free tier).

---

## Chuẩn bị (1 lần)

Cần cài sẵn trên máy:
- **gcloud CLI**: https://cloud.google.com/sdk/docs/install
- Tài khoản GCP đã bật billing (vẫn trong free tier thì không mất tiền).
- Token bot Telegram (từ [@BotFather](https://t.me/BotFather)).

---

## Bước 1 — Tạo database Neon

1. Vào https://neon.tech → đăng ký (miễn phí) → **Create project**.
2. Chọn region gần (vd Singapore).
3. Copy **Connection string** dạng:
   ```
   postgresql://user:pass@ep-xxx.ap-southeast-1.aws.neon.tech/dbname?sslmode=require
   ```
   Giữ lại, sẽ dùng làm `DATABASE_URL`.

> Neon cấp 2 URL: **pooled** (host có `-pooler`) và **unpooled**. Dùng **pooled**
> cho `DATABASE_URL` của app trên Cloud Run; dùng **unpooled** khi chạy
> `npm run db:deploy` (migrate). Nếu dùng `neon init`/`neon deploy`, hai giá trị
> này được ghi sẵn vào `.env.local` (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`).

---

## Bước 2 — Tạo bảng (migrate) lên Neon

Trên máy bạn, đặt tạm biến môi trường rồi chạy migrate:

```powershell
# PowerShell
$env:DATABASE_URL="postgresql://...neon.../dbname?sslmode=require"
npm run db:generate
npm run db:migrate        # lần đầu: đặt tên migration là "init"
```

Lệnh này tạo toàn bộ bảng trong Neon. (Tuỳ chọn) đổ dữ liệu mẫu để xem thử:

```powershell
npm run db:seed
```

---

## Bước 3 — Tạo project & bật API trên GCP

```powershell
gcloud auth login
gcloud config set project <PROJECT_ID>

gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com
```

Lưu các giá trị bí mật vào **Secret Manager** (không để lộ trong cấu hình service):

```powershell
# Mỗi lệnh: thay <...> bằng giá trị thật. --data-file=- đọc từ stdin.
"<DATABASE_URL>"       | gcloud secrets create DATABASE_URL       --data-file=-
"<token-bot>"          | gcloud secrets create TELEGRAM_BOT_TOKEN --data-file=-
"<key-gemini>"         | gcloud secrets create GEMINI_API_KEY     --data-file=-
"<chuoi-bi-mat-tu-dat>" | gcloud secrets create WEBHOOK_SECRET    --data-file=-
"<mat-khau-portal>"    | gcloud secrets create PORTAL_PASSWORD    --data-file=-

# Cho phép Cloud Run đọc secret (service account mặc định của Compute Engine)
$PROJECT_NUMBER = gcloud projects describe (gcloud config get-value project) --format="value(projectNumber)"
foreach ($s in "DATABASE_URL","TELEGRAM_BOT_TOKEN","GEMINI_API_KEY","WEBHOOK_SECRET","PORTAL_PASSWORD") {
  gcloud secrets add-iam-policy-binding $s `
    --member "serviceAccount:$PROJECT_NUMBER-compute@developer.gserviceaccount.com" `
    --role roles/secretmanager.secretAccessor
}
```

---

## Bước 4 — Deploy lên Cloud Run

Cloud Run tự build từ Dockerfile. Chạy ở thư mục dự án:

```powershell
gcloud run deploy driver-cashflow `
  --source . `
  --region asia-southeast1 `
  --allow-unauthenticated `
  --min-instances 0 `
  --max-instances 1 `
  --memory 512Mi `
  --cpu 1 `
  --set-env-vars "TELEGRAM_MODE=webhook,TZ=Asia/Ho_Chi_Minh,AI_ENABLED=true,GEMINI_MODEL=gemini-3.8-flash" `
  --set-secrets "DATABASE_URL=DATABASE_URL:latest,TELEGRAM_BOT_TOKEN=TELEGRAM_BOT_TOKEN:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest,WEBHOOK_SECRET=WEBHOOK_SECRET:latest,PORTAL_PASSWORD=PORTAL_PASSWORD:latest"
```

- `--min-instances 0`: không có request thì tắt → **không tốn tiền khi rảnh**.
- Dấu `` ` `` cuối dòng là nối dòng trong PowerShell.
- Nếu chuỗi có ký tự đặc biệt (`,`), bọc trong dấu nháy như trên.

Sau khi xong, gcloud in ra **Service URL**, ví dụ:
```
https://driver-cashflow-xxxxx-as.a.run.app
```
Mở URL này là thấy portal (sẽ hỏi mật khẩu nếu đặt `PORTAL_PASSWORD`).

---

## Bước 5 — Gắn URL vào webhook & đăng ký với Telegram

Cập nhật biến `WEBHOOK_URL` bằng chính Service URL, rồi deploy lại (nhanh):

```powershell
gcloud run services update driver-cashflow `
  --region asia-southeast1 `
  --update-env-vars "WEBHOOK_URL=https://driver-cashflow-xxxxx-as.a.run.app"
```

Khi app khởi động với `WEBHOOK_URL`, nó **tự đăng ký webhook** với Telegram
(xem log Cloud Run: "Đã đặt webhook: ...").

> Kiểm tra: nhắn `/start` cho bot trong một nhóm. Nếu bot trả lời là OK.

---

## Bước 6 — Thêm bot vào nhóm tài xế

1. Thêm bot vào nhóm (tên nhóm tuỳ ý, vd để biển số xe). Tắt Group Privacy của bot
   trong @BotFather rồi thêm lại bot vào nhóm.
2. Vào portal → tab **Cấu hình ca**, nhập từng lái xe: tên, biển số, Telegram ID, ca,
   từ ngày / đến ngày. Lái xe gõ `/id` trong nhóm để biết Telegram ID.
3. Tài xế gửi báo cáo theo cú pháp (hoặc ảnh). Bot tra cấu hình theo Telegram ID +
   ngày báo cáo, ghi nhận và phản hồi.

---

## Cập nhật code sau này

Chỉ cần deploy lại:

```powershell
gcloud run deploy driver-cashflow --source . --region asia-southeast1
```

Nếu đổi schema database, chạy migrate lên Neon trước:

```powershell
$env:DATABASE_URL="postgresql://...neon..."
npm run db:deploy
```

---

## Mẹo tiết kiệm & lưu ý

- **Chi phí ~0**: `min-instances 0` + Neon free. Chỉ trả tiền AI (Gemini) theo lượt.
- **Lạnh (cold start)**: khi rảnh lâu, request đầu tiên chậm vài giây — chấp nhận được.
- **Chưa có tên miền vẫn chạy tốt**: Cloud Run cấp sẵn HTTPS URL. Muốn tên miền
  riêng thì map domain sau trong Cloud Run → "Manage custom domains".
- **Bảo mật**: `WEBHOOK_SECRET` chặn người lạ gọi webhook giả; `PORTAL_PASSWORD`
  bảo vệ trang xem báo cáo.
- **Xem log**: `gcloud run services logs read driver-cashflow --region asia-southeast1`.

---

## Chạy lại ở local (dev)

Local vẫn dùng được, chỉ cần `.env` có `DATABASE_URL` trỏ Neon và
`TELEGRAM_MODE=polling` (bot kết nối trực tiếp, không cần webhook):

```powershell
npm run dev
```

> Lưu ý: nếu laptop bị chặn Telegram, bot polling ở local sẽ không nhận được tin —
> nhưng trên Cloud Run (webhook) thì vẫn chạy bình thường.
