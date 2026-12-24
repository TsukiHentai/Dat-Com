# Develop Guild — CƠM TRƯA 365

Tài liệu vận hành cho AI agent và developer tiếp quản dự án. Mục tiêu là sửa lỗi và triển khai được mà không ảnh hưởng các webapp khác trên server.

## 1. Vận hành

- Repository: `https://github.com/TsukiHentai/Dat-Com.git`
- Nhánh: `main`
- Server: Ubuntu server nội bộ (địa chỉ cấu hình riêng, không ghi trong repository public)
- Thư mục server: `<APP_DIR>`
- PM2 process: `dat-com`
- Port riêng: `3020` (`3000` và `3010` thuộc app khác)
- Database production: PGlite tại `<DATA_DIR>/comtrua-365`
- Database production nằm ngoài repository/build; deploy không được xóa hoặc reset thư mục này.

Quy trình: sửa code → chạy checks → commit/push `main` → `auto-sync.cjs` phát hiện trong tối đa 15 giây → `deploy.sh` → build → reload riêng `dat-com`.

## 2. Cấu trúc source

```text
app/page.tsx                 Giao diện đặt cơm
app/api/action/route.ts      API transaction dùng chung
lib/db.ts                    PostgreSQL thật hoặc PGlite fallback
lib/domain.ts                Parser menu Zalo và nghiệp vụ tổng tiền
db/001_init.sql              Schema, index, unique constraints, RLS
db/002_schedule_audit.sql    Lịch mua cơm và audit log append-only
scripts/migrate.ts           Migration thủ công khi dùng PostgreSQL
lib/calendar.ts              Ngày/tuần theo múi giờ Asia/Ho_Chi_Minh
tests/                       Unit test parser và database constraints
ecosystem.config.cjs         PM2 process dat-com, PORT=3020
deploy.sh                    Pull/build/reload chỉ app này
auto-sync.cjs                Poll GitHub main mỗi 15 giây
```

## 3. Database và data flow

Browser → Next.js `/api/action` → PostgreSQL hoặc PGlite.

Khi có `DATABASE_URL`, `lib/db.ts` dùng PostgreSQL. Khi không có biến này, server dùng PGlite tại `.data/comtrua-365` và tự chạy schema lần đầu. Production đặt `COMTRUA_DATA_DIR` tới một thư mục dữ liệu riêng ngoài repository/build. Không đưa database key vào client.

Request thay đổi dữ liệu chạy transaction và khóa dòng singleton trong `groups`; unique constraints ngăn menu/order/phân công trùng. Group UUID chỉ là chi tiết kỹ thuật nội bộ, không hiển thị hay yêu cầu nhập.

`pickup_assignments` là lịch phân công tương lai/thủ công, không ghi đè `pickup_history` cũ. Một dòng tương ứng một người trong một ngày; `version` dùng optimistic concurrency để thiết bị cũ không ghi đè trạng thái trả tiền mới. Thêm trùng người/ngày trả lỗi rõ ràng; các thao tác trả tiền/xóa yêu cầu đúng version. Lịch tuần tính theo Asia/Ho_Chi_Minh.

Trong trình sửa menu, trường loại món của một món đã lưu (`menu_items.id`) là lựa chọn rõ ràng mới nhất và được ưu tiên hơn cấu hình kho món cũ. Món mới phân tích từ Zalo vẫn kế thừa cấu hình đã có. Lưu một thay đổi trong kho món sẽ đồng bộ loại, giá, mua lẻ và ảnh tới menu từ hôm nay trở đi theo khóa tên `fold()`; snapshot món/giá trong đơn đã đặt không bị sửa. UI giữ các thay đổi chưa lưu trong kho món khi polling trạng thái 4 giây chạy.

