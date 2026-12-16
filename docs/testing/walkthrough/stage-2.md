# Hướng dẫn kiểm thử thực tế — Chặng 2: Bán hàng, Đơn online, POS, Khuyến mãi & Thanh toán (`UC11–UC14`, `UC16`, `UC20–UC24`, `UC28`, `UC32`, `UC38`, `UC39`, `UC43`, `UC48`, `UC56`)

Tài liệu này hướng dẫn từng bước thao tác giống hệt người dùng thật trên trình duyệt Chrome (từ tài khoản Quản lý tạo khuyến mãi → Nhân viên bán hàng kiểm tra mã & tạo hồ sơ khách → Khách hàng đặt đơn online & tự hủy đơn → Kế toán xác nhận chuyển khoản → Sales duyệt đơn → Kho xuất hàng & giao vận → Xuất hóa đơn, bán tại quầy POS có duyệt giảm giá vượt mức của Owner → Kế toán đối soát & xem sổ thu chi), kèm **30 ảnh chụp màn hình thật** từ hệ thống chạy trên database test cô lập `ecobike_test_codex_nguyen_finance_20261202` (thuế `0%`, phí giao hàng `0 đ`, không làm bẩn `neondb` hay `ecobike_db`).

> [!IMPORTANT]
> **Quy đổi tài khoản & dữ liệu mẫu khi bạn tự bấm lại trên bản Neon (`http://127.0.0.1:5175`):**
> - **Tài khoản Neon (mật khẩu `Demo@1234`):** thay `demo_manager`, `demo_sales`, `demo_user`, `demo_accountant`, `demo_warehouse`, `demo_owner` trong ảnh bằng **`ecobike_manager`**, **`ecobike_sales`**, **`ecobike_customer`**, **`ecobike_accountant`**, **`ecobike_warehouse`**, **`ecobike_owner`**.
> - **Sản phẩm & khuyến mãi mẫu sẵn trên Neon:** thay cho `PK012`, `PK008`, `POSV_D0412287` trong ảnh DB test, bạn có thể chọn ngay **`DEMO-PK-01`** (`280.000 đ`), **`DEMO-PK-02`** (`150.000 đ`), hoặc các mã xe có sẵn số khung như **`DEMO-XD-01`** (`5.500.000 đ` · khung `DEMO-FR-XD01-01`), **`DEMO-XE-01`** (`11.800.000 đ`). Ngoài mã mới tạo ở `UC48`, Neon có sẵn **`DEMO10`** (`10%`, tối đa `1.000.000 đ`) và **`DEMO500K`** (`500.000 đ`, đơn tối thiểu `5.000.000 đ`).
> - **Hãng vận chuyển trên Neon (`UC32`):** chọn **`[DEMO] Giao hàng nội thành EcoShip`** hoặc **`[DEMO] Vận tải liên tỉnh DemoExpress`** thay cho `Đơn vị giao hàng mẫu 1`.
> - **Lưu ý khi chọn xe (`VEHICLE`) ở đơn online:** nếu đơn online có sản phẩm loại xe (như `DEMO-XD-01`), ở bước **`UC28`** sẽ có thêm ô chọn **`Số khung xe`** trước nút `Xác nhận xuất kho` (tương tự ô chọn số khung `FRM-916439a7` hiển thị ở bước POS `UC21` bên dưới).

---

## Tổng quan 17 Use Case trong Chặng 2

