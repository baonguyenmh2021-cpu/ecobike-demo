# Hướng dẫn kiểm thử thực tế — Chặng 3: Nhập hàng, SKU, Công nợ NCC & Kiểm kê kho (`UC26–UC27`, `UC29–UC31`, `UC40–UC41`, `UC47`, `UC50`, `UC55`, `UC58`)

Tài liệu này hướng dẫn từng bước thao tác giống hệt người dùng thật trên trình duyệt Chrome (tạo nhà cung cấp → đề xuất & duyệt kích hoạt SKU mới → theo dõi cảnh báo tồn → lập & duyệt PO theo hạn mức ngân sách → nhập kho & kiểm tra QC → đối chiếu công nợ & thanh toán → đóng PO hai bước → kiểm kê kho hai bước), kèm **30 ảnh chụp màn hình thật** từ hệ thống chạy trên database test cô lập `ecobike_test_codex_nguyen_finance_20261202` (worker nền tắt, thuế `0%`, phí ship `0 đ`, không làm bẩn `neondb` hay `ecobike_db`).

> [!IMPORTANT]
> **Quy đổi tài khoản khi bạn tự bấm lại trên bản Neon (`http://127.0.0.1:5175`):**
> - **Tài khoản Neon (mật khẩu `Demo@1234`):** thay `demo_manager`, `demo_warehouse`, `demo_owner`, `demo_accountant` trong ảnh DB test bằng **`ecobike_manager`**, **`ecobike_warehouse`**, **`ecobike_owner`**, **`ecobike_accountant`**.
> - **Lưu ý phân quyền:** theo cấu hình hiện hành, **Quản lý (`MANAGER` / `UC47`)** là người tạo/cập nhật **Nhà cung cấp**; **Kho (`WAREHOUSE_STAFF`)** không có menu này.

---

## Tổng quan 11 Use Case trong Chặng 3

