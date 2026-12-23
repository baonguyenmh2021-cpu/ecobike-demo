# Kịch bản demo nhanh EcoBike — Hành trình mua xe và hậu mãi

> **Phương án trước, giữ để tham khảo.** Hướng dẫn hiện tại là **[Làm lại từ đầu: Hai khách đặt hàng → nhận hàng](./demo-hai-khach-giao-hang.md)**. [Bộ ảnh đặt hàng trước đây](./demo-two-customer-flows.md) và [đề cương giao hàng](./demo-two-customer-delivery.md) giữ nguyên phạm vi lịch sử; kết quả lượt mới và lỗi còn mở được ghi trong bản hiện tại.

**Thời lượng:** 10 phút cho luồng chính, thêm 3–4 phút cho hậu mãi và câu hỏi. **Website:** [EcoBike](https://ecobike-demo-baonguyen.vercel.app).

Câu chuyện trình bày: **Khách chọn xe → đặt đơn → nhận QR → xem lại đơn → nhân viên kiểm tra và đối chiếu thanh toán.** Phần cuối dùng một đơn hoàn tất đã chuẩn bị để minh họa bảo hành.

Đây là kịch bản trình diễn ngắn, chưa phải biên bản nghiệm thu 64 UC. Không có giao dịch, dữ liệu mẫu hay tài khoản mới được tạo chỉ bằng việc viết tài liệu này.

## Chuẩn bị trước khi trình bày

| Cửa sổ / người | Tài khoản | Mở sẵn |
|---|---|---|
| Khách hàng | Tài khoản khách đã xác minh của nhóm, hoặc `ecobike_customer` | Trang chủ và đơn mua của chính tài khoản |
| Kế toán | `ecobike_accountant` | `/management/payments` |
| Bán hàng | `ecobike_sales` | `/management/orders` |

Dùng các máy hoặc **hồ sơ trình duyệt riêng**; các tab thường trong cùng hồ sơ dùng chung phiên. Dùng mật khẩu hiện hành đã cấp riêng, không đưa mật khẩu lên slide hay tài liệu công khai.

- Chọn trước một xe đang bán, có ảnh, giá, thông số, chính sách bảo hành và còn hàng. Ghi tên/SKU vào phiếu bên dưới; không cố định theo dữ liệu trong ảnh cũ.
- Chuẩn bị thông tin nhận hàng để điền nhanh. Đăng nhập trước; đăng ký/OTP có thể trình bày riêng khi được hỏi.
- Mở website và trang nhân viên trước buổi demo, kiểm tra API đã phản hồi. Nếu cần chờ khởi động, xử lý trước khi bắt đầu bấm giờ.
- Nếu làm phần bảo hành: kiểm tra trước **một xe đã bán hợp lệ, có số khung và hồ sơ bảo hành thuộc đúng khách đang đăng nhập**. Không dùng số khung của khách khác hay tự thêm bảo hành vào database.
- Chuẩn bị [Stage 5 có ảnh](./stage-5.md) làm tài liệu minh họa dự phòng. Nói rõ nếu chuyển sang ảnh test, không gọi đó là kết quả vừa chạy online.

## Luồng chính — 10 phút

| Mốc | Vai trò | Bấm gì / cho người xem thấy gì | Lời dẫn gợi ý |
|---|---|---|---|
| **00:00–01:00** | Khách | Mở trang chủ, giới thiệu cửa hàng và các mục chính | “EcoBike hỗ trợ khách mua xe và nhân viên xử lý nghiệp vụ cửa hàng theo từng vai trò.” |
| **01:00–03:00** | Khách | **Sản phẩm** → tìm/lọc → mở xe đã chọn; chỉ ảnh, giá, thông số và bảo hành | “Khách có thể kiểm tra thông tin xe trước khi quyết định đặt mua.” |
| **03:00–05:30** | Khách | **Thêm vào giỏ** → **Xem giỏ hàng** → kiểm tra số lượng → **Tiếp tục đặt hàng**. Điền thông tin, chọn cách nhận và **Chuyển khoản, chờ nhân viên đối chiếu** → **Xác nhận đặt hàng** | “Backend kiểm tra đơn và tính tổng. Em chọn chuyển khoản để minh họa hướng dẫn thanh toán.” |
| **05:30–07:00** | Khách | Ghi mã `ORD...`, chỉ thời hạn giữ hàng, số tiền, QR; thử **Sao chép nội dung** và **Tải ảnh QR** | “QR này nhận tiền vào tài khoản cửa hàng. Khách nhập riêng đúng số tiền và nội dung của đơn; quét QR chưa làm đơn thành đã thanh toán.” |
| **07:00–08:00** | Khách | **Đơn hàng** → tìm đúng mã vừa tạo → **Xem chi tiết** | “Khách xem lại đơn và hướng dẫn chuyển khoản trong tài khoản của mình.” |
| **08:00–09:00** | Kế toán | Chuyển cửa sổ Kế toán → **Thanh toán** → tìm mã mới → **Đối chiếu**; chỉ tổng tiền, còn phải thu và ô căn cứ | “Kế toán ghi nhận sau khi đối chiếu tiền thực nhận. Nếu chưa có tiền, bước này dừng ở kiểm tra.” |
| **09:00–10:00** | Bán hàng | Chuyển cửa sổ Bán hàng → **Đơn online** → tìm mã mới → **Xử lý**; cho thấy trạng thái hiện tại | “Nhân viên tiếp nhận đơn và xử lý theo điều kiện thanh toán, giữ hàng. Tiếp theo là kho xuất và giao hoặc nhận hàng.” |

**Điểm dừng của luồng chính:** cùng một mã đơn xuất hiện ở phía khách, Kế toán và Bán hàng, với trạng thái phù hợp. Nếu đơn chuyển khoản chưa thanh toán, không cố bấm xác nhận bán để vượt điều kiện.

## Phần mở rộng — thêm 3–4 phút

1. **10:00–10:30 — Chuyển tình huống minh bạch:** “Để không phải chờ giao hàng trong buổi trình bày, em dùng một giao dịch đã hoàn tất được chuẩn bị trước để minh họa hậu mãi.”
2. **10:30–11:30 — Lịch sử mua:** trở về cửa sổ Khách → **Đơn hàng** → mở đơn hoàn tất thuộc khách này; chỉ sản phẩm và tình trạng thực tế. Đây là đơn khác với đơn vừa tạo.
3. **11:30–13:00 — Bảo hành:** mở [Tra cứu bảo hành](https://ecobike-demo-baonguyen.vercel.app/warranty/lookup) → nhập số khung đã kiểm tra trước → **Tra cứu bảo hành**. Giới thiệu chính sách, thời hạn từng bộ phận và lịch sử nếu có; không nói xe đang được bảo hành nếu kết quả không thể hiện như vậy.
4. **13:00–14:00 — Kết thúc / hỏi đáp:** “Đó là hành trình khách đặt mua, cửa hàng tiếp nhận và theo dõi hậu mãi. Hệ thống còn các khu vực nhập hàng, kho, POS và báo cáo phục vụ vận hành.”

Nếu chưa có xe/bảo hành hợp lệ của tài khoản demo, **bỏ phần tra cứu này**, giới thiệu chính sách trên chi tiết sản phẩm và kết thúc ở khoảng 10–11 phút. Ghi việc chưa trình diễn bảo hành, không tạo hồ sơ giả để lấp chỗ trống.

## Nếu muốn trình diễn cả xác nhận thanh toán

Trên website online, chỉ nhập **Số tiền thực nhận**, **Mã giao dịch ngân hàng**, **Căn cứ đối chiếu** rồi bấm **Xác nhận đã thu** khi có chứng từ tiền thực nhận hợp lệ. Không dùng nội dung `ECO ORD...` thay cho mã giao dịch ngân hàng, không sao chép chứng từ từ ảnh test.

Nếu cần mô phỏng trọn luồng tiền mà không chuyển tiền thật, dùng **môi trường test riêng đã cấu hình đúng** và nói rõ là mô phỏng. Việc này phải được chuẩn bị và chạy thử trước; kịch bản hiện tại không tự chuyển website online sang chế độ test.

Đối chiếu đủ tiền và xác nhận đơn là hai bước khác nhau. Các bước xuất kho/giao hàng/hóa đơn đầy đủ xem [Chặng 2](./stage-2.md); hướng dẫn QR và ảnh xem [Chặng 5](./stage-5.md).

## Phiếu chuẩn bị để tránh đứng hình

Điền trước buổi demo, không công khai thông tin nhạy cảm:

| Mục | Nhóm tự điền |
|---|---|
| Ngày demo / người dẫn | … |
| Tên tài khoản khách dùng xuyên suốt | … |
| Xe/SKU còn hàng được chọn | … |
| Mã đơn mới, ghi ngay sau checkout | … |
| Đơn hoàn tất chuẩn bị cho phần hậu mãi (nếu có) | … |
| Số khung hợp lệ thuộc khách đó (nếu có) | … |
| Lượt chạy thử / thời lượng thực tế | NOT_RUN / … phút |

## Xử lý nhanh khi có vướng mắc

| Tình huống | Xử lý khi demo |
|---|---|
| Kế toán hoặc Bán hàng chưa thấy đơn | Kiểm tra đúng website, đúng vai trò, mã đơn; tải lại danh sách và kiểm tra bộ lọc/trang. Danh sách thanh toán chỉ có đơn đủ điều kiện chờ thu. |
| Đơn hết thời gian giữ hàng | Dừng thanh toán đơn cũ; tạo đơn mới hợp lệ nếu còn thời gian. Không sửa thời hạn trong database. |
| QR không hiện | Kiểm tra phương thức chuyển khoản, số tiền còn phải trả và trạng thái/hạn giữ hàng; xem hướng dẫn Stage 5. |
| Không copy được | Chọn và sao chép thông tin hiển thị thủ công. |
| Bảo hành không tra được | Đối chiếu số khung và tài khoản sở hữu; dùng phương án chính sách sản phẩm nếu chưa chuẩn bị được hồ sơ hợp lệ. |
| Mạng/backend lỗi kéo dài | Nêu đúng lỗi, chuyển sang ảnh minh họa đã chuẩn bị và ghi phần chạy trực tiếp bị gián đoạn. |

Kịch bản này chưa được nhóm chạy thử online có bấm giờ. Các ảnh và kết quả kiểm thử trước đó có nguồn riêng trong [Stage 5](./stage-5.md); không thay thế việc tập demo trên dữ liệu hiện tại.
