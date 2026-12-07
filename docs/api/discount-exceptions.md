# UC56 — Duyệt giảm giá vượt mức

- Quyền:
  - Nhân viên bán hàng (`UC21`): `POST /api/discount-exceptions` để gửi yêu cầu duyệt ngoại lệ gắn với `draftId`, `expectedVersion`, `quoteHash` và `reason`.
  - Chủ cửa hàng thực (`OWNER` cụ thể + phiên `FULL` + `UC56` + nhân viên `ACTIVE`): `GET/PUT /api/discount-exceptions/policy` để cấu hình `POS_DISCOUNT_LIMIT_AMOUNT` / `POS_DISCOUNT_LIMIT_PERCENT` trong `system_settings`, và `POST /api/discount-exceptions/:id/decision` để duyệt (`APPROVED`) hoặc từ chối (`REJECTED`).
- Quy tắc bắt buộc:
  - Không tự duyệt (`requested_by !== approver_id`, trả `403`).
  - Không duyệt lên đơn nháp đã chốt/thanh toán (`draft.status !== 'OPEN' || draft.order_id !== null` trả `409`).
  - Nếu đơn nháp hoặc báo giá thay đổi (`draft.version !== requested_version` hoặc `quoteHash` lệch), từ chối quyết định cũ (`409`) và yêu cầu trình lại.
  - Mỗi quyết định `APPROVED` gắn thời hạn hiệu lực (`expires_at`) và chỉ được dùng **một lần** cho đúng phiên bản báo giá của đơn nháp trước khi thu tiền POS.
  - Thứ tự khóa nhất quán với UC21: `pos_drafts FOR UPDATE` trước, sau đó mới khóa `approval_requests FOR UPDATE`.
