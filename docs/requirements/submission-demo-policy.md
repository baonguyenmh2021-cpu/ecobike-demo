# Chính sách thuế/phí của bản nộp minh họa

Ngày14/12/2026, người dùng chấp thuận rõ ràng cấu hình cho bản demo nộp bài:

- Giữ nguyên giá niêm yết hiện có, làm cơ sở tiền hàng trước thuế.
- `CHECKOUT_TAX_RATE_PERCENT=0`.
- `CHECKOUT_DELIVERY_FEE_VND=0`.
- Tổng demo bằng tiền hàng sau giảm giá; nhận tại cửa hàng vẫn không tính phí giao.

Đây là cấu hình minh họa cho bản nộp, không phải quyết định thuế/phí khi vận hành kinh doanh thật. Backend tiếp tục đọc cấu hình, tự tính quote/snapshot/total và từ chối cấu hình thiếu hoặc sai; không hardcode các giá trị vào service, không bỏ qua validation/CSRF/version/stock/transaction.

Render Blueprint ghi rõ các giá trị đã được người dùng duyệt. Không tự thay giá sản phẩm, chính sách ngân sách, payment status, giá vốn, công nợ, hóa đơn hoặc lịch sử. Khi vận hành thật, cửa hàng cần chốt chính sách thương mại phù hợp và cấu hình qua quy trình được duyệt. Không hỏi lại lựa chọn demo này.