| UC | Nghiệp vụ | Vai trò thao tác | Kết quả Chrome thật | Ghi chú / Lưu ý thực tế |
|---|---|---|---|---|
| **UC48** | Quản lý chính sách khuyến mãi (`/management/promotions`) | `MANAGER` | Đạt | Tạo nháp → kích hoạt `ACTIVE`; sửa/ngừng áp dụng không sửa giá các đơn cũ |
| **UC23** | Áp dụng khuyến mãi (`/management/promotions/quote`) | `SALES_STAFF` | Đạt | Xem trước chỉ đọc, chưa trừ lượt dùng cho tới khi chốt đơn checkout/POS |
| **UC24** | Quản lý thông tin khách hàng (`/management/customers`) | `SALES_STAFF` | Đạt | Tạo & sửa được hồ sơ khách tại quầy; hồ sơ có tài khoản phải do chủ tài khoản tự xác minh |
| **UC11** | Đặt hàng / Checkout (`/checkout`) | `CUSTOMER` | Đạt | Áp mã `UC23`, tính tổng giữ hàng `15 phút`, hỗ trợ `COD` / `PAY_AT_PICKUP` / `BANK_TRANSFER` |
| **UC14** | Khách hàng yêu cầu hủy đơn (`/account/orders/:code`) | `CUSTOMER` | Đạt | Cho phép hủy trực tiếp khi đơn ở `PLACED`/`CONFIRMED`, tự giải phóng hàng giữ |
| **UC16** | Xem lịch sử mua hàng (`/account/orders`) | `CUSTOMER` | Đạt | Xem toàn bộ đơn theo tài khoản, lọc theo tháng/trạng thái |
| **UC13** | Tra cứu / theo dõi đơn (`/track-order`, `/account/orders/:code`) | `CUSTOMER` | Đạt | Cập nhật theo thời gian thực từ `Đã đặt` → `Đã thanh toán` → `Đã xác nhận` → `Đã giao` |
| **UC12** | Xử lý / ghi nhận thanh toán (`/management/payments`) | `ACCOUNTANT` / `SALES_STAFF` | Đạt có lưu ý | Ghi nhận chuyển khoản tạo `PAYMENT` + bút toán sổ tiền `BANK`. *(Lưu ý Chrome log cảnh báo regex `pattern` ở ô mã GD nhưng vẫn submit bình thường)* |
| **UC20** | Xử lý đơn hàng online (`/management/orders`) | `SALES_STAFF` | Đạt | Đơn `BANK_TRANSFER` phải thu đủ (`UC12`) trước khi xác nhận; đơn `COD` xác nhận được ngay |
| **UC28** | Giữ hàng / xuất kho (`/management/inventory/reservations`) | `WAREHOUSE_STAFF` | Đạt | Chuyển đơn `CONFIRMED` → `PICKED`; với xe `VEHICLE` bắt buộc chọn số khung `AVAILABLE` |
| **UC32** | Theo dõi vận chuyển (`/management/shipments`) | `WAREHOUSE_STAFF` | Đạt | Lập vận đơn `OUTBOUND`, cập nhật `HANDED_OVER` → `DELIVERED` kèm URL bằng chứng `HTTPS` |
| **UC22** | Lập chứng từ nội bộ (`/management/invoices/new`) | `SALES_STAFF` | Đạt | Chứng từ `Gốc` chỉ lập được sau khi đơn `HANDED_OVER`/`DELIVERED`/`COMPLETED` và `PAID` |
| **UC21** | Bán hàng tại quầy POS (`/management/pos`) | `SALES_STAFF` | Đạt | Lưu đơn nháp theo nhân viên, áp mã `UC23`, chọn số khung xe, thu tiền mặt/CK & phát hành chứng từ `UC22` |
| **UC56** | Duyệt giảm giá vượt mức (`/management/discount-exceptions`) | `OWNER` | Đạt | Cấm tự duyệt; phải duyệt theo đúng `version`/`quoteHash` và còn hạn trước khi thu tiền POS |
| **UC38** | Quản lý hóa đơn (`/management/accounting/invoices`) | `ACCOUNTANT` | Đạt | Tra cứu hóa đơn đơn online & đơn POS, lọc loại `Gốc`/`Điều chỉnh`, hỗ trợ in chứng từ |
| **UC39** | Đối soát giao dịch thanh toán (`/management/reconciliations`) | `ACCOUNTANT` | Đạt | Đối chiếu mã sao kê, số tiền, phí và kỳ theo `PAYMENT #id` → trạng thái `Khớp` |
| **UC43** | Quản lý thu chi / sổ quỹ (`/management/cash`) | `ACCOUNTANT` | Đạt | Hiển thị mọi bút toán `BANK` (từ `UC12`) và `CASH` (từ `UC21`), lọc được theo khoảng ngày & tài khoản |

---

## Phần 1 — Thiết lập Khuyến mãi & Khách hàng (`UC48`, `UC23`, `UC24`)

### Bước 1 (`UC48`): Quản lý tạo và kích hoạt mã khuyến mãi mới
1. Đăng nhập bằng **`demo_manager`** / **`Demo@1234`** *(trên Neon: `ecobike_manager`)* → vào `/management`.
2. Ở menu trái mục **Bán hàng & Khuyến mãi**, bấm **Khuyến mãi** (`/management/promotions`) → bấm **Tạo chương trình mới**.
3. Điền các thông số cho chương trình giảm giá mới:
   - **Mã khuyến mãi:** `W2SALEE316CF` *(bạn có thể đặt tên tùy ý, ví dụ `DEMO20`)*
   - **Kiểu giảm:** `Phần trăm (%)` · **Mức giảm (%):** `10`
   - **Mức giảm tối đa (đ, tùy chọn):** `500000`
   - **Bắt đầu / Kết thúc (giờ Việt Nam):** chọn thời điểm bắt đầu trước hiện tại vài phút để áp dụng được ngay, kết thúc sau 7 ngày
   - **Đơn tối thiểu (đ, tùy chọn):** `1000` · **Số lượt tối đa:** `20`
   - **Kênh áp dụng:** `Tất cả kênh` (`ALL`) · **Phạm vi sản phẩm:** `Toàn danh mục` (`ALL`)
   - Tick **Hiển thị ưu đãi tham khảo công khai trên trang sản phẩm (khi kích hoạt)**.
