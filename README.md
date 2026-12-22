# CƠM TRƯA 365

Webapp đặt cơm dùng chung cho nhóm văn phòng: mọi người mở cùng một địa chỉ, nhập tên, chọn món và xác nhận. Không có tài khoản email, mã nhóm, UUID nhóm hay mật khẩu quản trị.

## Luồng sử dụng

1. Chạy app và mở `http://localhost:3000`.
2. Vào **Thêm → Thành viên**, thêm tên mọi người (có thể dán nhiều tên, mỗi dòng một tên).
3. Bất kỳ ai bấm **Nhập thực đơn**, dán tin nhắn Zalo, kiểm tra kết quả rồi lưu. Nếu hai người cùng nhập, database khóa không gian dùng chung và khóa duy nhất theo ngày sẽ đảm bảo chỉ có một thực đơn; lần lưu sau cập nhật thực đơn hiện tại.
4. Mỗi người chọn tên, chọn món, số suất và xác nhận. Một tên chỉ có một đơn đang hoạt động cho mỗi ngày; bấm xác nhận lại sẽ cập nhật đơn.
5. Vào **Đơn hôm nay** để xem tổng hợp và copy nội dung gửi Zalo.

Mọi người đều có thể thêm/sửa thực đơn, thêm thành viên, chốt đơn, đánh dấu thanh toán và quay người đi lấy cơm. Đây là lựa chọn phù hợp cho nhóm nhỏ tin cậy; tên nhập vào không phải cơ chế xác thực danh tính.

## Chạy local

Yêu cầu Node.js 24+. Nếu chưa có PostgreSQL, app sẽ tự dùng PGlite và lưu database cục bộ trong `.data/comtrua-365`.

```powershell
npm ci
# Không cần cấu hình database để chạy local lần đầu
npm run dev
```

Nếu muốn dùng PostgreSQL/Supabase, tạo `.env.local` với `DATABASE_URL` rồi chạy migration trước. Khi không có biến này, dữ liệu menu, thành viên, đơn, lịch sử, thanh toán và hoạt động lưu trong database PGlite cục bộ; localStorage chỉ ghi nhớ tên đã chọn trên thiết bị.

## Docker

Tạo file `.env` với `POSTGRES_PASSWORD` đủ mạnh, sau đó:

```powershell
docker compose up -d --build
```

SQL migration chạy tự động khi volume database mới được tạo. PostgreSQL chỉ bind localhost trong compose. Khi đưa ra mạng nội bộ, đặt reverse proxy HTTPS phía trước app.

## Supabase / Vercel

Có thể dùng chuỗi PostgreSQL của Supabase làm `DATABASE_URL` (thêm `?sslmode=require` nếu cần), chạy `db/001_init.sql` bằng SQL Editor hoặc `npm run db:migrate`, rồi đặt biến môi trường trên Vercel. Không đưa service-role key vào frontend. Bản này dùng polling 4 giây để cập nhật dữ liệu; chưa bật Supabase Realtime.

## Kiểm thử

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

Test hiện có kiểm tra parser menu Zalo, ngày tháng, món trùng, tổng suất, ràng buộc unique và RLS trong PGlite. Cần chạy thêm kiểm thử đồng thời trên PostgreSQL thật trước khi dùng production.

## Sao lưu

```powershell
pg_dump --dbname=$env:DATABASE_URL --format=custom --file=comtrua.backup
pg_restore --dbname=$env:RESTORE_DATABASE_URL --no-owner --no-acl comtrua.backup
```

Giữ file backup ở nơi riêng tư vì có tên thành viên và lịch sử đặt cơm.
