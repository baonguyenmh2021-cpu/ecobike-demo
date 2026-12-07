# UC23 — Áp dụng khuyến mãi

- Quyền và chế độ truy cập:
  - Nhân viên có quyền `UC23` + phiên `FULL` + nhân viên `ACTIVE` (`SALES_STAFF`): dùng `POST /api/promotions/quote` để kiểm tra báo giá cho kênh `POS` hoặc `ONLINE` (tính từ `products.list_price` thực tế trong DB).
  - Người mua tại Checkout (khách đã đăng nhập có hồ sơ `customers` hoặc giỏ khách vãng lai `ecobike_cart`): dùng `GET /api/orders/quote?fulfillmentMethod=...&promotionCode=...` hoặc `POST /api/promotions/quote` (chỉ được kênh `ONLINE`, từ chối `POS` với `403`).
- Quy tắc nghiệp vụ:
  - Tối đa 1 mã mỗi đơn, không cộng dồn (`stackable = false`).
  - Kiểm tra đồng bộ trạng thái `ACTIVE`, thời hạn hiệu lực `[start_date, end_date)`, `channel_scope`, `min_order`, `max_uses` (đếm đơn không phải `DRAFT`/`CANCELED`), phạm vi `ALL`/`SKU` và mức trần `max_discount`.
  - Xem trước báo giá (`quote`) chạy ở mức `REPEATABLE READ READ ONLY`, tuyệt đối không tiêu hao lượt sử dụng.
  - Khi chốt đơn (`POST /api/orders`), hệ thống khóa `promotions FOR UPDATE` trước khi khóa `products, inventories`, kiểm tra lại điều kiện dưới khóa (ngăn vượt `max_uses` khi đặt đồng thời), đối khớp `quoteHash` (`409` nếu thay đổi), lưu `orders.promotion_id` và `orders.discount_amount` (giữ `order_items.discount_amount = 0` để báo cáo doanh thu không trừ trùng).
