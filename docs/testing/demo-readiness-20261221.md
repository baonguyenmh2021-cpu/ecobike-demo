# Kiểm tra sẵn sàng demo ngày 21/12/2026

Source được kiểm tra: integration `9d689ff`. Đây là kiểm tra khả năng trình bày bản demo, không phải nghiệm thu 64/64 UC. Workspace gốc còn source chưa commit trên nhánh cũ; chạy bản tích hợp từ `.worktrees/submission-release`.

## Bằng chứng hiện tại

- Đã đọc checkpoint mới nhất, tracker, manifest, checklist đóng nhóm và bộ Chrome walkthrough. Walkthrough có hướng dẫn đi qua 64 UC; số ảnh/hướng dẫn không thay thế kiểm thử toàn bộ alternative, exception và Business Rules.
- Kết nối Neon mới với TLS `verify-full`, transaction READ ONLY: đúng baseline57 bảng, 4 views, 572 constraints; 9 roles, 64 permissions, 29 settings, 13 users, 9 employees, 8 products, 0 orders. Không ghi dữ liệu hoặc gửi email trong lần kiểm tra này.
- Có6 SKU ACTIVE có tồn khả dụng, nhưng0 SKU có ảnh công khai; 2 SKU kiểm thử còn DRAFT. Không đổi DRAFT sang ACTIVE trực tiếp qua SQL.
- Các vai trò Accountant/Admin/Customer/Manager/Owner/Sales/Technician/Warehouse đều có tài khoản ACTIVE. Một tài khoản Sales có mật khẩu tạm hết hạn; còn hai tài khoản Sales ACTIVE khác không thuộc trường hợp hết hạn mật khẩu tạm. Kết quả này không kiểm chứng người trình bày biết mật khẩu hoặc tài khoản không bị khóa tạm do đăng nhập sai.
- Checkpoint16/12 ghi đã nhận OTP Gmail thật qua localhost nối Neon. Không gửi lại email để giả nghiệm thu cloud trong lần này.
- Manifest chưa ghi URL Backend/Frontend (`null`); chưa có bằng chứng deployment công khai trong repository để xác nhận sẵn sàng demo qua internet.

## Phần cần chốt trước buổi trình bày

1. Chạy đúng worktree tích hợp; chọn bộ tài khoản riêng, kiểm tra đăng nhập từng vai trò và đổi/reset mật khẩu qua nghiệp vụ được phép nếu cần. Không ghi mật khẩu vào tài liệu/Git.
2. Ảnh: chuẩn bị file thật và bảng ánh xạ SKU → file → ảnh chính → alt text. 6 SKU đang bán: DEMO-XD-01, DEMO-XD-02, DEMO-XE-01, DEMO-XE-02, DEMO-PK-01, DEMO-PK-02. Không gán ảnh thật của model khác cho các SKU minh họa; giữ nhãn DEMO khi thông tin sản phẩm chưa được xác minh.
3. Dùng bảng `product_images` sẵn có để liên kết ảnh đã xuất bản. API ảnh của bản nháp hiện ghi `storage_key=reference:*`, chỉ là tham chiếu riêng và bị loại khỏi catalogue/giỏ công khai. Chỉ dán URL trong form này chưa làm ảnh xuất hiện trên storefront. Cần bước xuất bản có kiểm tra file/MIME/kích thước, mapping và quyền; không xóa marker bằng SQL để bỏ qua quy trình.
4. Ảnh có thể được đóng gói trong static assets đã review hoặc dùng storage ổn định. Chưa có ảnh thật trong yêu cầu này nên chưa thể kiểm tra nội dung hay xác nhận hoàn tất media. Không cần thêm bảng hoặc sửa schema để lưu liên kết ảnh.
5. Chốt một đường trình bày: khách xem sản phẩm → giỏ → checkout nhận tại cửa hàng → Sales xác nhận → Warehouse xuất đúng serial → các bước thanh toán/bàn giao/hóa đơn theo đúng state machine → tra cứu bảo hành nếu đủ điều kiện. Dùng dữ liệu demo riêng; không giả đã chuyển tiền/giao hàng thật.
6. Có link internet nếu buổi demo yêu cầu: Backend HTTPS + health/DB + email settings → Frontend API rewrite → đăng nhập/F5/checkout trên đúng domain. Có phương án chạy local dự phòng. Không mô tả frontend static riêng lẻ là hệ thống full stack đã deploy.
7. Báo cáo: trình bày chức năng đã có, test đã chạy, giới hạn còn thiếu. Giữ chi phí/lợi nhuận chưa đầy đủ trên baseline57 nếu chưa có persistence được duyệt; không tự áp migration3 bảng.

## Giới hạn phạm vi

Các phần vẫn cần đối chiếu tiêu chí gốc: trả NCC hàng đã nhận nợ/thanh toán, chênh lệch giá nhập, quản trị bảo hành độc lập, sổ quỹ/chốt kỳ, reset đặc quyền UC63 và nghiệm thu workflow toàn bộ. Các trang/luồng một phần có thể trình bày đúng phạm vi; không tuyên bố64/64 hoàn thiện chỉ từ bộ walkthrough. Bộ đếm TESTED là trạng thái bằng chứng, không phải đếm số màn hình có code.

## Kiểm tra chạy lại

- `npm.cmd run build`: PASS, exit0; Vite7.27s. Cảnh báo chunk lớn hơn500kB vẫn có, không phải lỗi compile. Evidence: `logs/demo-readiness-20261221-build.log` và `.exit`.
- Neon-check/foundation/Vercel policy units:4/4 PASS.
- Chrome thật, compiled API, PostgreSQL local `ecobike_test_codex_nguyen_finance_20261202`, workers nghiệp vụ tắt:17/17 PASS trong2.2m. Gồm auth4, cart privacy1, cart session2, cart1, checkout1, guest transfer3, xuất kho phụ kiện/xe2, inventory report2, register/verify/login1. Log: `logs/demo-readiness-20261221-browser.log`. Không phải full regression hay xác nhận giao dịch trên Neon; email trong test dùng outbox cô lập.
- Hai lần preflight listener25245 bị Windows EACCES (cả sandbox và quyền thường); chưa chạy assertion nghiệp vụ ở hai lần đó. Đổi riêng cổng test sang41045/42045, giữ assertion, DB guard và retry0; lần hoàn chỉnh PASS như trên.
- Đã thực sự quan sát screenshot mới `frontend/test-results/account.png` (desktop, khối đơn gần đây đang loading) và `change-password-390.png` (mobile); không thấy clipping ở hai ảnh này. Đây không phải review trực quan tất cả màn hình/64 UC. Test report/auth có các kiểm tra viewport riêng theo source hiện có.
