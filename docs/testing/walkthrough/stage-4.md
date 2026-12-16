# Hướng dẫn kiểm thử thực tế — Chặng 4: Hậu mãi, Đổi trả, Bảo hành, Sửa chữa, Nhân sự, Phản hồi, Báo cáo & Dashboard (`21 UC` + nối `UC22`)

Tài liệu này hướng dẫn từng bước thao tác giống hệt người dùng thật trên trình duyệt Chrome để bạn tự bấm kiểm tra toàn bộ **21 Use Case của Chặng 4** (`UC15, UC17, UC18, UC19, UC25, UC33, UC34, UC35, UC36, UC37, UC42, UC44, UC45, UC46, UC49, UC51, UC52, UC53, UC54, UC57, UC59`) cùng phần nối **lập chứng từ điều chỉnh (`UC22`)**, kèm **30 ảnh chụp màn hình thật** trên database test cô lập `ecobike_test_codex_nguyen_finance_20261202` (**57 bảng** chuẩn, giữ nguyên `ecobike_db` và Neon `neondb`).

> [!IMPORTANT]
> **Quy đổi tài khoản & môi trường khi bạn tự bấm lại trên bản Neon (`http://127.0.0.1:5175`) hoặc bản Demo 60 bảng (`ecobike_demo_60`):**
> - **Tài khoản Neon (mật khẩu `Demo@1234`):** thay `demo_user`, `demo_sales`, `demo_manager`, `demo_accountant`, `demo_tech`, `demo_owner` trong ảnh bằng **`ecobike_customer`**, **`ecobike_sales`**, **`ecobike_manager`**, **`ecobike_accountant`**, **`ecobike_tech`**, **`ecobike_owner`**.
> - **Lưu ý mục `Chi phí vận hành (/management/expenses)`:** mục này thuộc phần mở rộng **60 bảng** (`002_expenses.sql`), không nằm trong `64 UC` gốc và chưa được bật trên test DB `57 bảng` (`ecobike_test_codex_*`), nên khi test trên DB 57 bảng trang này báo `409 Conflict` có kiểm soát; muốn bấm tính năng chi phí vận hành & chốt kỳ, hãy chạy trên DB `ecobike_demo_60`.
> - **Số liệu ví dụ ghi nhận từ phiên chạy thật (`task-7023`):** Đơn gốc `ORD4670` (`500.000 đ`, `INV1616`), đổi trả `RET383` (`#383`), chứng từ điều chỉnh `INV1618`, khoản hoàn `#573`, phản hồi `FB178`, nhân viên `NV-W4-696345` (`#582`), xe số khung `E2EREP-47D666` (`DEMO-V1`), bảo hành `WR26`, ngoại lệ `#5082`, sửa chữa `REP014`.
> - **Tổng hợp 64/64 UC qua 4 chặng:** Chặng 1 (`15 UC`) + Chặng 2 (`17 UC`) + Chặng 3 (`11 UC`) + Chặng 4 (`21 UC`) = **64/64 UC**.

---

## Tổng quan 21 Use Case trong Chặng 4 (cùng phần nối `UC22`)

