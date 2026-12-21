# Bộ 12 SKU phục vụ demo — đề xuất ngày22/12/2026

**Đã được người dùng chốt ngày22/12/2026:** “Dùng đúng bảng giá/tồn/giá vốn demo đã đề xuất” và “Cho phép nạp thêm bộ demo, ghi rõ BOOTSTRAP/OPENING; không giả quyết định UC26/UC55”. Ngoại lệ chỉ cho đúng12 SKU mới trong Neon demo; không phải thay đổi quy trình UC26/UC55 khi vận hành. Không hỏi lại hai quyết định này.

Tên/model và ảnh dựa trên sản phẩm có thật. Các giá trị tiền, tồn, giá vốn, serial và bảo hành bên dưới chỉ là dữ liệu minh họa cho EcoBike, KHÔNG phải báo giá hãng, số hàng thực tế hoặc bảo hành nhà sản xuất. Không đổi6 SKU DEMO cũ thành các SKU này, không sửa lịch sử.

## Bảng giá/tồn đề xuất

| SKU | Mẫu | Giá demo VND | Tồn mở đầu demo | Giá vốn đơn vị demo VND |
|---|---|---:|---:|---:|
| XD001 | Giant ATX83027.5,2026 | 14.450.000 | 3 | 10.000.000 |
| XD002 | Giant Escape3 Disc,2025 | 12.790.000 | 3 | 9.000.000 |
| XD003 | Giant Talon2 29,2025 | 16.000.000 | 3 | 12.000.000 |
| XD004 | Giant Roam4,2025 | 12.790.000 | 3 | 9.000.000 |
| XE001 | VinFast Evo200 | 22.000.000 | 3 | 17.000.000 |
| XE002 | Yamaha NEO's,2026 | 36.900.000 | 3 | 28.000.000 |
| XE003 | VinFast Feliz S,2022 | 29.900.000 | 3 | 23.000.000 |
| XE004 | VinFast Klara S,2022 | 35.000.000 | 3 | 27.000.000 |
| PK001 | Rockrider EXPL100 trắng | 390.000 | 20 | 250.000 |
| PK002 | Bơm tay Decathlon100 đen,8056700 | 120.000 | 20 | 70.000 |
| PK003 | Elite Fly Tex550ml | 250.000 | 20 | 150.000 |
| PK004 | Shimano BP-B05S-RX Resin | 180.000 | 20 | 100.000 |

Tồn/giá vốn chỉ được đưa vào cơ chế khởi tạo demo được duyệt, có nguồn OPENING và stock ledger/serial cân bằng, không ghi nhận giả là nhập hàng hay chi tiền thực tế. Xe dùng serial bắt đầu `DEMO-`, không số khung của khách hàng thật. Không tự mở rộng ngoại lệ bootstrap ban đầu sang catalogue mới nếu chưa có quyết định rõ.

Thuế0%/phí giao0đ, bảng giá/tồn/giá vốn và ngoại lệ nạp thêm12 SKU đều đã được người dùng chốt. Đã kiểm tra và tái sử dụng nguyên policy `DEMO-V1`: sản phẩm12, pin6, động cơ12 tháng; hiển thị rõ đây là bảo hành demo EcoBike, không phải bảo hành hãng.

## Cơ chế nghiệp vụ

Mặc định tạo mới theo UC26→UC55 với người Kho lập và Owner duyệt độc lập. Riêng bộ12 SKU này được người dùng cho phép khởi tạo thêm BOOTSTRAP/OPENING. Công cụ ghi một audit kỹ thuật với actor NULL, không giả quyết định Kho/Owner hoặc cấp quyền client để lách. Publication dùng24 file có nội dung/hash đã kiểm tra; không sửa/xóa marker `reference:` hoặc ảnh của SKU cũ.

Đã áp dụng trên đúng Neon `neondb`, baseline57 bảng; snapshot trước/sau xác nhận dữ liệu cũ và tài chính không đổi. Xem [bằng chứng và cách thử](../testing/catalogue-demo.md), [kết quả áp dụng](catalogue-12-application.json). Không migration/reseed/truncate hoặc ghi development. Không chỉnh dataset đã áp dụng rồi dùng lại cùng batch; replay chỉ trả kết quả gốc, không nạp lại tồn.