| UC | Nghiệp vụ | Vai trò thao tác | Kết quả Chrome thật | Ghi chú / Lưu ý thực tế |
|---|---|---|---|---|
| **UC47** | Quản lý nhà cung cấp (`/management/suppliers`) | `MANAGER` | **Đạt** | Tạo mới & cập nhật hồ sơ (`NCC-W3-577550`), bảo toàn lịch sử đơn nhập/công nợ/giao nhận; ngừng hợp tác dùng trạng thái thay vì xóa cứng |
| **UC26** | Quản lý kỹ thuật & đề xuất kích hoạt SKU (`/management/products/new`, `/management/products/:id`) | `WAREHOUSE_STAFF` | **Đạt** | Lưu nháp đủ 5 thông số xe đạp, gắn ảnh tham chiếu & trình gói `#5067` tới `PENDING_APPROVAL` (Kho không tự bật bán hoặc tự đặt giá) |
| **UC55** | Duyệt & áp dụng giá, kích hoạt SKU, chính sách bảo hành (`/management/pricing`) | `OWNER` | **Đạt có lưu ý** | Duyệt `#5067`, chờ qua mốc giờ hiệu lực rồi bấm **Áp dụng gói đã đến hạn** → SKU lên `ACTIVE · Phiên bản 5`. *Lưu ý: worker nền `PRICING_WORKER_ENABLED` tắt trong test nên Owner chủ động bấm áp dụng khi đến hạn* |
| **UC29** | Theo dõi & lịch sử cảnh báo tồn kho (`/management/inventory/alerts`) | `WAREHOUSE_STAFF` | **Đạt** | Mở cả danh sách cảnh báo tồn thấp & lịch sử cảnh báo với `0` lỗi API/UI |
| **UC31** | Quản lý đơn đặt hàng nhập & đóng PO (`/management/purchase-orders`, `/management/purchase-closures`) | `WAREHOUSE_STAFF` | **Đạt** | Lập & trình 2 PO (`PO3683`, `PO3684`), ghi nhận gửi NCC (`IN_PERSON`), đóng hoàn tất `PO3683` (`CLOSED`) sau bước xác nhận của Kế toán |
| **UC50** | Duyệt PO thông thường `≤ 50 triệu` (`/management/purchase-approvals`) | `MANAGER` | **Đạt** | Duyệt `PO3683` (`7.000.000 đ`) đúng hạn mức Quản lý và cam kết vào ngân sách tháng `2026-12` |
| **UC58** | Quản lý ngân sách nhập & duyệt đơn lớn `> 50 triệu` (`/management/purchase-budgets`, `/management/large-purchase-approvals`) | `OWNER` | **Đạt** | Nâng ngân sách tháng `2026-12` lên `450.000.000 đ` rồi duyệt đơn lớn `PO3684` (`52.500.000 đ`); chặn hạ ngân sách thấp hơn mức đã cam kết |
| **UC27** | Tiếp nhận hàng & kiểm tra chất lượng QC (`/management/goods-receipts`) | `WAREHOUSE_STAFF` | **Đạt** | Lập `GR1208` tách từng số khung `ACCEPTED`/`PENDING`, giữ hàng chờ ở cách ly, hoàn tất QC bổ sung → `COMPLETED` |
| **UC40** | Đối chiếu công nợ nhập & xác nhận đóng PO (`/management/receipt-debts`, `/management/purchase-closures`) | `ACCOUNTANT` | **Đạt** | Tạo công nợ `#822` (`7.000.000 đ`) đúng bằng giá trị hàng QC đạt trên `GR1208`, xác nhận đối soát tài chính trước khi Kho đóng `PO3683` |
| **UC41** | Thanh toán công nợ nhà cung cấp (`/management/debts`) | `ACCOUNTANT` | **Đạt** | Thanh toán đủ `7.000.000 đ` qua `Chuyển khoản (BANK)` → `PAID`, còn lại `0 đ` |
| **UC30** | Kiểm kê kho hai bước (`/management/stock-counts`, `/management/stock-count-approvals`) | `WAREHOUSE_STAFF` + `OWNER` | **Đạt** | Kho chốt snapshot + đếm số khung `#1496` → `SUBMITTED`; Owner rà soát độc lập và duyệt áp dụng nguyên tử → `APPLIED` (`390px` đạt `390/390`) |

## Chuỗi dữ liệu thực tế đã chạy thông suốt

| Bước | Tài khoản | UC | Kết quả thực tế trong phiên chạy Chrome (`task-6746`) |
| :--- | :--- | :--- | :--- |
| 1 | `demo_manager` | `UC47` | Tạo NCC `NCC-W3-577550` → đổi tên `Xe Xanh Việt Nam W3-577550` (`ACTIVE`, ID `1828`) |
| 2 | `demo_warehouse` | `UC26` | Tạo SKU nháp `XE-W3-577550` (`VEHICLE · BICYCLE`, `7344`) → gắn ảnh chính → trình gói kích hoạt `#5067` giá `4.500.000 đ` kèm bảo hành `WP-2581dd57...` |
| 3 | `demo_owner` | `UC55` | Duyệt `#5067` (`APPROVED`), chờ đến hiệu lực `12:23:37` → bấm `Áp dụng gói đã đến hạn` → SKU lên `ACTIVE · Phiên bản 5` |
| 4 | `demo_warehouse` | `UC29` | Mở `Cảnh báo tồn` và `Lịch sử cảnh báo tồn thấp` (đều không có lỗi) |
| 5 | `demo_warehouse` | `UC31` | Lập & trình 2 PO: `PO3683` (`2 xe × 3.500.000 = 7.000.000 đ`) và `PO3684` (`15 xe × 3.500.000 = 52.500.000 đ`) |
| 6 | `demo_manager` | `UC50` | Duyệt `PO3683` (`7.000.000 đ ≤ 50.000.000 đ`) trên `Duyệt đơn nhập` (`APPROVED`) |
| 7 | `demo_owner` | `UC58` | Nâng `Ngân sách nhập` kỳ `2026-12` lên `450.000.000 đ` → duyệt đơn lớn `PO3684` (`52.500.000 đ > 50.000.000 đ`) |
| 8 | `demo_warehouse` | `UC31` + `UC27` | Ghi nhận gửi NCC `SEND-W3-577550` cho `PO3683` → nhận `GR1208` (`2` xe: `FRM-W3-577550-01` `ACCEPTED`, `FRM-W3-577550-02` `PENDING`) → chạy QC bổ sung cho xe 2 lên `ACCEPTED` (`COMPLETED`) |
| 9 | `demo_accountant` | `UC40` + `UC41` | Đối chiếu `GR1208` ghi nợ `#822` (`7.000.000 đ`) → thanh toán đủ `7.000.000 đ` bằng `Chuyển khoản (BANK)` → trạng thái `PAID` → xác nhận đối soát đóng `PO3683` |
| 10 | `demo_warehouse` | `UC31` + `UC30` | Đóng hoàn tất `PO3683` (`CLOSED`) → chốt snapshot & lập phiếu kiểm kê `SC-83d966ab...` (`#1496`) khớp `2/0/0` và 2 số khung → trình Chủ cửa hàng (`SUBMITTED`) |
| 11 | `demo_owner` | `UC30` | Duyệt và áp dụng toàn bộ phiếu kiểm kê `#1496` (`APPLIED`) + kiểm tra màn hình `390px` (không tràn ngang `390/390`) |