| UC | Nghiệp vụ | Vai trò thao tác | Kết quả Chrome thật | Ghi chú / Lưu ý thực tế |
|---|---|---|---|---|
| **UC15** | Khách gửi yêu cầu đổi trả (`/returns/new`) | `CUSTOMER` | **Đạt** | Tạo `RET383` (`RETURN`, `1` SP) trên đơn `ORD4670` trong hạn 7 ngày; chưa cộng tồn hay hoàn tiền ngay |
| **UC19** | Khách gửi phản hồi / góp ý (`/feedback/new`, `/feedback/:id`) | `CUSTOMER` | **Đạt** | Tạo `FB178` gắn đơn `ORD4670`, hiện trạng thái `Mới tiếp nhận` (`OPEN`) kèm hạn xử lý |
| **UC25** | Tiếp nhận & QC hàng trả (`/management/returns/:id`) | `SALES_STAFF` | **Đạt** | Nhận hàng vào khu cách ly (`RECEIVED_PENDING_APPROVAL`) → sau khi Manager duyệt, hoàn tất QC `RESTOCKABLE` (`COMPLETED`), cập nhật lại tồn bán |
| **UC51** | Duyệt yêu cầu đổi trả thông thường (`/management/returns/:id`) | `MANAGER` | **Đạt** | Duyệt `#5081` (`APPROVED`, số lượng `1`) tách biệt người đề xuất & người duyệt, ghi `RETURN_DECIDED` |
| **UC22** *(nối)* | Lập chứng từ điều chỉnh (`/management/invoices/new`) | `SALES_STAFF` | **Đạt** | Lập `INV1618` (`-250.000 đ`, `ISSUED`) gắn đúng chứng từ gốc `INV1616` và phiếu `RET383` |
| **UC42** | Quản lý & chi hoàn tiền (`/management/refunds`) | `ACCOUNTANT` | **Đạt có lưu ý** | Chi hoàn `250.000 đ` (`#573`, `SUCCESS`, mã `REF-W4-696345`, ghi sổ tiền `OUT`). *Lưu ý Chrome log 1 cảnh báo regex `pattern` `[A-Za-z0-9/_-]{6,80}` ở ô mã GD nhưng vẫn submit bình thường* |
| **UC46** | Quản lý hồ sơ nhân viên (`/management/employees`) | `MANAGER` | **Đạt** | Tạo mới & cập nhật bộ phận hồ sơ `#582` (`NV-W4-696345`); bảo toàn quyền và trạng thái tài khoản |
| **UC49** | Xử lý phản hồi khách hàng (`/management/feedback/:id`) | `MANAGER` | **Đạt** | Phân công nhân viên, trả lời xác nhận và đóng phiếu `FB178` → `RESOLVED` |
| **UC18** | Tra cứu bảo hành (`/warranty/lookup`) | `CUSTOMER` | **Đạt** | Tra cứu số khung `E2EREP-47D666` hiện rõ hạn khung/pin/động cơ theo `DEMO-V1` (`390px` đạt `390/390`) |
| **UC17** | Gửi yêu cầu bảo hành (`/warranty/request`) | `CUSTOMER` | **Đạt có lưu ý** | Gửi thành công `WR26` (`SUBMITTED`). *Lưu ý UX: khi xe vướng đơn đổi trả chưa xong (`RET331`), API trả `409` kèm lý do chi tiết nhưng UI chỉ hiển thị thông điệp chung `"Phát sinh xung đột dữ liệu."`* |
| **UC33** | Tiếp nhận yêu cầu bảo hành (`/management/warranties/:id`) | `TECHNICIAN` | **Đạt** | Tiếp nhận xe theo `WR26` → `RECEIVED` kèm biên bản hiện trạng và phụ kiện đi kèm |
| **UC34** | Kiểm tra điều kiện theo chính sách (`/management/warranties/:id`) | `TECHNICIAN` | **Đạt có lưu ý** | Đối chiếu `DEMO-V1` kết luận `INELIGIBLE` (`ASSESSED`). *Lưu ý CSS nhỏ ở `st4_14`/`st4_15`: dòng tiêu đề `"Lập phiếu sửa chữa (UC35)"` hơi chạm viền trên nút cùng tên* |
| **UC57** | Trình & duyệt ngoại lệ hậu mãi (`/management/after-sales-exceptions/:id`) | `TECHNICIAN` + `OWNER` | **Đạt** | Kỹ thuật trình `#5082` (`350.000 đ`, `STORE_ABSORBED`); Owner duyệt `APPROVED` và giữ nguyên kết luận kỹ thuật `UC34` |
| **UC35** | Lập & xử lý phiếu sửa chữa (`/management/repairs/:id`) | `TECHNICIAN` | **Đạt** | Tạo `REP014` từ `WR26`; phiếu `Bảo hành miễn phí` mở ở `IN_PROGRESS` (`0 đ`), sau QC chuyển `READY` → `DELIVERED` (`390px` đạt `390/390`) |
| **UC36** | Xuất / hoàn phụ tùng sửa chữa (`/management/repairs/:id`) | `TECHNICIAN` | **Đạt** | Xuất `2` phụ tùng `REPP_49CE3A00` rồi hoàn `1`, giữ ròng `1` (`150.000 đ`) khớp `stock_movements` |
| **UC37** | Cập nhật tiến độ sửa chữa (`/management/repairs/:id`) | `TECHNICIAN` | **Đạt** | Ghi mốc `QC_DONE` bất biến kèm serial linh kiện cũ/mới (`GRIP-OLD-01 → GRIP-NEW-696345`) |
| **UC52** | Báo cáo doanh thu (`/management/revenue-report`) | `MANAGER` | **Đạt** | Tổng hợp doanh thu giao hoàn tất theo kênh, ghi giảm `RET383`, tách riêng dòng tiền và cảnh báo nguồn chưa chốt |
| **UC53** | Báo cáo tồn kho (`/management/inventory-report`) | `MANAGER` | **Đạt** | Xem tồn toàn bộ `5912 SKU`, biến động sổ `stock_movements` và danh sách số khung `AVAILABLE` khớp vật lý |
| **UC44** | Báo cáo tài chính nội bộ (`/management/finance-report`) | `ACCOUNTANT` | **Đạt (trên 57 bảng)** | Hiển thị doanh thu, COGS snapshot, sổ tiền `IN`/`OUT` & công nợ; giữ trung thực `Chi phí vận hành: Chưa xác định` khi chưa có dữ liệu chi phí 60 bảng |
| **UC45** | Xuất báo cáo Excel / PDF (`/management/finance-report`) | `ACCOUNTANT` | **Đạt** | Tải đầy đủ `ecobike-finance-2026-12-01-2027-01-01-ALL.xlsx` và `.pdf` đúng kỳ lọc |
| **UC54** | Dashboard tổng quan Owner (`/management/dashboard`) | `OWNER` | **Đạt** | Đọc 4 khối KPI từ DB thật, chỉ gắn link tới màn hình Owner có quyền (`390px` đạt `390/390`) |
| **UC59** | Báo cáo lợi nhuận (`/management/reports/profit`) | `OWNER` | **Đạt (trên 57 bảng)** | Tính lợi nhuận gộp (`366 555 571.28 VND` / `28.97%`); giữ `Chưa xác định` cho lợi nhuận hoạt động thay vì mặc định `0` |
| *(Mở rộng 60 bảng)* | Chi phí vận hành (`/management/expenses`) | `ACCOUNTANT` | **Không chạy được trên DB test 57 bảng** | DB test 57 bảng cố ý không áp `002_expenses.sql` nên API trả `409` (`"Phát sinh xung đột dữ liệu."`); cần chạy trên `ecobike_demo_60` (60 bảng) để kiểm tra |