4. Bấm **Lưu chương trình nháp** → hệ thống chuyển sang `/management/promotions/146` ở trạng thái **`Bản nháp`**.

![UC48 - Tạo nháp khuyến mãi thành công](./assets/stage2/st2_01-uc48-promo-draft.png)

5. Cuộn xuống khung **Kích hoạt chương trình**:
   - **Lý do kích hoạt:** `Kích hoạt mã khuyến mãi kiểm thử Chặng 2 toàn luồng bán hàng`
   - Tick checkbox **Tôi xác nhận các điều kiện khuyến mãi đã hợp lệ để kích hoạt.**
   - Bấm **Kích hoạt chương trình** → hiện thông báo xanh `Đã kích hoạt chương trình khuyến mãi`, trạng thái chuyển thành **`Đang áp dụng`**. *(Đăng xuất `demo_manager` trước khi đổi vai trò).*

![UC48 - Kích hoạt khuyến mãi sang Đang áp dụng](./assets/stage2/st2_02-uc48-promo-active.png)

---

### Bước 2 (`UC23` & `UC24`): Sales kiểm tra thử mã khuyến mãi và tạo hồ sơ khách tại quầy
1. Đăng nhập bằng **`demo_sales`** / **`Demo@1234`** *(trên Neon: `ecobike_sales`)* → menu trái bấm **Kiểm tra khuyến mãi** (`/management/promotions/quote`).
2. Điền thông tin tính thử:
   - **Mã khuyến mãi:** `W2SALEE316CF` *(hoặc `DEMO10` trên Neon)*
   - **Kênh bán hàng:** `Đơn online`
   - **Sản phẩm:** chọn SKU bất kỳ *(trong ảnh: `WARV_35A5E0B9`, đơn giá `10.000.000 đ`; trên Neon có thể chọn `DEMO-XE-01`)* · **Số lượng:** `2`
   - Bấm **Kiểm tra mã** → bảng kết quả tính ngay `Tạm tính hàng: 20.000.000 đ`, bị chặn trần giảm tối đa nên `Số tiền giảm: −500.000 đ`, `Tiền hàng sau giảm: 19.500.000 đ`, và ghi rõ `Đã dùng 0 / 20 lượt` (xem trước không trừ lượt).

![UC23 - Kiểm tra thử báo giá khuyến mãi không trừ lượt](./assets/stage2/st2_03-uc23-promo-quote.png)

3. Ở menu trái bấm **Khách hàng** (`/management/customers`):
   - Cuộn xuống khung **Tạo khách tại quầy**:
     - **Họ và tên:** `Khách quầy C2 E316CF`
     - **Điện thoại:** `0988485233`
     - **Email:** `guest_e316cf@example.test`
     - **Căn cứ tạo hồ sơ:** `Khách mua phụ kiện trực tiếp tại quầy EcoBike kiểm thử UC24`
   - Bấm **Tạo hồ sơ** → hiện thông báo xanh `Đã tạo hồ sơ khách tại quầy #413.`
   - Gõ tên vừa tạo vào ô **Tìm khách hàng** → bấm **Tìm** → bảng lọc ra đúng `#413` với nhãn **`Khách tại quầy`**.

![UC24 - Tạo hồ sơ khách tại quầy và tìm kiếm trong danh sách](./assets/stage2/st2_04-uc24-customer-list.png)

4. Bấm **Xem hồ sơ** để mở `/management/customers/413` — có thể cập nhật lại tên/SĐT/email (kèm `Căn cứ cập nhật`). *(Lưu ý: nếu mở hồ sơ `Có tài khoản`, form sửa bị khóa với ghi chú chỉ chủ tài khoản tự xác minh mới đổi được liên hệ).*

![UC24 - Xem và cập nhật chi tiết hồ sơ khách tại quầy](./assets/stage2/st2_05-uc24-customer-detail.png)

---

## Phần 2 — Khách mua hàng Online, Hủy đơn, Lịch sử & Theo dõi (`UC11`, `UC14`, `UC16`, `UC13`)