`activity_logs` ghi mỗi mutation cùng metadata an toàn trong cùng transaction; request lỗi được ghi outcome `rejected` sau khi transaction rollback. Bảng có trigger chặn UPDATE/DELETE. Không ghi ảnh/base64, mật khẩu, cookie, ghi chú đơn hoặc UA thô. `actor_label` ghi rõ phiên nhóm chưa xác định vì hiện app không có đăng nhập cá nhân. Device label chỉ phân loại thiết bị, trình duyệt và OS; web không thể đọc hostname thật. IP chỉ đọc từ `CF-Connecting-IP` khi `TRUST_PROXY=cloudflare`, hoặc `X-Real-IP` khi `TRUST_PROXY=real-ip`; không tin `X-Forwarded-For` do client gửi.

Nhật ký chi tiết/IP chỉ trả qua API khi trình duyệt có cookie HMAC hợp lệ. Để mở tab Nhật ký trên server, cấu hình `COMTRUA_AUDIT_PASSWORD` tối thiểu 16 ký tự trong môi trường runtime/PM2, không commit giá trị đó. Nếu dùng Cloudflare Tunnel đặt `TRUST_PROXY=cloudflare`; nếu không đặt thì IP được lưu là null. Không có thông tin đăng nhập cá nhân, nên audit không thể gán thao tác cho một thành viên cụ thể.

## 4. Local development

```powershell
npm ci
npm run dev
```

Không cần PostgreSQL cho local. Nếu muốn dùng PostgreSQL thật, tạo `.env.local` từ `.env.example`, đặt `DATABASE_URL`, rồi chạy `npm run db:migrate`.

Checks trước push:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

`deploy.sh` áp dụng migration idempotent sau `npm ci`, trước build. Việc thêm schema không chuyển/điền lại dữ liệu legacy. Giữ `pickup_history` và `spin_history` để xem lịch sử cũ, nhưng giao diện và action API `spin` đã bị bỏ.

## 5. Deployment Ubuntu

Lần đầu:

```bash
cd <PARENT_DIR>
git clone https://github.com/TsukiHentai/Dat-Com.git Dat-Com
cd Dat-Com
npm ci
npm run build
pm2 start ecosystem.config.cjs
pm2 start auto-sync.cjs --name dat-com-auto-sync
pm2 save
```

`deploy.sh` chỉ thao tác trong thư mục app và chỉ reload process `dat-com`. Không chạy `pm2 restart all`, không dùng `pkill node`, không reset repository khác.

Kiểm tra:

```bash
pm2 status
pm2 logs dat-com --lines 100
curl -I http://127.0.0.1:3020
```

Truy cập LAN tại địa chỉ/hostname nội bộ đã cấu hình, cổng 3020. Nếu thêm reverse proxy, tạo location riêng trỏ port 3020.

## 6. Git rules

- Không commit `.env`, `.data`, `.next`, `node_modules` hoặc token.
- Không sửa remote/repository của Hanzi hoặc Learn-Chinenes.
- Không force push trừ khi được yêu cầu rõ ràng.
- Commit nhỏ, chạy đủ checks trước push.
- Khi deploy fail, xem `pm2 logs dat-com-auto-sync` và `pm2 logs dat-com`; giữ bản đang chạy nếu build mới thất bại.

## 7. Backup

PGlite production nằm trong `<DATA_DIR>`; `git reset --hard` và build standalone không ảnh hưởng thư mục này. Không xóa thư mục dữ liệu hoặc backup nếu chưa xác nhận.

Với PostgreSQL:

```bash
pg_dump --dbname="$DATABASE_URL" --format=custom --file=comtrua.backup
pg_restore --dbname="$RESTORE_DATABASE_URL" --no-owner --no-acl comtrua.backup
```

## 8. Giới hạn hiện tại

Realtime hiện dùng polling 4 giây. Không có tài khoản thành viên; tên là lựa chọn nội bộ. PGlite phù hợp nhóm nhỏ và server đơn; nếu tải tăng, chuyển `DATABASE_URL` sang PostgreSQL/Supabase.
