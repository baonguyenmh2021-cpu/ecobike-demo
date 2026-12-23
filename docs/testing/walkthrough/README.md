# Hướng dẫn kiểm thử thực tế 64/64 Use Case EcoBike Manager (Chrome Walkthrough)

Bộ tài liệu này tổng hợp toàn bộ **4 chặng thao tác trực tiếp trên trình duyệt Google Chrome thật** đi qua đủ **64/64 Use Case** của hệ thống EcoBike Manager trên cơ sở dữ liệu kiểm thử cô lập `ecobike_test_codex_nguyen_finance_20261202` (`57 bảng` chuẩn, không thay đổi `ecobike_db` hay Neon `neondb`), kèm **126 ảnh chụp màn hình thật** và đối chiếu quy đổi khi tự thao tác trên bản Neon (`http://127.0.0.1:5175` hoặc URL triển khai).

---

## Tài liệu trong gói

### Kịch bản trình bày ngắn

- **[Làm lại từ đầu: Hai khách đặt hàng → nhận hàng, bộ ảnh cùng lượt chạy mới](./demo-hai-khach-giao-hang.md)** — hướng dẫn từng nút theo năm vai trò/bốn máy, hai đơn DELIVERY mới và hai số khung khác nhau. Xem mục bằng chứng cuối tài liệu để phân biệt kết quả nghiệp vụ với lỗi QA còn mở; OTP/thu tiền/giao nhận trong ảnh là test cô lập.
- [Đề cương trước: Hai cách mua hàng → giao thành công](./demo-two-customer-delivery.md) — bản đối chiếu source và dùng lại ảnh Chặng 2; giữ làm lịch sử phạm vi, bản làm lại phía trên là hướng dẫn dùng hiện tại.
- [Bộ 19 ảnh hai luồng đặt hàng trước đây](./demo-two-customer-flows.md) giữ nguyên cùng-run evidence đến bước Bán hàng xem đơn. Hai đơn ảnh cũ là PICKUP/UNPAID, không dùng lại cho phần giao vận của kịch bản hiện tại.
- [Phương án trước: mua xe và hậu mãi](./demo-10-15-minutes.md) được giữ tham khảo.

### 1. Xem trực tiếp trên GitHub (Markdown + ảnh `./assets/`)

- **[Chặng 1 — Tài khoản, Khách hàng, Sản phẩm/Giỏ & Quản trị (`15 UC` · `36 ảnh`)](./stage-1.md)**
- **[Chặng 2 — Bán hàng, Đơn online, POS, Khuyến mãi & Thanh toán (`17 UC` · `30 ảnh`)](./stage-2.md)**
- **[Chặng 3 — Nhập hàng, SKU, Công nợ NCC & Kiểm kê kho (`11 UC` · `30 ảnh`)](./stage-3.md)**
- **[Chặng 4 — Hậu mãi, Đổi trả, Bảo hành, Sửa chữa, Nhân sự, Phản hồi, Báo cáo & Dashboard (`21 UC` + nối `UC22` · `30 ảnh`)](./stage-4.md)**

### Chặng bổ sung: thanh toán QR

- **[Chặng 5 — QR chuyển khoản online, xem lại đơn, kế toán đối chiếu và POS (`7 ảnh`)](./stage-5.md)** — hướng dẫn riêng với nút bấm, vai trò, cách tải/gửi QR và phiếu test online. Ảnh chụp Chrome/API/PostgreSQL test thật; QR cố định không tự điền số tiền/nội dung và không tự xác nhận đã thu tiền.
- Chặng 5 nối lại các UC thanh toán đã có; tổng phạm vi vẫn **64 UC**. Bộ bốn chặng gốc có 126 ảnh; phần bổ sung có 7 ảnh riêng. Các file Word/PDF bên dưới hiện chỉ chứa bốn chặng gốc, chưa gộp Stage 5.

### 2. Bản đóng gói tải về (đầy đủ 4 chặng + 126 ảnh nhúng sẵn)

- **[`EcoBike-64UC-Walkthrough.docx`](./EcoBike-64UC-Walkthrough.docx)** — File Microsoft Word (`.docx`) gồm trang bìa, bảng quy đổi tài khoản Neon, đủ 4 chặng và toàn bộ `126` ảnh minh họa nhúng trực tiếp.
- **[`EcoBike-64UC-Walkthrough.pdf`](./EcoBike-64UC-Walkthrough.pdf)** — File PDF cùng nội dung và đủ `126` ảnh chụp, thuận tiện mở trực tiếp hoặc in/nộp.