---

## Tổng quan luồng thao tác Chặng 4

```mermaid
flowchart LR
  C1["demo_user: UC15 Đổi trả (ORD4670 -> RET383)"] --> S1["demo_sales: UC25 Tiếp nhận cách ly"]
  S1 --> M1["demo_manager: UC51 Duyệt đổi trả"]
  M1 --> S2["demo_sales: UC25 QC RESTOCKABLE + UC22 INV1618"]
  S2 --> A1["demo_accountant: UC42 Chi hoàn tiền #573"]
  C2["demo_user: UC19 Phản hồi FB178"] --> M2["demo_manager: UC46 Nhân sự & UC49 Đóng phản hồi"]
  C3["demo_user: UC18 Tra cứu -> UC17 Gửi WR26"] --> T1["demo_tech: UC33 Tiếp nhận -> UC34 INELIGIBLE"]
  T1 --> O1["demo_owner: UC57 Duyệt ngoại lệ #5082"]
  O1 --> T2["demo_tech: UC35 REP014 -> UC36 Phụ tùng -> UC37 Giao xe"]
  M3["demo_manager: UC52 Doanh thu & UC53 Tồn kho"] --> A2["demo_accountant: UC44 Tài chính & UC45 Xuất XLSX/PDF"]
  A2 --> O2["demo_owner: UC54 Dashboard & UC59 Lợi nhuận"]
```

---

## Phần 1 — Khách hàng gửi yêu cầu đổi trả (`UC15`) & phản hồi (`UC19`)

### Bước 1.1 — Tạo yêu cầu đổi trả cho đơn đã giao (`UC15`)

- **Tài khoản:** `demo_user`
- **Đường dẫn bắt đầu:** Đăng nhập `/login` → **Đơn hàng** → mở chi tiết `/account/orders/ORD4670` → bấm **Yêu cầu đổi trả đơn này (UC15)** (chuyển tới `/returns/new?code=ORD4670`).
- **Thao tác thực tế:**
  1. Kiểm tra dòng sản phẩm còn số lượng hợp lệ trong hạn chính sách (`7 ngày`), chọn loại yêu cầu `RETURN`.
  2. Nhập **Số lượng** `1`, **Lý do** (`Phụ kiện W4-696345 bị trầy nhẹ bao bì ngoài, đề nghị trả 1 sản phẩm nguyên tem`) và **Đường dẫn ảnh minh chứng** (`https://example.test/returns/w4-696345.jpg`).
  3. Bấm **Gửi yêu cầu đổi trả**.
- **Kết quả mong đợi:** Hệ thống tạo phiếu `RET383` ở trạng thái `Đã gửi yêu cầu (chờ duyệt/tiếp nhận)` (`REQUESTED`); **chưa** tự tăng tồn bán và **chưa** hoàn tiền ngay.

![UC15 Khách hàng gửi yêu cầu đổi trả](./assets/stage4/st4_01-uc15-customer-return.png)

### Bước 1.2 — Gửi phản hồi / góp ý về đơn hàng (`UC19`)

