# Câu chữ giao diện — 22/12/2026

Người dùng yêu cầu bỏ mã UC khỏi giao diện và giảm giải thích kỹ thuật. Mã UC vẫn giữ nguyên trong source, tài liệu, kiểm thử, phân quyền và API; giao diện dùng tên chức năng dễ đọc.

| Trước | Sau |
|---|---|
| Gửi yêu cầu bảo hành (UC17) | Gửi yêu cầu bảo hành |
| Mã khuyến mãi UC23 (tùy chọn) | Mã khuyến mãi (tùy chọn) |
| Trình Chủ cửa hàng qua UC55 | Trình Chủ cửa hàng |
| Chốt snapshot tồn | Lấy số liệu tồn kho |
| Bán hàng tại quầy (POS) (UC21) | Bán hàng tại quầy (POS) |

## Phạm vi

- Nút, tiêu đề, hướng dẫn và thông báo tại storefront/tài khoản, POS, đổi trả, bảo hành, sửa chữa, sản phẩm/khuyến mãi, kiểm kê, báo cáo và phân quyền. Rút ngắn phần mô tả POS/tổng quan/lợi nhuận; thay `snapshot`, tên cột database và câu mô tả khóa bằng diễn giải phù hợp thao tác.
- Phân quyền hiển thị tên tiếng Việt, nhóm và thao tác; bỏ badge UC và module/action kỹ thuật trùng lặp. Quyền chưa có tên vẫn hiển thị rõ `Quyền chưa định danh #ID`, giữ phân biệt từng quyền và nguyên giá trị ID gửi lên server. Tìm kiếm nội bộ vẫn nhận tên hoặc mã; không quảng bá mã kỹ thuật trên placeholder.
- Giữ thông tin quan trọng: ai được duyệt, duyệt độc lập, hệ quả thay đổi quyền/phiên, tình trạng chưa xác định của báo cáo, không tự thu/chi/giữ hoặc điều chỉnh tồn, trạng thái chờ duyệt và cảnh báo lỗi. Không bỏ nút hay ẩn chức năng để rút ngắn giao diện.
- Không lọc DOM bằng CSS/JavaScript và không xóa mã UC khỏi dữ liệu người dùng tự nhập. Không đổi contract, body/header, validation, guards, quyền hiệu lực hoặc dữ liệu/schema. Rà AST xác nhận toàn bộ literal mã quyền, header CSRF/idempotency và API path trong37 file hiển thị thay đổi vẫn giữ nguyên; không có file API thay đổi.

## Kiểm tra và bằng chứng lỗi

- Root build và strict component/affected E2E types PASS. Component đầy đủ chạy độc lập: 39 file, 258/258 PASS trong 227.19s; giữ nguyên timeout và assertion. Chrome thực + API/PostgreSQL local finance: 17/17 PASS trong 3.9 phút, gồm POS, phân quyền, đề xuất SKU, sửa chữa, đổi trả, kiểm kê và bảo hành. Không có test fixture trên Neon/development.
- Các suite trình duyệt giữ kiểm tra quyền, dữ liệu, trạng thái và luồng xử lý; kiểm tra Axe/overflow ở 390/768/1024/1440/1920px. Đã quan sát screenshot phân quyền390, POS1440 và bảo hành390; đây là kiểm tra thay câu chữ, không phải nghiệm thu lại toàn bộ thiết kế hay 64 UC. Bảng bảo hành nhiều dòng trên màn hình hẹp vẫn cần một đợt cải thiện bố cục riêng.
- Sau tích hợp, Chrome7/7 PASS trong1.4 phút: POS2, phân quyền4, bảo hành1. Log cuối: `logs/plain-ui-clean-components.log`, `logs/plain-ui-reviewed-browser.log`, `logs/plain-ui-post-browser.log`; screenshot theo tên gốc của các suite trong `test-results/`. Log/screenshot lưu cục bộ, không stage dữ liệu fixture hoặc secrets.
- Lần thay chữ đầu chạm nhầm hai tên field TypeScript; đã khôi phục hoàn toàn, xác nhận không còn diff trong `.api.ts`. Build cuối đã PASS. Lượt component đầu dừng để sửa, không gọi là PASS.
- Component focused ban đầu23/25: selector tiêu đề trùng option sau bỏ mã, và regex còn chữ Owner cũ. Đã sửa selector đúng heading/tên mới, giữ toàn bộ assertion dữ liệu/quyền/workflow. Lượt toàn bộ sau đó257/258, chỉ ca Expenses không đổi bị giới hạn5000ms khi chạy cùng build. Giữ log `logs/plain-ui-initial-components.log`, `logs/plain-ui-focused-components.log`, `logs/plain-ui-final-components.log`; kết quả chạy độc lập được ghi tại checkpoint mới nhất. Không tăng timeout, giảm assertion hoặc bỏ test.

Quy tắc cho các màn hình thêm sau này: dùng tên chức năng, câu ngắn, một thao tác rõ trên mỗi nút; mã tài liệu và chi tiết triển khai ở tài liệu/kênh kỹ thuật. Bằng chứng test chữ hiển thị phải cập nhật theo accessible name, giữ nguyên kiểm tra request và trạng thái nghiệp vụ.