---

## Bảng tổng hợp 4 chặng kiểm thử (`64/64 Use Case` · `126 ảnh`)

| Chặng | Phạm vi Use Case | Số UC | Số ảnh | Nội dung chính | Tài liệu chi tiết |
|---|---|---|---|---|---|
| **Chặng 1** | `UC01–UC10`, `UC60–UC64` | `15` | `36` | Đăng nhập/xuất, đổi & quên mật khẩu, xem/lọc sản phẩm, giỏ hàng & chuyển giỏ khách, đăng ký/OTP/hồ sơ, tạo nhân sự, đề xuất đặc quyền, khóa/reset, phân quyền, nhật ký | [`stage-1.md`](./stage-1.md) |
| **Chặng 2** | `UC11–UC14`, `UC16`, `UC20–UC24`, `UC28`, `UC32`, `UC38`, `UC39`, `UC43`, `UC48`, `UC56` | `17` | `30` | Khuyến mãi, kiểm tra mã, hồ sơ khách, checkout, hủy/xem/tra cứu đơn, ghi nhận thanh toán, xác nhận đơn, xuất kho số khung, giao vận, chứng từ, POS, duyệt giảm giá, hóa đơn, đối soát sao kê, sổ quỹ | [`stage-2.md`](./stage-2.md) |
| **Chặng 3** | `UC26–UC27`, `UC29–UC31`, `UC40–UC41`, `UC47`, `UC50`, `UC55`, `UC58` | `11` | `30` | Nhà cung cấp, đề xuất SKU & bảo hành mới, Owner duyệt/áp dụng giá & SKU, cảnh báo tồn, lập/gửi/đóng PO, duyệt PO thường & lớn theo ngân sách, nhận hàng/QC, công nợ & thanh toán NCC, kiểm kê kho 2 bước | [`stage-3.md`](./stage-3.md) |
| **Chặng 4** | `UC15`, `UC17–UC19`, `UC25`, `UC33–UC37`, `UC42`, `UC44–UC46`, `UC49`, `UC51–UC54`, `UC57`, `UC59` *(cùng phần nối `UC22`)* | `21` | `30` | Đổi trả, QC hàng trả, duyệt đổi trả, chứng từ điều chỉnh, hoàn tiền, hồ sơ nhân viên, phản hồi khách hàng, tra cứu/yêu cầu/tiếp nhận/đánh giá bảo hành, duyệt ngoại lệ hậu mãi, sửa chữa, xuất/hoàn phụ tùng, tiến độ, báo cáo doanh thu/tồn kho/tài chính/xuất XLSX-PDF/lợi nhuận & Dashboard | [`stage-4.md`](./stage-4.md) |
| **Tổng cộng** | **Đủ `UC01..UC64`** | **`64`** | **`126`** | Bao phủ toàn bộ luồng khách hàng, bán hàng, kho vận, hậu mãi, kế toán, quản lý, chủ cửa hàng & quản trị | — |

---

## Bảng quy đổi tài khoản khi tự bấm lại trên bản Neon

Trong ảnh chụp từ database test cô lập (`ecobike_test_codex_nguyen_finance_20261202`), các tài khoản mang tiền tố `demo_*`. Khi thao tác trên database demo Neon (`neondb`) đã bootstrap theo phương án `1B + 2A` (`scripts/bootstrap-neon-demo.cjs`), sử dụng các tài khoản tương ứng mang tiền tố `ecobike_*`:

| Vai trò | Tên đăng nhập trong ảnh (DB test) | Tên đăng nhập trên Neon (`neondb`) | Phạm vi UC chính |
|---|---|---|---|
| Quản trị viên (`ADMIN`) | `demo_admin` | `ecobike_admin` | `UC60–UC64` |
| Chủ cửa hàng (`OWNER`) | `demo_owner` | `ecobike_owner` | `UC54–UC59` *(cùng duyệt đề xuất `UC60`)* |
| Bán hàng (`SALES_STAFF`) | `demo_sales` | `ecobike_sales` | `UC12`, `UC20–UC25` |
| Thủ kho (`WAREHOUSE_STAFF`) | `demo_warehouse` | `ecobike_warehouse` | `UC26–UC32` |
| Kỹ thuật viên (`TECHNICIAN`) | `demo_tech` | `ecobike_tech` | `UC33–UC37` |
| Kế toán (`ACCOUNTANT`) | `demo_accountant` | `ecobike_accountant` | `UC12`, `UC38–UC45` |
| Quản lý (`MANAGER`) | `demo_manager` | `ecobike_manager` | `UC46–UC53` |
| Khách hàng (`CUSTOMER`) | `demo_user` | `ecobike_customer` | `UC09–UC19` |

> [!NOTE]
> - Mật khẩu tạm khởi tạo trên Neon (`must_change_password = true`) được lưu riêng trong file private bị Git bỏ qua (`.env.demo-credentials.private`), tuyệt đối không đưa vào mã nguồn hay tài liệu.
> - Với luồng gửi OTP thật qua email (`UC06`, `UC07`, `UC08`), cần dùng địa chỉ Gmail thật khi backend bật worker email và Google Apps Script relay; trong bản DB test không bật worker gửi thư ra ngoài.
> - Sản phẩm mẫu trên Neon dùng tiền tố `[DEMO]` (như `DEMO-XD-01`, `DEMO-XE-01`, `DEMO-PK-01`, `DEMO-PK-02`) kèm mã khuyến mãi `DEMO10`, `DEMO500K` và cấu hình bản demo thuế `0%`, phí giao `0 đ`.

---

## Phạm vi chứng cứ và ghi nhận thực tế

1. **Phạm vi tài liệu:** Các hướng dẫn trên xác nhận hành vi giao diện & luồng thao tác thực tế qua trình duyệt Chrome với API/PostgreSQL thật ở thời điểm chụp (`0` lỗi `pageerror`, `0` lỗi API `5xx` ngoài dự kiến, đã kiểm tra responsive `390px` ở cả 4 chặng). Tài liệu này **không thay thế** tiêu chuẩn nghiệm thu đầy đủ `VERIFIED` của từng quy trình `WF01–WF16` trong `docs/handoff/uc-tracker.csv`.
2. **Các giới hạn / hành vi có kiểm soát được ghi nhận trung thực trong 4 chặng:**
   - **`UC61` (`stage-1.md`):** Tài khoản `OWNER` mặc định chỉ sở hữu `UC54–UC59` và không tự động có quyền `UC61`, nên vào `/management/rbac-changes` bằng `Owner` sẽ nhận `403` đúng thiết kế cho tới khi có quy trình cấp quyền riêng.
   - **`UC63` (`stage-1.md`):** Hệ thống cố ý từ chối Admin đặt lại mật khẩu cho `OWNER`, `ADMIN`, chính mình và `CUSTOMER`.
   - **`UC55` (`stage-3.md`):** `PRICING_WORKER_ENABLED` giữ `false` khi kiểm thử nên Owner bấm **Áp dụng gói đã đến hạn** sau thời điểm hiệu lực.
   - **`UC12` (`stage-2.md`) & `UC42` (`stage-4.md`):** Chromium ghi cảnh báo console nhẹ về cú pháp thuộc tính `pattern` `[A-Za-z0-9/_-]{6,80}` ở ô nhập mã giao dịch ngân hàng, nhưng thao tác gửi biểu mẫu vẫn thành công.
   - **`UC17` (`stage-4.md`):** Khi xe còn phiếu đổi trả mở, backend trả `409` kèm lý do chi tiết nhưng giao diện hiện thông điệp chung `"Phát sinh xung đột dữ liệu."`.
   - **`UC34` (`stage-4.md`):** Chi tiết nhỏ về khoảng cách viền trên nút `"Lập phiếu sửa chữa (UC35)"` ở ảnh `st4_14` và `st4_15`.
   - **Mở rộng 60 bảng `/management/expenses` (`stage-4.md`):** Tính năng chi phí vận hành thuộc `002_expenses.sql` (ngoài `64 UC` chuẩn); trên DB test `57` bảng, endpoint trả `409 Conflict` có kiểm soát và `UC44`/`UC59` giữ `Chi phí vận hành: Chưa xác định` thay vì giả số `0`.
