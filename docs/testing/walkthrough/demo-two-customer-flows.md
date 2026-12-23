# Demo đặt hàng EcoBike — Khách vãng lai và khách có tài khoản

> **Bộ ảnh phạm vi đặt hàng trước đây.** Người dùng đã chọn mở rộng đến giao thành công: xem **[Kịch bản hai khách → đối chiếu → xuất kho → giao thành công](./demo-two-customer-delivery.md)**. Giữ nguyên 19 ảnh và bằng chứng bên dưới: hai đơn này là PICKUP, chưa thanh toán; không dùng chúng làm bằng chứng đã chạy giao hàng.

**Thời lượng trình bày: 12–13 phút, tối đa 15 phút.** [Mở website EcoBike](https://ecobike-demo-baonguyen.vercel.app). Hướng dẫn có **19 ảnh chụp Chrome thật** từ cùng một lần chạy.

Phạm vi lần chụp này: **một khách không đăng nhập đặt đơn → một khách đăng nhập đặt đơn → nhân viên Bán hàng xem đúng hai đơn mới**. Cả hai chọn chuyển khoản và xem QR; phần trình diễn kết thúc ở **đơn đã đặt, chưa thanh toán, nhân viên đã xem thông tin**.

## Gọi workflow này thế nào khi trình bày với thầy?

> “Nhóm em trình diễn hai tình huống đặt hàng trực tuyến: khách vãng lai và khách có tài khoản. Sau đó nhân viên bán hàng tiếp nhận thông tin hai đơn vừa tạo.”

Trong tài liệu dự án, đây là **phần đặt hàng/tiếp nhận của WF01 — Mua hàng trực tuyến và giao hàng**, nối đăng nhập, danh mục, giỏ, checkout, tra cứu, lịch sử mua và màn hình nhân viên. Phạm vi demo này chưa gồm thu tiền, xác nhận bán, xuất kho hoặc giao hàng; không phải nghiệm thu toàn bộ WF01 hay 64 UC. Nếu thầy yêu cầu trọn WF01 thì cần trình diễn thêm các bước đó theo [Chặng 2](./stage-2.md).

## Chuẩn bị ba cửa sổ riêng

| Cửa sổ | Trạng thái/tài khoản trên website online | Nhiệm vụ |
|---|---|---|
| **A — Khách vãng lai** | Chưa đăng nhập; dùng email thật nhóm nhận được thư | Đặt đơn A và xác minh email để tra cứu |
| **B — Khách thành viên** | Đăng nhập tài khoản khách đã xác minh của nhóm, hoặc `ecobike_customer` | Đặt đơn B và xem trong lịch sử mua |
| **C — Nhân viên** | `ecobike_sales` | Mở hai đơn A/B và đối chiếu thông tin |

Để chạy trên một máy, dùng **ba hồ sơ trình duyệt riêng**, hoặc A là cửa sổ riêng tư, B là Chrome thường, C là trình duyệt khác. Các tab trong cùng hồ sơ và các cửa sổ riêng tư chung phiên có thể dùng chung cookie; mở thêm tab không tạo tài khoản độc lập.

Trong lần chụp hướng dẫn, công cụ tạo **ba browser context Chrome độc lập trên cùng máy**, không tạo máy ảo cloud. Ảnh dùng Backend/API thật và PostgreSQL test riêng. Tên `buyer_...`, `demo_sales`, email `example.test`, SKU dài và mã đơn trong ảnh là fixture test. Khi trình bày online, dùng tài khoản hiện hành và **hai mã đơn do nhóm vừa tạo**, không sao chép mã trong ảnh.

Để đối chiếu bộ ảnh: **A = ORD4814**, **B = ORD4815**, mỗi đơn một xe giá demo 14.450.000đ; cả hai còn **Đã đặt / Chưa thanh toán** ở cuối lần chạy. Đây là mã của database test, không phải dữ liệu để nhập lại trên website online.

Trước giờ demo:

1. Chọn một sản phẩm đang bán, có ảnh, còn ít nhất hai đơn vị khả dụng nếu cả hai khách chọn cùng mẫu. Mỗi đơn chỉ mua một sản phẩm, không thêm khuyến mãi để giảm thao tác.
2. Dọn giỏ bằng thao tác giao diện nếu còn hàng từ lần thử trước; không chỉnh database. Giỏ khách và giỏ tài khoản là hai giỏ độc lập.
3. Kiểm tra email thật ở cửa sổ A nhận được OTP tra cứu; mở sẵn hộp thư. Lấy mã mới nhất cho đúng đơn, không dùng lại mã cũ.
4. Kiểm tra tài khoản B đăng nhập được, C có quyền Bán hàng và website/API phản hồi.
5. Chuẩn bị phiếu ghi mã đơn ở cuối. Mở sản phẩm/hộp thư trước; tạo đơn lúc trình bày và theo dõi thời hạn giữ hàng trên màn hình.

> **Nguồn OTP trong ảnh:** worker gửi email ra ngoài tắt trong môi trường test. Bộ kiểm thử đọc mã của fixture từ outbox test bằng hàm giải mã sẵn có, rồi nhập vào form thật; không chụp mật khẩu hoặc mã OTP. Đây là bằng chứng kiểm tra yêu cầu mã/xác minh/quyền xem đơn, **chưa chứng minh Gmail hay relay online đã giao thư**. Khi demo online phải lấy mã từ email thật. Nếu thư không đến, ghi bước đó bị chặn, không nói đã xác minh thành công.

## Lịch trình 12–13 phút

| Thời gian | Cửa sổ | Thực hiện |
|---|---|---|
| **00:00–01:00** | A | Giới thiệu câu chuyện và sản phẩm đã chọn |
| **01:00–05:00** | A | Tìm sản phẩm → giỏ → checkout → QR → mã đơn + xác minh email → tra cứu |
| **05:00–09:00** | B | Đăng nhập → chọn sản phẩm → đặt đơn → QR → Đơn hàng của tôi |
| **09:00–12:00** | C | Đăng nhập Bán hàng → danh sách có hai mã đơn → mở từng đơn |
| **12:00–13:00** | A/B/C | So sánh hai cách xem lại đơn và kết thúc; phần còn lại dành cho câu hỏi |

## A. Khách vãng lai — không đăng nhập

### A1. Chọn sản phẩm

**Cửa sổ A:** mở website → **Sản phẩm** → nhập tên/mã vào **Tên hoặc mã SKU** → **Áp dụng bộ lọc** → mở sản phẩm.

**Nói:** “Khách chưa có tài khoản vẫn xem được ảnh, giá và thông tin sản phẩm.”

![A1 — Tìm sản phẩm bằng giao diện ở phiên khách vãng lai](./assets/demo-two-customers/01-guest-catalogue.png)

![A1 — Chi tiết xe với ảnh sản phẩm gốc đã có trong bộ demo](./assets/demo-two-customers/02-guest-product.png)

Trong ảnh dùng mẫu Giant ATX 830 của bộ dữ liệu demo đã được duyệt. Giá/tồn là minh họa, không phải báo giá thương mại; nhóm dùng sản phẩm còn hàng tại thời điểm trình bày.

### A2. Giỏ hàng và thông tin đặt đơn

1. Bấm **Thêm vào giỏ** → **Xem giỏ hàng**.
2. Kiểm tra đúng sản phẩm và số lượng 1 → **Tiếp tục đặt hàng**.
3. Chọn **Nhận tại cửa hàng** và **Chuyển khoản, chờ nhân viên đối chiếu**. Cách nhận và cách trả tiền là hai lựa chọn riêng; nhận tại cửa hàng vẫn có thể chuyển khoản trước.
4. Điền **Tên người nhận**, **Số điện thoại**, **Email nhận mã xác minh đơn hàng** bằng thông tin nhóm chuẩn bị. Email này sẽ dùng để tra cứu đơn A.
5. Kiểm tra báo giá → bấm **Xác nhận đặt hàng** một lần.

![A2 — Giỏ riêng của khách vãng lai](./assets/demo-two-customers/03-guest-cart.png)

![A2 — Form checkout đã điền, chưa đặt đơn](./assets/demo-two-customers/03-guest-checkout.png)

### A3. Đặt thành công và QR

Ghi mã mới vào ô **Đơn A** trên phiếu. Chỉ ra số tiền, thời hạn giữ hàng, nội dung `ECO ORD...`, ảnh QR và nút **Tải ảnh QR**.

**Nói:** “Đơn đã được tạo, nhưng chưa thanh toán. QR cố định chứa thông tin tài khoản nhận; khách nhập riêng đúng số tiền và nội dung của đơn.”

![A3 — Đơn A tạo từ khách chưa đăng nhập và QR chuyển khoản](./assets/demo-two-customers/03-guest-qr.png)

### A4. Tra cứu bằng mã đơn và email

1. Bấm **Xác minh email và theo dõi đơn** sau khi đặt thành công, hoặc vào `/track-order` và nhập đúng mã A.
2. Điền **Email gắn với đơn (khách mua nhanh)** → bấm **Tra cứu**.
3. Mở email thật đã nhập ở bước A2, lấy mã mới nhất cho đúng đơn.
4. Điền **Mã xác minh 6 chữ số** → **Xác minh và xem đơn**.
5. Cho thấy **Thông tin đơn hàng** và đúng nội dung chuyển khoản của đơn A.

![A4 — Form xác minh email, ô OTP còn trống](./assets/demo-two-customers/04-guest-email-challenge.png)

![A4 — Xem được đơn A sau xác minh trong môi trường test](./assets/demo-two-customers/05-guest-verified-order.png)

**Nói:** “Biết mã đơn chưa đủ để xem thông tin riêng. Khách mua nhanh phải xác minh email gắn với đơn.”

Nếu email chậm quá thời gian dự kiến, chuyển sang luồng B để tiếp tục; chỉ quay lại A khi nhận được mã còn hiệu lực. Có thể dùng ảnh trên để giải thích thao tác, nhưng phải nói rõ là ảnh test đã chuẩn bị, không phải Gmail vừa nhận mã.

## B. Khách đã đăng nhập

### B1. Đăng nhập ở cửa sổ B

Mở `/login` → nhập tài khoản khách đang hoạt động và mật khẩu hiện hành → **Đăng nhập**. Kiểm tra header đã hiện tài khoản; đừng đăng nhập bằng nhân viên để đóng vai khách.

![B1 — Form đăng nhập khách, không chụp mật khẩu](./assets/demo-two-customers/06-customer-login.png)

**Nói:** “Khách có tài khoản đăng nhập trước khi mua; đơn mới được liên kết với hồ sơ khách đó.”

### B2. Chọn sản phẩm và đặt đơn B

Vào **Sản phẩm** → chọn mẫu còn hàng → **Thêm vào giỏ** → **Xem giỏ hàng** → **Tiếp tục đặt hàng**. Kiểm tra giỏ B chỉ gồm hàng bạn chủ động thêm, không tự cộng từ giỏ A.

![B2 — Giỏ hàng trong phiên khách thành viên độc lập](./assets/demo-two-customers/07-member-cart.png)

Chọn **Nhận tại cửa hàng**, **Chuyển khoản, chờ nhân viên đối chiếu**; kiểm tra/điền thông tin người nhận rồi **Xác nhận đặt hàng**. Ghi mã mới vào ô **Đơn B**; mã B phải khác A.

![B2 — Checkout của khách đã đăng nhập](./assets/demo-two-customers/07-member-checkout.png)

![B2 — Đơn B và nội dung QR riêng](./assets/demo-two-customers/07-member-qr.png)

### B3. Xem lại qua lịch sử mua

1. Bấm **Đơn hàng** trên header, hoặc mở `/account/orders`.
2. Tìm đúng mã B trong **Lịch sử mua hàng** → **Xem chi tiết**.
3. Cho thấy sản phẩm, tổng tiền, trạng thái chưa thanh toán và QR đúng mã B.
4. Có thể bấm F5 để cho thấy phiên và chi tiết đơn được phục hồi.

![B3 — Lịch sử của khách đã đăng nhập chỉ có đơn thuộc tài khoản](./assets/demo-two-customers/08-member-history.png)

![B3 — Chi tiết đơn B thuộc tài khoản và QR tương ứng](./assets/demo-two-customers/09-member-order.png)

**Nói:** “Khách đăng nhập xem đơn ngay trong lịch sử của mình. Đơn A mua dưới phiên khách vãng lai không tự chuyển vào lịch sử tài khoản B.”

## C. Nhân viên Bán hàng xem hai đơn vừa tạo

### C1. Đăng nhập đúng vai trò, tìm cả A và B

**Cửa sổ C:** đăng nhập **`ecobike_sales`** → **Đơn online** (`/management/orders`). Chọn **Trạng thái: Mới đặt** rồi tìm **hai mã ghi trên phiếu**. Chúng thường ở đầu danh sách theo thời điểm mới tạo; nếu có đơn khác xen vào, đối chiếu mã và phân trang. Bộ lọc này cũng tránh để các hồ sơ đã giao từ lần test khác che mất hai đơn đang trình diễn.

![C1 — Cùng một danh sách nhân viên có cả đơn khách vãng lai và thành viên](./assets/demo-two-customers/10-sales-both-orders.png)

### C2. Mở từng đơn và kết thúc đúng phạm vi

1. Ở dòng đơn A → **Xử lý** → chỉ ra người nhận, sản phẩm, tổng tiền, trạng thái và giữ hàng.
2. Quay về danh sách → mở đơn B → đối chiếu với màn hình khách B.
3. Chỉ ra hướng dẫn cần đối soát đủ tiền đối với đơn chọn chuyển khoản. **Không bấm Xác nhận đơn để giả hoàn tất đơn chưa thu tiền.**

![C2 — Nhân viên mở đúng đơn A](./assets/demo-two-customers/11-sales-guest-order.png)

![C2 — Nhân viên mở đúng đơn B](./assets/demo-two-customers/12-sales-member-order.png)

**Lời kết:** “Hai cách mua đều tạo đơn vào hệ thống. Khách vãng lai xem lại qua mã đơn và xác minh email; khách có tài khoản xem trong lịch sử riêng. Nhân viên bán hàng nhìn thấy cả hai để kiểm tra. Tiền chưa được ghi nhận nên đơn vẫn chờ thanh toán; bước tiếp theo thuộc quy trình xử lý và giao hàng.”

## Phiếu cầm theo khi demo

| Mục | Nhóm tự điền trước/trong buổi demo |
|---|---|
| Tên sản phẩm/SKU còn ít nhất hai đơn vị nếu chọn cùng mẫu | … |
| Email thật nhận OTP của khách A | … |
| Tài khoản khách B | … |
| Tài khoản Bán hàng C | `ecobike_sales` hoặc tài khoản đã cấp đúng quyền |
| **Mã đơn A — khách vãng lai** | … ghi ngay sau A3 |
| **Mã đơn B — khách có tài khoản** | … ghi ngay sau B2 |
| Gmail thật nhận OTP, thời điểm xác minh | NOT_RUN / … |
| Lượt tập online, thời lượng thực tế | NOT_RUN / … phút |

Không ghi mật khẩu/OTP trên phiếu công khai. Nếu thiếu hàng, email không đến hoặc hết giữ hàng, báo đúng tình trạng; không thay dữ liệu nguồn hay bỏ bước xác minh để chạy cho xong.

## Kết quả mong đợi để tự đánh dấu

| Kiểm tra | Mong đợi | Lượt nhóm tự chạy online |
|---|---|---|
| A đặt không đăng nhập | Có mã A, QR đúng tiền/nội dung, chưa thanh toán | NOT_RUN |
| A tra cứu email | Chỉ xem được sau khi xác minh đúng mã cho đúng đơn | NOT_RUN |
| B đăng nhập và đặt | Có mã B khác A, đúng khách hiện tại | NOT_RUN |
| B xem lịch sử, F5 | Thấy B; A không tự chèn vào lịch sử/giỏ B | NOT_RUN |
| C xem A/B | Hai đơn xuất hiện, chi tiết khớp phía khách | NOT_RUN |
| Điểm dừng | Chỉ tạo/giữ hàng và đọc đơn; không ghi nhận tiền/xuất kho/giao hàng | NOT_RUN |

## Ảnh trên màn hình nhỏ

Các ảnh này là cùng ba phiên và hai mã đơn của lần chạy bên trên:

![Tra cứu khách vãng lai ở 390px](./assets/demo-two-customers/05-guest-verified-order-390.png)

![Đơn riêng của khách đăng nhập ở 390px](./assets/demo-two-customers/09-member-order-390.png)

![Danh sách hai đơn của Bán hàng ở 390px](./assets/demo-two-customers/10-sales-both-orders-390.png)

## Bằng chứng và giới hạn

Nguồn ảnh và kết quả máy chạy được ghi riêng trong [`demo-two-customer-flows-evidence.json`](./demo-two-customer-flows-evidence.json). Ảnh là screenshot giao diện thật, không phải bản vẽ giao diện. Database local phải đúng `ecobike_test_codex_*`; không tạo dữ liệu trên `ecobike_db` hay Neon online để chụp.

- Root build và strict TypeScript của ca E2E: **PASS**.
- Chrome/API/PostgreSQL: **1 kịch bản tổng hợp PASS (28,5 giây)**, gồm hai lần checkout thật qua UI, hai form đăng nhập, OTP khách vãng lai, lịch sử riêng và Bán hàng mở cả hai đơn. HTTP401 khi chưa có phiên và HTTP403 trước xác minh/khác chủ là các trường hợp mong đợi được kiểm tra; không có lỗi console/network bất ngờ ở lượt PASS.
- Kiểm tra toàn trang bằng Axe và overflow ở **390/768/1024/1440/1920px** cho tra cứu khách vãng lai, chi tiết tài khoản và danh sách Bán hàng. Đã mở quan sát cả 19 ảnh. Không suy ra chứng nhận screen reader hay đã thử quét ngân hàng vật lý từ kiểm tra này.
- Đối chiếu database cuối ca: hai đơn mới chưa thu tiền/chưa xác nhận; tồn vật lý 3, giữ hàng 2, không có movement xuất kho. Quyền xem chéo giữa khách A/B bị từ chối; không tự chèn A vào lịch sử B.
- Các lượt dựng kịch bản ban đầu có lỗi phân trang/selector và chuyển trang quá sớm; đã giữ log/trace, sửa cách thao tác và chạy lại, không bỏ assertion hay sửa dữ liệu cũ để đạt PASS. Manifest ghi các giới hạn và bằng chứng theo từng lượt.

Luồng trình diễn chỉ là đặt hàng/đọc thông tin, không xác nhận tiền, xuất kho, hóa đơn hay bảo hành. Chạy tự động nhanh hơn thời lượng người trình bày; mốc 12–13 phút là phân bổ kịch bản, chưa phải lượt nhóm đã tập online bấm giờ. Hướng dẫn QR chi tiết ở [Stage 5](./stage-5.md); toàn bộ bốn chặng và file Word/PDF gốc được giữ riêng trong [mục lục](./README.md).
