# Demo EcoBike — Hai cách mua hàng, cùng theo dõi đến giao thành công

> **Đề cương trước, giữ tham khảo.** Người dùng yêu cầu làm lại từ đầu: dùng **[bộ hướng dẫn và ảnh cùng lượt chạy mới](./demo-hai-khach-giao-hang.md)**. Năm ảnh Chặng 2 bên dưới vẫn là bằng chứng cũ, không đổi thành ảnh hai đơn mới.

**Website:** [EcoBike](https://ecobike-demo-baonguyen.vercel.app). **Thời lượng mục tiêu:** 15 phút sau khi tập trước; chưa có lượt bấm giờ cho bản mở rộng này.

Câu chuyện: **khách vãng lai đặt A, khách có tài khoản đặt B → đối chiếu tiền → xác nhận hai đơn → xuất kho → vận chuyển → cả hai khách xem Đã giao**. Cả hai chọn **Giao hàng** và **Chuyển khoản, chờ nhân viên đối chiếu** để so sánh hai cách mua trên cùng một quy trình.

> **Bản này thay điểm dừng của kịch bản trước.** [Bộ 19 ảnh đặt hàng](./demo-two-customer-flows.md) vẫn hữu ích để học giao diện, nhưng hai đơn trong bộ đó chọn **Nhận tại cửa hàng**, còn **chưa thanh toán**. Không dùng lại chúng để chạy giao vận. Cần tạo hai đơn DELIVERY mới.

## Hai điều cần thể hiện rõ

| Nội dung | Khách A — không đăng nhập | Khách B — có tài khoản |
|---|---|---|
| Đặt hàng | Điền thông tin người nhận và email nhận OTP | Đăng nhập đúng khách rồi đặt đơn |
| Xem lại đơn | Mã đơn + xác minh email gắn với đơn | Đơn mua của tôi → chi tiết đơn riêng |
| Cửa hàng xử lý | Kế toán, Bán hàng, Kho xử lý đúng đơn A | Cùng quy trình, xử lý đúng đơn B |
| Kết thúc | Tra cứu A thấy Đã giao và vận đơn A | Lịch sử/chi tiết B thấy Đã giao và vận đơn B |

Hai mốc **Đã bàn giao** và **Đã giao** phải xuất hiện riêng. Bàn giao là cửa hàng đã giao cho bên vận chuyển; Đã giao là đã ghi nhận giao đến người nhận theo bằng chứng. Thanh toán có trạng thái riêng, không suy ra từ mã QR hoặc trạng thái vận chuyển.

## Chuẩn bị và chia bốn máy

| Máy | Người thao tác | Phiên cần mở |
|---|---|---|
| 1 | Khách vãng lai | Phiên trình duyệt mới chưa đăng nhập, hộp thư thật của A |
| 2 | Khách thành viên | Tài khoản khách đã xác minh; hộp thư nếu cần đăng nhập/xác minh lại |
| 3 | Kế toán rồi Bán hàng | Hai hồ sơ trình duyệt riêng: `ecobike_accountant`, `ecobike_sales` |
| 4 | Kho và giao vận | `ecobike_warehouse` |

Nếu dùng một máy, tạo năm hồ sơ/browser context độc lập tương ứng. Tab mới trong cùng hồ sơ không tạo phiên độc lập. Mật khẩu dùng bản đã cấp riêng, không đưa vào slide, ảnh hoặc tài liệu công khai.

Chuẩn bị trước khi bấm giờ:

1. Chọn sản phẩm đang ACTIVE, có ảnh và đủ hai đơn vị khả dụng. Nếu chọn cùng mẫu xe, cần **hai số khung khả dụng khác nhau**, có giá vốn và dữ liệu chính sách hợp lệ. Mỗi đơn chỉ mua **một chiếc**, không dùng một dòng xe số lượng hai.
2. Dọn giỏ bằng giao diện và kiểm tra đúng tài khoản. Giỏ khách vãng lai và tài khoản vẫn tách riêng.
3. Chọn **Giao hàng**, chuẩn bị tên, điện thoại, địa chỉ và email đúng người kiểm thử; không dùng địa chỉ `example.test` để chờ email thật.
4. Kiểm tra A nhận được OTP trước buổi trình bày; mở sẵn Gmail. Kiểm tra ba tài khoản nội bộ có đúng quyền và hồ sơ nhân viên đang hoạt động.
5. Có hãng vận chuyển ACTIVE, hai mã vận đơn riêng và URL HTTPS bằng chứng bàn giao/giao đến khách cho từng đơn. Hệ thống hiện **nhập mã vận đơn thủ công**, chưa tự đặt chuyến với hãng.
6. Chốt môi trường: mô phỏng tiền/giao nhận chỉ thực hiện trên database test cô lập và nói rõ là mô phỏng. Trên website online, xác nhận tiền/giao hàng phải có bằng chứng thật tương ứng; chưa có thì bước đó BLOCKED hoặc trình bày bằng ảnh test, không bấm để giả giao dịch.
7. Chạy thử một lượt trước để kiểm tra số khung/chính sách, quyền, email và thời gian. Trong buổi trình bày tạo A/B mới và theo dõi thời hạn giữ hàng; không tạo trước rồi để hết hạn.

**Lời giới thiệu:** “Nhóm em trình diễn quy trình mua hàng trực tuyến từ đặt đơn đến giao thành công, với hai loại khách. Những bước thu tiền và giao nhận mô phỏng được chạy trong môi trường kiểm thử và ghi rõ, tách khỏi giao dịch ngân hàng hay hãng vận chuyển thật.”

## Lịch trình mục tiêu 15 phút

| Mốc | Người | Việc cần trình bày |
|---|---|---|
| 00:00–01:00 | Người dẫn | Câu chuyện, sản phẩm, hai loại khách và môi trường demo |
| 01:00–04:00 | A | Đặt không đăng nhập → QR → xác minh email → xem đơn A |
| 04:00–07:00 | B | Đăng nhập → đặt B → QR → lịch sử riêng |
| 07:00–09:00 | Kế toán, Bán hàng | Đối chiếu thu đủ từng đơn → xác nhận A và B |
| 09:00–13:00 | Kho | Xuất từng đơn → tạo hai vận đơn → bàn giao → ghi nhận đã giao |
| 13:00–15:00 | A, B | Tải lại hai trang khách, đối chiếu mã/trạng thái, kết luận |

Mỗi vai trò làm liên tiếp **A rồi B**, sau đó mới chuyển vai trò, tránh đăng xuất/đăng nhập liên tục. Nếu chưa tập kịp 15 phút, ưu tiên giải thích chính xác và công bố thời lượng thực tế; không bỏ bước xác minh hoặc chứng cứ để khớp lịch.

## Bước 1 — A đặt hàng không đăng nhập

1. Máy 1 mở cửa hàng trong phiên mới, chưa đăng nhập → **Sản phẩm** → chọn sản phẩm → **Thêm vào giỏ**.
2. Vào **Giỏ hàng**, kiểm tra đúng sản phẩm, số lượng **1** → sang `/checkout`.
3. Chọn **Giao hàng**, nhập thông tin người nhận, **Địa chỉ giao hàng** và **Email nhận mã xác minh đơn hàng**.
4. Chọn **Chuyển khoản, chờ nhân viên đối chiếu** → kiểm tra tổng → **Xác nhận đặt hàng** một lần.
5. Ghi mã mới vào **Đơn A** trên phiếu cuối tài liệu. Cho thấy QR, số tiền và nội dung `ECO ORD...` riêng của A. QR chưa chứng minh đã trả tiền.
6. Bấm **Xác minh email và theo dõi đơn**, hoặc vào `/track-order` → điền mã A và **Email gắn với đơn (khách mua nhanh)** → **Tra cứu**.
7. Lấy OTP mới nhất từ email thật → nhập **Mã xác minh 6 chữ số** → **Xác minh và xem đơn**. Giữ trang này để xem kết quả cuối; tải lại và xác minh lại nếu quyền tra cứu hết hạn.

**Nói:** “Khách A mua được mà không cần tài khoản. Muốn xem thông tin riêng của đơn, khách phải xác minh email đã khai báo.”

Các vị trí giỏ, QR và form OTP có ảnh trong [phần A của bộ ảnh đặt hàng](./demo-two-customer-flows.md). Khác biệt bắt buộc trong lượt này là chọn **Giao hàng** và điền địa chỉ, thay cho Nhận tại cửa hàng trong bộ ảnh cũ.

## Bước 2 — B đăng nhập và đặt đơn riêng

1. Máy 2 vào `/login` → đăng nhập **tài khoản khách hàng**, chờ tải xong thông tin tài khoản.
2. Chọn sản phẩm → giỏ riêng, số lượng **1** → `/checkout`.
3. Chọn **Giao hàng**, nhập người nhận/địa chỉ/email đúng B; chọn **Chuyển khoản, chờ nhân viên đối chiếu** → **Xác nhận đặt hàng**.
4. Ghi **Đơn B**, khác A. Cho thấy QR có số tiền/nội dung gắn với B.
5. Mở **Đơn hàng / Đơn mua của tôi** (`/account/orders`) → **Xem chi tiết** ở đúng B. Có thể F5 để chứng minh tải lại vẫn xem đúng đơn nếu phiên còn hiệu lực.
6. Giữ trang chi tiết B. Không thấy A tự chuyển vào lịch sử tài khoản B.

**Nói:** “Khách B xem đơn trong lịch sử tài khoản của mình. Cả hai cách mua đều tạo đơn thật trong hệ thống, nhưng cách xác minh quyền xem khác nhau.”

Ảnh thao tác đăng nhập, checkout và lịch sử có trong [phần B của bộ ảnh đặt hàng](./demo-two-customer-flows.md); ảnh đó chưa chứng minh giao hàng của A/B mới.

## Bước 3 — Kế toán đối chiếu tiền cho A và B

Máy 3, hồ sơ **`ecobike_accountant`** → menu **Thanh toán** (`/management/payments`). Thực hiện cho **từng mã A rồi B**:

1. Tìm đúng mã trong **Đơn chờ xác nhận thu** → **Đối chiếu**.
2. So sánh người nhận, tổng đơn, đã ghi nhận, còn phải thu và hạn giữ hàng với phiếu demo.
3. Sau khi đã kiểm tra chứng từ hợp lệ, điền **Số tiền thực nhận (VND)** đúng số còn phải thu, **Mã giao dịch ngân hàng** của giao dịch đó và **Căn cứ đối chiếu**.
4. Bấm **Xác nhận đã thu**. Mong đợi thông báo **Đã ghi nhận khoản chuyển và bút toán sổ tiền**, số còn phải thu về **0đ**, thanh toán **PAID**.
5. Ghi mã tham chiếu đã đối chiếu vào phiếu riêng của nhóm. Hai khoản phải có bằng chứng riêng, không tái sử dụng một mã giao dịch để thu hai lần.

`ECO ORD...` là **nội dung chuyển khoản**, không phải mã giao dịch ngân hàng. Trên môi trường test ghi rõ mô phỏng ở căn cứ đối chiếu; không dùng một câu mô tả thay cho sao kê thật khi thao tác online. Không cần thực hiện chuyển khoản giá trị lớn chỉ để có demo; có thể dùng ảnh test được công bố rõ nếu chưa có giao dịch thực.

**Ảnh tham khảo cũ — đơn test ORD4667, không phải A hoặc B mới:**

![Kế toán đã ghi nhận khoản chuyển của ORD4667 trong Chặng 2](./assets/stage2/st2_12-uc12-payment-confirmed.png)

## Bước 4 — Bán hàng xác nhận hai đơn

Máy 3 chuyển hồ sơ **`ecobike_sales`** → **Đơn online** (`/management/orders`):

1. Lọc **Trạng thái: Mới đặt** → tìm đúng A → **Xử lý**.
2. Kiểm tra người nhận, **Nhận hàng: Giao hàng**, sản phẩm, tổng và **Đã thanh toán**. Ghi **ID số của đơn trên URL** `/management/orders/<id>` vào phiếu; không suy đoán ID bằng cách bỏ chữ `ORD`.
3. Bấm **Xác nhận đơn**. Mong đợi **Đã xác nhận**; thao tác này chưa xuất hàng và chưa giao đến khách.
4. Làm tương tự B, ghi ID số của B riêng.

Nếu vẫn chưa thu đủ chuyển khoản hoặc hết giữ hàng, xử lý đúng thông báo; không thay phương thức/giả khoản thu để ép xác nhận. Đơn mới quá hạn phải xử lý theo trạng thái thật và tạo đơn mới khi phù hợp; khoản đã thu cần theo quy trình hoàn/ngoại lệ, không bấm thu thêm.

## Bước 5 — Kho chọn số khung và xuất hàng

Máy 4, **`ecobike_warehouse`** → **Xuất kho** (`/management/inventory/reservations`):

1. Tìm mã **A** → **Xuất hàng** đúng dòng sản phẩm.
2. Nếu là xe, ô **Số khung xe** → chọn một chiếc khả dụng thuộc đúng SKU; ghi khung A. Chọn xe vật lý cụ thể, không tự tạo “mã bảo hành”. Phụ kiện không có bước chọn số khung.
3. Kiểm tra đơn **Đã xác nhận**, phiếu **Đang giữ** → **Xác nhận xuất kho**.
4. Mong đợi **Đã ghi nhận xuất kho và cập nhật đơn**, phiếu **Đã xuất**, đơn **Đã soạn hàng** khi tất cả dòng đã xuất.
5. Làm tương tự **B**, chọn **số khung khác A**. Nếu đơn có nhiều dòng phải xuất đủ tất cả; vì vậy demo chỉ chọn một sản phẩm mỗi đơn.

Nếu danh sách trống, kiểm tra Bán hàng đã xác nhận đúng đơn chưa. Nếu hết số khung khả dụng, dừng kiểm tra tồn/serial; không mượn số khung đang giữ cho đơn khác hoặc sửa trực tiếp database.

**Ảnh tham khảo cũ — ORD4667 là phụ kiện nên không có ô chọn số khung:**

![Phiếu xuất kho phụ kiện của ORD4667 trong Chặng 2](./assets/stage2/st2_14-uc28-reservation-issued.png)

## Bước 6 — Tạo hai vận đơn

Vẫn máy 4 → **Vận chuyển** (`/management/shipments`) → khung **Tạo vận đơn**. Điền A rồi lặp lại B:

| Ô trên màn hình | Cách điền |
|---|---|
| Loại vận chuyển | **Giao đơn bán** |
| ID đơn nguồn | ID số đã ghi từ URL chi tiết đơn A hoặc B, không phải mã `ORD...` hoặc ID phiếu giữ |
| Hãng vận chuyển | Hãng đang hoạt động đã chuẩn bị |
| Mã vận đơn | Mã riêng của đúng chuyến; test cô lập dùng mã demo được ghi rõ mô phỏng |

Bấm **Tạo vận đơn** → kiểm tra dòng mới đúng **Nguồn**, hãng và mã, trạng thái **Chờ bàn giao**. Ghi hai mã lên phiếu. Hệ thống lưu vận đơn thủ công; chưa tự gọi hãng vận chuyển, tự đặt chuyến hay gửi mã cho khách qua hãng.

Nếu báo chưa xuất đủ, kiểm tra Bước 5; không nhập một ID khác để né lỗi. Nếu vận đơn đã tồn tại thì dùng đúng dòng hiện có, không tạo thêm để thử.

**Ảnh tham khảo cũ — ID 4667 và VDE316CF chỉ thuộc ORD4667:**

![Tạo vận đơn thủ công của ORD4667 trong Chặng 2](./assets/stage2/st2_15-uc32-shipment-created.png)

## Bước 7 — Bàn giao rồi ghi nhận đã giao

Thực hiện **cả hai mốc cho đúng từng vận đơn**, không nhầm A với B:

1. Ở dòng vận đơn A → **Cập nhật** → **Trạng thái mới: Đã bàn giao** → điền **URL bằng chứng giao nhận (HTTPS)** của lần bàn giao → **Lưu trạng thái**.
2. Chỉ ra A đã bàn giao cho bên vận chuyển, **chưa phải đã giao cho khách**. Đơn nguồn tương ứng chuyển **HANDED_OVER**.
3. Khi có xác nhận giao đến người nhận, cùng dòng A → **Cập nhật** → **Đã giao** → URL bằng chứng giao thành công của A → **Lưu trạng thái**.
4. Mong đợi vận đơn **Đã giao**, đơn nguồn **DELIVERED** có thời điểm giao. Làm tương tự B bằng chứng/mã của B.

URL phải trỏ đến bằng chứng đúng sự kiện; hệ thống lưu tham chiếu, không tự tải và xác minh nội dung tài liệu từ URL. URL `example.test` trong ảnh cũ là dữ liệu test, không phải chứng từ giao hàng thật. Không công khai ảnh/chữ ký/địa chỉ khách trong báo cáo.

**Ảnh tham khảo cũ — vận đơn test VDE316CF đã giao:**

![Vận đơn ORD4667 chuyển Đã giao trong Chặng 2](./assets/stage2/st2_16-uc32-shipment-delivered.png)

## Bước 8 — Hai khách cùng xem kết quả

1. Máy 1 tải lại trang tra cứu **A**. Nếu yêu cầu, thực hiện lại mã đơn + OTP email còn hiệu lực. Kiểm tra đúng mã A/người nhận/sản phẩm, **Đã giao**, **Đã thanh toán** và vận đơn A ở mục **Giao hàng** có thời điểm giao.
2. Máy 2 mở **Đơn mua của tôi** → B → tải lại. Kiểm tra đúng B, **Đã giao**, **Đã thanh toán**, vận đơn B và thời điểm giao. A vẫn không tự thuộc lịch sử B.
3. Đối chiếu A/B với máy Kho; hai mã đơn, ID nguồn, vận đơn và số khung phải gắn đúng, không chỉ nhìn banner xanh.

**Ảnh tham khảo cũ — khách có tài khoản xem ORD4667 sau giao; chưa phải kết quả A/B mới:**

![Khách xem trạng thái Đã giao và mã vận đơn của ORD4667 trong Chặng 2](./assets/stage2/st2_19-uc13-customer-delivered.png)

**Lời kết:** “Khách vãng lai và khách có tài khoản đều theo dõi được đến khi nhận hàng. Cửa hàng xử lý tiền, xác nhận bán, xuất kho và giao vận theo từng bước riêng; thông tin khách nhìn thấy khớp với đơn và vận đơn nội bộ.”

Hóa đơn nội bộ, tra cứu bảo hành của xe đủ điều kiện và các nhánh giao thất bại/hoàn trả có thể giải thích khi thầy hỏi; chúng không nằm trong lịch trình 15 phút này. Kết thúc **Đã giao / DELIVERED** không đồng nghĩa đã chạy mọi nhánh của WF01 hay nghiệm thu 64 UC.

## Phiếu chạy và điều kiện chốt buổi demo

Không ghi mật khẩu, OTP, sao kê hay dữ liệu cá nhân vào bản phiếu nộp công khai.

| Thông tin | A — vãng lai | B — tài khoản |
|---|---|---|
| Mã đơn mới | … | … |
| ID nguồn từ URL nội bộ | … | … |
| SKU / số lượng | … / 1 | … / 1 |
| Hình thức nhận | DELIVERY | DELIVERY |
| Số tiền / nội dung chuyển | … / ECO ORD… | … / ECO ORD… |
| Phiếu giữ / số khung nếu xe | … | … khác A |
| Hãng / mã vận đơn | … | … |
| Tiền đã đối chiếu đúng chứng từ | NOT_RUN | NOT_RUN |
| Đã xác nhận → xuất đủ | NOT_RUN | NOT_RUN |
| Đã bàn giao → Đã giao | NOT_RUN | NOT_RUN |
| Khách tải lại thấy đúng kết quả | NOT_RUN | NOT_RUN |

Chỉ đổi từng ô thành PASS khi đã tự thao tác và đối chiếu. Lượt online trọn hai đơn mới: **NOT_RUN**; nhận OTP Gmail thật: **NOT_RUN**; thời lượng: **NOT_RUN**. Nếu dùng ảnh test cho một bước, ghi **MINH HỌA TEST**, không đánh PASS thao tác online.

## Bằng chứng hiện có và phần cần tập tiếp

- Đã đối chiếu nhãn nút/route và điều kiện nguồn hiện tại: [thanh toán](../../api/payments.md), [xuất kho](../../api/inventory-issue.md), [vận chuyển](../../api/shipping.md), `CheckoutPage`, `StaffOrderDetailPage`, `InventoryReservationDetailPage`, `ShipmentsPage`, `OrderDetailPanel`.
- Bộ ảnh A/B trước: [manifest riêng](./demo-two-customer-flows-evidence.json), 19 ảnh cùng lần chạy trên database test, kết thúc PLACED/UNPAID/PICKUP; giữ nguyên bằng chứng đó.
- Năm ảnh minh họa trong bản này được **dùng lại nguyên gốc từ Chặng 2**, đã mở quan sát; cùng đơn phụ kiện **ORD4667** và vận đơn **VDE316CF**. Chúng minh họa chức năng từng bước, không chứng minh hai đơn DELIVERY mới đã chạy xuyên suốt hoặc xe mới đã có bảo hành.
- Bản mở rộng hiện là **tài liệu đã đối chiếu source và ảnh cũ**, chưa phải ca E2E mới PASS. Không chạy browser/database/cloud mutation trong lần soạn này, không thay đổi code ứng dụng hoặc cấu hình triển khai.
- Bước tiếp theo: diễn tập có ghi nhận kết quả cho **hai đơn DELIVERY mới trong cùng lượt**, gồm khách A/B, Kế toán, Bán hàng và Kho; chụp ảnh đúng mã xuyên suốt. Mô phỏng bên ngoài chỉ ở database test cô lập; giữ nguyên các cổng quyền, phiên, giữ hàng và chứng từ. Sau đó mới điền phiếu thời lượng/kết quả, không đánh VERIFIED toàn WF01 từ riêng demo nhánh thành công.