---

## Phần A — Quản lý Nhà cung cấp (`UC47` · `demo_manager` / `ecobike_manager`)

1. Đăng nhập tài khoản **Quản lý** → chọn mục **`Nhà cung cấp`** ở menu trái (`/management/suppliers`).

![Danh sách nhà cung cấp UC47](./assets/stage3/st3_01-uc47-suppliers-list.png)

2. Bấm nút **`Thêm nhà cung cấp`** (mở form ngay trên trang) → nhập **Mã nhà cung cấp**, **Tên nhà cung cấp**, giữ trạng thái `Đang sử dụng (ACTIVE)` → bấm **`Tạo nhà cung cấp`** để chuyển sang trang chi tiết hồ sơ.

![Tạo hồ sơ nhà cung cấp UC47](./assets/stage3/st3_02-uc47-supplier-created.png)

3. Bấm **`Chỉnh sửa hồ sơ`**, sửa tên thành `Xe Xanh Việt Nam W3-...`, nhập **Lý do thay đổi** → bấm **`Lưu thay đổi`**. Các tab **`Đơn nhập`**, **`Công nợ`**, **`Giao nhận`** phía dưới vẫn giữ nguyên lịch sử (không bị xóa/sửa chéo).

![Cập nhật hồ sơ nhà cung cấp UC47](./assets/stage3/st3_03-uc47-supplier-updated.png)

---

## Phần B — Đề xuất SKU mới & Chủ cửa hàng duyệt kích hoạt (`UC26` → `UC55`)

### Bước 1: Kho soạn & trình gói kích hoạt SKU (`UC26` · `demo_warehouse` / `ecobike_warehouse`)

1. Mở **`Dữ liệu kỹ thuật SKU`** → bấm **`Đề xuất SKU mới`** (`/management/products/new`).
2. Điền đầy đủ **SKU** (`XE-W3-577550`), **Tên sản phẩm**, **Nhóm sản phẩm** (`Xe`), **Danh mục** (`Xe`), **Loại xe kỹ thuật** (`Xe đạp`), **Màu sắc**, **Mô tả kỹ thuật**, và đủ **5 thông số xe đạp** (*Vật liệu khung*, *Số cấp số* là số nguyên ví dụ `24`, *Loại phanh*, *Cỡ khung*, *Cỡ bánh* là số ví dụ `27`) → bấm **`Lưu SKU nháp`**.

