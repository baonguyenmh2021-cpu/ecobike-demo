# UC21 — Bán hàng tại quầy (POS)

- Quyền: `UC21` với phiên `FULL` và nhân viên `ACTIVE` (`SALES_STAFF`). Đọc/chốt đơn nháp chỉ thuộc nhân viên sở hữu (`employee_id`).
- Đơn nháp (`pos_drafts`):
  - `GET /api/pos/options` — danh sách sản phẩm `ACTIVE` kèm tồn khả dụng, số khung xe `AVAILABLE` có giá vốn (`actual_cost`), khách hàng và ngưỡng giảm giá.
  - `GET /api/pos/drafts`, `GET /api/pos/drafts/:id`, `POST /api/pos/drafts`, `PATCH /api/pos/drafts/:id`, `DELETE /api/pos/drafts/:id`.
  - Lưu đơn nháp **không giữ tồn kho** (`inventories.reserved_quantity` không đổi), giữ nguyên khi đăng xuất/đăng nhập lại, dùng khóa lạc quan `expectedVersion` và UUID `Idempotency-Key`.
- Chốt đơn & thu tiền (`POST /api/pos/orders`):
  - Yêu cầu `paid = true` (`409` nếu chưa thu tiền, giữ nguyên bản nháp), `paymentMethod = 'CASH' | 'BANK_TRANSFER'` (chuyển khoản thủ công bắt buộc `bankReference` duy nhất, không giả lập cổng thanh toán).
  - Nếu có mã khuyến mãi `UC23`, gọi `PromotionQuoteService` (kênh `POS`), khóa `promotions FOR UPDATE` trước khi khóa sản phẩm/tồn kho.
  - Nếu giảm giá vượt ngưỡng `POS_DISCOUNT_LIMIT_AMOUNT` / `POS_DISCOUNT_LIMIT_PERCENT` (hoặc giảm giá thủ công khi chưa cấu hình ngưỡng), bắt buộc có phê duyệt `APPROVED` còn hạn từ Owner (`UC56`) khớp đúng `draft.version` và `quoteHash`, dùng một lần duy nhất (`orders.approval_id`).
  - Trong cùng 1 `PoolClient` transaction (theo thứ tự khóa `pos_drafts -> approval_requests -> promotions -> products FOR SHARE -> inventories FOR UPDATE -> vehicle_units FOR UPDATE`): tạo `orders` (`POS`, `COMPLETED`, `PAID`), `order_items` (`discount_amount = 0` để UC52 không trừ trùng), xuất kho `InventoryPosIssueService` (`DELIVERED` trên `vehicle_units`, `stock_movements` `SALE_ISSUE`), ghi `payments` + `cash_transactions` (`IN`, `CASH`/`BANK`), chuyển `pos_drafts` sang `CONVERTED`, tùy chọn lập chứng từ `UC22` (`InvoicesService.issueOriginalOnClient`) và ghi audit `POS_ORDER_COMPLETED`.
