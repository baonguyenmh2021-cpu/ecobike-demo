# EcoBike — Báo cáo kỹ thuật và trạng thái bản nộp

Hệ thống quản lý cửa hàng xe và phụ kiện, gồm cửa hàng trực tuyến, bán tại quầy và khu vực quản lý. Phạm vi yêu cầu gồm 64 Use Case, 36 nhóm nghiệp vụ và 16 workflow.

Ngày cập nhật: 2026-12-22. Mốc nộp ban đầu: 2026-12-15.

Bản báo cáo phản ánh source và bằng chứng đã có. Chưa thể tuyên bố hoàn thiện toàn bộ bốn nhóm hoặc nghiệm thu 64/64 UC.

Trạng thái cloud hiện tại: LIVE_PUBLIC_READ_ONLY_CHECKED_WORKERS_PENDING.

| Chỉ tiêu | Trạng thái từ tracker |
|---|---|
| Backend đã TESTED | 28/64 UC |
| Frontend đã TESTED | 30/64 UC |
| VERIFIED đầy đủ | 0 UC; chưa nghiệm thu toàn bộ workflow |
| Baseline database | 57 bảng; không sửa database development |
| Database kiểm thử | Lượt mới nhất: 57 bảng, local cô lập; bằng chứng cũ ghi riêng phạm vi60 bảng |

Nhánh nộp: codex/fullstack-integration. SHA code: 62af4385d6d029d08f7d6427ee95f8d3748c651d.

