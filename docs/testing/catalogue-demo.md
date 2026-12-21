# Bộ catalogue demo 12 SKU — 22/12/2026

Người dùng đã duyệt đúng bảng giá/tồn/giá vốn trong [đề xuất](../submission/catalogue-12-demo-proposal.md) và cho phép **nạp thêm BOOTSTRAP/OPENING**, không giả quyết định UC26/UC55. Đây là ngoại lệ khởi tạo demo bổ sung; quy trình tạo/kích hoạt SKU trong ứng dụng giữ nguyên.

## Dữ liệu và công cụ

- `scripts/data/catalogue-12-demo.json`: nguồn cố định 12 SKU, số tiền decimal chính xác, tồn minh họa, thông số đã đối chiếu và 24 ảnh có SHA256. Sau khi áp dụng, không sửa file này rồi chạy lại cùng batch.
- `scripts/extend-neon-demo-catalogue.cjs`: chỉ nhận file private `.env.release.private`, Neon `neondb`, baseline đúng 57 bảng và cờ `--approved-demo-20261222`. Không phải migration/seed tổng thể hoặc HTTP API. Không tự phát sinh tài khoản/quyền/nhập hàng/QC/công nợ/thu chi/bảo hành khách hàng.
- `docs/ui-ux/catalogue-12-media.json`: nguồn ảnh, model/màu, kích thước, alt/primary/hash. PK004 dùng ảnh gốc người dùng cung cấp (554×554), không nhận là ảnh tải từ hãng. 23 ảnh còn lại có nguồn trang hãng. Giữ nguyên byte, không AI/phóng to/xóa watermark.
- Tái sử dụng nguyên policy `DEMO-V1` đã có: sản phẩm12, pin6, động cơ12 tháng. Đây là bảo hành **demo EcoBike**, không phải bảo hành hãng. Những thông số điện áp/Ah/chuyển đổi700C chưa xác minh được giữ NULL, không thay bằng0. Không suy ra các SKU bootstrap đã qua đầy đủ bước UC26 thông thường.

Một transaction khóa batch, kiểm tra chính sách/collision, thêm reference label còn thiếu, products/specs/images, inventories, 24 serial `DEMO-*`, 28 movement `OPENING` và một audit `DEMO_CATALOG_BOOTSTRAPPED`. Serial và giá vốn là số liệu minh họa đã duyệt. Actor kỹ thuật NULL; không gán giả nhân viên Kho/Owner, không tạo approval request/price history để giả UC26/55. Kiểm tra cân bằng lượng/giá trị/serial trước COMMIT.

Lần gọi lại cùng nội dung trả kết quả mở đầu gốc; không cộng tồn hoặc trả sản phẩm/giá/ảnh/reservation về trạng thái mở đầu. Nội dung thay đổi, collision thiếu proof, proof lỗi/trùng hoặc sai target đều bị chặn; không sửa audit để phục hồi. Namespace fixture chỉ dùng được trên localhost + tên `ecobike_test_codex_*` + `current_database()` đúng; không cho dùng trên Neon.

## Áp dụng thực tế

Ngày22/12, `--check` READ ONLY xác nhận sẵn sàng; `--apply` đã COMMIT batch `ecobike-demo-catalogue-20261222-v1`, dataset SHA256 `02ecc08abc0d921c0c583572c84051e4a69a3666bd366592538aed2ebcfa9efd`.

Thêm12 sản phẩm (ID9–20),24 ảnh,24 xe và80 phụ kiện. Sau áp dụng Neon có20 sản phẩm,18 ACTIVE,0 đơn hàng. Baseline vẫn57 bảng/4 views/572 constraints. Snapshot READ ONLY trước/sau đối chiếu hash và count của14 bảng đơn/nhập/công nợ/tiền/approval/warranty cùng7 tập dữ liệu catalogue/tồn/serial/ledger cũ: **không đổi**. Không mutate `ecobike_db`.

Một lần kiểm tra Chrome READ ONLY khác dùng app thật tại5175→Neon:12 API chi tiết và24 hash ảnh khớp, tất cả ảnh trang đầu tải thật, không overflow tại390/768/1024/1440/1920, không console/page/network error. Không checkout hoặc tạo fixture trên Neon. Evidence private: `test-results/catalogue-12/neon-browser-result.json`, `neon-{before,after}.json`, `neon-listing-{390,1440}.png`, `neon-neos-1920.png`.