### Bước 3 (`UC11`): Đặt hàng online áp mã giảm giá và chọn Chuyển khoản
1. Mở một cửa sổ trình duyệt khác (hoặc ẩn danh) đăng nhập **`demo_user`** / **`Demo@1234`** *(trên Neon: `ecobike_customer`)*.
2. Nếu giỏ hàng đang còn sản phẩm cũ, vào `/cart` bấm **Bỏ khỏi giỏ** để bắt đầu giỏ sạch.
3. Mở trang chi tiết **`PK012`** (`/products/PK012`, *trên Neon chọn `DEMO-PK-01` hoặc `DEMO-XD-01`*) → bấm **Thêm vào giỏ** → bấm **Xem giỏ hàng** → đổi **Số lượng** thành **`2`** → bấm **Cập nhật** → bấm **Tiếp tục đặt hàng** sang `/checkout`.
4. Ở form bên trái chọn:
   - **Nhận hàng:** `Giao hàng`
   - **Thanh toán:** `Chuyển khoản, chờ nhân viên đối chiếu`
   - **Tên người nhận:** `Khách mẫu 01` · **Số điện thoại:** `0900000001` · **Email:** `demo_user@example.test`
   - **Địa chỉ giao hàng:** `12 Nguyễn Huệ, Quận 1, TP.HCM`
5. Ở cột phải **Báo giá hiện tại**:
   - Ô **Mã khuyến mãi (tối đa 1 mã/đơn):** nhập `W2SALEE316CF` *(Neon: `DEMO10`)* → bấm **Áp dụng mã**.
   - Kiểm tra bảng tạm tính nhảy ngay: `Phụ tùng mẫu 12 × 2 = 440.000 đ`, `Giảm giá (W2SALEE316CF): −44.000 đ`, `Phí giao hàng: 0 đ`, `Thuế: 0 đ`, `Tổng cộng: 396.000 đ`.

![UC11 + UC23 - Áp mã khuyến mãi thành công tại màn hình Checkout](./assets/stage2/st2_06-uc11-checkout-quote.png)

6. Bấm **Xác nhận đặt hàng** → hiện màn hình thành công **`Đã đặt đơn ORD4667`**, ghi rõ trạng thái `đã đặt, chưa thanh toán`, hạn giữ hàng `15 phút`, tổng chốt **`396.000 đ`** và thông báo chờ đối chiếu chuyển khoản.

![UC11 - Đặt đơn online ORD4667 thành công](./assets/stage2/st2_07-uc11-order-placed.png)

---

### Bước 4 (`UC14`, `UC16`, `UC13`): Đặt thêm đơn để tự hủy, xem Lịch sử và Tra cứu đơn
1. Tiếp tục thêm **`PK008`** (`180.000 đ` × 1) vào giỏ → vào `/checkout` chọn `Nhận tại cửa hàng` + `Thanh toán tại cửa hàng` → bấm **Xác nhận đặt hàng** → tạo được đơn thứ hai là **`ORD4668`**.
2. Vào chi tiết đơn `/account/orders/ORD4668`: cuộn xuống khung **Yêu cầu hủy đơn**:
   - **Lý do hủy:** `Đặt nhầm phụ kiện, khách chủ động hủy trước khi xác nhận`
   - Bấm **Xác nhận yêu cầu hủy** → hiện banner xanh `Đơn đã hủy và hàng giữ đã được giải phóng.`, trạng thái đổi thành **`Đã hủy`**.

![UC14 - Khách hàng chủ động hủy đơn ORD4668 trước khi shop xác nhận](./assets/stage2/st2_08-uc14-customer-cancel.png)

3. Bấm menu trái **Đơn mua của tôi** (`/account/orders`): thấy rõ cả hai đơn vừa thao tác ở đầu danh sách (`ORD4668` · `Đã hủy` và `ORD4667` · `Đã đặt · Chưa thanh toán · 396.000 đ`). Có thể lọc theo `Tháng` và `Trạng thái`.

![UC16 - Trang Lịch sử mua hàng hiển thị đơn vừa đặt và đơn vừa hủy](./assets/stage2/st2_09-uc16-order-history.png)

4. Vào `/track-order?code=ORD4667` (**Tra cứu đơn hàng**, `UC13`): vì đang đăng nhập đúng tài khoản chủ đơn, chi tiết đơn tự mở ra với đồng hồ đếm ngược giữ hàng (`Đang trong thời hạn giữ hàng · 14 phút 56 giây`), trạng thái `Đã đặt` và `Chưa thanh toán`.

