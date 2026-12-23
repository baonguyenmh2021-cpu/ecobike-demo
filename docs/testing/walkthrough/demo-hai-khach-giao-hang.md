# Demo EcoBike từ đầu — Khách vãng lai và khách có tài khoản, đến giao thành công

**Mở website:** [ecobike-demo-baonguyen.vercel.app](https://ecobike-demo-baonguyen.vercel.app).

Làm theo thứ tự: **A đặt không đăng nhập → B đăng nhập đặt hàng → Kế toán đối chiếu A/B → Bán hàng xác nhận A/B → Kho xuất hai xe → cập nhật giao vận → hai khách xem Đã giao.**

**Kết quả bộ ảnh:** đã chạy tới Đã giao cho cả hai đơn trên testDB, có **44 ảnh mới**. Ca E2E tổng thể còn **FAIL** vì lỗi HTML pattern ở ô mã giao dịch và focus bàn phím vùng bảng vận đơn tại 768/1024px; chi tiết ở cuối. Chưa sửa code ứng dụng trong nhiệm vụ làm lại hướng dẫn này.

## 0. Chuẩn bị trước khi làm

| Người / máy | Tài khoản trên website online | Việc làm |
|---|---|---|
| Máy 1 — khách A | **Không đăng nhập**, dùng email thật nhận được OTP | Đặt A, xác minh email và xem lại A |
| Máy 2 — khách B | Tài khoản khách đã xác minh của nhóm, hoặc `ecobike_customer` | Đặt B, xem Đơn mua của tôi |
| Máy 3 — Kế toán | `ecobike_accountant` | Đối chiếu và ghi nhận tiền A/B |
| Máy 3 — Bán hàng | `ecobike_sales`, hồ sơ trình duyệt riêng với Kế toán | Xác nhận A/B sau khi thu đủ |
| Máy 4 — Kho | `ecobike_warehouse` | Chọn số khung, xuất kho và vận chuyển |

Nếu chỉ có một máy, mở **năm hồ sơ trình duyệt độc lập**. Mở thêm tab cùng hồ sơ vẫn dùng chung tài khoản/giỏ. Mật khẩu dùng bản được cấp riêng.

Chọn một mẫu xe có ảnh, còn ít nhất **hai chiếc khả dụng, hai số khung khác nhau**. Mỗi đơn mua **một chiếc**, không dùng mã giảm giá để rút ngắn demo. Mở sẵn Gmail của A, kiểm tra các tài khoản nội bộ và hãng vận chuyển hoạt động. Dùng **Giao hàng** ở cả hai checkout.

**Cách đọc bộ ảnh mới:** A = **ORD4822**, B = **ORD4823**; cùng mẫu **Giant ATX 830 27.5**, giá demo **14.450.000đ/đơn**. Mọi ảnh dưới đây thuộc cùng lượt chạy mới. Khi làm trên website, thay bằng mã/ID/số khung của **hai đơn nhóm vừa tạo**, không nhập lại mã trong ảnh.

> **Môi trường của bộ ảnh:** Chrome thật + Backend thật + PostgreSQL test cô lập. OTP lấy từ outbox test; thu tiền và giao nhận là **mô phỏng test**, ghi rõ trong ghi chú và URL. Không có chuyển tiền ngân hàng, gửi Gmail hoặc hãng vận chuyển thật. Khi thao tác online, chỉ xác nhận tiền/giao nhận khi có chứng từ thật; nếu dùng ảnh này để trình bày thì nói rõ phần mô phỏng, không coi ảnh là giao dịch online vừa xảy ra.

## 1. Khách A — mua không đăng nhập

### 1.1. Chọn sản phẩm

Máy 1 mở phiên trình duyệt mới chưa đăng nhập → **Sản phẩm** → chọn mẫu xe đã chuẩn bị.

![1.1 — Tìm đúng mẫu xe có ảnh, còn hàng](./assets/demo-delivery-fresh/01-guest-catalogue.png)

Ở trang chi tiết kiểm tra ảnh, tên, giá → **Thêm vào giỏ** → **Xem giỏ hàng**.

![1.1 — Chi tiết mẫu xe và nút Thêm vào giỏ](./assets/demo-delivery-fresh/02-guest-product.png)

### 1.2. Kiểm tra giỏ và điền giao hàng

Giỏ chỉ có đúng mẫu xe, **số lượng 1** → **Tiếp tục đặt hàng**.

![1.2 — Giỏ khách vãng lai](./assets/demo-delivery-fresh/03-guest-cart.png)

Tại `/checkout`:

1. Chọn **Giao hàng**.
2. Chọn **Chuyển khoản, chờ nhân viên đối chiếu**.
3. Nhập **Tên người nhận**, **Số điện thoại**, **Email nhận mã xác minh đơn hàng**, **Địa chỉ giao hàng**.
4. Kiểm tra tổng → **Xác nhận đặt hàng** một lần.

![1.2 — Form A đã chọn Giao hàng, chuyển khoản và địa chỉ](./assets/demo-delivery-fresh/03-guest-checkout.png)

### 1.3. Ghi mã đơn và xem QR

Màn hình hiện **Đã đặt đơn ORD4822** trong ảnh. Ghi mã vừa tạo vào phiếu **A**. Chỉ ra số tiền, nội dung `ECO ORD...`, QR và nút **Tải ảnh QR**.

![1.3 — A đặt thành công, có mã riêng và QR](./assets/demo-delivery-fresh/03-guest-qr.png)

**Nói:** “Khách chưa có tài khoản vẫn đặt được. Đơn mới đang chờ thanh toán; nhìn thấy QR chưa có nghĩa cửa hàng đã nhận tiền.”

### 1.4. Xác minh email để xem lại A

1. Bấm **Xác minh email và theo dõi đơn**, hoặc vào `/track-order`.
2. Nhập mã **A** và **Email gắn với đơn (khách mua nhanh)** → **Tra cứu**.
3. Mở đúng hộp thư đã khai báo, lấy OTP mới nhất cho A.
4. Nhập **Mã xác minh 6 chữ số** → **Xác minh và xem đơn**.

![1.4 — Form xác minh email của đúng đơn A; không chụp mã OTP](./assets/demo-delivery-fresh/04-guest-email-challenge.png)

Xem đúng người nhận, sản phẩm, giá và **Giao hàng**. Giữ cửa sổ này để kiểm tra sau khi Kho giao xong.

![1.4 — A tra cứu được sau xác minh](./assets/demo-delivery-fresh/05-guest-verified-order.png)

**Nói:** “Mã đơn dùng để tìm đơn; email xác minh giúp bảo vệ thông tin riêng của khách vãng lai.”

## 2. Khách B — đăng nhập rồi mua

### 2.1. Đăng nhập ở máy 2

Vào `/login`, dùng tài khoản **khách hàng**, không dùng tài khoản nhân viên. Chờ tải xong tài khoản rồi chọn sản phẩm.

![2.1 — Form đăng nhập của khách B; mật khẩu chưa được nhập trong ảnh](./assets/demo-delivery-fresh/06-customer-login.png)

### 2.2. Đặt đơn riêng của B

Chọn mẫu xe → **Thêm vào giỏ** → **Xem giỏ hàng** → số lượng **1** → **Tiếp tục đặt hàng**. Chọn **Giao hàng** + **Chuyển khoản, chờ nhân viên đối chiếu**, nhập thông tin người nhận B → **Xác nhận đặt hàng**.

![2.2 — Checkout B cũng chọn giao tận nơi](./assets/demo-delivery-fresh/07-member-checkout.png)

Ghi mã **B**, khác A. Kiểm tra QR/nội dung chuyển khoản thuộc đúng B.

![2.2 — B có mã đơn và nội dung chuyển riêng](./assets/demo-delivery-fresh/07-member-qr.png)

### 2.3. Xem Đơn mua của tôi

Mở **Đơn hàng / Đơn mua của tôi** (`/account/orders`) → tìm B → **Xem chi tiết**. Giữ trang chi tiết B để kiểm tra cuối lượt.

![2.3 — Lịch sử tài khoản B có đơn mới B](./assets/demo-delivery-fresh/08-member-history.png)

![2.3 — Chi tiết B trước khi thanh toán và xử lý](./assets/demo-delivery-fresh/09-member-order.png)

**Nói:** “Khách B có lịch sử đơn riêng. Đơn A mua trong phiên vãng lai không tự gộp vào tài khoản B.”

## 3. Kế toán — đối chiếu A rồi B

Máy 3 đăng nhập **`ecobike_accountant`** → **Thanh toán** (`/management/payments`). Tìm **hai mã mới ghi trên phiếu**, không dùng ID ảnh.

![3 — Kế toán nhìn thấy cả A và B đang chờ thu](./assets/demo-delivery-fresh/11-accountant-both-pending.png)

### 3.1. Đối chiếu A

Ở dòng A → **Đối chiếu**. Kiểm tra người nhận, tổng, còn phải thu và hạn giữ hàng. Khi có căn cứ thu hợp lệ, nhập:

- **Số tiền thực nhận (VND):** đúng số còn phải thu, chỉ chữ số.
- **Mã giao dịch ngân hàng:** mã tham chiếu của khoản thu; **khác nội dung `ECO ORD...`**.
- **Căn cứ đối chiếu:** mô tả chứng từ đã kiểm tra.

![3.1 — Form A; ghi chú thể hiện rõ mô phỏng trên database test](./assets/demo-delivery-fresh/12-accountant-A-form.png)

Bấm **Xác nhận đã thu** → kiểm tra banner xanh, **Còn phải thu: 0đ** và khoản vừa ghi nhận.

![3.1 — A đã ghi nhận đủ tiền trong môi trường test](./assets/demo-delivery-fresh/13-accountant-A-recorded.png)

### 3.2. Làm tương tự B

Quay lại **Đơn chờ đối chiếu** → B → **Đối chiếu** → nhập khoản thu/mã tham chiếu riêng → **Xác nhận đã thu**. Không dùng lại một giao dịch ngân hàng cho hai đơn.

![3.2 — B cũng đã ghi nhận đủ, mã tham chiếu khác A](./assets/demo-delivery-fresh/15-accountant-B-recorded.png)

**Nói:** “Thanh toán được Kế toán đối chiếu riêng. Hệ thống chưa tự xác nhận đã nhận tiền chỉ vì khách quét QR.”

## 4. Bán hàng — xác nhận A rồi B

Máy 3 chuyển sang hồ sơ **`ecobike_sales`** → **Đơn online** (`/management/orders`) → **Trạng thái: Mới đặt** → tìm A → **Xử lý**.

1. Kiểm tra đúng mã, người nhận, sản phẩm và **Đã thanh toán**.
2. Ghi **ID số trong URL** `/management/orders/<id>` vào phiếu A, để Kho nhập khi tạo vận đơn. Không tự suy ra từ chữ `ORD`.
3. Bấm **Xác nhận đơn** → **Đã xác nhận**.
4. Lặp lại B và ghi ID B riêng.

![4 — A đã được Bán hàng xác nhận](./assets/demo-delivery-fresh/16-sales-A-confirmed.png)

![4 — B đã được Bán hàng xác nhận](./assets/demo-delivery-fresh/17-sales-B-confirmed.png)

**Nói:** “Shop đã xác nhận hai đơn; hàng chưa được giao cho khách. Bước tiếp theo là Kho chọn đúng chiếc xe và xuất hàng.”

## 5. Kho — chọn hai số khung khác nhau và xuất

Máy 4 đăng nhập **`ecobike_warehouse`** → **Xuất kho** (`/management/inventory/reservations`).

![5 — Hai đơn đã xác nhận xuất hiện ở phiếu giữ hàng](./assets/demo-delivery-fresh/18-warehouse-both-reservations.png)

### 5.1. Xuất xe A

Tìm A → **Xuất hàng** → ô **Số khung xe** chọn một chiếc khả dụng đúng mẫu xe → ghi khung A vào phiếu → **Xác nhận xuất kho**.

![5.1 — Kho chọn chiếc xe cụ thể cho A](./assets/demo-delivery-fresh/19-warehouse-A-frame.png)

Mong đợi thông báo đã xuất kho, số khung được lưu, phiếu **Đã xuất**, đơn **Đã soạn hàng**.

![5.1 — A đã xuất và lưu số khung](./assets/demo-delivery-fresh/20-warehouse-A-issued.png)

### 5.2. Xuất xe B

Quay lại **Phiếu giữ hàng** → B → **Xuất hàng** → chọn **số khung khác A** → **Xác nhận xuất kho**.

![5.2 — B chọn số khung khác A](./assets/demo-delivery-fresh/21-warehouse-B-frame.png)

![5.2 — B đã xuất; mỗi đơn gắn đúng xe của nó](./assets/demo-delivery-fresh/22-warehouse-B-issued.png)

**Nói:** “Số khung xác định chiếc xe vật lý đã bán. Hai khách mua cùng mẫu nhưng nhận hai chiếc khác nhau.”

## 6. Kho — tạo vận đơn và ghi nhận giao hàng

### 6.1. Tạo vận đơn A

Menu **Vận chuyển** (`/management/shipments`) → khung **Tạo vận đơn**:

| Ô nhập | Điền gì |
|---|---|
| Loại vận chuyển | **Giao đơn bán** |
| ID đơn nguồn | ID số đã ghi từ URL chi tiết **A** |
| Hãng vận chuyển | Hãng đang ACTIVE đã chuẩn bị |
| Mã vận đơn | Mã riêng chuyến A; trên bản test trong ảnh có tiền tố `TEST-` |

![6.1 — Form tạo vận đơn A, dùng ID nguồn của A](./assets/demo-delivery-fresh/23-shipment-A-form.png)

Bấm **Tạo vận đơn** → kiểm tra dòng mới đúng nguồn A, trạng thái **Chờ bàn giao**. Ghi mã vận đơn A vào phiếu. Mã này nhập thủ công, hệ thống hiện chưa tự đặt chuyến với hãng.

![6.1 — Vận đơn A mới tạo, chưa bàn giao](./assets/demo-delivery-fresh/24-shipment-A-created.png)

### 6.2. Bàn giao A cho bên vận chuyển

Đúng dòng A → **Cập nhật** → **Trạng thái mới: Đã bàn giao** → **URL bằng chứng giao nhận (HTTPS)** của lần bàn giao → **Lưu trạng thái**.

![6.2 — Form cập nhật bàn giao A, URL trong ảnh ghi SIMULATED-NOT-REAL](./assets/demo-delivery-fresh/25-shipment-A-handover-form.png)

![6.2 — A đã bàn giao, chưa phải đã giao đến người nhận](./assets/demo-delivery-fresh/26-shipment-A-handed-over.png)

### 6.3. Ghi nhận A đã giao đến khách

Khi có bằng chứng giao thành công, cùng dòng A → **Cập nhật** → **Đã giao** → URL bằng chứng giao thành công của A → **Lưu trạng thái**.

![6.3 — A đã giao, đúng nguồn và mã vận đơn A](./assets/demo-delivery-fresh/26b-shipment-A-delivered.png)

### 6.4. Làm đầy đủ cho B

Tạo vận đơn B bằng **ID B** và **mã vận đơn B khác A**. Sau đó **Cập nhật → Đã bàn giao → Lưu trạng thái**, rồi **Cập nhật → Đã giao → Lưu trạng thái**, mỗi mốc có bằng chứng đúng sự kiện của B.

![6.4 — Form B dùng ID nguồn khác và mã vận đơn riêng](./assets/demo-delivery-fresh/27-shipment-B-form.png)

Cuối cùng bảng phải có **hai dòng A/B đều Đã giao**.

![6.4 — Hai vận đơn của cùng lượt demo đều đã giao](./assets/demo-delivery-fresh/29-shipments-both-delivered.png)

**Nói:** “Đã bàn giao cho hãng và đã giao đến khách là hai sự kiện. Giao hàng không ghi nhận thêm tiền hoặc xuất kho thêm lần nữa.”

## 7. Quay lại hai khách — kiểm tra kết quả cuối

### 7.1. Khách A

Máy 1 tải lại trang tra cứu A → kiểm tra **Mã đơn hàng**, điền lại email → bấm **Tra cứu**. Trang khách vãng lai không tự gửi form sau F5. Nếu quyền tra cứu hết hạn, lấy OTP mới để xác minh lại. Kiểm tra đúng sản phẩm/người nhận, **Đã giao**, **Đã thanh toán**, mã vận đơn A và thời điểm giao.

![7.1 — Khách vãng lai xem lại A sau giao thành công](./assets/demo-delivery-fresh/30-guest-delivered.png)

### 7.2. Khách B

Máy 2 mở lại chi tiết B → F5. Kiểm tra **Đã giao**, **Đã thanh toán**, mã vận đơn B. Sau đó vào **Đơn mua của tôi** để thấy B đã cập nhật trạng thái; A không tự thuộc tài khoản B.

![7.2 — Khách đăng nhập xem B đã giao](./assets/demo-delivery-fresh/31-member-delivered.png)

![7.2 — Lịch sử riêng B cũng chuyển Đã giao](./assets/demo-delivery-fresh/32-member-delivered-history.png)

**Lời kết:** “Hai cách mua đều theo dõi được đến giao thành công. Khách vãng lai xác minh email theo đơn; khách có tài khoản dùng lịch sử riêng. Tiền, xuất xe và giao vận được xử lý riêng, nhưng kết quả khách xem khớp với cửa hàng.”

## Phiếu để ngay cạnh máy

| Cần ghi | A — vãng lai | B — đăng nhập |
|---|---|---|
| Mã đơn của nhóm | … | … |
| ID nguồn từ URL nội bộ | … | … |
| Tổng còn phải thu / nội dung chuyển | … | … |
| Số khung đã xuất | … | … khác A |
| Hãng / mã vận đơn | … | … khác A |
| Kế toán thu đủ, còn 0đ | ☐ | ☐ |
| Bán hàng xác nhận | ☐ | ☐ |
| Kho xuất đúng xe | ☐ | ☐ |
| Đã bàn giao rồi Đã giao | ☐ | ☐ |
| Khách tải lại thấy đúng mã và Đã giao | ☐ | ☐ |

**Mục tiêu trình bày 15 phút:** giới thiệu 1; A 3; B 3; Kế toán + Bán hàng 2; Kho/giao vận 4; khách xem kết quả 2. Đây là lịch dự kiến, chưa phải lượt nhóm đã tập online có bấm giờ. Hóa đơn, bảo hành và nhánh giao thất bại để trả lời khi được hỏi.

Nếu thiếu đơn ở Kho, kiểm tra Bán hàng đã xác nhận; nếu không tạo được vận đơn, kiểm tra đã chọn DELIVERY và xuất đủ. Nếu hết giữ hàng, thiếu serial hoặc email không đến, ghi đúng bước bị chặn; không sửa database hoặc giả chứng từ. Lỗi “Phiên xác thực không hợp lệ” ở giỏ cần kiểm tra phiên/đăng nhập lại đúng khách hoặc dùng phiên khách mới; lỗi ứng dụng này chưa được sửa trong bộ hướng dẫn.

## Bằng chứng và ảnh bổ sung

Chi tiết lượt chạy, kết quả kiểm tra tiền/tồn/serial/quyền xem, hash ảnh và giới hạn nằm trong [manifest bộ ảnh mới](./demo-hai-khach-giao-hang-evidence.json); [mở thư mục đủ 44 ảnh](./assets/demo-delivery-fresh/). Ảnh là UI thật trên testDB, không phải bản vẽ, không ghép A/B của lượt cũ. Kết quả kiểm tra phần mềm không thay cho thư Gmail/giao dịch ngân hàng/giao nhận thực tế, hoặc nghiệm thu đủ mọi nhánh WF01/64 UC.

- Các assertion luồng nghiệp vụ đã chạy tới cuối: cả hai **DELIVERED / PAID**, tồn/serial/movement/sổ tiền/ownership khớp.
- **Ca E2E tổng thể FAIL**, không tính PASS: ô mã giao dịch ngân hàng có HTML `pattern` không hợp lệ; Axe phát hiện vùng bảng vận đơn cuộn chưa hỗ trợ focus bàn phím tại **768px và 1024px** (`scrollable-region-focusable`, mức serious). Đã thu 35 báo cáo Axe ở bảy trạng thái × năm viewport.
- Giữ nguyên mọi assertion/log/trace, không tắt rule Axe hoặc bỏ kiểm tra console. Chưa sửa code ứng dụng theo phạm vi hiện tại.
- Root build và strict TypeScript của ca mới: **PASS**.
- Gửi Gmail thật, chuyển tiền/giao hàng thật và diễn tập online bấm giờ: **NOT_RUN**.

Ảnh thao tác phụ và màn hình nhỏ được liệt kê đầy đủ trong manifest; ảnh 390px của kết quả cuối:

![Khách vãng lai A đã giao ở màn hình 390px](./assets/demo-delivery-fresh/30-guest-delivered-390.png)

![Khách đăng nhập B đã giao ở màn hình 390px](./assets/demo-delivery-fresh/31-member-delivered-390.png)