- **Tài khoản:** `demo_user`
- **Thao tác thực tế:** Quay lại `/account/orders/ORD4670` → bấm **Gửi phản hồi về đơn này** (`/feedback/new?code=ORD4670`), chọn loại `FEEDBACK`, nhập nội dung góp ý đóng gói rồi bấm **Gửi phản hồi**. Sau đó bấm **Xem lịch sử xử lý** trên khung thông báo.
- **Kết quả mong đợi:** Hệ thống cấp mã `FB178`, hiển thị trạng thái **Mới tiếp nhận** (`OPEN`), hạn xử lý và nội dung trao đổi ban đầu.

![UC19 Khách hàng gửi phản hồi và xem lịch sử xử lý](./assets/stage4/st4_02-uc19-customer-feedback.png)

---

## Phần 2 — Tiếp nhận, duyệt, QC đổi trả, chứng từ điều chỉnh & hoàn tiền (`UC25 → UC51 → UC22 → UC42`)

### Bước 2.1 — Sales tiếp nhận hàng trả vào kho cách ly (`UC25` bước nhận hàng)

- **Tài khoản:** `demo_sales`
- **Thao tác thực tế:** Mở menu **Đổi trả & QC** (`/management/returns`) → mở phiếu `RET383` → nhập tình trạng thực tế và ảnh đối chứng, bấm **Xác nhận tiếp nhận & cách ly**.
- **Kết quả mong đợi:** Trạng thái chuyển sang `RECEIVED_PENDING_APPROVAL` (hàng nằm ở khu cách ly chờ QC/duyệt, tồn khả dụng **chưa tăng**), tự động mở yêu cầu duyệt `#5081` (`RETURN_STANDARD`).

![UC25 Tiếp nhận hàng trả vào kho cách ly](./assets/stage4/st4_03-uc25-return-received.png)

### Bước 2.2 — Quản lý duyệt yêu cầu đổi trả thông thường (`UC51`)

- **Tài khoản:** `demo_manager`
- **Thao tác thực tế:** Mở `/management/returns/383` (hoặc chọn từ **Đổi trả & QC**), chọn quyết định `APPROVED`, **Số lượng duyệt** `1`, nhập **Lý do quyết định** (đủ hóa đơn gốc, còn hạn 7 ngày, đã nhập cách ly) → bấm **Lưu quyết định UC51**.
- **Kết quả mong đợi:** Trạng thái đổi thành `APPROVED`; lịch sử duyệt `#5081` ghi rõ người đề xuất (`demo_user`) và người duyệt (`demo_manager`) tách biệt, kèm nhật ký `RETURN_DECIDED`.

![UC51 Manager duyệt yêu cầu đổi trả thông thường](./assets/stage4/st4_04-uc51-return-approved.png)

### Bước 2.3 — Sales hoàn tất kiểm tra QC hàng trả (`UC25` bước QC)

- **Tài khoản:** `demo_sales`
- **Thao tác thực tế:** Mở lại `/management/returns/383`, chọn kết luận QC `RESTOCKABLE` (hàng đạt chất lượng nhập lại tồn bán), nhập ghi chú kiểm tra → bấm **Hoàn tất QC đổi trả**.
- **Kết quả mong đợi:** Phiếu `RET383` chuyển thành `COMPLETED` (`QC PASSED`), cộng lại tồn bán và ghi nhận giá trị hoàn `250.000 đ + VAT 0 đ` (giá vốn hoàn `150.000 đ`), mở sẵn nút **Lập chứng từ điều chỉnh UC22** liên kết với chứng từ gốc `INV1616`.

![UC25 Hoàn tất kiểm tra QC đổi trả RESTOCKABLE](./assets/stage4/st4_05-uc25-return-qc-completed.png)

### Bước 2.4 — Phát hành chứng từ điều chỉnh (`UC22`) & xác nhận hoàn tiền (`UC42`)

- **Tài khoản `demo_sales` (`UC22`):** Bấm **Lập chứng từ điều chỉnh UC22** ngay trên chi tiết `RET383`, kiểm tra liên kết `INV1616` và giá trị điều chỉnh rồi bấm **Phát hành chứng từ** → sinh chứng từ nội bộ `INV1618` (`-250.000 đ`, `ISSUED`).
- **Tài khoản `demo_accountant` (`UC42`):** Menu **Hoàn tiền** → **Tạo phiếu hoàn tiền** → tìm `ORD4670`, điền số tiền `250000`, phương thức chuyển khoản và lý do → chuyển sang chi tiết **Khoản hoàn #573** → chọn `SUCCESS`, nhập mã giao dịch ngân hàng `REF-W4-696345` và chứng từ → bấm **Xác nhận đã chi tiền**.
- **Kết quả mong đợi:** Ghi sổ tiền chi (`cash_transactions OUT`) khớp khoản đã thu `1383`.