![UC13 - Tra cứu đơn ORD4667 ở trạng thái mới đặt](./assets/stage2/st2_10-uc13-order-tracking-initial.png)

---

## Phần 3 — Xử lý Đơn Online: Thu tiền → Xác nhận → Xuất kho → Giao hàng → Hóa đơn (`UC12`, `UC20`, `UC28`, `UC32`, `UC22`)

### Bước 5 (`UC12`): Kế toán đối chiếu và xác nhận đã thu chuyển khoản `ORD4667`
> Vì `ORD4667` chọn hình thức chuyển khoản (`BANK_TRANSFER`), hệ thống **bắt buộc phải ghi nhận thanh toán xong (`PAID`)** thì Sales mới được xác nhận đơn (`UC20`).

1. Mở cửa sổ mới đăng nhập **`demo_accountant`** / **`Demo@1234`** *(trên Neon: `ecobike_accountant`)* → menu trái mục **Kế toán & Công nợ** bấm **Thanh toán** (`/management/payments`).
2. Tìm thấy đơn **`ORD4667`** đang chờ thu **`396.000 đ`**.

![UC12 - Danh sách đơn chuyển khoản chờ Kế toán đối chiếu](./assets/stage2/st2_11-uc12-payment-list.png)

3. Bấm **Đối chiếu** (`/management/payments/4667`) và điền:
   - **Số tiền thực nhận (VND):** `396000`
   - **Mã giao dịch ngân hàng:** `FT261216E316CF` *(6–80 ký tự chữ, số, `/`, `_`, `-`)*
   - **Căn cứ đối chiếu:** `Đã đối chiếu sao kê ngân hàng khớp đơn ORD4667 số tiền 396000đ`
4. Bấm **Xác nhận đã thu** → hiện banner xanh `Đã ghi nhận khoản chuyển và bút toán sổ tiền.`, phần **Còn phải thu** về `0 đ` và bảng **Khoản đã ghi nhận** lưu rõ `396.000 đ · FT261216E316CF`.

![UC12 - Kế toán xác nhận thu đủ 396.000 đ cho đơn ORD4667](./assets/stage2/st2_12-uc12-payment-confirmed.png)

---

### Bước 6 (`UC20`): Nhân viên bán hàng xác nhận đơn online `ORD4667`
1. Quay lại cửa sổ **`demo_sales`** *(Neon: `ecobike_sales`)* → menu trái bấm **Đơn online** (`/management/orders`).
2. Chọn lọc **Trạng thái:** `Mới đặt` *(giúp lọc ngay các đơn chưa xử lý)* → bấm **Xử lý** ở dòng `ORD4667` → mở `/management/orders/4667`.
3. Kiểm tra đã hiện `Thanh toán: Đã thanh toán` → bấm nút xanh **Xác nhận đơn** → trạng thái đổi sang **`Đã xác nhận`** kèm thông báo `Đơn đã được xác nhận. Hàng đang giữ không tăng thêm.`

![UC20 - Sales xác nhận đơn online ORD4667 sau khi đã đối chiếu thanh toán](./assets/stage2/st2_13-uc20-order-confirmed.png)

---

### Bước 7 (`UC28` & `UC32`): Kho xuất hàng đã giữ và cập nhật giao vận đến Đã giao
1. Mở cửa sổ đăng nhập **`demo_warehouse`** / **`Demo@1234`** *(trên Neon: `ecobike_warehouse`)*.
2. Menu trái mục **Kho & Nhập hàng** bấm **Xuất kho** (`/management/inventory/reservations`):
   - Tìm dòng `ORD4667` → bấm **Xuất hàng** sang `/management/inventory/reservations/1412`.
   - Bấm **Xác nhận xuất kho** *(nếu sản phẩm là xe `VEHICLE` sẽ có thêm ô chọn **Số khung xe** trước khi bấm nút này)* → trạng thái đổi thành `Đơn: Đã soạn hàng · Phiếu: Đã xuất`.

![UC28 - Kho xác nhận xuất kho cho phiếu giữ hàng của ORD4667](./assets/stage2/st2_14-uc28-reservation-issued.png)

3. Menu trái bấm **Vận chuyển** (`/management/shipments`):
   - Khung **Tạo vận đơn**:
     - **Loại vận chuyển:** `Giao đơn bán`
     - **ID đơn nguồn:** `4667` *(ID số nguyên của đơn `ORD4667`, nhìn thấy trên URL `/management/orders/4667`)*
     - **Hãng vận chuyển:** `Đơn vị giao hàng mẫu 1` *(trên Neon: `[DEMO] Giao hàng nội thành EcoShip`)*
     - **Mã vận đơn:** `VDE316CF`
   - Bấm **Tạo vận đơn** → dòng `VDE316CF` xuất hiện ở đầu bảng ở trạng thái `Chờ bàn giao`.

