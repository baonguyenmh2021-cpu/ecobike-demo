# Hướng dẫn chuyển khoản thủ công

Phạm vi: ảnh QR nhận tiền cố định và thông tin chuyển khoản ở trang đặt hàng
thành công, chi tiết đơn thuộc khách/khách mua nhanh đã xác minh và POS.
Thông tin BIDV/người nhận/số tài khoản do người dùng cung cấp và đồng ý công khai
ngày 23/12/2026. Đây là thông tin nhận tiền công khai, không phải thông tin
đăng nhập ngân hàng. Không có tích hợp tài khoản ngân hàng hoặc webhook trong thay đổi này.

## Nguồn số tiền và điều kiện hiển thị

- Sau đặt hàng: dùng `PlacedOrder.total` và `code` do Backend trả về; chỉ hiện
  khi đơn vừa chọn BANK_TRANSFER và còn thời hạn giữ hàng.
- `GET /api/orders/:code/tracking` giữ nguyên điều kiện ownership hoặc cookie
  tra cứu email đã xác minh. Response bổ sung `bankTransfer: null | {amountDue,
  reference}` và `Cache-Control: private, no-store`.
- Projection lấy phương thức từ bản ghi CHECKOUT_PLACED mới nhất theo **native
  audit_logs.id**, tổng đã nhận từ payments SUCCESS, tính remaining bằng numeric
  PostgreSQL rồi trả chuỗi decimal. Không dùng Number để tính số tiền trên UI.
- Chỉ đơn ONLINE/BANK_TRANSFER có trạng thái nhận thanh toán và UNPAID hoặc
  PARTIALLY_PAID, remaining > 0, mới trả hướng dẫn. PLACED bắt buộc còn hạn giữ.
  COD, PAY_AT_PICKUP, không có bằng chứng phương thức, PAID/REFUNDED, đơn hủy,
  trả hàng và hết hạn giữ không được trả hướng dẫn. Không tự sửa dữ liệu trên GET.
- Nội dung đơn online là `ECO <orderCode>`. POS dùng `ECO POS <draftId>` để gắn
  với **đơn nháp đang có**, không giả mã đơn bán đã hoàn tất. Số tiền POS dùng
  báo giá nháp đã lưu; chặn hướng dẫn khi còn sửa chưa lưu, chưa đủ điều kiện
  duyệt hoặc đơn nháp hết hạn/thiếu thời hạn. Cả checkout/POS cập nhật hạn trên UI.
- UI chỉ hướng dẫn VND dương, nguyên đồng, tối đa 16 chữ số. Dữ liệu tiền không
  hợp lệ hoặc lẻ dưới một đồng yêu cầu đối chiếu, không làm tròn để yêu cầu chuyển.

## Ảnh gốc và thao tác

- Ảnh người dùng được lưu PNG lossless701x860 từ clipboard, giữ nguyên hình,
  tại `frontend/src/assets/payments/bidv-qr.png`; không cắt/vẽ lại QR. Vite đóng
  gói thành URL cùng origin có hash. Bộ chọn hỗ trợ JPG hoặc PNG và chỉ chọn
  khi có đúng một ảnh nhận tiền; nhiều ảnh thì giữ fallback để tránh chọn nhầm.
- OpenCV giải mã khớp tài khoản người dùng đã duyệt, BIDV BIN970418 theo danh mục
  https://api.vietqr.io/v2/banks, QR cố định, VND, CRC hợp lệ, không chứa số tiền
  hoặc nội dung chuyển khoản. Xem `docs/submission/bank-transfer-qr-verification.json`
  và chạy `python scripts/verify-bank-qr.py` với OpenCV có sẵn trên máy. Đây là
  kiểm tra dữ liệu QR; không phải tra cứu chủ tài khoản qua ngân hàng hay chuyển tiền.
- Không có ảnh thì không tạo ảnh giả, request 404 hoặc link download hỏng: vẫn
  hiển thị thông tin tài khoản và ghi rõ ảnh chưa sẵn sàng. Lỗi tải ảnh cũng
  bỏ link download và giữ thông tin văn bản có thể chọn/sao chép.
- Nút tải chỉ tải **ảnh QR cố định gốc**, không chèn số tiền/nội dung theo đơn
  vào payload QR. Giữ đúng đuôi PNG/JPG. Browser kiểm tra bytes tải xuống trùng
  SHA256 của ảnh được duyệt. Caption và nội dung copy nhắc khách nhập số tiền
  và nội dung riêng; memo theo đơn không thay thế mã giao dịch trên sao kê.
- Copy nội dung hoặc toàn bộ hướng dẫn dùng Clipboard API và có thông báo lỗi
  nếu trình duyệt từ chối. Khách vẫn chọn/sao chép văn bản bằng tay được.
- Không gửi email/tin nhắn tự động, không yêu cầu khách bấm "đã trả tiền".
  Không sinh payment/cash, đổi trạng thái đơn hoặc xuất kho khi xem/copy/tải QR.
  Nhân viên tiếp tục dùng quy trình đối chiếu tiền thực nhận/CSRF/idempotency
  hiện có. Bản demo không phải bằng chứng tiền đã vào tài khoản thật.

## Kiểm thử

- Components: số tiền vượt giới hạn nguyên chính xác của JavaScript, copy,
  download, số tiền sai/lẻ, hết hạn/nháp chưa lưu, thiếu ảnh/lỗi ảnh và lỗi clipboard.
- PostgreSQL/API: source proof/phương thức, remaining chính xác, payment FAILED
  không giảm remaining, trạng thái/expiry, khách khác/staff không được xem qua
  tracking, private/no-store và GET không ghi payment/order audit.
- Chrome với API thật/test DB local riêng: checkout, chi tiết đơn, copy bằng bàn
  phím, POS báo giá đã được Owner duyệt; năm viewport và Axe/overflow/screenshot.
  Các luồng thanh toán, POS xuất kho/chứng từ và tra cứu OTP gốc vẫn được giữ.
- Ảnh QR/scan và cloud delivery phải ghi bằng chứng riêng; test fallback thiếu
  ảnh hoặc build PASS không được tính là đã kiểm tra QR gốc.
