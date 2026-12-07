# UC23 — Kiểm thử áp dụng khuyến mãi

- Backend integration (`backend/test/promotion-quote.integration.test.cjs`):
  - Kiểm tra `POST /api/promotions/quote` cho `SALES_STAFF` (POS, hỗn hợp nhiều SKU, giới hạn `max_discount`) và từ chối `401/403/422` (sai quyền, người mua gọi kênh `POS`, sai SKU, sai kênh, chưa đạt `min_order`).
  - Xác nhận xem trước không ghi đơn và không trừ lượt sử dụng.
  - Kiểm tra `GET /api/orders/quote?promotionCode=...` và `POST /api/orders`: gắn `quoteHash`, từ chối khi sai lệch `quoteHash`, đua đồng thời khi `max_uses = 1` chỉ cho phép đúng 1 đơn thành công (`201`) và 1 đơn bị từ chối (`422`), replay idempotent giữ nguyên kết quả, và `order_items.discount_amount = 0.00`.
- Frontend component (`frontend/test/components/promotion-quote.test.tsx`): luồng áp mã / lỗi / chốt đơn trên `CheckoutPage` và báo giá trên `PromotionQuotePage`.
- Browser E2E (`frontend/test/e2e/promotion-quote.spec.ts`): đặt hàng online có mã khuyến mãi và màn hình kiểm tra mã của nhân viên trên 5 kích thước (`390/768/1024/1440/1920`), kiểm tra `auditAccessibility` (0 lỗi axe).
