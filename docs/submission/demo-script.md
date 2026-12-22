# Kịch bản trình bày EcoBike

Thực hiện trên database demo riêng đã khởi tạo; dùng dữ liệu minh họa được ghi rõ. Các tài khoản bên dưới là vai trò cần chuẩn bị, không phải khẳng định đã được tạo trên cloud. Credentials cấp riêng. Không dùng dữ liệu cá nhân thật hoặc tiền/chứng từ giả làm bằng chứng nghiệp vụ thực tế.

Cập nhật22/12/2026: website đã được triển khai tại https://ecobike-demo-baonguyen.vercel.app, Backend Render nối Neon57 bảng; public catalogue12 mẫu/24 ảnh có bằng chứng GET/HEAD/Chrome riêng. Kiểm thử có đăng nhập và nghiệp vụ cloud cần kết quả từng ca, không suy từ deployment. Đơn online PICKUP hiện dừng ở chuẩn bị/xuất; bước bàn giao cho khách và thu tiền tại điểm nhận chưa hoàn chỉnh. Phải ghi BLOCKED ở bước này, không đổi thẳng trạng thái DB hoặc dùng vận đơn DELIVERY cho đơn PICKUP. Nhánh DELIVERY có luồng vận chuyển riêng; POS là một kịch bản bán tại quầy riêng, không thay thế nghiệm thu PICKUP online.

Nhóm4 người/4 máy dùng [kế hoạch nghiệm thu theo chặng](../testing/manual-acceptance-plan-4people.md):25 cụm, đủ64 UC/16 workflow, vai trò/nguồn dữ liệu/bàn giao và mẫu ghi kết quả. Dự trù14–20 giờ nhóm cho vòng rà soát/kiểm lại theo giả định trong kế hoạch, chưa gồm thời gian lập trình sửa lỗi hoặc chờ blocker; không phải cam kết hoàn tất dự án trong2–3 ngày.

| Bước | Vai trò / đường dẫn | Thao tác | Kết quả cần quan sát |
|---|---|---|---|
| 1 | Khách / `/products` | Tìm, lọc, mở một SKU đã chuẩn bị | Giá, thông tin và trạng thái tồn lấy từ Backend; không công khai tồn chính xác |
| 2 | Khách / `/cart` | Thêm, sửa số lượng rồi lưu; thử vượt tồn | Tạm tính đúng giá hiện hành; lỗi rõ ràng; chưa giữ hàng; số lượng chưa lưu chặn checkout |
| 3 | Khách / `/register`, `/verify-account`, `/login` | Đăng ký bằng email được phép, nhận OTP thật và xác minh | Chỉ nhận/nhập mã thật; chưa có relay thì ghi BLOCKED, không lấy mã từ log hoặc DB để giả nghiệm thu email |
| 4 | Khách / `/cart/guest-transfer` | Chọn dòng và số lượng cuối cùng | Không tự cộng giỏ khi login; chỉ chuyển dòng được chọn; các dòng còn lại được giữ |
| 5 | Khách / `/checkout` | Xác nhận báo giá và đặt đơn nhận tại cửa hàng | PLACED/UNPAID, giữ hàng đúng một lần, chưa tạo doanh thu hay thanh toán thành công |
| 6 | Kế toán `/management/payments`, Sales `/management/orders` | Nếu chọn chuyển khoản, đối soát đủ tiền rồi Sales mở đúng mã đơn và xác nhận | Chuyển khoản chưa thu đủ bị409, cả PICKUP/DELIVERY; không tạo payment khi chỉ xác nhận đơn; không giữ tồn lần hai |
| 7 | Warehouse / `/management/inventory/reservations` | Chọn reservation; xe chọn đúng số khung; xuất | Giảm tồn vật lý khi xuất, giảm giữ tương ứng, một movement, giá vốn snapshot; retry không xuất trùng. PICKUP chưa có bước ghi nhận giao khách hoàn chỉnh |
| 8 | Sales/Accountant / thanh toán và chứng từ | Ghi nhận theo hình thức/chứng cứ đã chuẩn bị, phát hành hóa đơn đủ điều kiện | Không tự giả SUCCESS hoặc đã chuyển tiền; không đủ chứng cứ thì dừng ở trạng thái chờ |
| 9 | Warehouse → Manager/Owner → Warehouse → Accountant | Tạo PO, duyệt ngân sách độc lập, nhận/QC và đối soát công nợ | QC chưa đạt ở cách ly, chỉ QC đạt ghi nợ theo quy tắc; không chi tiền tự động |
| 10 | Accountant → Warehouse / `/management/purchase-closures` | Xác nhận đối soát/thanh toán; kho đóng PO | Thiếu QC/công nợ/chứng cứ hoặc version cũ phải chặn; đóng không sửa lại stock/cash/budget |
| 11 | Warehouse → Owner / kiểm kê | Snapshot, nhập số đếm, trình, Owner độc lập áp dụng | Snapshot cũ bị từ chối; hàng giữ/cách ly chưa đối soát chặn; mọi SKU áp dụng cùng transaction |
| 12 | Manager / báo cáo tồn kho | Đối chiếu tồn vật lý, giữ, cách ly, movement và serial | Ledger khớp, serial LOST/đã xuất giữ lịch sử; Manager không lấy giá vốn qua API báo cáo tồn |
| 13 | Các tài khoản / điều hướng, F5, logout | F5 trang bảo vệ, đổi tài khoản, đăng xuất | Khôi phục phiên đúng, không hiện dữ liệu tài khoản trước, phiên cũ không truy cập được |

Trước buổi trình bày, chọn trước SKU, mã PO/đơn, nhân sự và chứng cứ demo hợp lệ; ghi mã thực tế vừa tạo, không dùng mã cố định từ ảnh cũ. Danh sách bước không tự chứng minh các bước đã được nghiệm thu. Báo cáo và manifest phải thể hiện đúng những bước đã chạy trên cloud, bước chỉ có bằng chứng local và bước còn bị chặn.

Bảng triển khai/kiểm tra live cụ thể: [live-acceptance.md](live-acceptance.md). Kết quả tự động mới nhất nằm ở checkpoint; không điền PASS vào checklist cloud từ một lần test local.