## Kiểm thử source

- Importer unit + PostgreSQL: **2/2 PASS**, bao gồm giá/tồn/cost/target/path/hash, rollback sau lỗi audit thực, hai client đồng thời, replay không ghi lại tồn, changed intent, proof lỗi, collision và bảo toàn dữ liệu khác. Log `logs/catalogue-12-import-tests.log`.
- Backend ảnh công khai/catalogue/cart/checkout/audit: **10/10 PASS**, compiled backend, tuần tự trên database finance57 bảng riêng; `logs/catalogue-backend-regression.log`. Audit query units **21/21 PASS**.
- Component giỏ hàng/transfer/session: **21/21 PASS**, strict component types và strict E2E types PASS. Root build PASS; frontend build sau sửa co ảnh PASS.
- Chrome `catalogue-demo.spec.ts`: home/listing, đủ12 chi tiết/24 gallery ảnh bằng chuột/phím, giá chính xác, public payload không cost/storage key; hai ca xe/phụ kiện→giỏ→reload→quote→đặt một đơn PLACED/UNPAID, snapshot policy đúng, reservation+1 nhưng tồn vật lý/giá vốn/ledger không đổi. API thật + PostgreSQL test, worker off, email `example.test`; không thanh toán/giao hàng giả.
- Axe toàn trang và overflow/khung ảnh tại5 độ rộng trên home/listing/3 loại chi tiết/cart/checkout. Đã quan sát screenshot trước và sau sửa: CSS grid ban đầu để ảnh intrinsic cao hơn khung và cắt ảnh dọc/vuông; ảnh nay bị ràng buộc đúng khung `contain`. Không chỉnh byte ảnh để che lỗi layout.

Hai lần browser đầu7/8: lần đầu worker Windows thoát3221226505 trước ca account switch; lần sau ca đó chạy và lộ selector cũ bị trùng link “Giỏ hàng” giữa header/footer mới. Sửa selector vào navigation có tên, giữ toàn bộ assertion/logout/account-isolation và giữ trace/log gốc. Lần reviewed **8/8 PASS (1.6 phút)**, `logs/catalogue-reviewed-browser.log`; post-integration **4/4 PASS (1.2 phút)**, `logs/catalogue-post-browser.log`. Không biến7/8 thành PASS hoặc xóa trace lỗi.

## Tự xem bản demo

1. Mở `http://127.0.0.1:5175/products` khi daemon local đang chạy từ worktree tích hợp. Hiện chỉ có12 mẫu có ảnh;6 DEMO cũ đã ngừng công khai theo yêu cầu tiếp theo của người dùng. Xem [bằng chứng gỡ sản phẩm không ảnh](unpictured-demo-retirement.md); các số18 ACTIVE ở phần snapshot bootstrap phía trên là trước lần gỡ này.
2. Tìm `XD001`, `XE002`, `PK001`; xem chi tiết, chọn ảnh và so giá với bảng đã duyệt.
3. Thêm vào giỏ, kiểm tra ảnh/tên/giá, đổi lượng rồi **Cập nhật**, F5 và mở checkout. Dữ liệu local daemon này nối Neon demo; thao tác đặt hàng của người dùng sẽ tạo đơn demo thật.
4. Muốn kiểm thử phá lỗi/concurrency dùng database test riêng, không làm fixture trên daemon Neon. Credentials vẫn cấp riêng, không đưa vào GitHub.

Local package hoàn chỉnh: ignored `test-results/anh-san-pham-hoan-thien-12-mau.zip`,24 ảnh + preview `test-results/catalogue-12/package/anh-san-pham/index.html` + nguồn. Original ZIP/raw và gói5 nhóm cũ giữ nguyên.

## Chưa hoàn tất

Không có live Render backend/Vercel website mới để nghiệm thu. Chưa có kết nối Render cho agent; cần kết nối tài khoản Render rồi provision Free, cấu hình secret riêng, health/API và proxy Vercel. Không dùng localhost làm backend cloud. Ordinary workers đang off; OTP cloud cần kiểm tra hàng chờ/recipient trước khi bật. Upload media thông thường,64UC/16workflow và nghiệm thu đầy đủ không được coi hoàn thành nhờ bộ bootstrap này.