[Repository EcoBike](https://github.com/baonguyenmh2021-cpu/ecobike-demo)

[Bảng theo dõi 64 UC](https://github.com/baonguyenmh2021-cpu/ecobike-demo/blob/codex/fullstack-integration/docs/handoff/uc-tracker.csv)

## 1. Phạm vi và hiện trạng bốn nhóm

| Nhóm | Chức năng đã có và được kiểm tra ở nhiều phần | Phần còn cần hoàn thiện |
|---|---|---|
| 1. Tài khoản | Đăng ký/OTP, login/logout, quên/đổi mật khẩu, phiên, quyền, quản trị và duyệt tài khoản nhân sự. | Quy tắc reset Owner/Admin UC63; nhận thư thật trên cloud; nghiệm thu IAM toàn tuyến. |
| 2. Bán hàng | Catalog, giỏ, chuyển giỏ rõ lựa chọn, checkout, đơn hàng, xuất/giao, thanh toán và chứng từ. | Cấu hình demo đã chốt. Còn bàn giao đơn online nhận tại cửa hàng/thu tiền tại điểm nhận; nghiệm thu chuỗi đến hóa đơn/bảo hành và bằng chứng bên ngoài. |
| 3. Nhập hàng | Nhà cung cấp, PO, ngân sách, nhận/QC, công nợ, thanh toán, xử lý hàng QC bị loại và đóng PO. | Trả NCC hàng đã ghi nợ/thanh toán, chênh lệch giá và full WF03. |
| 4. Vận hành | POS, kiểm kê, cảnh báo, đổi trả/sửa chữa, báo cáo, phần quản trị. | Thu chi/chốt kỳ UC43, quản trị bảo hành độc lập, media và đầy đủ workflow còn lại. |

TESTED cho biết phần chức năng được ghi nhận có bằng chứng kiểm thử tương ứng. VERIFIED đòi hỏi nghiệm thu đầy đủ UC, business rules và workflow liên quan. Hai cột Backend/Frontend không cộng lại thành số UC hoàn thành.

Tiêu chí UC10 gốc đã được đối chiếu: giỏ theo account/token, SKU active, quantity hợp lệ, POST/PATCH/DELETE, giá tạm tính và không giữ tồn. Các phần chức năng đã kiểm thử được ghi TESTED; toàn WF01 và nghiệm thu chính thức vẫn được theo dõi riêng.

## 2. Kiến trúc và dữ liệu

Frontend dùng React, TypeScript, Vite và React Router. Backend dùng NestJS và PostgreSQL qua node-postgres. Source hiện tại được tiếp tục phát triển; không chuyển framework chỉ để triển khai trên Vercel.

| Lớp | Trách nhiệm và ranh giới |
|---|---|
| Storefront | Sản phẩm, tài khoản khách, giỏ, checkout, theo dõi đơn và yêu cầu hậu mãi. |
| POS | Tạo và hoàn tất nghiệp vụ bán tại quầy theo quyền; bảo vệ nháp và chống gửi trùng. |
| Management | Điều phối đơn, kho, PO, duyệt, đối soát, kiểm kê, báo cáo và quản trị. |
| REST API | Validation, session/CSRF/RBAC/ownership; owner service giữ quy tắc của mỗi module. |
| PostgreSQL | Constraint/FK, transaction dùng cùng PoolClient, version và native locks; bảo toàn audit và ledger. |

Tồn khả dụng = tồn vật lý − lượng giữ − lượng cách ly. Giữ hàng không giảm tồn vật lý; xuất kho mới giảm. Xe giữ danh tính theo số khung; phụ kiện tính số lượng và giá vốn bình quân theo hàng QC đạt.

Cloud dự kiến dùng baseline57 bảng. Ba bảng chi phí additive đã có trên database test, nhưng không tự triển khai sang cloud. Khi storage chưa được duyệt, báo cáo hiển thị dữ liệu chi phí/lợi nhuận hoạt động chưa đầy đủ thay vì giả số0.

Không migrate, reseed hoặc mutation-test trên ecobike_db. Dữ liệu chuẩn bị cho bản demo mới phải được kiểm soát và ghi rõ mục đích; không chuyển nguyên tài khoản/mật khẩu development seed lên internet.

## 3. Tài khoản, quyền và an toàn

| Vai trò | Ví dụ trách nhiệm |
|---|---|
| Khách hàng | Giỏ, đặt/tra cứu đơn của mình, hồ sơ và yêu cầu hậu mãi đủ điều kiện. |
| Sales | Xử lý đơn trực tuyến, POS và chứng từ trong phạm vi được cấp. |
| Warehouse | Nhận/QC, giữ/xuất kho, kiểm kê và các đề xuất cần duyệt. |
| Accountant | Đối soát nghĩa vụ, tiền, chứng từ và dữ liệu kế toán quản trị theo quyền. |
| Technician | Tiếp nhận, đánh giá và tiến độ sửa chữa; phụ tùng theo luồng được giao. |
| Manager | Quản lý vận hành/báo cáo; không tự truy cập giá vốn hoặc lợi nhuận bị hạn chế. |
| Owner | Duyệt độc lập ở đúng workflow; không suy ra mọi quyền quản trị hệ thống. |
| Admin | Quản trị tài khoản/RBAC/audit theo quyền thực tế và quy tắc độc lập. |

Phiên dùng cookie HttpOnly/Secure trong production; CSRF kiểm tra với phiên hoặc capability khách. Mỗi thao tác phải kiểm tra quyền, ownership và version trên trạng thái database thực tế; không tin cờ quyền do client gửi.

Tạo tài khoản Owner/Admin yêu cầu Owner thực tế duyệt độc lập rồi Admin kích hoạt theo proposal đã đóng băng. Tài khoản tạm chỉ có phiên đổi mật khẩu và không vượt hạn credential. Credentials, OTP và secret không được ghi vào GitHub, audit hoặc báo cáo.

Bản sửa giỏ/checkout kiểm tra lại phiên và đúng giỏ gốc sau khi chờ khóa. Thay đổi capability, hết hạn hoặc thu hồi phiên không được ghi dở dang. UI không dùng phản hồi cũ để thay dữ liệu tài khoản mới.

## 4. Luồng nghiệp vụ và tính nhất quán

| Luồng | Điều kiện và kết quả chính |
|---|---|
| Giỏ → checkout | Chọn số lượng cuối cùng rõ ràng, chưa giữ hàng ở giỏ; xác nhận quote rồi mới tạo order/hold. Không tự cộng giỏ khi login. |
| Hold → hết hạn/hủy → xuất | Giải phóng đúng một lần; khóa order trước inventory để tránh deadlock. Chỉ xuất reservation hợp lệ; xe phải đúng frame. |
| PO → nhận/QC → công nợ | Duyệt theo quyền/ngân sách tháng; chỉ QC đạt vào giá vốn bán được và ghi nợ sau xác nhận kế toán. Không chi tiền tự động. |
| Đối soát → đóng PO | Accountant xác nhận đủ nghĩa vụ/chứng cứ, Warehouse đóng độc lập trên đúng source/version; không sửa lịch sử stock/cash/budget. |
| Kiểm kê → duyệt → áp dụng | Snapshot/version phải còn đúng; Owner độc lập, mọi SKU cùng transaction. Hàng bảo vệ chưa đối soát chặn toàn phiếu. |
| Báo cáo | Snapshot đọc nhất quán, giá vốn giao dịch lịch sử, không ghi sửa dữ liệu nguồn; công nợ hiện tại có asOf rõ ràng. |

Bản candidate bổ sung test từ checkout thật cho cả phụ kiện và xe: tạo hold, hết hạn theo đồng hồ database, release đúng một lần, đặt lại, Sales xác nhận, Warehouse xuất, đối chiếu alert và báo cáo. Serial/lịch sử và số tiền không liên quan được giữ nguyên.

Đã tái hiện một ca hủy đơn đồng thời với expiry trả500. Source sửa thứ tự khóa và đóng băng tập order đủ điều kiện trước khi xử lý inventory; test dùng native barrier và không dùng retry để giấu deadlock.

## 5. Bằng chứng kiểm thử

| Bộ kiểm tra | Kết quả | Phạm vi chứng minh |
|---|---|---|
| Deploy Vercel + Render thực tế, API proxy và baseline Neon | READY + health200/UP +57 bảng | Frontend62af438, Vercel dpl_5e5s2TftKGZaXFSMkM2AbFmbGtsD; Backend Render fda3557. Link public/API/database thật đã mở, anonymous401 và API JSON404 đúng; API private/no-store. Không phải nghiệm thu đăng nhập hay thanh toán đầy đủ. |
| Chrome trên website công khai, catalogue12 mẫu và ảnh gốc | 12 API +24 hash ảnh +5 widths PASS | GET/HEAD-only trên Vercel/Render/Neon thật; Axe WCAG A/AA, không overflow/console/network errors. Đã quan sát listing390/1440, detail1920 và screenshot báo cáo. Account ẩn danh chuyển login, F5 đúng, staff API401; không test fixture hoặc ghi giao dịch cloud. |
| Chặn xác nhận đơn chuyển khoản chưa đối soát, gồm nhận tại cửa hàng | BE22/22 + Chrome12/12 +2/2 PASS | 03b06f2; red200-vs409 được tái hiện rồi sửa; cùng22 test gồm tiền/tồn/giữ/xuất/giao/chứng từ/bảo hành. Năm độ rộng Axe, screenshot390/1440 đã quan sát; chỉ PostgreSQL test57 bảng. |
| Câu chữ giao diện dễ hiểu, bỏ mã UC khỏi nút và tiêu đề | FE258/258 + Chrome17/17 +7/7 PASS | 688ffca; giữ nguyên ID phân quyền, API và nghiệp vụ; nguồn code đã tích hợp. Bằng chứng UI, không phải nghiệm thu64UC. |
| Kiểm tra Neon và guard cấu hình trước deploy (lịch sử) | READ ONLY + guard units9/9 PASS | Mốc trước deploy22/12/2026:57 bảng/4 views/572 constraints,13 users/9 employees/20 products/0 orders. Lúc đó chưa có deployment; đã được thay bằng kết quả live ở hai dòng đầu. Không mutate cloud hoặc gửi email. |
| Workflow giữ hàng, hết hạn, hủy đồng thời và báo cáo | 4/4 PASS | Code sửa lỗi hết hạn giữ hàng (candidate 95f4189 & sau tích hợp 554bff0) |
| Hồi quy Backend liên quan, 12 file | 73/73 PASS | Trước bổ sung transport email HTTPS (candidate trước 95f4189) |
| Auth, outbox và cấu hình deployment sau transport mới | 22/22 PASS | Bao gồm 7 relay unit; API/PostgreSQL test trên SHA 95f4189, không gửi thư thật |
| Chrome của candidate bản nộp (SHA 95f4189) | 17/17 PASS (1.7 phút) | Auth/register/cart/checkout/inventory trên real API/testDB trước init Neon |
| Kiểm tra sau tích hợp 554bff0 (WF10 + relay/Vercel units) | 4/4 WF10 + 9/9 unit PASS | PostgreSQL WF10 cô lập + mail relay / Vercel units; chưa gửi thư thật |
| Kiểm tra baseline Neon 57 bảng qua TLS verify-full | 2/2 + READ ONLY PASS | Xác nhận live neondb đúng 57 bảng, 4 views, 572 constraints, 0 dòng dữ liệu |
| Unit test bootstrap 1B+2A & cấu hình cloud | 9/9 PASS | 9 roles, 64 permissions, 29 settings, 8 tài khoản, 6 SKU [DEMO], Vercel & Neon guards (77fca60) |
| Bootstrap 1B+2A & READ ONLY live Neon qua TLS verify-full | APPLIED + READ ONLY PASS | neondb 57 bảng, 9 roles, 64 permissions, 29 system_settings, 8 users/7 employees, 6 SKU [DEMO], 0 orders/notifications tại thời điểm sau bootstrap |
| Hồ sơ khách hàng (bổ sung cập nhật SĐT) & trải nghiệm tài khoản | BE 3/3 + FE 256/256 + Chrome 3/3 PASS | Root build, customer-profile + staff-customers integration, Vitest 39 files (256 tests) và Chrome E2E 5 độ rộng + WCAG AA (b58a460) |
| Hiển thị nhãn tiếng Việt 64 quyền RBAC (/management/rbac & /rbac-changes) | Build + Vitest 17/17 + Chrome 8/8 PASS | Root build, strict component types, rbac-review/rbac-changes Vitest và Chrome E2E 5 độ rộng + WCAG AA (490e96d) |
| Bảo vệ lỗi socket PoolClient/TLS keepalive (DatabaseService) | Build + Unit 15/15 + DB Int 5/5 PASS | Root build, database-pool-error + mail-relay + transaction.failure units (15/15) và PostgreSQL cô lập transaction/notification/customer-profile (5/5) trên 9f643f8 |
| Hiển thị nút tạo SKU mới trên /management/products (UC26) | Build + Types + Vitest 33/33 + Chrome E2E 2/2 PASS | Root build, strict component types, 3 Vitest suites liên quan (33/33) và Chrome E2E product-drafts.spec.ts (2/2, 5 độ rộng + WCAG AA Axe 0 lỗi) trên 9dc456b |
| Catalogue12 mẫu có24 ảnh thật, tồn mở đầu bổ sung đã được người dùng duyệt | APPLIED + importer2/2 + BE10/10 + FE21/21 + Chrome8/8 PASS | 43d378f; Neon57 bảng,12 API/24 hash ảnh READ ONLY; mutation/concurrency/rollback chỉ trên PostgreSQL test local57 bảng. Five-width Axe/overflow/contain + screenshot đã quan sát; không phải64UC nghiệm thu. Hai lượt lỗi7/8 được giữ nguyên. |

Các bộ trên có thể chồng lặp; không cộng để tuyên bố tổng số test độc lập. Kết quả trước thay đổi source được ghi rõ phạm vi và cần hồi quy phù hợp sau tích hợp. HTTP200 hoặc build thành công không tự chứng minh nghiệm thu nghiệp vụ.

Browser dùng Chrome, API thật và PostgreSQL test riêng; kiểm tra 390/768/1024/1440/1920px, overflow, bàn phím và Axe. Chỉ tuyên bố quan sát trực quan với screenshot thực sự đã xem. Kiểm tra tự động không tương đương chứng nhận screen-reader/WCAG đầy đủ.

Lượt Chrome cũ 6/8 timeout chờ request được giữ nguyên bằng chứng; chạy lại tuần tự không đổi source, timeout hoặc assertion đã đạt 8/8. Không biến lượt lỗi thành PASS. Toàn bộ 64 UC/16 workflow và hồi quy cuối toàn dự án vẫn là gate riêng.

## 6. Triển khai và email

| Thành phần | Hiện trạng |
|---|---|
| Vercel frontend | https://ecobike-demo-baonguyen.vercel.app |
| Render Backend | https://ecobike-demo.onrender.com |
| Neon PostgreSQL | Đã khởi tạo baseline 57 bảng, 4 views, 572 constraints và bootstrap 1B+2A (9 roles, 64 permissions, 29 settings, 8 tài khoản mật khẩu tạm ngẫu nhiên, 6 SKU [DEMO], 12 xe AVAILABLE, 0 đơn/thanh toán giả tại lúc bootstrap ban đầu) trên ecobike-demo (neondb, Singapore). Ngày2026-12-22 đã nạp thêm12 SKU/24 ảnh gốc theo ngoại lệ demo được người dùng duyệt, 24 serial xe minh họa và80 phụ kiện OPENING. Sau nạp có20 sản phẩm/18 ACTIVE, 0 đơn tại mốc bootstrap; không thay lịch sử cũ hoặc giả quyết định UC26/55. Sau đó đã ngừng công khai6 mẫu cũ không ảnh; hiện còn12 ACTIVE có ảnh, giữ20 bản ghi và toàn bộ lịch sử, không xóa sản phẩm. |
| Google mail HTTPS | Relay đã được cấu hình riêng và chủ tài khoản có bằng chứng nhận thư localhost. Render đã nhập biến nhưng notification worker đang tắt; cần bật có kiểm soát rồi kiểm tra nhận OTP thật trên website. READ ONLY thấy0 email PENDING/RETRY, không gửi thư trong lượt kiểm tra này. |
| Public demo | Người dùng đã chấp thuận công khai riêng project Vercel; quyền trong EcoBike vẫn giữ nguyên. |

Vercel proxy /api sang Backend trước SPA fallback. Browser dùng cùng origin để giảm phụ thuộc cookie bên thứ ba; API không được cache công khai. Render dùng HOST 0.0.0.0, PORT do dịch vụ cấp, TLS PostgreSQL và origin cụ thể.

Người dùng đã duyệt thuế demo 0% và phí giao demo 0đ ngày 14/12/2026, giữ giá niêm yết hiện tại. Hai giá trị nằm trong cấu hình triển khai; đây là chính sách minh họa của bản nộp, chưa áp dụng kinh doanh thật.

Render Free có thể ngủ sau thời gian không có lưu lượng và chặn SMTP 25/465/587. Mail relay dùng HTTPS, HMAC, giới hạn thời gian, ACK gắn ID/namespace và kiểm tra redirect. Google áp dụng quota; provider accepted không chứng minh người nhận đã thấy thư.

[Render Free](https://render.com/docs/free)

[Vercel rewrites](https://vercel.com/docs/routing/rewrites)

[Google MailApp quota](https://developers.google.com/apps-script/guides/services/quotas)

## 7. Kịch bản trình bày và giới hạn

Chuẩn bị credentials riêng cho từng vai trò và SKU có tồn hợp lệ trên database demo hiện có; không bootstrap hoặc seed lại. Khởi động service trước buổi trình bày; ghi đúng mã đơn/PO được tạo trong lần demo, không dùng mã cũ từ ảnh.

| Thứ tự | Điểm trình bày |
|---|---|
| 1 | Catalog → giỏ; thử số lượng hợp lệ/vượt tồn; lưu rõ trước checkout. |
| 2 | Email được phép → OTP thật → login; chuyển giỏ khách bằng lựa chọn rõ ràng. |
| 3 | Checkout → Sales xác nhận → Warehouse xuất/serial; kiểm tra giữ và tồn. |
| 4 | Thanh toán/chứng từ chỉ theo chứng cứ thực tế; không giả SUCCESS. |
| 5 | PO/ngân sách → nhận/QC → công nợ/đối soát → đóng PO đủ điều kiện. |
| 6 | Snapshot kiểm kê → Owner độc lập → báo cáo; F5, đổi tài khoản và logout. |

Kịch bản chi tiết nằm trong docs/submission/demo-script.md. Chỉ đánh dấu bước cloud đã chạy sau khi thực hiện và quan sát kết quả. Nếu email/cloud/chính sách chưa sẵn sàng, ghi BLOCKED và trình bày bằng chứng local đúng phạm vi.

• Website Vercel và Backend Render đã chạy. Còn bật notification/hold worker đúng môi trường, cấu hình frontend origin thật trên Render và kiểm tra đăng nhập/cookie/OTP, workflow có xác thực trên cloud. Không dùng các bài GET/HEAD-only làm bằng chứng đã hoàn thành nghiệp vụ ghi dữ liệu.

• Đơn online nhận tại cửa hàng chưa có bước xác nhận giao cho khách và thu tiền tại điểm nhận hoàn chỉnh. Đã hỏi quyết định về Kho bàn giao sau thanh toán đủ/có bằng chứng; chưa nhận trả lời. Không dùng vận đơn DELIVERY hay sửa trạng thái DB để lách.

• Relay có cấu hình private, nhưng notification worker Render đang tắt. Hàng chờ READ ONLY:0 pending/retry; chưa xác minh thư từ website cloud. SENT/ACK hoặc bằng chứng localhost không thay cho mailbox arrival trên cloud.

• npm audit production báo2 high liên quan ExcelJS/unzipper,0 critical. Source hiện chỉ thấy xuất Workbook, chưa thấy route nhập/giải nén archive; đây chưa phải chứng minh loại trừ đầy đủ. Giữ cảnh báo để review dependency; không npm audit fix --force hoặc hạ ExcelJS tùy tiện. Security acceptance chưa đóng.

• Giữ baseline 57 bảng trên cloud. Ba bảng chi phí chỉ có ở database test, chưa được duyệt áp dụng lên môi trường triển khai.

• Còn nghiệp vụ trả NCC đã ghi nợ/thanh toán, chênh lệch giá nhập, thu chi/chốt kỳ UC43, reset đặc quyền UC63, upload/publication media thông thường và quản trị chính sách bảo hành độc lập. Bộ12 mẫu/24 ảnh demo đã được duyệt, nạp Neon và kiểm tra; không còn blocker thiếu ảnh của bộ demo này.

• Chưa nghiệm thu đủ 64 UC và 16 workflow (Backend 28 TESTED, Frontend 30 TESTED, 0 VERIFIED); không tuyên bố hoàn thành 100%.

## 8. Minh họa trạng thái giao diện đã kiểm tra

Ảnh từ kiểm thử cô lập trên bản tích hợp, minh họa mất phản hồi sau khi lưu giỏ. Đây là dữ liệu kiểm thử, không phải chứng từ giao dịch thật hay bằng chứng deploy cloud.

Ảnh minh họa: assets/cart-recovery-1440.png và assets/cart-recovery-390.png.

UI giữ số lượng người dùng đã nhập, chặn thao tác tiếp và yêu cầu tải lại giỏ để xem dữ liệu đã lưu. Một tab khác có thể đã cập nhật số lượng; không tự gửi lại giá trị cũ để ghi đè.

## 9. Website công khai đã triển khai

[Mở website EcoBike](https://ecobike-demo-baonguyen.vercel.app)

Screenshot Chrome thực tế ngày22/12/2026, màn hình1440px và390px. Ảnh sản phẩm gốc do người dùng cung cấp; giá/tồn/serial được ghi rõ là dữ liệu demo. Đây là kiểm tra public chỉ đọc trên Vercel/Render/Neon, không phải bằng chứng thanh toán hoặc nghiệm thu64UC.

Ảnh website công khai: assets/live-product-1440.png và assets/live-product-390.png.

12 API sản phẩm,24 hash ảnh gốc và5 độ rộng đã kiểm tra. Truy cập tài khoản khi chưa đăng nhập chuyển về login và F5 đúng; staff API trả401. Chưa kiểm tra cookie sau đăng nhập, nhận OTP cloud hoặc workflow giao dịch; worker gửi thư/giữ hàng còn chờ bật có kiểm soát.

## Phụ lục A. Bảng64 Use Case

Snapshot trực tiếp từ uc-tracker.csv của candidate. Bảng này không thay thế tiêu chí gốc, business rules hoặc chứng cứ từng workflow. Các trạng thái IN_PROGRESS vẫn cần hoàn thiện/đối chiếu; không đổi thành VERIFIED bằng cách xuất báo cáo.

| UC | Tên nghiệp vụ | Module | Backend | Frontend |
|---|---|---|---|---|
| UC01 | Đăng nhập | auth | IN_PROGRESS | IN_PROGRESS |
| UC02 | Đăng xuất | auth | IN_PROGRESS | IN_PROGRESS |
| UC03 | Đổi mật khẩu | auth | IN_PROGRESS | IN_PROGRESS |
| UC04 | Xem sản phẩm | products | IN_PROGRESS | IN_PROGRESS |
| UC05 | Tìm kiếm – Lọc sản phẩm | products | IN_PROGRESS | IN_PROGRESS |
| UC06 | Đăng ký tài khoản | auth | IN_PROGRESS | IN_PROGRESS |
| UC07 | Xác minh tài khoản (OTP/link) | auth | IN_PROGRESS | IN_PROGRESS |
| UC08 | Đặt lại mật khẩu | auth | IN_PROGRESS | IN_PROGRESS |
| UC09 | Cập nhật thông tin cá nhân | customers | IN_PROGRESS | IN_PROGRESS |
| UC10 | Quản lý giỏ hàng | carts | TESTED | TESTED |
| UC11 | Đặt hàng / checkout | orders | IN_PROGRESS | IN_PROGRESS |
| UC12 | Xử lý / ghi nhận thanh toán | payments | IN_PROGRESS | IN_PROGRESS |
| UC13 | Tra cứu / theo dõi đơn | orders | IN_PROGRESS | IN_PROGRESS |
| UC14 | Yêu cầu hủy đơn | orders | IN_PROGRESS | IN_PROGRESS |
| UC15 | Yêu cầu đổi trả | returns | TESTED | TESTED |
| UC16 | Xem lịch sử mua hàng | orders | IN_PROGRESS | IN_PROGRESS |
| UC17 | Gửi yêu cầu bảo hành | warranties | TESTED | TESTED |
| UC18 | Tra cứu bảo hành | warranties | TESTED | TESTED |
| UC19 | Gửi phản hồi / khiếu nại | feedback | IN_PROGRESS | IN_PROGRESS |
| UC20 | Xử lý đơn hàng online | orders | IN_PROGRESS | IN_PROGRESS |
| UC21 | Bán hàng tại quầy (POS) | orders | TESTED | TESTED |
| UC22 | Lập / điều chỉnh hóa đơn | invoices | IN_PROGRESS | IN_PROGRESS |
| UC23 | Áp dụng khuyến mãi | promotions | TESTED | TESTED |
| UC24 | Quản lý thông tin khách hàng | customers | TESTED | TESTED |
| UC25 | Tiếp nhận đổi trả | returns | TESTED | TESTED |
| UC26 | Quản lý dữ liệu kỹ thuật sản phẩm | products | IN_PROGRESS | IN_PROGRESS |
| UC27 | Nhập hàng / kiểm tra QC | goods-receipts | IN_PROGRESS | IN_PROGRESS |
| UC28 | Giữ hàng / xuất kho | inventory | IN_PROGRESS | IN_PROGRESS |
| UC29 | Theo dõi / cảnh báo tồn thấp | inventory | IN_PROGRESS | IN_PROGRESS |
| UC30 | Kiểm kê kho | stock-counts | TESTED | TESTED |
| UC31 | Lập đơn đặt hàng nhập | procurement | IN_PROGRESS | IN_PROGRESS |
| UC32 | Theo dõi vận chuyển | shipping | IN_PROGRESS | IN_PROGRESS |
| UC33 | Tiếp nhận yêu cầu bảo hành | warranties | TESTED | TESTED |
| UC34 | Kiểm tra điều kiện bảo hành | warranties | TESTED | TESTED |
| UC35 | Lập và xử lý phiếu sửa chữa | repairs | TESTED | TESTED |
| UC36 | Xuất / hoàn phụ tùng sửa chữa | repairs | TESTED | TESTED |
| UC37 | Cập nhật tiến độ sửa chữa | repairs | TESTED | TESTED |
| UC38 | Quản lý hóa đơn | invoices | IN_PROGRESS | IN_PROGRESS |
| UC39 | Đối soát giao dịch thanh toán | reconciliation | IN_PROGRESS | IN_PROGRESS |
| UC40 | Quản lý & đối soát công nợ | debts | IN_PROGRESS | IN_PROGRESS |
| UC41 | Thanh toán cho nhà cung cấp | debts | IN_PROGRESS | IN_PROGRESS |
| UC42 | Xử lý hoàn tiền | payments | IN_PROGRESS | IN_PROGRESS |
| UC43 | Quản lý thu chi / sổ quỹ | cash | IN_PROGRESS | IN_PROGRESS |
| UC44 | Báo cáo doanh thu / tài chính nội bộ | reporting | TESTED | TESTED |
| UC45 | Xuất báo cáo (Excel/PDF) | reporting | TESTED | TESTED |
| UC46 | Quản lý nhân viên | employees | TESTED | TESTED |
| UC47 | Quản lý nhà cung cấp | suppliers | IN_PROGRESS | IN_PROGRESS |
| UC48 | Quản lý chính sách khuyến mãi | promotions | TESTED | TESTED |
| UC49 | Quản lý phản hồi / khiếu nại | feedback | IN_PROGRESS | IN_PROGRESS |
| UC50 | Duyệt đơn nhập thông thường | approvals | IN_PROGRESS | IN_PROGRESS |
| UC51 | Duyệt đổi trả thông thường | approvals | TESTED | TESTED |
| UC52 | Xem báo cáo doanh thu | reporting | TESTED | TESTED |
| UC53 | Xem báo cáo tồn kho | reporting | TESTED | TESTED |
| UC54 | Xem dashboard tổng quan | dashboard | TESTED | TESTED |
| UC55 | Quyết định giá / chính sách bán | pricing | IN_PROGRESS | IN_PROGRESS |
| UC56 | Duyệt giảm giá vượt mức | approvals | TESTED | TESTED |
| UC57 | Duyệt ngoại lệ đổi trả / bảo hành | approvals | TESTED | TESTED |
| UC58 | Duyệt đơn nhập giá trị lớn | approvals | IN_PROGRESS | IN_PROGRESS |
| UC59 | Xem báo cáo lợi nhuận | reporting | TESTED | TESTED |
| UC60 | Tạo tài khoản nhân sự | users | IN_PROGRESS | TESTED |
| UC61 | Phân quyền | rbac | TESTED | TESTED |
| UC62 | Khóa / mở khóa tài khoản | users | TESTED | TESTED |
| UC63 | Đặt lại mật khẩu tài khoản | auth | IN_PROGRESS | TESTED |
| UC64 | Xem nhật ký hệ thống | audit | TESTED | TESTED |