![UC32 - Tạo vận đơn giao hàng VDE316CF cho ORD4667](./assets/stage2/st2_15-uc32-shipment-created.png)

4. Cập nhật trạng thái giao vận qua đúng 2 chặng:
   - Bấm **Cập nhật** ở dòng `VDE316CF` → chọn `Đã bàn giao` (`HANDED_OVER`), nhập **URL bằng chứng giao nhận (HTTPS):** `https://example.test/proof/handover/VDE316CF.png` → bấm **Lưu trạng thái**.
   - Bấm **Cập nhật** lần nữa → chọn `Đã giao` (`DELIVERED`), nhập **URL bằng chứng giao nhận (HTTPS):** `https://example.test/proof/delivered/VDE316CF.png` → bấm **Lưu trạng thái** → dòng `VDE316CF` chuyển sang **`Đã giao`**.

![UC32 - Cập nhật vận đơn VDE316CF sang Đã giao](./assets/stage2/st2_16-uc32-shipment-delivered.png)

---

### Bước 8 (`UC22` & kiểm tra lại `UC13`): Sales lập chứng từ nội bộ và Khách kiểm tra lại đơn
1. Quay lại cửa sổ **`demo_sales`**, mở lại `/management/orders/4667`: vì đơn đã `Đã giao` và `Đã thanh toán`, cuối trang xuất hiện liên kết **Phát hành chứng từ nội bộ** → bấm để mở `/management/invoices/new?orderId=4667` (tự điền sẵn `ID đơn hàng: 4667`).
2. Kiểm tra **Loại chứng từ** là `Chứng từ gốc`.

![UC22 - Màn hình phát hành chứng từ gốc cho đơn ORD4667](./assets/stage2/st2_17-uc22-issue-invoice.png)

3. Bấm **Phát hành chứng từ** → hệ thống tạo chứng từ **`INV1610`** và chuyển tới `/management/invoices/1610` hiển thị đầy đủ tổng `396.000 đ`, thuế `0 đ`, giảm giá `44.000 đ`, dòng hàng `PK012` kèm nút **In chứng từ**.

![UC22 - Chi tiết chứng từ gốc INV1610 vừa phát hành](./assets/stage2/st2_18-uc22-invoice-detail.png)

4. Quay sang tab **`demo_user`** tải lại `/account/orders/ORD4667`: khách nhìn thấy ngay trạng thái **`Đã giao`**, **`Đã thanh toán`**, mục Giao hàng hiển thị **`Đã giao · VDE316CF`**, và mở khóa nút **`Yêu cầu đổi trả đơn này (UC15)`**.

![UC13 - Khách hàng xem lại ORD4667 sau khi giao hàng thành công](./assets/stage2/st2_19-uc13-customer-delivered.png)

---

## Phần 4 — Bán hàng tại quầy POS & Owner duyệt giảm giá vượt mức (`UC21`, `UC23`, `UC56`)

### Bước 9 (`UC21` + `UC23`): Sales lập đơn nháp POS, áp mã và trình Owner duyệt giảm giá thêm
> Mặc định hệ thống đặt *"Mọi giảm giá thủ công đều cần Owner duyệt (UC56)"*, nên khi nhập giảm thêm tại quầy, nút chốt thu tiền sẽ bị khóa cho tới khi Owner duyệt.

1. Ở cửa sổ **`demo_sales`**, menu trái bấm **Bán tại quầy (POS)** (`/management/pos`).
2. Khung trái **Soạn đơn nháp POS**:
   - **Khách hàng (tùy chọn):** giữ `Khách lẻ tại quầy` *(hoặc chọn hồ sơ vừa tạo ở UC24 trên Neon)*
   - **Chọn sản phẩm:** `POSV_D0412287` (`10.000.000 đ · tồn 1`, *trên Neon chọn `DEMO-XE-01` hoặc `DEMO-XD-01`*) → **Số lượng thêm:** `1` → bấm **Thêm dòng**
   - **Mã khuyến mãi UC23 (tùy chọn):** `W2SALEE316CF` *(giảm `-500.000 đ` do chạm trần `500.000 đ`)*
   - **Giảm giá đề xuất thêm (đ):** `200000` (`200.000 đ`)
   - **Ghi chú đơn nháp:** `POS bán xe áp mã W2SALEE316CF + giảm thêm 200.000 đ (UC21/UC56)`