![Biểu mẫu đề xuất SKU xe đạp mới UC26](./assets/stage3/st3_04-uc26-product-draft-form.png)

3. Ở trang chi tiết `/management/products/:id`:
   - Nhập **URL ảnh HTTPS** và **Mô tả ảnh đúng SKU**, giữ tích **`Đặt làm ảnh chính`** → bấm **`Lưu liên kết ảnh`**.
   - Kéo xuống mục **`Phê duyệt trước khi công khai`**: nhập **Giá bán đề xuất (`4500000`)**, **Hiệu lực đề xuất (giờ địa phương)** lớn hơn giờ hiện tại (ví dụ cộng thêm 1–2 phút), chọn **Nguồn chính sách bảo hành** đã duyệt, nhập **Lý do đề xuất**, tích **`Tôi đã kiểm tra các ảnh tham chiếu đúng SKU này`** → bấm **`Trình Chủ cửa hàng qua UC55`**.
   - Hệ thống chuyển SKU sang **`PENDING_APPROVAL`** (chưa công khai lên cửa hàng, chưa gán giá/bảo hành).

![Gói đề xuất kích hoạt SKU đã trình UC26](./assets/stage3/st3_05-uc26-product-submitted.png)

### Bước 2: Chủ cửa hàng phê duyệt & áp dụng gói đến hạn (`UC55` · `demo_owner` / `ecobike_owner`)

1. Đăng nhập tài khoản **Chủ cửa hàng** → menu trái **`Duyệt giá & SKU`** (`/management/pricing`) → thấy đề xuất `#5067` trạng thái `SUBMITTED`.

![Hàng đợi duyệt giá và kích hoạt SKU UC55](./assets/stage3/st3_06-uc55-pricing-queue.png)

2. Bấm vào **`Xem đề xuất 5067`**, chọn **`APPROVED`**, nhập lý do, tích xác nhận đã kiểm tra ảnh đúng SKU → bấm **`Ghi quyết định`**. Nếu chưa đến giờ hiệu lực đã đề xuất, nút **`Áp dụng gói đã đến hạn`** sẽ hiển thị trạng thái chờ (`Chưa đến thời điểm hiệu lực.`).

![Chủ cửa hàng đã duyệt gói nhưng chưa đến giờ hiệu lực UC55](./assets/stage3/st3_07-uc55-pricing-approved.png)

3. Khi qua mốc giờ hiệu lực, bấm **`Tải lại đề xuất`** → bấm **`Áp dụng gói đã đến hạn`**. Hệ thống áp dụng giá niêm yết `4.500.000 đ`, chính sách bảo hành `WP-2581dd57...` và đưa SKU sang **`ACTIVE`**.

![SKU đã áp dụng giá và lên trạng thái ACTIVE UC55](./assets/stage3/st3_08-uc55-sku-activated.png)

---

## Phần C — Theo dõi cảnh báo tồn & Lập đơn đặt hàng nhập (`UC29` & `UC31`)

1. Ở tài khoản **Kho (`demo_warehouse`)**, bấm **`Cảnh báo tồn`** (`/management/inventory/alerts`) để kiểm tra các SKU tồn thấp hoặc chưa có bản ghi tồn đầu (`Chưa có · Cần đối soát dữ liệu`).

![Danh sách cảnh báo tồn kho UC29](./assets/stage3/st3_09-uc29-inventory-alerts.png)

2. Bấm **`Lịch sử cảnh báo tồn thấp`** để xem các đợt cảnh báo đã mở / đã phục hồi theo từng SKU.

![Lịch sử cảnh báo tồn thấp UC29](./assets/stage3/st3_10-uc29-stock-notifications.png)

3. Vào **`Đặt hàng nhập`** → **`Lập đơn nhập`** (`/management/purchase-orders/new`):
   - Tìm nhà cung cấp `NCC-W3-...` và SKU vừa kích hoạt `XE-W3-...`, bấm **`Tìm danh mục`** → chọn đúng cả hai rồi bấm **`Thêm dòng hàng`**.
   - Nhập số lượng `2`, đơn giá nhập `3500000` (tổng `7.000.000 đ` — trong hạn mức Quản lý `50.000.000 đ`).

