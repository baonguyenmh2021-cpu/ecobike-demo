# Gói nộp EcoBike

Bản nộp tích hợp trên `codex/fullstack-integration`, tách khỏi workspace gốc đang có công việc chưa commit. Đọc `release-manifest.json` để biết đúng SHA, URL, test và trạng thái cloud. Giá trị URL `null` nghĩa là chưa triển khai; không thay bằng URL giả.

## Thành phần

- `report.md`, `report.html`, `EcoBike-report.pdf`: báo cáo từ cùng manifest và bảng 64 UC; tạo bằng `scripts/build-submission-report.py`.
- `demo-script.md`: vai trò, thao tác và kết quả mong đợi khi trình bày.
- `cloud-setup.md`: cấu hình Vercel, Render, Neon và mail HTTPS.
- `render.yaml`: một Web Service miễn phí, không chạy migration/seed khi deploy; các worker mặc định tắt tới khi kiểm tra cấu hình.
- `scripts/configure-vercel.mjs`: chỉ tạo `vercel.json` khi có origin Backend HTTPS thật. `/api/*` proxy trước SPA, không cache phản hồi riêng tư.
- `deployment/mail-relay/`: mã Google Apps Script đã có unit test, gửi thư từ tài khoản chủ triển khai sau khi chủ tài khoản cấp quyền.

## Nguyên tắc giao bản

Chỉ dùng database cloud mới dành riêng cho demo; không kết nối hoặc sửa `ecobike_db`. Không dùng nguyên tài khoản/mật khẩu của development seed trên website công khai. Chỉ chạy baseline `database/migrations/001_schema.sql` sau khi xác nhận database đích đang trống; không tự chạy `002_expenses.sql`. Không sao chép dữ liệu cá nhân hoặc toàn bộ database test lên cloud.

Thông tin đăng nhập demo phải được cấp riêng, không ghi vào GitHub hoặc báo cáo. Không dùng QUEUED, phản hồi HTTP200, dữ liệu giả lập hay trạng thái provider accepted làm bằng chứng người nhận đã nhận email, thanh toán/giao hàng đã xảy ra hoặc dự án đã VERIFIED.

## Trạng thái hiện tại

Ngày22/12/2026: website đã chạy tại https://ecobike-demo-baonguyen.vercel.app, Backend https://ecobike-demo.onrender.com. Vercel READY trên62af438; Render build fda3557 đã kiểm tra health/database200. Neon `neondb` giữ57 bảng/4 views/572 constraints; catalogue hiện có12 mẫu ACTIVE/24 ảnh thật. Sáu mẫu cũ không ảnh đã INACTIVE; giữ nguyên bản ghi/tồn/lịch sử. Các con số này không phải lời khẳng định đã nghiệm thu toàn bộ nghiệp vụ.

Đã kiểm tra Chrome GET/HEAD-only trên website thật:12 API/24 hash ảnh,5 widths/Axe/overflow, account ẩn danh về login/F5 và staff API401. Các worker Render vẫn tắt; hàng chờ READ ONLY0 pending/retry. Cần thêm `FRONTEND_ORIGINS=https://ecobike-demo-baonguyen.vercel.app`, bật notification/hold worker có kiểm soát rồi kiểm tra email/phiên và workflow được phép trên cloud. Relay secret giữ private; bằng chứng localhost không thay cloud. Không seed lại hoặc đưa credentials vào báo cáo. Chi tiết ở `docs/testing/live-cloud-smoke.md`; full acceptance và review cảnh báo dependency còn mở.