> [!NOTE]
> Khi kiểm tra trang tạo hoàn tiền (`NewRefundPage`) trên Chrome bản mới, DevTools ghi nhận cảnh báo console về biểu thức kiểm tra định dạng của ô input (`Pattern attribute value [A-Za-z0-9/_-]{6,80} is not a valid regular expression` do cờ `/v`), nhưng việc nhập `REF-W4-696345` và xác nhận hoàn tiền vẫn chạy thành công.

![UC22 Phát hành chứng từ điều chỉnh INV1618](./assets/stage4/st4_06-uc22-return-adjustment-invoice.png)
![UC42 Kế toán xác nhận chi hoàn tiền và ghi sổ tiền](./assets/stage4/st4_07-uc42-refund-settled.png)

---

## Phần 3 — Quản lý hồ sơ nhân viên (`UC46`) & xử lý phản hồi khách hàng (`UC49`)

### Bước 3.1 — Tạo và cập nhật hồ sơ nhân viên (`UC46`)

- **Tài khoản:** `demo_manager`
- **Thao tác thực tế:** Menu **Nhân viên** (`/management/employees`) → chọn 1 tài khoản nội bộ chưa có hồ sơ nhân sự, nhập **Mã nhân viên** `NV-W4-696345`, **Bộ phận** `Chăm sóc khách hàng`, lý do → bấm **Tạo hồ sơ**. Sau khi mở chi tiết hồ sơ `#582`, đổi **Bộ phận** thành `Hậu mãi & CSKH`, nhập lý do thay đổi và bấm **Lưu thay đổi**.
- **Kết quả mong đợi:** Hồ sơ lưu mới và cập nhật độc lập; thông báo nhấn mạnh **"Quyền và trạng thái tài khoản không tự thay đổi."**

![UC46 Tạo mới hồ sơ nhân viên NV-W4-696345](./assets/stage4/st4_08-uc46-employee-created.png)
![UC46 Cập nhật bộ phận hồ sơ nhân viên](./assets/stage4/st4_09-uc46-employee-updated.png)

### Bước 3.2 — Phân công, trả lời & đóng phiếu phản hồi (`UC49`)

- **Tài khoản:** `demo_manager`
- **Thao tác thực tế:** Menu **Phản hồi** (`/management/feedback`) → mở `FB178` → chọn nhân viên `NV-W4-696345` và bấm **Phân công** → nhập nội dung trả lời khách và bấm **Gửi phản hồi** → nhập kết luận xử lý và bấm **Đóng phiếu với kết quả**.
- **Kết quả mong đợi:** Lịch sử trao đổi ghi đủ cả câu hỏi của khách, lời phản hồi của CSKH và kết luận cuối, phiếu chuyển sang trạng thái `RESOLVED`.

![UC49 Phân công trả lời và đóng phiếu phản hồi FB178](./assets/stage4/st4_10-uc49-feedback-resolved.png)

---

## Phần 4 — Bảo hành, kiểm tra điều kiện & duyệt ngoại lệ (`UC18 → UC17 → UC33 → UC34 → UC57`)

### Bước 4.1 — Khách hàng tra cứu bảo hành (`UC18`) và gửi yêu cầu (`UC17`)

- **Tài khoản:** `demo_user`
- **Thao tác thực tế (`UC18`):** Vào `/warranty/lookup`, nhập số khung `E2EREP-47D666` → bấm **Tra cứu bảo hành**. Màn hình hiện rõ xe `Xe Điện E2E Sửa Chữa`, đơn `POS4020`, chính sách `DEMO-V1` và thời hạn riêng cho khung (`2027-12-08`), pin (`2027-06-08`) và động cơ (`2027-12-08`).
- **Thao tác thực tế (`UC17`):** Bấm **Gửi yêu cầu bảo hành cho xe này**, mô tả lỗi tay nắm/chân chống bị va chạm + URL minh chứng → bấm **Gửi yêu cầu bảo hành**.
- **Kết quả mong đợi:** Sinh yêu cầu `WR26` (`SUBMITTED`).

![UC18 Khách tra cứu thông tin và hạn bảo hành theo số khung](./assets/stage4/st4_11-uc18-warranty-lookup.png)
![UC17 Khách gửi yêu cầu bảo hành WR26](./assets/stage4/st4_12-uc17-warranty-request.png)

### Bước 4.2 — Kỹ thuật viên tiếp nhận xe (`UC33`) & đối chiếu chính sách (`UC34`)