![Lập đơn đặt hàng nhập nháp UC31](./assets/stage3/st3_11-uc31-po-create.png)

4. Bấm **`Lưu bản nháp`** → vào chi tiết `PO3683` → bấm **`Trình duyệt đơn nhập`** (tạo yêu cầu `#5068: SUBMITTED · Quản lý`).  
   *(Lập thêm đơn thứ 2 `PO3684` với số lượng `15` × `3.500.000 = 52.500.000 đ` vượt ngưỡng `50.000.000 đ` để test luồng duyệt đơn lớn `UC58` của Owner.)*

![Đơn đặt hàng nhập PO3683 đã trình duyệt UC31](./assets/stage3/st3_12-uc31-po-submitted.png)

---

## Phần D — Duyệt PO theo hạn mức & Quản lý ngân sách (`UC50` & `UC58`)

### Bước 1: Quản lý duyệt PO thông thường ≤ 50 triệu (`UC50` · `demo_manager` / `ecobike_manager`)

1. Đăng nhập **Quản lý** → vào **`Duyệt đơn nhập`** (`/management/purchase-approvals`) → thấy `PO3683` (`7.000.000 đ`) đang `Chờ duyệt`.

![Hàng đợi duyệt đơn nhập thông thường UC50](./assets/stage3/st3_13-uc50-manager-approvals.png)

2. Mở `PO3683`, kiểm tra tỷ lệ sử dụng ngân sách tháng `2026-12`, chọn **`APPROVED`**, nhập lý do → bấm **`Ghi quyết định`**. Ngân sách được cam kết ngay khi duyệt (`+7.000.000 đ`).

![Quản lý đã phê duyệt đơn nhập thông thường PO3683 UC50](./assets/stage3/st3_14-uc50-po-approved.png)

### Bước 2: Chủ cửa hàng chỉnh ngân sách & duyệt đơn > 50 triệu (`UC58` · `demo_owner` / `ecobike_owner`)

1. Đăng nhập **Chủ cửa hàng** → mở **`Ngân sách nhập`** (`/management/purchase-budgets`). Nếu phần ngân sách còn lại của tháng `2026-12` không đủ cho đơn lớn, nhập mức mới (ví dụ `450000000`) kèm lý do → bấm **`Lưu ngân sách tháng`** (hệ thống ghi audit và không cho đặt thấp hơn số đã cam kết).

![Cấu hình ngân sách nhập hàng tháng UC58](./assets/stage3/st3_15-uc58-purchase-budget.png)

2. Mở **`Duyệt đơn lớn`** (`/management/large-purchase-approvals`) → mở `PO3684` (`52.500.000 đ`) → chọn **`APPROVED`** và ghi quyết định.

![Chủ cửa hàng duyệt đơn nhập giá trị lớn PO3684 UC58](./assets/stage3/st3_16-uc58-large-po-approved.png)

---

## Phần E — Ghi nhận gửi NCC, Nhập kho & Kiểm tra QC (`UC31` + `UC27` · `demo_warehouse`)

1. Quay lại tài khoản **Kho**, mở `PO3683` (`/management/purchase-orders/:id`) → điền kênh gửi (`IN_PERSON` — *Bàn giao trực tiếp*), mã tham chiếu, thời điểm gửi (không sớm hơn `approved_at` và không quá giờ hiện tại), link chứng từ → bấm **`Ghi nhận đã gửi NCC`** (trạng thái chuyển **`Đã gửi nhà cung cấp`**, không trừ thêm ngân sách).

![Ghi nhận chứng từ gửi đơn nhập PO3683 cho NCC UC31](./assets/stage3/st3_17-uc31-po-sent-to-supplier.png)