3. Bấm **Lưu đơn nháp** → tạo **`Đơn nháp #152 (v1)`**. Ở khung phải thấy:
   - `Tạm tính hàng: 10.000.000 đ`, `Giảm khuyến mãi: −500.000 đ`, `Giảm giá đề xuất: −200.000 đ`, `Tổng thanh toán: 9.300.000 đ`.
   - Khung cảnh báo vàng **Yêu cầu duyệt giảm giá vượt mức (UC56)** xuất hiện, và nút **Chốt bán hàng & xuất kho** bị làm mờ (khóa).
   - Bên dưới xuất hiện sẵn ô chọn **Số khung xe · `POSV_D0412287` (#1)** tự chọn khung `FRM-916439a7`.

![UC21 + UC23 - Lưu đơn nháp POS #152 kích hoạt yêu cầu duyệt UC56](./assets/stage2/st2_20-uc21-pos-draft-saved.png)

4. Nhập **Lý do trình Owner duyệt giảm giá:** `Khách chốt mua xe ngay tại quầy, xin duyệt giảm thêm 200.000 đ` → bấm **Trình Owner duyệt ngoại lệ (UC56)** → hiện banner xanh `Đã gửi yêu cầu duyệt giảm giá #5040 tới Owner (UC56).` và khung vàng chuyển sang `Yêu cầu #5040: trạng thái SUBMITTED`.

![UC56 - Trình Owner yêu cầu duyệt giảm giá vượt mức #5040](./assets/stage2/st2_21-uc56-pos-submitted.png)

---

### Bước 10 (`UC56`): Owner kiểm tra độc lập và duyệt giảm giá vượt mức
1. Mở cửa sổ đăng nhập **`demo_owner`** / **`Demo@1234`** *(trên Neon: `ecobike_owner`)*.
2. Menu trái mục **Phê duyệt & Điều hành** bấm **Duyệt giảm giá** (`/management/discount-exceptions`) → bấm **Xem `#5040`** ở dòng `Nháp #152` → vào `/management/discount-exceptions/5040`.
3. Kiểm tra đối chiếu rõ: người trình `demo_sales`, tạm tính `10.000.000 đ`, tổng giảm `700.000 đ (gồm mã W2SALEE316CF)`, tổng thu `9.300.000 đ` và lý do nhân viên trình.

![UC56 - Owner mở chi tiết ngoại lệ giảm giá #5040 để đối chiếu](./assets/stage2/st2_22-uc56-owner-review.png)

4. Ở khung **Quyết định của Owner (UC56)**:
   - **Quyết định:** `Duyệt ngoại lệ (dùng 1 lần trước thu tiền)`
   - **Hiệu lực quyết định (giờ):** `24`
   - **Lý do quyết định:** `Owner đã kiểm tra biên lợi nhuận xe và đồng ý giảm 200.000 đ`
   - Tick checkbox **Tôi xác nhận đã kiểm tra báo giá, biên lợi nhuận và quyết định độc lập.**
   - Bấm **Duyệt ngoại lệ** → hiện thông báo xanh `Đã duyệt ngoại lệ giảm giá #5040. Nhân viên tại quầy có thể thu tiền trước khi hết hạn.` (`APPROVED`).

![UC56 - Owner duyệt ngoại lệ #5040 thành công](./assets/stage2/st2_23-uc56-owner-approved.png)

---

### Bước 11 (`UC21`): Sales thu tiền mặt, xuất số khung xe & lập chứng từ ngay tại POS
1. Quay lại cửa sổ **`demo_sales`** tại `/management/pos` → bấm **Tải lại dữ liệu quầy**, sau đó ở bảng **Đơn nháp đang mở** bấm **Mở nháp `#152`**.
2. Kiểm tra khung vàng đã hiển thị **`APPROVED · Duyệt bởi demo_owner`** và nút **Chốt bán hàng & xuất kho** đã mở khóa.
3. Kiểm tra/chọn:
   - **Số khung xe · `POSV_D0412287` (#1):** `FRM-916439a7`
   - **Hình thức thanh toán:** `Tiền mặt tại quầy` *(cũng hỗ trợ `Chuyển khoản thủ công` kèm mã tham chiếu)*
   - Tick **Đã thu đủ 9.300.000 đ từ khách hàng tại quầy**
   - Tick **Phát hành luôn chứng từ nội bộ (UC22)**
4. Bấm **Chốt bán hàng & xuất kho** → hiện biên nhận xanh **`Biên nhận bán hàng · POS4669`**, trạng thái `COMPLETED`, `Tiền mặt`, `Tổng thu: 9.300.000 đ`, `Số khung đã xuất: FRM-916439a7`, kèm link `Xem chứng từ INV1611`.

![UC21 - Hoàn tất bán hàng POS4669, xuất kho số khung và phát hành INV1611](./assets/stage2/st2_24-uc21-pos-completed.png)

---

## Phần 5 — Hóa đơn, Đối soát Sao kê & Sổ thu chi Kế toán (`UC38`, `UC39`, `UC43`)

### Bước 12 (`UC38`): Kế toán tra cứu và kiểm tra chứng từ đã phát hành
1. Quay lại cửa sổ **`demo_accountant`**, menu trái bấm **Hóa đơn** (`/management/accounting/invoices`).
2. Quan sát ngay 2 dòng mới nhất trên đầu bảng: **`INV1611`** (`POS4669`, `9.300.000 đ`, giảm `700.000 đ`) và **`INV1610`** (`ORD4667`, `396.000 đ`, giảm `44.000 đ`).

![UC38 - Kế toán xem danh sách hóa đơn gồm cả đơn POS và đơn online](./assets/stage2/st2_25-uc38-accounting-invoices.png)

3. Bấm vào **`INV1610`** (`/management/accounting/invoices/1610`) để kiểm tra chi tiết snapshot đơn hàng `ORD4667`, dòng hàng `PK012`, thuế, giảm giá.

![UC38 - Kế toán xem chi tiết chứng từ INV1610](./assets/stage2/st2_26-uc38-invoice-detail.png)

---

### Bước 13 (`UC39` & `UC43`): Đối soát giao dịch ngân hàng và đối chiếu Sổ thu chi
1. Trước hết, bạn có thể bấm **Sổ thu chi** (`/management/cash`) xem cột **Nguồn** (`PAYMENT #<id>`) để lấy đúng `ID chứng từ nguồn` của khoản thu cần đối soát (ở đây khoản thu từ `UC12` là **`PAYMENT #1381`**).
2. Vào menu trái bấm **Đối soát** (`/management/reconciliations`) và điền:
   - **Loại chứng từ nguồn:** `Khoản thu` (`PAYMENT`)
   - **ID chứng từ nguồn:** `1381`
   - **Kênh thanh toán:** `BANK_TRANSFER`
   - **Kỳ sao kê:** `2026-12-16` *(ngày hôm nay)*
   - **Mã trên sao kê:** `FT261216E316CF` *(khớp mã đã nhập ở UC12)*
   - **Số tiền trên sao kê (VND):** `396000` · **Phí cổng (VND):** `0`
3. Bấm **Ghi nhận kết quả** → hiện thông báo xanh `Giao dịch khớp sao kê theo mã, số tiền, phí và kỳ.` và dòng `Thu #1381` gắn nhãn **`Khớp`** ngay đầu bảng lịch sử.

![UC39 - Đối soát giao dịch chuyển khoản #1381 khớp sao kê](./assets/stage2/st2_27-uc39-reconciliation-matched.png)

4. Mở lại **Sổ thu chi** (`/management/cash`), lọc **Từ ngày:** hôm nay · **Đến ngày (không gồm):** ngày mai:
   - Thấy đầy đủ 2 bút toán vừa phát sinh trong Chặng 2:
     - **`PAYMENT #1382`** · `Thu` · **`9.300.000 đ`** · `CASH` · `POSTED` · Người ghi nhận: `demo_sales` *(từ đơn POS `POS4669` ở UC21)*
     - **`PAYMENT #1381`** · `Thu` · **`396.000 đ`** · `BANK` · `POSTED` · Người ghi nhận: `demo_accountant` *(từ đơn online `ORD4667` ở UC12)*

![UC43 - Sổ thu chi ghi nhận đủ dòng tiền Tiền mặt (POS) và Ngân hàng (Online)](./assets/stage2/st2_28-uc43-cash-ledger.png)

---

## Phần 6 — Kiểm tra giao diện trên màn hình điện thoại (`390px`)

Khi thu hẹp cửa sổ về `390px`, trang quản trị Sổ thu chi (`UC43`) tự chuyển bảng thành các thẻ dọc có nút **Menu quản lý** trên đầu, và trang chi tiết đơn hàng khách hàng (`UC13`) xếp gọn 1 cột đầy đủ thông tin sản phẩm, tổng tiền, trạng thái vận chuyển và link đổi trả.

![Responsive 390px - Sổ thu chi trên điện thoại](./assets/stage2/st2_29-mobile-cash-390.png)

![Responsive 390px - Chi tiết đơn hàng ORD4667 trên điện thoại](./assets/stage2/st2_30-mobile-order-390.png)
