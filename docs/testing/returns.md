# Kiểm thử Giai đoạn 2 — Đổi trả (UC15, UC25, UC51)

- Tích hợp Backend: `backend/test/returns.integration.test.cjs` — kiểm tra luồng WF05 đầy đủ (UC15 → UC51 → UC25 tiếp nhận/cách ly → UC25 QC → UC22 chứng từ điều chỉnh → UC42 hoàn tiền → UC52 báo cáo doanh thu), luồng nhận trước duyệt sau & từ chối hoàn trả cách ly (`RETURN_REJECT_OUT`), duyệt một phần số lượng phụ kiện, và các chốt chặn quá hạn chính sách / tự duyệt / sai số khung / thiếu ngoại lệ Owner `UC57`.
- Component Frontend: `frontend/test/components/returns.test.tsx` — kiểm tra `CustomerReturnPage` và `StaffReturnDetailPage` với trạng thái loading/error/form/settlement links.
- Trình duyệt Chrome E2E: `frontend/test/e2e/returns.spec.ts` — chạy trên Chrome thật kết nối PostgreSQL test và API thật qua 5 độ rộng (`390, 768, 1024, 1440, 1920`), kiểm tra `axe` 0 vi phạm, không tràn khung, không lỗi console/network, và lưu 10 ảnh chụp (`test-results/uc15-return-*.png`, `test-results/uc25-staff-return-*.png`).