- **Tài khoản:** `demo_tech`
- **Thao tác thực tế (`UC33`):** Menu **Bảo hành** (`/management/warranties`) → mở `WR26` → nhập biên bản tình trạng khi nhận & phụ kiện đi kèm → bấm **Xác nhận tiếp nhận xe (RECEIVED)**.
- **Thao tác thực tế (`UC34`):** Chọn bộ phận hư hỏng `OTHER`, kết luận kỹ thuật `INELIGIBLE` (vết cấn va chạm ngoại quan không thuộc lỗi kỹ thuật mặc định), điền bằng chứng & lý do → bấm **Lưu kết luận kiểm tra (ASSESSED)**.
- **Kết quả mong đợi:** Phiếu sang trạng thái `ASSESSED` · `Ngoài điều kiện bảo hành`, ghi nhận kiểm tra `DEMO-V1` và mở khối trình ngoại lệ `UC57`.

![UC33 Kỹ thuật viên tiếp nhận xe bảo hành WR26](./assets/stage4/st4_13-uc33-warranty-received.png)
![UC34 Kỹ thuật viên đối chiếu chính sách và đánh giá INELIGIBLE](./assets/stage4/st4_14-uc34-warranty-assessed.png)

### Bước 4.3 — Trình và duyệt ngoại lệ bảo hành (`UC57`)

- **Kỹ thuật viên trình ngoại lệ (`demo_tech`):** Trên phiếu `WR26`, nhập căn cứ hỗ trợ khách hàng thân thiết, chi phí dự kiến `350000`, chọn `STORE_ABSORBED` (`Cửa hàng chịu chi phí`) → bấm **Trình Owner duyệt ngoại lệ (UC57)** → sinh hồ sơ `#5082`.
- **Chủ cửa hàng duyệt độc lập (`demo_owner`):** Menu **Ngoại lệ hậu mãi** (`/management/after-sales-exceptions/5082`), chọn quyết định `APPROVED`, giữ trách nhiệm `STORE_ABSORBED`, nhập lý do → bấm **Xác nhận quyết định UC57**.
- **Kết quả mong đợi:** Quyết định `#5082` lưu bất biến là `APPROVED`, đồng thời vẫn bảo toàn nguyên kết luận kỹ thuật ban đầu `UC34` (`INELIGIBLE`).

> [!NOTE]
> Quan sát giao diện `StaffWarrantyDetailPage` (`st4_14`, `st4_15`): ở cột phải ngay dưới nút trình ngoại lệ, dòng tiêu đề nhỏ `"Lập phiếu sửa chữa (UC35)"` hơi chạm viền trên của nút cùng tên; chức năng bấm vẫn hoạt động bình thường.

