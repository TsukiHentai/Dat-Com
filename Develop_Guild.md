# Develop Guild — CƠM TRƯA 365

Tài liệu vận hành cho AI agent và developer tiếp quản dự án. Mục tiêu là sửa lỗi và triển khai được mà không ảnh hưởng các webapp khác trên server.

## 1. Vận hành

- Repository: `https://github.com/TsukiHentai/Dat-Com.git`
- Nhánh: `main`
- Server: Ubuntu `192.168.100.30`
- Thư mục server: `/home/chineses/Dat-Com`
- PM2 process: `dat-com`
- Port riêng: `3020` (`3000` và `3010` thuộc app khác)
- Database production: PGlite tại `/home/chineses/Dat-Com-data/comtrua-365`
- Database production nằm ngoài repository/build; deploy không được xóa hoặc reset thư mục này.

Quy trình: sửa code → chạy checks → commit/push `main` → `auto-sync.cjs` phát hiện trong tối đa 15 giây → `deploy.sh` → build → reload riêng `dat-com`.

## 2. Cấu trúc source

```text
app/page.tsx                 Giao diện đặt cơm
app/api/action/route.ts      API transaction dùng chung
lib/db.ts                    PostgreSQL thật hoặc PGlite fallback
lib/domain.ts                Parser menu Zalo và nghiệp vụ tổng tiền
db/001_init.sql              Schema, index, unique constraints, RLS
scripts/migrate.ts           Migration thủ công khi dùng PostgreSQL
tests/                       Unit test parser và database constraints
ecosystem.config.cjs         PM2 process dat-com, PORT=3020
deploy.sh                    Pull/build/reload chỉ app này
auto-sync.cjs                Poll GitHub main mỗi 15 giây
```

## 3. Database và data flow

Browser → Next.js `/api/action` → PostgreSQL hoặc PGlite.

Khi có `DATABASE_URL`, `lib/db.ts` dùng PostgreSQL. Khi không có biến này, server dùng PGlite tại `.data/comtrua-365` và tự chạy schema lần đầu. Production đặt `COMTRUA_DATA_DIR=/home/chineses/Dat-Com-data` để dữ liệu sống ngoài repository/build. Không đưa database key vào client.

Request quan trọng chạy transaction và khóa dòng singleton trong `groups`; unique constraints ngăn menu trùng ngày, order trùng người/ngày và pickup trùng ngày. Group UUID chỉ là chi tiết kỹ thuật nội bộ, không hiển thị hay yêu cầu nhập.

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

## 5. Deployment Ubuntu

Lần đầu:

```bash
cd /home/chineses
git clone https://github.com/TsukiHentai/Dat-Com.git Dat-Com
cd Dat-Com
npm ci
npm run build
pm2 start ecosystem.config.cjs
pm2 start auto-sync.cjs --name dat-com-auto-sync
pm2 save
```

`deploy.sh` chỉ thao tác trong `/home/chineses/Dat-Com` và chỉ reload process `dat-com`. Không chạy `pm2 restart all`, không dùng `pkill node`, không reset repository khác.

Kiểm tra:

```bash
pm2 status
pm2 logs dat-com --lines 100
curl -I http://127.0.0.1:3020
```

Truy cập LAN tại `http://192.168.100.30:3020`. Nếu thêm reverse proxy, tạo location riêng trỏ port 3020.

## 6. Git rules

- Không commit `.env`, `.data`, `.next`, `node_modules` hoặc token.
- Không sửa remote/repository của Hanzi hoặc Learn-Chinenes.
- Không force push trừ khi được yêu cầu rõ ràng.
- Commit nhỏ, chạy đủ checks trước push.
- Khi deploy fail, xem `pm2 logs dat-com-auto-sync` và `pm2 logs dat-com`; giữ bản đang chạy nếu build mới thất bại.

## 7. Backup

PGlite production nằm trong `/home/chineses/Dat-Com-data`; `git reset --hard` và build standalone không ảnh hưởng thư mục này. Không xóa thư mục dữ liệu hoặc backup nếu chưa xác nhận.

Với PostgreSQL:

```bash
pg_dump --dbname="$DATABASE_URL" --format=custom --file=comtrua.backup
pg_restore --dbname="$RESTORE_DATABASE_URL" --no-owner --no-acl comtrua.backup
```

## 8. Giới hạn hiện tại

Realtime hiện dùng polling 4 giây. Không có tài khoản thành viên; tên là lựa chọn nội bộ. PGlite phù hợp nhóm nhỏ và server đơn; nếu tải tăng, chuyển `DATABASE_URL` sang PostgreSQL/Supabase.
