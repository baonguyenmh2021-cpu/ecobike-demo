# API Đổi trả & Phê duyệt thông thường (UC15, UC25, UC51)

- `GET /api/returns/eligibility?orderCode=<code>`: Kiểm tra quyền sở hữu đơn (khách hàng đăng nhập, guest đã xác minh qua `ecobike_order_access`, hoặc nhân viên có quyền `UC25`), danh sách dòng hàng chưa trả hết, hạn `RETURN_WINDOW_DAYS`, và giá trị dự kiến.
- `POST /api/returns` (**UC15**): Tạo phiếu đổi trả `REQUESTED` (chưa nhập kho hay hoàn tiền). Hỗ trợ khách hàng, guest đã xác minh (`x-return-token` hoặc `x-csrf-token`), hoặc nhân viên quầy. Khóa theo cây `orders -> order_items -> return_requests` để chặn vượt số lượng còn lại hoặc trùng số khung.
- `GET /api/returns/:id`: Đọc chi tiết phiếu đổi trả theo phạm vi sở hữu.
- `GET /api/staff/returns` & `GET /api/staff/returns/:id`: Bàn làm việc hậu mãi nội bộ (`UC25`/`UC51`/`UC57`/`UC22`/`UC42`).
- `POST /api/staff/returns`: Nhân viên bán hàng (`UC25`) lập đổi trả cho đơn giao/POS tại quầy.
- `POST /api/staff/returns/:id/receive` (**UC25**): Tiếp nhận vật lý, kiểm chứng từ/số khung và chuyển vào kho cách ly (`quantity_on_hand + qty`, `quarantine_quantity + qty`, `vehicle_units.status = 'RETURN_QC'`, `stock_movements = 'RETURN_IN'`). Không làm tăng tồn khả dụng.
- `POST /api/staff/returns/:id/exception`: Trình ngoại lệ `RETURN_EXCEPTION` lên Owner (`UC57`) khi quá hạn chính sách hoặc hàng có hư hỏng.
- `POST /api/returns/:id/decision` (**UC51**): Quản lý (`MANAGER` / `UC51`) phê duyệt hoặc từ chối đổi trả thông thường trong hạn chính sách; cấm tự duyệt (kể cả người lập/tiếp nhận). Khi từ chối hoặc giảm số lượng trên hàng đã nhận cách ly, tự động xuất trả lại (`RETURN_REJECT_OUT`).
- `POST /api/returns/:id/qc` (**UC25 QC**): Ghi kết quả kiểm tra chất lượng sau khi đã duyệt và tiếp nhận. Hỗ trợ `RESTOCKABLE` (giải phóng cách ly về `AVAILABLE`), `UNSELLABLE` (chỉ khi có duyệt ngoại lệ Owner `UC57`, giữ trong `UNSELLABLE` / `quarantine_quantity`, `cogs_reversal_amount = 0.00`), và `REJECT_RETURN` (hoàn trả lại cho khách). Khi `COMPLETED` (`qc_status = 'PASSED'`), tính chính xác `net_return_amount`, `tax_return_amount`, `cogs_reversal_amount` để mở khóa điều chỉnh hóa đơn (`UC22`), hoàn tiền (`UC42`) và giảm doanh thu (`UC52`).
