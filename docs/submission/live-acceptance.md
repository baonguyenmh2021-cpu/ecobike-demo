# Nghiệm thu website triển khai

Ngày22/12/2026: website https://ecobike-demo-baonguyen.vercel.app và Backend https://ecobike-demo.onrender.com đã hoạt động. Frontend62af438, Vercel READY `dpl_5e5s2TftKGZaXFSMkM2AbFmbGtsD`; Render source fda3557. Health trực tiếp/proxy200, database đúng `neondb`57 bảng. Chi tiết: `cloud-deployment-20261222.json` và `docs/testing/live-cloud-smoke.md`. Kiểm tra public chỉ GET/HEAD, không thay nghiệm thu phiên đăng nhập, email hoặc giao dịch.

## Thứ tự triển khai

1. Render Web Service Free đã được người dùng tạo thủ công từ repo `baonguyenmh2021-cpu/ecobike-demo`, nhánh `codex/fullstack-integration`. Agent chưa có kết nối quản lý Render; không cần tạo service/database/disk mới.
2. Đưa thông tin Neon/relay từ file private vào env Backend; giữ OTP_SECRET ổn định. Không chạy migration, seed hoặc bootstrap lại. Rà người nhận trong outbox trước khi bật gửi thư; không gửi notification mẫu ra email lạ. Các worker mặc định tắt cho tới khi kiểm tra xong.
3. Xác nhận HTTPS Backend trả health/API thật, kết nối đúng `neondb`57 bảng. Chỉ lấy URL được provider xác nhận, không đoán hostname. Sinh `vercel.json` bằng `scripts/configure-vercel.mjs` từ URL đó.
4. Deploy đúng project Vercel `ecobike-demo-baonguyen`, team đã được người dùng chọn, source nhánh tích hợp. `/api/*` rewrite trước SPA; không đưa secrets vào Frontend, không đặt API origin là localhost. Website demo được phép công khai; giữ đăng nhập/phân quyền bên trong.
5. Sau kiểm tra public, trên Render thêm `FRONTEND_ORIGINS=https://ecobike-demo-baonguyen.vercel.app`, đặt `NOTIFICATION_WORKER_ENABLED=true` và `HOLD_SWEEP_ENABLED=true`, lưu/redeploy. Giữ pricing/inventory-alert worker tắt và OTP_SECRET hiện tại. READ ONLY thấy0 email PENDING/RETRY; không có thư được gửi trong lượt kiểm tra. Sau đó dùng email được phép để thử nhận OTP thật và các bước dưới đây. Không tự sửa DB để vượt gate.

## Kịch bản cần ghi nhận

| Kịch bản | Vai trò / đường dẫn | Thao tác và kết quả cần kiểm tra | Trạng thái cloud |
|---|---|---|---|
| Tải trang và ảnh | Khách, `/products` và trang SKU | 12 mẫu công khai có ảnh đúng mẫu; không còn6 mẫu cũ không ảnh; ảnh không404, layout không tràn | PASS —12 API/24 hash ảnh;5 widths/Axe/overflow; screenshot đã quan sát |
| Proxy và phiên | Khách/nhân viên, `/login`, `/account` | API trả JSON đúng; chưa đăng nhập401; cookie Secure/HttpOnly; F5/tab mới khôi phục đúng; đăng xuất thu hồi phiên | PARTIAL — proxy/anonymous401/account redirect/F5 PASS; authenticated cookie/tab/logout NOT_RUN |
| Email/OTP thật | Email được chủ tài khoản cho phép, `/register`, `/verify-account` | Nhận và nhập mã thật, sai/hết hạn/gửi lại được xử lý; không lấy mã từ DB/log để giả mail delivery | BLOCKED — notification worker đang tắt; chưa có bằng chứng nhận thư từ website |
| Giỏ và checkout | Khách, `/cart`, `/checkout` | Sửa/lưu số lượng, báo giá hiện hành; đặt một lần tạo PLACED/UNPAID và giữ hàng; không tự trộn giỏ khi login | NOT_RUN cloud — bật hold worker và chuẩn bị phiên/dữ liệu được phép trước |
| Chuyển khoản và xác nhận | Kế toán `/management/payments`, Sales `/management/orders` | Chưa đối soát thì409, gồm cả PICKUP; chỉ ghi khoản thu khi có căn cứ; đủ tiền rồi Sales xác nhận, không giữ tồn lần hai | NOT_RUN cloud — cần phiên đúng quyền/chứng từ được phép; local có bằng chứng riêng |
| Xuất kho | Kho, `/management/inventory/reservations` | Mở đúng mã đơn; chọn serial khả dụng nếu là xe; xuất đúng một lần; kiểm tra tồn/giữ/movement | NOT_RUN cloud — cần đơn hợp lệ và phiên Kho |
| Giao hàng DELIVERY | Kho, `/management/shipments` | Đơn đã xuất đủ; carrier/tracking/bằng chứng hợp lệ; ghi giao, thất bại/thử lại; giao xong không tự đổi trạng thái COD thành PAID | NOT_RUN cloud — cần nguồn giao nhận được phép; không giả sự kiện thật |
| Nhận tại cửa hàng PICKUP | Đơn online | Có phần đặt/xác nhận/xuất; chưa có bước xác nhận giao cho khách và thu tiền tại điểm nhận hoàn chỉnh. Không dùng vận đơn DELIVERY để lách | BLOCKED — còn triển khai/chốt quy tắc bàn giao |
| Chứng từ và hậu mãi | Sales `/management/invoices/new`, khách `/warranties` | Chỉ phát hành khi đủ điều kiện; giữ chứng từ gốc; serial gắn bảo hành theo sự kiện giao thực; kiểm tra quyền sở hữu | NOT_RUN cloud — luồng liên quan chưa có bằng chứng nghiệm thu |
| Quyền truy cập | Các vai trò đã cấp riêng | Khách không vào API nhân viên; Manager không nhận giá vốn/lợi nhuận trái quyền; không dùng quyền Owner để vượt mọi gate | PARTIAL — anonymous staff401 PASS; các vai trò đã đăng nhập NOT_RUN cloud |

Không dùng mật khẩu development trên website công khai. Dùng credentials đã cấp riêng; nếu mật khẩu tạm hết hạn, thực hiện workflow hợp lệ, không reset trực tiếp DB. Để cửa sổ/tab riêng cho Khách, Sales, Kho và Kế toán để không lẫn phiên. Ghi mã đơn/PO/serial được tạo ở lần chạy, không dùng ID từ screenshot cũ.

Các thao tác mô phỏng tài chính/giao nhận của kiểm thử nằm trên database test local và được ghi rõ là fixture. Chúng không chứng minh đã nhận tiền, giao hàng hay hoàn thành64UC ngoài đời. Báo cáo phải phân biệt local PASS, provider ACK, email nhận thực tế và cloud acceptance.
