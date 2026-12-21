# Liên hệ và footer EcoBike

Yêu cầu21/12/2026: tham khảo cách tổ chức trang liên hệ/footer tại https://giantvietnam.vn/lien-he/ và screenshot người dùng cung cấp. Thiết kế riêng theo màu xanh EcoBike; không sao chép công ty, hotline, chứng nhận hoặc hệ thống đại lý của GIANT.

- Public route `/contact`; liên kết Liên hệ trong StoreHeader, trạng thái active nhất quán.
- Breadcrumb, email hỗ trợ `baonguyenmh2021@gmail.com` do người dùng đã chọn làm email hệ thống, các lối tới sản phẩm/tra cứu đơn/bảo hành và FAQ dùng native details/summary.
- Nút Viết email là mailto mở email client; không có backend contact form hay thông báo gửi thành công giả. Không gửi email thật trong browser tests.
- Chưa có địa chỉ/hotline/giờ mở cửa/social URL EcoBike được xác nhận. Giao diện nói rõ địa chỉ sẽ cập nhật, chỉ công khai email đã có; không chèn map/số điện thoại/địa chỉ/pháp nhân/chứng nhận giả.
- Footer dùng chung trên các trang cửa hàng và tài khoản, gồm bốn nhóm EcoBike/Mua hàng/Chăm sóc sau mua/Kết nối. Thay footer cũ ở Home để tránh lặp. Không hiển thị trên management, POS, auth forms và system-check.
- Tất cả link tới route hiện có hoặc mailto; phản hồi/đổi trả dẫn qua tra cứu và xác minh đơn hiện có. Giữ nguyên quyền, ownership, cookie/CSRF và mọi API.

## Bằng chứng

- Root `npm.cmd run build` PASS (exit0; Vite9.40s). Cảnh báo chunk lớn hiện có không bị tắt.
- Real installed Chrome + compiled API + guarded local `ecobike_test_codex_nguyen_finance_20261202`, ordinary workers off: contact2 + auth4, final6/6 PASS. Log `logs/store-contact-final-browser.log`. Không thay đổi database development/Neon hoặc gửi email thật.
- Contact được kiểm tra ở390/768/1024/1440/1920px: overflow false, full-page WCAG AA Axe không vi phạm. Kiểm tra refresh route trực tiếp, mailto, FAQ bàn phím, về đầu trang, navigation header/footer và Home chỉ có một footer. Quan sát thật screenshot `test-results/contact-390.png`, `test-results/contact-1440.png`, không thấy clipping; không suy ra chứng nhận screen-reader thủ công.
- Lần đầu5/6: test monitor coi session probe401 hợp lệ trên login là lỗi. Giữ log `logs/store-contact-initial-5-of-6.log` và trace `test-results/store-contact-initial-trace.zip`; sửa test dùng monitor.step để yêu cầu đúng một GET `/api/auth/me`401 trong bước mở login, vẫn fail mọi lỗi bất ngờ. Runner chuẩn bị ban đầu có lỗi cú pháp trước khi khởi động suite, đã sửa file ignored; không đổi assertion nghiệp vụ.
- Đây là tính năng giao diện bổ sung, không nâng trạng thái64UC thành VERIFIED hoặc xác nhận website đã deploy.
