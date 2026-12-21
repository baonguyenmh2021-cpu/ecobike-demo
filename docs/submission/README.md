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

Ngày22/12/2026: project Vercel đã có và được phép công khai nhưng chưa có deployment. Neon `neondb` giữ57 bảng/4 views/572 constraints; bootstrap ban đầu và bổ sung catalogue đã hoàn tất, hiện có12 mẫu ACTIVE/24 ảnh thật. Sáu mẫu cũ không ảnh đã INACTIVE; giữ nguyên bản ghi/tồn/lịch sử. READ ONLY ghi nhận13 users/9 employees/20 products/0 orders tại lúc kiểm tra; các con số này không phải lời khẳng định đã nghiệm thu nghiệp vụ.

Relay Google Apps Script `/exec` và secret đã có trong file private; bằng chứng nhận thư localhost không thay cho kiểm tra cloud. Bước đang chặn là kết nối Render cho agent, tạo đúng Web Service Free từ `render.yaml`, cấu hình env riêng và health; sau đó mới sinh rewrite từ URL thật, deploy Vercel và kiểm tra live. Không đăng lại seed, đổi mật khẩu đã cấp hoặc tạo deployment frontend trỏ localhost. Credentials vẫn cấp riêng, không đưa vào báo cáo.
