# Thay ảnh sai mẫu/mờ — 22/12/2026

Người dùng yêu cầu agent tự tìm và thay ảnh cho5 nhóm đã báo lỗi. File ZIP ban đầu được giữ nguyên. Ảnh mới tải từ nguồn hãng qua HTTPS có xác minh chứng chỉ, không qua AI, không upscale hoặc xóa watermark. Trang giant.vn bị chứng chỉ hết hạn nên không tắt TLS; Roam4 lấy từ Giant Canada.

## Kết quả

| Nhóm | Bộ ảnh đã chọn | Số ảnh |
|---|---|---:|
| PK002 | Decathlon Hand Pump100,8056700,đen: toàn sản phẩm/đầu van/hướng dẫn sử dụng | 3 |
| XD003 | Giant Talon2 29,2025,Asphalt Green: ngang/góc sau/ghi đông | 3 |
| XD004 | Giant Roam4,2025,Black: ngang/ghi đông/truyền động | 3 |
| XE003 | VinFast Feliz S2022,đỏ rượu vang: ảnh toàn sản phẩm | 1 |
| XE004 | VinFast Klara S2022,xanh đậm–đen: ảnh toàn sản phẩm | 1 |

Hai mẫu VinFast hiện chỉ chọn một ảnh chính đã xác minh; không ghép Honda SH/Vento S hoặc đổi màu trong cùng gallery để đủ số lượng. Hai xe Giant dùng ảnh hãng2000px chiều cao, bơm dùng2000–2400px; Feliz S1000×780 và Klara S1000×666. Các cấu hình quốc gia/phiên bản phải tiếp tục đối chiếu khi nhập thông số, không dùng ảnh làm bằng chứng tự suy diễn toàn bộ trang bị.

11 ảnh nguyên bản ở `frontend/public/assets/products/{pk002,xd003,xd004,xe003,xe004}/`. Manifest `product-media-replacements.json` ghi URL gốc, trang nguồn, màu, alt, ảnh chính, kích thước, bytes, SHA256. Trạng thái `ASSET_REVIEWED_NOT_ASSIGNED`: đây là file ảnh đúng mẫu, chưa phải approval/activation hoặc catalogue được cập nhật. Nguồn ảnh hãng không chứng minh ảnh do cửa hàng chụp hay cấp phép thương mại.

## Nguồn đối chiếu

- [Decathlon8056700](https://www.decathlon.my/p/hand-pump-100-black-decathlon-8056700.html).
- [Giant Talon2 2025](https://www.giant-bicycles.com/us/talon-2-2025).
- [Giant Roam4 2025](https://www.giant-bicycles.com/ca/roam-4-2025).
- [VinFast Feliz S: bảng màu hãng](https://vinfastauto.com/vn_vi/bang-mau-xe-may-dien-vinfast-feliz-s).
- [VinFast Klara S2022: ảnh xe hãng](https://vinfastauto.com/vn_vi/hinh-anh-xe-may-dien-vinfast-the-he-moi).

## Gói bàn giao và kiểm tra

- File local ignored `test-results/anh-san-pham-da-sua.zip` (4.929.521 bytes) có12 folder:5 folder được thay bằng11 ảnh mới;7 folder khác giữ nguyên để tiếp tục chọn lọc. Có `nguon.txt` cho5 nhóm, README và manifest. Không ghi đè ZIP trong Downloads.
- Preview local: `test-results/product-media-replacements/package/anh-san-pham/index.html`, mở được bằng trình duyệt và nằm trong ZIP. Không cần API hoặc database.
- Tất cả11 file decode bằng Pillow, JPEG đúng định dạng; kích thước thực từ666px trở lên ở cạnh ngắn. SHA256 trong ZIP khớp public asset, CRC ZIP hợp lệ.
- Installed Chrome headless:11/11 ảnh load/decode, không pageerror/requestfailed, không overflow tại390/768/1024/1440/1920. Đã quan sát screenshot preview390/1440, mọi mẫu hiển thị đúng bố cục. Đây là QA gói ảnh, không phải E2E catalogue/checkout với12 SKU mới.
- Không mutation database development/Neon, không thay6 DEMO SKU thành model thật, không sửa `reference:*` để vượt quy trình. Mapping/publication/giá/thông số/tồn và UC26→UC55 vẫn là bước riêng; ảnh chưa hiển thị trong catalogue chỉ nhờ copy static asset.