![UC57 Trình Owner duyệt ngoại lệ #5082](./assets/stage4/st4_15-uc57-warranty-escalated.png)
![UC57 Owner phê duyệt ngoại lệ và bảo toàn kết luận kỹ thuật](./assets/stage4/st4_16-uc57-owner-exception-approved.png)

---

## Phần 5 — Sửa chữa, xuất/hoàn phụ tùng & nhật ký tiến độ (`UC35 → UC36 → UC37`)

### Bước 5.1 — Lập phiếu sửa chữa từ yêu cầu bảo hành (`UC35`)

- **Tài khoản:** `demo_tech`
- **Thao tác thực tế:** Mở lại `WR26` → bấm **Lập phiếu sửa chữa (UC35)** (`/management/repairs?warrantyRequestId=26`), nhập chẩn đoán ban đầu & ghi chú tiếp nhận xưởng → bấm **Lập phiếu sửa chữa (UC35)**.
- **Kết quả mong đợi:** Tạo phiếu `REP014` (id `14`), vì `WR26` đã được Owner duyệt ngoại lệ `Bảo hành miễn phí` (`STORE_ABSORBED`), phiếu tự mở thẳng ở trạng thái `Đang sửa chữa` (`IN_PROGRESS`), báo giá `0 đ` (không phải chờ khách xác nhận báo giá).

![UC35 Lập phiếu sửa chữa REP014 từ WR26](./assets/stage4/st4_17-uc35-repair-ticket-created.png)

### Bước 5.2 — Xuất và hoàn trả phụ tùng theo kho (`UC36`)

- **Tài khoản:** `demo_tech`
- **Thao tác thực tế:** Trong khối `Xuất phụ tùng sửa chữa (UC36)` chọn phụ tùng có tồn khả dụng (ví dụ `REPP_49CE3A00`), nhập **Số lượng xuất** `2` → bấm **Xác nhận xuất phụ tùng**. Sau đó tại khối `Hoàn phụ tùng dư về kho (UC36)` nhập **Số lượng hoàn** `1`, điền lý do hoàn 1 chiếc nguyên bao bì → bấm **Hoàn phụ tùng về kho**.
- **Kết quả mong đợi:** Bảng phụ tùng trên phiếu ghi nhận `Đã xuất: 2`, `Đã hoàn: 1`, `Đang giữ: 1`, tổng chi phí vật tư quy về đúng phần sử dụng thực tế `150.000 đ` (khớp `stock_movements`).

![UC36 Xuất 2 phụ tùng và hoàn 1 phụ tùng về kho](./assets/stage4/st4_18-uc36-repair-parts-net.png)

### Bước 5.3 — Cập nhật tiến độ bất biến & bàn giao xe (`UC37`)

- **Tài khoản:** `demo_tech`
- **Thao tác thực tế:** Ở khối `Ghi nhật ký tiến độ sửa chữa (UC37)` chọn mốc `QC_DONE`, nhập ghi chú công việc, điền **Serial linh kiện cũ** (`GRIP-OLD-01`) và **Serial linh kiện mới** (`GRIP-NEW-696345`) → bấm **Cập nhật tiến độ sửa chữa (UC37)**. Tiếp theo bấm lần lượt **Chuyển trạng thái → READY** và **Chuyển trạng thái → DELIVERED**.
- **Kết quả mong đợi:** Nhật ký tiến độ bất biến ghi đầy đủ các mốc (`Đang sửa chữa → Đã kiểm tra QC → Sẵn sàng bàn giao → Đã bàn giao xe`) kèm vết serial linh kiện.

![UC37 Nhật ký tiến độ và trạng thái Đã bàn giao xe](./assets/stage4/st4_19-uc37-repair-progress-delivered.png)

---

## Phần 6 — Báo cáo quản trị, xuất file & Dashboard (`UC52, UC53, UC44, UC45, UC54, UC59`)

### Bước 6.1 — Báo cáo doanh thu (`UC52`) & Báo cáo tồn kho (`UC53`)

- **Tài khoản:** `demo_manager`
- **Thao tác thực tế (`UC52`):** Menu **Báo cáo doanh thu** (`/management/revenue-report`) → đối chiếu doanh thu giao hoàn tất theo kênh (`ONLINE: 50 403 000.00 VND`, `POS: 1 214 800 000.00 VND`), bảng `Nguồn trong kỳ` ghi nhận `Giao hoàn tất #4670` (`500 000.00 VND`) và `Giảm trả thương mại #383` (`-250 000.00 VND`) tách riêng với dòng tiền thu/hoàn, kèm cảnh báo nguồn chưa đủ điều kiện chốt.
- **Thao tác thực tế (`UC53`):** Menu **Báo cáo tồn kho** (`/management/inventory-report`) → xem tồn hiện tại toàn bộ `5912 SKU` và bấm vào 1 SKU (ví dụ `XE-W3-577550`) để kiểm tra biến động `stock_movements` trong kỳ và danh sách số khung vật lý `AVAILABLE`.

![UC52 Báo cáo doanh thu theo kỳ và kênh](./assets/stage4/st4_20-uc52-revenue-report.png)
![UC53 Báo cáo tồn kho danh sách SKU](./assets/stage4/st4_21-uc53-inventory-report.png)
![UC53 Chi tiết tồn kho sổ ledger và số khung SKU](./assets/stage4/st4_22-uc53-inventory-detail.png)

### Bước 6.2 — Báo cáo tài chính nội bộ (`UC44`), Xuất Excel/PDF (`UC45`) & Chi phí vận hành

- **Tài khoản:** `demo_accountant`
- **Thao tác thực tế (`UC44` & `UC45`):** Menu **Tài chính nội bộ** (`/management/finance-report`) → kiểm tra doanh thu, giá vốn snapshot, sổ tiền (`IN` / `OUT`), công nợ hiện tại và bấm **Tải Excel** (`ecobike-finance-2026-12-01-2027-01-01-ALL.xlsx`), **Tải PDF** (`ecobike-finance-2026-12-01-2027-01-01-ALL.pdf`).
- **Trang Chi phí vận hành (`/management/expenses`):** Trên môi trường **test DB 57 bảng** (chưa chạy migration 60 bảng theo `AGENTS.md`), màn hình này trả 2 HTTP `409 Conflict` và hiển thị thông báo rõ `"Phát sinh xung đột dữ liệu."` thay vì giả lập số `0`; đồng thời `UC44`/`UC59` giữ `Chi phí vận hành: Chưa xác định`. (Trên môi trường demo **60 bảng** `ecobike_demo_60` đã có đủ 3 bảng chi phí để ghi nhận/chốt kỳ.)

![UC44 Báo cáo tài chính nội bộ](./assets/stage4/st4_23-uc44-finance-report.png)
![UC45 Tải xuất báo cáo Excel và PDF](./assets/stage4/st4_24-uc45-report-export.png)
![Chi phí vận hành trên DB test 57 bảng báo xung đột rõ ràng](./assets/stage4/st4_25-expenses-period-view.png)

### Bước 6.3 — Dashboard tổng quan Owner (`UC54`) & Báo cáo lợi nhuận (`UC59`)

- **Tài khoản:** `demo_owner`
- **Thao tác thực tế (`UC54`):** Mở **Tổng quan Owner** (`/management/dashboard`), xem 4 khối KPI đọc trực tiếp từ dữ liệu thật (`Doanh thu hoàn tất 1 265 203 000.00 VND`, `Tiền thu từ đơn hàng 1 268 539 100.00 VND`, `29 648 sản phẩm khả dụng`, `1 545 yêu cầu chờ xử lý` gồm đầy đủ chi tiết theo từng loại duyệt) và chỉ dẫn link sang màn hình Owner có quyền.
- **Thao tác thực tế (`UC59`):** Bấm **Báo cáo lợi nhuận** (`/management/reports/profit`), kiểm tra `Doanh thu thuần trước VAT` (`1 265 203 000.00 VND`), `Giá vốn ròng` (`898 647 428.72 VND`), `Lợi nhuận gộp` (`366 555 571.28 VND` / `28.97%`), và trạng thái trung thực `Chưa xác định` cho chi phí vận hành/lợi nhuận hoạt động khi tháng chưa có kỳ chi phí đã chốt.

![UC54 Dashboard tổng quan Owner](./assets/stage4/st4_26-uc54-owner-dashboard.png)
![UC59 Báo cáo lợi nhuận gộp và cảnh báo chi phí chưa chốt](./assets/stage4/st4_27-uc59-profit-report.png)

---

## Phần 7 — Kiểm tra hiển thị Mobile (`390×844`)

Đã kiểm tra trực tiếp ở độ rộng `390px` trên 3 màn hình đại diện của Chặng 4; cả 3 đều đo được `scrollWidth = 390 / clientWidth = 390` (không tràn ngang):
1. Dashboard Owner (`/management/dashboard`) — nút **Menu quản lý** thu gọn sidebar sạch, các thẻ KPI xếp 1 cột gọn.
2. Tra cứu bảo hành (`/warranty/lookup`) — ô nhập số khung và thẻ chi tiết thời hạn xếp vừa màn hình.
3. Chi tiết phiếu sửa chữa (`/management/repairs/14`) — thông tin xe, chẩn đoán, chi phí vật tư rõ nét.

![Mobile 390px Dashboard Owner](./assets/stage4/st4_28-mobile-owner-dashboard-390.png)
![Mobile 390px Tra cứu bảo hành](./assets/stage4/st4_29-mobile-warranty-lookup-390.png)
![Mobile 390px Chi tiết phiếu sửa chữa](./assets/stage4/st4_30-mobile-repair-detail-390.png)

---

## Ghi nhận kỹ thuật khi kiểm thử Chrome Chặng 4

- **Kết quả chạy:** `STAGE4_WALKTHROUGH_COMPLETE shots=30 consoleErr=18 pageErr=0 api5xx=0` (`0` lỗi JS chưa bắt, `0` lỗi HTTP `5xx`).
- **Chi tiết 18 mục `consoleErr` đã ghi nhận trung thực:**
  - `15` thông báo `401 (Unauthorized)`: kiểm tra `/auth/me` khi chưa đăng nhập trên `/login` lúc chuyển giữa các vai trò.
  - `2` thông báo `409 (Conflict)`: xảy ra khi mở `/management/expenses` trên DB test `57` bảng (chưa có 3 bảng chi phí `002_expenses.sql`, giao diện hiển thị đúng thông báo xung đột thay vì giả lập số `0`).
  - `1` cảnh báo `Pattern attribute value [A-Za-z0-9/_-]{6,80} is not a valid regular expression` trên Chromium khi dựng ô mã giao dịch ngân hàng ở `NewRefundPage` (không làm lỗi thao tác gửi).
- **Quan sát thêm về UX/UI:**
  - Trên `CustomerWarrantyRequestPage`, khi xe đang vướng yêu cầu đổi trả chưa kết thúc (`RET331`), backend trả `409` kèm lý do chi tiết nhưng giao diện đang hiển thị thông điệp 409 tổng quát `"Phát sinh xung đột dữ liệu."`.
  - Trên `StaffWarrantyDetailPage` (`st4_14`, `st4_15`), nhãn nhỏ `"Lập phiếu sửa chữa (UC35)"` hơi chạm viền trên của nút cùng tên.