2. Bấm **`Đối chiếu nhận hàng & QC`**:
   - Nhập đợt nhận **2 xe**: `Số thực nhận = 2`, `QC đạt = 1`, `Bị loại = 0`, `Chờ QC = 1`.
   - Khai báo đúng từng số khung: `FRM-W3-577550-01` (`QC đạt`), `FRM-W3-577550-02` (`Chờ QC`) → bấm **`Ghi nhận nhập kho`**.

![Lập phiếu nhận hàng và phân loại QC ban đầu theo số khung UC27](./assets/stage3/st3_18-uc27-goods-receipt-form.png)

3. Bấm **`Xem phiếu vừa ghi nhận`** (`GR1208` đang ở trạng thái `PARTIAL`: 1 đạt đưa vào tồn bán, 1 chờ QC đang cách ly). Bấm nút **`Kiểm định hàng chờ · XE-W3-577550`**.

![Phiếu nhận hàng GR1208 trạng thái PARTIAL trước QC bổ sung UC27](./assets/stage3/st3_19-uc27-receipt-created.png)

4. Đổi kết quả xe `FRM-W3-577550-02` sang **`Đạt (ACCEPTED)`**, nhập ghi chú kiểm định → bấm **`Lưu QC bổ sung`**. Phiếu `GR1208` hoàn tất (`COMPLETED`, 2/2 xe đạt QC, tồn bán tăng đủ 2 xe).

![Hoàn tất QC bổ sung trên GR1208 UC27](./assets/stage3/st3_20-uc27-supplemental-qc-done.png)

---

## Phần F — Đối chiếu công nợ NCC, Thanh toán & Đóng PO (`UC40`, `UC41`, `UC31`)

1. Đăng nhập **Kế toán (`demo_accountant` / `ecobike_accountant`)** → vào **`Đối chiếu nợ nhập`** (`/management/receipt-debts`), nhập ID phiếu nhận `1208` → bấm **`Đối chiếu phiếu nhận`**.
2. Kiểm tra hệ thống tự tổng hợp từ hàng QC đạt (`7.000.000 đ`), nhập **Mã hóa đơn NCC**, **URL chứng từ**, **Lý do** → bấm **`Xác nhận ghi nợ theo QC đạt`** (chỉ ghi nợ, chưa chi tiền).

![Xác nhận công nợ theo số hàng QC đạt UC40](./assets/stage3/st3_21-uc40-receipt-debt-confirm.png)

3. Bấm **`Xem khoản nợ`** (`/management/debts/822`) để rà soát nghĩa vụ `7.000.000 đ` gắn với `GOODS_RECEIPT #1208`.

![Chi tiết khoản công nợ nhà cung cấp UC40](./assets/stage3/st3_22-uc40-supplier-debt-detail.png)

4. Vào **`Công nợ`** (`/management/debts`), tìm dòng của nhà cung cấp `Xe Xanh Việt Nam W3-...`, bấm **`Thanh toán`** → nhập `7000000`, chọn tài khoản tiền `BANK` (*Chuyển khoản*) → bấm **`Xác nhận`**. Dòng nợ chuyển **`PAID`** (`Còn lại: 0 đ`).

![Thanh toán đủ khoản công nợ nhà cung cấp UC41](./assets/stage3/st3_23-uc41-debt-paid.png)

5. Vào **`Đối soát và đóng PO`** (`/management/purchase-closures?purchaseOrderId=...`):
   - **Kế toán** nhập mã tham chiếu, link chứng từ, lý do → bấm **`Xác nhận công nợ đã đối soát và thanh toán đủ`**.

![Kế toán xác nhận đối soát tài chính cho PO3683](./assets/stage3/st3_24-uc40-po-closure-confirmed.png)

6. Đổi về **Kho (`demo_warehouse`)** → mở **`Đối soát và đóng PO`** của đúng `PO3683`, nhập lý do → bấm **`Đóng PO đã đối soát`**. Trạng thái PO thành **`Đã đóng (CLOSED)`**, bảo toàn nguyên lịch sử nhận hàng, công nợ và ngân sách.

