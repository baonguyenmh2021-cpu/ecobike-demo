# Nghiệm thu website triển khai

Ngày22/12/2026, chưa có Backend Render hoặc website Vercel hoạt động được xác minh. Đây là checklist thực thi sau deploy, không phải biên bản đã PASS. Local/API/PostgreSQL test và kiểm tra Neon READ ONLY có phạm vi riêng.

## Thứ tự triển khai

1. Kết nối tài khoản Render cho agent; kiểm tra workspace và repo `baonguyenmh2021-cpu/ecobike-demo`, nhánh `codex/fullstack-integration`, đúng SHA đã push. Chỉ một Web Service Free tại Singapore từ `render.yaml`, không tạo database/disk trả phí.
2. Đưa thông tin Neon/relay từ file private vào env Backend; giữ OTP_SECRET ổn định. Không chạy migration, seed hoặc bootstrap lại. Rà người nhận trong outbox trước khi bật gửi thư; không gửi notification mẫu ra email lạ. Các worker mặc định tắt cho tới khi kiểm tra xong.
3. Xác nhận HTTPS Backend trả health/API thật, kết nối đúng `neondb`57 bảng. Chỉ lấy URL được provider xác nhận, không đoán hostname. Sinh `vercel.json` bằng `scripts/configure-vercel.mjs` từ URL đó.
4. Deploy đúng project Vercel `ecobike-demo-baonguyen`, team đã được người dùng chọn, source nhánh tích hợp. `/api/*` rewrite trước SPA; không đưa secrets vào Frontend, không đặt API origin là localhost. Website demo được phép công khai; giữ đăng nhập/phân quyền bên trong.
5. Chạy bảng dưới đây. Chỉ điền PASS/evidence sau thao tác thực; cập nhật URL/SHA/manifest/báo cáo khi đã có kết quả. Nếu thiếu account/permission hoặc quyết định nghiệp vụ, ghi BLOCKED cụ thể.

## Kịch bản cần ghi nhận

| Kịch bản | Vai trò / đường dẫn | Thao tác và kết quả cần kiểm tra | Trạng thái cloud |
|---|---|---|---|
| Tải trang và ảnh | Khách, `/products` và trang SKU | 12 mẫu công khai có ảnh đúng mẫu; không còn6 mẫu cũ không ảnh; ảnh không404, layout không tràn | BLOCKED — chưa deploy |
| Proxy và phiên | Khách/nhân viên, `/login`, `/account` | API trả JSON đúng; chưa đăng nhập401; cookie Secure/HttpOnly; F5/tab mới khôi phục đúng; đăng xuất thu hồi phiên | BLOCKED — chưa deploy |
| Email/OTP thật | Email được chủ tài khoản cho phép, `/register`, `/verify-account` | Nhận và nhập mã thật, sai/hết hạn/gửi lại được xử lý; không lấy mã từ DB/log để giả mail delivery | BLOCKED — chưa deploy |
| Giỏ và checkout | Khách, `/cart`, `/checkout` | Sửa/lưu số lượng, báo giá hiện hành; đặt một lần tạo PLACED/UNPAID và giữ hàng; không tự trộn giỏ khi login | BLOCKED — chưa deploy |
| Chuyển khoản và xác nhận | Kế toán `/management/payments`, Sales `/management/orders` | Chưa đối soát thì409, gồm cả PICKUP; chỉ ghi khoản thu khi có căn cứ; đủ tiền rồi Sales xác nhận, không giữ tồn lần hai | BLOCKED — chưa deploy/chưa có chứng từ thực tế |
| Xuất kho | Kho, `/management/inventory/reservations` | Mở đúng mã đơn; chọn serial khả dụng nếu là xe; xuất đúng một lần; kiểm tra tồn/giữ/movement | BLOCKED — chưa deploy |
| Giao hàng DELIVERY | Kho, `/management/shipments` | Đơn đã xuất đủ; carrier/tracking/bằng chứng hợp lệ; ghi giao, thất bại/thử lại; giao xong không tự đổi trạng thái COD thành PAID | BLOCKED — chưa deploy/chưa có giao nhận thực tế |
| Nhận tại cửa hàng PICKUP | Đơn online | Có phần đặt/xác nhận/xuất; chưa có bước xác nhận giao cho khách và thu tiền tại điểm nhận hoàn chỉnh. Không dùng vận đơn DELIVERY để lách | BLOCKED — còn triển khai/chốt quy tắc bàn giao |
| Chứng từ và hậu mãi | Sales `/management/invoices/new`, khách `/warranties` | Chỉ phát hành khi đủ điều kiện; giữ chứng từ gốc; serial gắn bảo hành theo sự kiện giao thực; kiểm tra quyền sở hữu | BLOCKED — chưa deploy/luồng liên quan chưa hoàn tất |
| Quyền truy cập | Các vai trò đã cấp riêng | Khách không vào API nhân viên; Manager không nhận giá vốn/lợi nhuận trái quyền; không dùng quyền Owner để vượt mọi gate | BLOCKED — chưa deploy |

Không dùng mật khẩu development trên website công khai. Dùng credentials đã cấp riêng; nếu mật khẩu tạm hết hạn, thực hiện workflow hợp lệ, không reset trực tiếp DB. Để cửa sổ/tab riêng cho Khách, Sales, Kho và Kế toán để không lẫn phiên. Ghi mã đơn/PO/serial được tạo ở lần chạy, không dùng ID từ screenshot cũ.

Các thao tác mô phỏng tài chính/giao nhận của kiểm thử nằm trên database test local và được ghi rõ là fixture. Chúng không chứng minh đã nhận tiền, giao hàng hay hoàn thành64UC ngoài đời. Báo cáo phải phân biệt local PASS, provider ACK, email nhận thực tế và cloud acceptance.
