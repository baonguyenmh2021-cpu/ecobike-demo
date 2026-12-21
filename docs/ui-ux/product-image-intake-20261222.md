# Tiếp nhận ảnh sản phẩm — 22/12/2026

Cập nhật sau review: theo yêu cầu người dùng,5 nhóm sai/mờ đã được thay bằng11 ảnh hãng đúng mẫu ở commit `a40628c`; xem [kết quả thay ảnh](product-media-replacements.md). Bảng dưới giữ làm bằng chứng bộ ảnh gốc; không phải yêu cầu người dùng tự tìm lại5 nhóm đã xử lý.

Nguồn: người dùng gửi `anh-san-pham.zip` (1.529.927 bytes), theo danh sách12 mẫu đã trao đổi. Đây là ảnh người dùng thu thập từ web, không xác nhận là ảnh cửa hàng tự chụp hoặc đã được cấp phép thương mại. ZIP không có `nguon.txt` hay thông tin giá/thông số mới. Không thực thi bất kỳ nội dung nào trong archive.

## Đã thực hiện

- Kiểm tra path trước giải nén: không absolute path, traversal hoặc backslash; chỉ nhận định dạng ảnh/txt dự kiến, tổng uncompressed dưới50MB. Giữ nguyên36 tệp nguồn trong thư mục ignored `test-results/product-media-20261222/raw`.
- Decode toàn bộ JPG/WebP/AVIF, đo kích thước và SHA256; tạo manifest kỹ thuật `test-results/product-media-20261222/audit.json`. Có36 ảnh/12 folder,19 ảnh có ít nhất một cạnh dưới400px; không đồng nghĩa cả19 ảnh đều hỏng, nhưng không nên phóng lớn tùy tiện.
- Đã trực tiếp quan sát cả36 ảnh qua3 contact sheets `test-results/product-media-20261222/contact-sheet-{1,2,3}.jpg`. Thumbnails trong contact sheet chỉ phục vụ review, không phải ảnh sản phẩm được sửa/xuất bản.
- Một cặp trùng byte: `PK001/OIP (1).webp` và `PK001/OIP.webp`. Không xóa tệp gốc của người dùng.
- Chưa copy vào public assets, chưa tạo/kích hoạt SKU, chưa gắn product_images; không có mutation Neon hoặc ecobike_db, không thay schema. Không gắn ảnh mới vào6 sản phẩm DEMO với tên/model khác.

## Đối chiếu cần xử lý

| Folder | Mẫu đã dự kiến | Kết quả quan sát / bước tiếp |
|---|---|---|
| PK001 | Rockrider EXPL100 trắng | Hai ảnh trùng và ảnh bên hông; chưa có nguồn để xác nhận đúng mẫu. Cần link sản phẩm. |
| PK002 | Bơm tay Decathlon100 đen,8056700 | Tên AVIF ghi bơm kayak áp suất thấp8584855; cả nhóm là bơm đứng cho kayak. Cần bộ ảnh đúng8056700 hoặc quyết định đổi mẫu rõ ràng, không tự coi là bơm xe đạp. |
| PK003 | Elite Fly Tex550ml | Có nắp bảo vệ kiểu MTB và ảnh hai bình/kích cỡ khác nhau. Chọn đúng một biến thể550ml, xác nhận link; ảnh nhiều bình không làm ảnh chính một SKU. |
| PK004 | Shimano BP-B05S-RX Resin | Có ảnh ghi B05S-RX rõ; một ảnh225×225 có watermark cửa hàng. Ưu tiên ảnh đủ nét, đúng model và bổ sung nguồn. |
| XD001 | Giant ATX83027.5,2026 | Ảnh trộn màu và góc chụp, cạnh dài447–638px. Cần cùng màu/đúng đời và nguồn; chọn một ảnh chính sau xác minh. |
| XD002 | Giant Escape3 Disc2025 | Trộn màu/phiên bản; một ảnh có nhãn Escape3 Disc MY25, một ảnh1500px nhưng chưa chứng minh đúng phiên bản. Cần đối chiếu model/phanh/màu với nguồn, không tự chọn vì ảnh lớn. |
| XD003 | Giant Talon2,2025 | Cả3 ảnh chỉ100×100px và có màu khác nhau. Cần tải ảnh gốc lớn, không upscale để giả chất lượng. |
| XD004 | Giant Roam4,2025 | Ảnh trộn xe có cụm pin ở ống khung với xe còn lại; không coi là một SKU. Cần đúng Roam4 và cùng màu. |
| XE001 | VinFast Evo200 | Có ảnh chính1096×1330; ảnh khác màu. Giữ làm ứng viên, xác nhận biến thể/màu/nguồn trước khi xuất bản. |
| XE002 | Yamaha NEO's2026 | Có ảnh sản phẩm và ảnh bài viết chèn chữ; cần xác nhận đúng đời và một màu. Không dùng ảnh bài viết làm ảnh chính khi có ảnh sản phẩm sạch. |
| XE003 | VinFast Feliz S | Có `Honda-SH-Product-Range-Card.webp` là ảnh sai mẫu; hai ảnh khác cần nguồn xác minh. Loại ảnh Honda khỏi gallery Feliz S. |
| XE004 | VinFast Klara S2022 | Có poster ghi KLARA S2022, ảnh khác và tệp tên `vento-s...avif`. Không ghép Vento S vào Klara; cần ảnh Klara cùng màu. |

## Điều kiện tiếp tục

Ưu tiên người dùng bổ sung đúng ảnh PK002/XD003/XE003/XE004 và link nguồn cho các folder (một URL trang sản phẩm cho mỗi folder là đủ để bắt đầu). XD004 cũng cần loại ảnh khác dòng. Các ảnh đã có được giữ để chọn lọc, không yêu cầu gom lại toàn bộ36 ảnh. Chốt đúng biến thể/màu trước khi đổi tên/chuẩn hóa asset, alt text, thông số và publication proof. Khi thiếu nguồn chỉ ghi REVIEW_REQUIRED, không attestation SKU match, không duyệt/kích hoạt sản phẩm hoặc sửa lịch sử bằng SQL.

Ảnh đúng không thay thế quyết định giá/tồn/bảo hành và quy trình UC26→UC55. Tiếp tục bảo toàn baseline57 bảng và dữ liệu hiện có.
