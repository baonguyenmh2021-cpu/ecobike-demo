# Gói nộp EcoBike

Bản nộp được chuẩn bị trên `codex/nguyen/submission-release-20261215`, tách khỏi workspace đang có công việc chưa commit. Đọc `release-manifest.json` để biết đúng SHA, URL, test và trạng thái cloud. Giá trị URL `null` nghĩa là chưa triển khai; không thay bằng URL giả.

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

Đã tạo project Vercel (công khai theo chấp thuận người dùng) và đã khởi tạo/xác minh xong baseline 57 bảng trên Neon (`neondb`, 0 dòng dữ liệu). Chưa có deployment Backend/Frontend live: Render đang tạm hoãn theo yêu cầu người dùng; bootstrap tài khoản khởi tạo & catalog demo chờ chốt proposal `docs/architecture/neon-demo-bootstrap-proposal.md`; Google Apps Script relay chờ chủ Gmail cấp quyền/publish. Các giới hạn nghiệp vụ còn lại nằm trong manifest và tracker.