![Kho đóng hoàn tất PO3683](./assets/stage3/st3_25-uc31-po-closed.png)

---

## Phần G — Kiểm kê kho hai bước & Kiểm tra di động (`UC30` + `390px`)

1. Với **Kho (`demo_warehouse`)**, vào **`Kiểm kê kho`** → **`Lập phiếu kiểm kê`** (`/management/stock-counts/new`), tìm SKU `XE-W3-577550`, tích chọn và bấm **`Chốt snapshot tồn`**.
2. Nhập thực đếm `2`, giữ hàng `0`, cách ly `0`, danh sách số khung **mỗi dòng một số** (`FRM-W3-577550-01` và `FRM-W3-577550-02`), lý do giải trình, tích **`Tôi đã kiểm đếm theo snapshot hiện tại, gồm hàng giữ và cách ly.`** → bấm **`Lưu phiếu nháp`**.

![Phiếu nháp kiểm kê khớp snapshot và serial UC30](./assets/stage3/st3_26-uc30-stock-count-draft.png)

3. Nhập lý do trình → bấm **`Trình Chủ cửa hàng`**. Trạng thái chuyển **`Chờ Chủ cửa hàng duyệt (SUBMITTED)`**; tồn/serial/giá vốn chưa thay đổi.

![Phiếu kiểm kê đã trình Chủ cửa hàng UC30](./assets/stage3/st3_27-uc30-stock-count-submitted.png)

4. Đăng nhập **Chủ cửa hàng (`demo_owner`)** → mở **`Duyệt kiểm kê`** (`/management/stock-count-approvals`) → mở phiếu vừa trình để xem lại `Quan sát gốc của kho` và `Serial gốc`.

![Màn hình Chủ cửa hàng rà soát phiếu kiểm kê UC30](./assets/stage3/st3_28-uc30-owner-count-review.png)

5. Nhập lý do phê duyệt → bấm **`Duyệt và áp dụng toàn bộ phiếu`**. Trạng thái chuyển **`Đã áp dụng (APPLIED)`** với dấu vết áp dụng nguyên tử (`Tồn sau áp dụng 2 · Cách ly 0 · Giá vốn bình quân 3500000.00 VND`).

![Chủ cửa hàng đã duyệt và áp dụng phiếu kiểm kê UC30](./assets/stage3/st3_29-uc30-owner-count-applied.png)

6. Kiểm tra ở độ rộng di động **`390×844`**: các bảng chuyển sang dạng thẻ dọc (`scrollWidth = 390`, `clientWidth = 390`, không tràn ngang trên cả `/management/stock-count-approvals/:id` và `/management/pricing`).

![Giao diện duyệt kiểm kê trên màn hình 390px](./assets/stage3/st3_30-mobile-count-approval-390.png)

---

## Ghi nhận kỹ thuật khi kiểm thử Chrome Chặng 3

- **Kết quả chạy:** `STAGE3_WALKTHROUGH_COMPLETE shots=30 consoleErr=10 pageErr=0 api5xx=0` (`0` lỗi JS chưa bắt, `0` lỗi HTTP `5xx`, không tràn ngang `390/390` ở cả `/management/stock-count-approvals/:id` và `/management/pricing`).
- **Chi tiết `10` mục `consoleErr`:** đều là các yêu cầu kiểm tra phiên `/auth/me` trả `401 (Unauthorized)` dự kiến khi về trang `/login` ở trạng thái chưa đăng nhập giữa các lần đổi vai trò.
- **Lưu ý dữ liệu test sau phiên chạy:** Trên DB test `ecobike_test_codex_nguyen_finance_20261202`, kỳ ngân sách `2026-12` đã được nâng lên `450.000.000 đ` qua màn hình `UC58` để duyệt hợp lệ đơn lớn `PO3684`.
