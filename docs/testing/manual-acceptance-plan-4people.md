# Kế hoạch kiểm thử nghiệm thu EcoBike —4 người/4 máy

Lập ngày22/12/2026. Website: https://ecobike-demo-baonguyen.vercel.app. Đây là kế hoạch và bảng ghi kết quả mới, không phải biên bản đã PASS. Source tham chiếu nhánh `codex/fullstack-integration`, checkpoint1acd14a; trạng thái implementation lấy từ tracker64 UC, không suy thành trạng thái test thủ công.

## 1. Khung thời gian và cách điều chỉnh

Dự trù **14–20 giờ cả nhóm cùng tham gia**, khoảng **2–3 ngày nếu mỗi ngày7 giờ**, cho một vòng rà soát phạm vi64 UC/16 workflow và lượt kiểm lại đã dành chỗ. **Chưa bao gồm thời gian lập trình sửa lỗi, chờ quyết định nghiệp vụ, mail/provider, chứng từ hoặc migration**. Đây là giả định lập lịch, không phải cam kết mọi mục sẽ PASS hay sản phẩm hoàn tất sau2–3 ngày. Các mục chưa triển khai sẽ được ghi BLOCKED, không bấm thử lặp lại.

Cơ sở ước lượng:64 UC x20–30 phút-người để đối chiếu chức năng/kết quả (~21,3–32 giờ-người) +16 workflow x30–45 phút-người (~8–12 giờ-người); chia4 người với70% thời gian hữu ích vì có bàn giao/chờ, cộng1 giờ chuẩn bị và2–3 giờ kiểm lại: khoảng13,5–19,7 giờ nhóm, làm tròn14–20. Cụm phức tạp có thể vượt định mức; sau hai cụm đầu, thay định mức bằng số phút thực tế. Các nhánh TC gốc vẫn phải chạy đủ, không cắt để giữ lịch.

| Mốc | Việc phải làm | Phân công | Đầu ra |
|---|---|---|---|
| Chuẩn bị | Chốt URL/build; mỗi người một browser profile; account/quyền; nguồn dữ liệu và tài liệu DEMO | Cả4; D ghi sổ | Tài khoản dùng được; mẫu biên bản; bảng bàn giao |
| Chặng1 | Tài khoản/phiên trước; quản trị khóa/đổi quyền thực hiện cuối vòng | A chủ trì; D quản trị, B giữ Owner độc lập | Luồng tài khoản + danh sách lỗi OTP/phiên; không khóa account đang test |
| Chặng2 | Khách→Sales→Kho→Kế toán; để riêng các đơn hủy/hoàn/returns/warranty | A khách; B Sales; C Kho; D Accountant | Mã đơn và serial bàn giao, đối chiếu tiền/tồn/chứng từ |
| Chặng3 | NCC→PO→duyệt→SENT→nhận/QC→nợ→chi→đối soát→CLOSED; catalogue/alert là ca riêng | A Kho; B Manager; C Accountant; D Owner | PO nhỏ/PO lớn/PO QC khác nhau, có bằng chứng từng bước |
| Chặng4 | POS; đổi trả; kỹ thuật; kiểm kê; phản hồi; báo cáo và quản trị còn lại | Chia theo cụm ở mục4; tuần tự khi cùng SKU hoặc thay quyền | Nguồn hoàn thành để đối chiếu; phần chưa triển khai BLOCKED |
| Chốt vòng | Đối chiếu64 UC/16 WF; kiểm lại lỗi đã sửa; xác nhận build/SHA không đổi ngoài dự kiến | D tổng hợp; người tạo lỗi chạy lại; tôi kiểm tra kỹ thuật khi được giao | Biên bản PASS/FAIL/BLOCKED/NOT_RUN, không tự VERIFIED/main merge |

Nếu chỉ cần một lượt diễn tập các luồng chính có thể chuẩn bị trong **4–6 giờ nhóm** khi account/dữ liệu đã sẵn, nhưng đó là tập con ưu tiên, không phải full64 UC/16 workflow.

## 2. Quy tắc phối hợp

- A/B/C/D là người test, không phải tài khoản cố định. Đổi vai theo chặng; mỗi profile chỉ dùng tài khoản được cấp riêng. Logout hiện thu hồi toàn bộ phiên của tài khoản nên không dùng chung một account trên nhiều máy. Không ghi password/OTP/cookie/connection string trong bảng.
- Owner chỉ dùng đúng quyền đã được cấp cho từng workflow; duyệt RBAC cần cả quyền UC61 theo thiết kế. Nếu chưa có thẩm quyền hợp lệ thì ghi BLOCKED, không tự grant hay dùng Owner thay Admin/Kho/Kế toán.
- Mỗi ca có mã riêng `S3-02-R01` chẳng hạn. Các người trong cùng ca dùng đúng một PO/đơn/phiếu từ đầu đến cuối; các ca khác dùng chứng từ riêng. Ghi URL chi tiết và ID thật, không lấy mã trong screenshot cũ.
- Bàn giao: mã ca + chứng từ/URL + trạng thái hiện tại + số lượng/tiền + người nhận bước tiếp. Người sau tải lại trước khi thao tác. Không cùng sửa một chứng từ.
- Không thay ngân sách/giá/policy/min quantity hoặc chạy mua-bán trên cùng SKU khi nhóm khác đang kiểm kê/chốt snapshot. D điều phối các ca này chạy tuần tự; không tự nâng ngân sách để bỏ gate.
- Kiểm thử thao tác ngoài đời trên website demo chỉ chứng minh hành vi ứng dụng với dữ liệu mô phỏng. Tài liệu phải ghi DEMO, không giả giao hàng/chi tiền/email nhà cung cấp thật. Kiểm nhận thư phải nhìn thấy thư thật tại hộp thư người được phép.
- Tiền/tồn/nợ cần ghi số trước và sau; lost response phải tra cứu kết quả, không tạo PO/payment mới để vượt lỗi. Lỗi403 xem vai trò;409 đối chiếu version/nguồn;500/timeout lưu thời điểm và mã yêu cầu nếu có.
- Concurrency/rollback/CSRF và stale version phải có bằng chứng kỹ thuật trên local testDB được guard; không phá mạng hoặc chạy mutation/load/race fixtures trên cloud để ép lỗi. Tôi chỉ chạy khi có lượt thực thi được giao, không có lời hứa tự chạy nền.

## 3. Dữ liệu chuẩn bị và blocker hiện biết

Snapshot READ ONLY ngày22/12/2026 lúc13:20 giờ Việt Nam:2 NCC ACTIVE,12 SKU ACTIVE,0 PO,0 phiếu nhận,0 nợ/chi NCC,4 đơn bán. Đây là snapshot thời điểm đó, phải tải lại vì các bạn có thể đã tạo thêm. Ngân sách12/2026 đang4550000000.00 VND, hạn mức Manager50000000 VND; giữ cấu hình thực tế, không thay bằng con số300 triệu minh họa trong tài liệu cũ.

| Ca nguồn | Chuẩn bị | Dùng cho |
|---|---|---|
| PO nhỏ | PK002 x10 x70000=700000đ; NCC ACTIVE; Kho A lập, Manager B duyệt | Luồng đủ/QC đạt/accepted-only debt/payment/close |
| PO lớn | PO riêng >50000000đ với số lượng/giá demo đã chuẩn bị; Owner D độc lập | Thẩm quyền/ngân sách; không dùng lại PO nhỏ |
| Nhận từng phần/QC | PO riêng; lưu kế hoạch lượng đạt/loại/chờ và chứng cứ DEMO | Nhận nhiều đợt; bổ sung QC; tăng cùng nợ; rejected disposition |
| Đơn bán nguồn | Tách đơn DELIVERY, PICKUP, đơn hủy, đơn trả và xe bảo hành; lưu serial | Không làm mất nguồn bảo hành vì dùng cùng đơn để hủy/returns |
| Dữ liệu nền | Email được phép, khách/account riêng, SKU/serial hợp lệ; chứng từ HTTPS ghi DEMO | Không dùng username demo có trong chat thay cho xác minh account cloud thực tế |

| Gate | Hiện biết / cách ghi |
|---|---|
| OTP tài khoản cũ | Đã chạm3/3 lượt từ14/12; chưa có quy tắc mở lại đợt gửi được chốt. Chỉ ca bị ảnh hưởng ghi BLOCKED; không reset DB/nới cap thủ công. |
| Cloud mail/worker | Người dùng báo đã bật worker; vẫn cần bằng chứng deploy/config và mailbox arrival cho ca hợp lệ. Health200 không chứng minh worker đã gửi thư. |
| PICKUP online | Bước bàn giao/thu tiền hoàn chỉnh và quyết định liên quan còn mở; không thay bằng DELIVERY hoặc coi POS là nghiệm thu PICKUP. |
| Nhập hàng mở rộng | Trả NCC hàng đã ghi nợ/thanh toán, price variance và một số ngoại lệ chưa hoàn tất; giữ BLOCKED riêng dù PO đủ/QC đạt chạy được. |
| UC43/UC63 | Thu chi/chốt kỳ/đảo và reset đặc quyền còn gate nghiệp vụ/triển khai; không thay bằng SQL hoặc dùng Owner vượt quyền. |
| Báo cáo57 bảng | Chi phí/lợi nhuận hoạt động đầy đủ chưa có storage được duyệt trên cloud; phải hiển thị chưa đủ dữ liệu, không coi NULL=0 hay tự chạy DDL60 bảng. |
| SKU/media/policy/alerts | Ảnh12 mẫu đã có nhưng media admin thông thường và policy độc lập còn gate. Pricing/inventory-alert worker ban đầu tắt; chưa bật/áp dụng có bằng chứng thì ghi BLOCKED đúng ca. |
| Chứng từ bên ngoài | Bằng chứng DEMO chỉ cho test demo; bank payout/carrier/NCC thật và security review chưa được suy thành PASS từ mock, ACK hoặc ảnh minh họa. |

## 4. Các cụm kiểm thử và bàn giao

25 cụm dưới đây bao phủ đủ64 UC theo phân nhóm gốc. Đây không phải25 test case duy nhất: mỗi UC phải đối chiếu happy path, alternative, exception và Business Rules gốc; có thể cần nhiều ca cho từng nhánh. Không cộng số lượt chồng lặp để báo số test độc lập.

| Cụm | Chặng | UC | Người giữ sổ | Phối hợp | Thao tác cần thử | Điều kiện/dữ liệu | Bằng chứng / điều kiện ra |
|---|---|---|---|---|---|---|---|
| S1-01 | 1 | UC01, UC02, UC03 | A | B/C/D | Đăng nhập đúng/sai; đổi mật khẩu; F5/tab mới; logout và phiên cũ | Hai tài khoản riêng; không ghi mật khẩu/token vào bảng | Phiên đúng chủ; mật khẩu/phiên cũ mất hiệu lực; bản ghi và ảnh lỗi |
| S1-02 | 1 | UC06, UC07, UC08, UC09 | A | B | Đăng ký/OTP thật; trùng định danh; sai/hết hạn/đã dùng; resend; quên mật khẩu; hồ sơ | Email do người test sở hữu; chốt khôi phục giới hạn OTP trước ca đang bị chặn | Mailbox nhận thật, pending/active đúng; không suy SENT thành mailbox arrival |
| S1-03 | 1 | UC46 | B | D | Hồ sơ nhân viên; kích hoạt/ngừng hoạt động theo quyền; giữ lịch sử | Tài khoản nhân viên demo riêng, không ngừng tài khoản vận hành chính | Không tự đổi role/khóa login ngoài quy tắc; đối chiếu hồ sơ |
| S1-04 | 1 | UC60 | D | B | Admin lập nhân sự thường; Owner độc lập duyệt Owner/Admin; Admin kích hoạt | Owner do B giữ trong ca này; Admin do D giữ; email được phép | Không credential trước kích hoạt; xác nhận hết hạn/mật khẩu tạm và lời mời |
| S1-05 | 1 | UC61, UC62, UC63, UC64 | D | B/C | RBAC đề xuất/duyệt/áp dụng; khóa/mở; reset; audit theo quyền | Thực hiện cuối vòng sau ca nghiệp vụ; Owner B độc lập với Admin D; UC63 đặc quyền còn chặn | Không tự tăng quyền/khóa Admin cuối; revoke phiên; audit không lộ secret |
| S2-01 | 2 | UC04, UC05, UC10, UC23 | A | B | Danh mục/ảnh/giá/lọc; giỏ khách và account; chuyển giỏ có lựa chọn; ưu đãi | 12 SKU có ảnh; hai khách riêng; dữ liệu khuyến mãi từ S4-01 nếu cần | Giá và ảnh khớp; không tự gộp giỏ; vượt tồn/giá đổi có xử lý |
| S2-02 | 2 | UC11, UC13, UC16, UC20 | B | A/C/D | Checkout rồi Sales xác nhận; tra cứu/lịch sử và quyền chủ đơn; tách DELIVERY/PICKUP | Khách A, Sales B; lưu mã đơn và lựa chọn thanh toán/nhận hàng | Đơn/tổng/giữ khớp; PICKUP completion ghi BLOCKED đến khi có triển khai |
| S2-03 | 2 | UC12, UC39 | D | A/B | Thanh toán/đối soát; chưa đủ tiền không xác nhận transfer; chống thu trùng | Chứng từ mô phỏng được ghi DEMO; Accountant D; không chuyển tiền thật để test | Payment/cash đúng nguồn và đúng một lần; không coi click là ngân hàng xác nhận |
| S2-04 | 2 | UC28, UC32 | C | B/D | Giữ/xuất/serial; giao DELIVERY; thử giao lỗi và sai trạng thái | Đơn đã qua gate tiền/xác nhận; đủ serial và chứng từ demo | Xuất mới giảm vật lý; đúng serial; COD chưa thu không tự PAID |
| S2-05 | 2 | UC22, UC38, UC18 | B | A/C | Phát hành/điều chỉnh chứng từ; in/xuất; tra cứu bảo hành theo serial | Chứng từ nguồn đã đủ điều kiện, có sự kiện giao hợp lệ | Giữ bản gốc; bảo hành đúng chủ/ngày/policy; không backfill snapshot cũ |
| S2-06 | 2 | UC14, UC42 | A | B/C/D | Hủy trước xuất/hết giữ; sau xuất phải phục hồi đúng luồng; hoàn tiền | Dùng đơn hủy riêng, không dùng đơn làm nguồn bảo hành/đổi trả | Release đúng một lần; refund không trùng/vượt tiền; ghi external gate riêng |
| S3-01 | 3 | UC47 | B | A | Tạo/sửa/ngừng NCC; NCC inactive không lập mới; lịch sử còn đọc | Supplier DEMO riêng; không ngừng NCC đang dùng trong PO ca khác | Mã/tên/trạng thái đúng; không mất lịch sử hoặc tự sửa công nợ |
| S3-02 | 3 | UC31, UC50 | A | B/C | PO700000: nháp/sửa/trình; Manager độc lập duyệt; ghi gửi NCC có chứng cứ | Kho A; Manager B; PK002 x10, giá70000; kiểm tra ngân sách hiện hành | DRAFT→SUBMITTED→APPROVED→SENT; total và cam kết đúng, không tự duyệt |
| S3-03 | 3 | UC58 | D | A/B | PO lớn hơn50000000; Owner duyệt; thiếu/vượt ngân sách; không tự duyệt | PO riêng; Owner D; giữ nguyên ngân sách hiện tại, không dùng cấu hình ngân sách để ảnh hưởng ca khác | Manager bị chặn vượt thẩm quyền; thiếu ngân sách không tự REJECTED |
| S3-04 | 3 | UC27 | A | C/D | Nhận đủ/nhiều đợt; QC đạt/chờ/loại; serial trùng; xử lý rejected có Owner duyệt | Ca đủ10 đạt trước, ca QC/phân kỳ dùng PO riêng; chi phí bám PO duyệt | Vật lý/cách ly/giá vốn/serial khớp; chỉ QC đạt vào tồn bán được |
| S3-05 | 3 | UC40, UC41 | C | A | Ghi nợ accepted-only; trả một phần/đủ/vượt; kế toán đối soát rồi Kho đóng PO | Phiếu nhận S3-04, chứng từ HTTPS gắn DEMO; không giả tiền thật | Nợ=QC đạt x cost; cash một nguồn; CLOSED không đổi tồn/nợ/budget |
| S3-06 | 3 | UC26, UC55 | A | D | SKU nháp/thông số/ảnh-reference/giá/bảo hành; Owner quyết định; hiệu lực đến hạn | SKU DEMO riêng; không đổi giá/policy của SKU đang được nhóm khác dùng; pricing worker đang tắt | Không ACTIVE/schedule trước duyệt; old order snapshots nguyên; media thường còn gate riêng |
| S3-07 | 3 | UC29 | A | B/D | Min quantity/cảnh báo tồn thấp/liên kết lập PO và quyền xem | Chọn SKU riêng; inventory-alert worker mặc định tắt, không tự bật để ép ca PASS | Không âm tồn/lộ tồn công khai; worker chưa chạy phải ghi BLOCKED đúng nguyên nhân |
| S4-01 | 4 | UC21, UC24, UC48, UC56 | B | A/C/D | POS khách tại quầy; nháp/ưu đãi; giảm vượt quyền; thanh toán/xuất/chứng từ | Sales B; Owner D duyệt độc lập; Manager A cho quản trị khuyến mãi; không chồng lịch giá với S3-06 | Nháp không giữ tồn/doanh thu; một giao dịch; khách không bắt tạo account |
| S4-02 | 4 | UC15, UC25, UC51, UC57 | B | A/C/D | Yêu cầu trả; tiếp nhận/QC; Manager hoặc Owner duyệt; hoàn tiền/chứng từ | Đơn đã hoàn thành riêng từ S2/S4; Analyst ghi nguồn/số lượng và chứng cứ demo | Không trả vượt/sai chủ; chưa đạt ở cách ly; hoàn thất bại không hoàn trùng |
| S4-03 | 4 | UC17, UC33, UC34, UC35, UC36, UC37 | D | A/B/C | Bảo hành/đánh giá/phiếu sửa; báo giá khách chấp thuận; phụ tùng/tiến độ/bàn giao | D đổi sang Technician cho kỹ thuật; B dùng Owner khi cần, độc lập; cần serial đã có warranty | Không sửa tính phí trước đồng ý; thiếu phụ tùng không âm tồn; QC sau sửa fail chưa bàn giao |
| S4-04 | 4 | UC30 | A | D | Snapshot/đếm/trình; Owner duyệt/applied; thử stale/protected stock/LOST đúng điều kiện | Ca riêng; ngừng mua/bán/nhận cùng SKU trong lúc chốt snapshot; không sửa tồn trực tiếp | All-or-nothing; đúng ledger/cost/serial; chưa duyệt không điều chỉnh |
| S4-05 | 4 | UC19, UC49 | B | A/D | Khách phản hồi; Manager phân công/trao đổi/kết thúc và quyền sở hữu | Đơn riêng của khách A; B dùng Manager khi xử lý | Không lộ đơn người khác; không đóng thiếu kết quả; thông báo tách lỗi riêng |
| S4-06 | 4 | UC43 | C | B | Thu chi có nguồn/chốt kỳ/đảo và kiểm tra không ghi trùng bút toán tự sinh | UC43 phần nguồn/chốt kỳ/đảo chưa hoàn tất; không thay bằng sửa SQL | Phần chưa triển khai BLOCKED; không coi xem danh sách là hoàn tất UC43 |
| S4-07 | 4 | UC44, UC45, UC52, UC53, UC54, UC59 | C | B/D | Doanh thu/COGS/cash/nợ/tồn/dashboard và Excel/PDF cùng bộ lọc/quyền | Sau các ca nguồn; giữ57 bảng; chi phí/profit đầy đủ còn phụ thuộc persistence chưa duyệt | Reconcile nguồn; asOf nợ hiện tại; không lấy OUT làm chi phí/NULL làm0; UI/export khớp |

## 5. Sổ đối chiếu64 UC

H/A/E/BR lần lượt là happy path/alternative/exception/business rules. Toàn bộ cột test thủ công khởi tạo NOT_RUN; cột TESTED trong source không tự điền PASS vào đây. Khi BLOCKED, ghi cụ thể nhánh nào ở sổ kết quả để vẫn tiếp tục các nhánh độc lập. Muốn đánh dấu cả UC đủ phải hoàn thành tiêu chí nguồn, không chỉ bốn lần click.

| UC | Nghiệp vụ | Chặng | Cụm / đầu mối | Backend source | Frontend source | H | A | E | BR | Kết quả/link |
|---|---|---|---|---|---|---|---|---|---|---|
| UC01 | Đăng nhập | 1 | S1-01/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC02 | Đăng xuất | 1 | S1-01/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC03 | Đổi mật khẩu | 1 | S1-01/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC04 | Xem sản phẩm | 2 | S2-01/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC05 | Tìm kiếm – Lọc sản phẩm | 2 | S2-01/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC06 | Đăng ký tài khoản | 1 | S1-02/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC07 | Xác minh tài khoản (OTP/link) | 1 | S1-02/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC08 | Đặt lại mật khẩu | 1 | S1-02/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC09 | Cập nhật thông tin cá nhân | 1 | S1-02/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC10 | Quản lý giỏ hàng | 2 | S2-01/A | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC11 | Đặt hàng / checkout | 2 | S2-02/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC12 | Xử lý / ghi nhận thanh toán | 2 | S2-03/D | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC13 | Tra cứu / theo dõi đơn | 2 | S2-02/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC14 | Yêu cầu hủy đơn | 2 | S2-06/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC15 | Yêu cầu đổi trả | 4 | S4-02/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC16 | Xem lịch sử mua hàng | 2 | S2-02/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC17 | Gửi yêu cầu bảo hành | 4 | S4-03/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC18 | Tra cứu bảo hành | 2 | S2-05/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC19 | Gửi phản hồi / khiếu nại | 4 | S4-05/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC20 | Xử lý đơn hàng online | 2 | S2-02/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC21 | Bán hàng tại quầy (POS) | 4 | S4-01/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC22 | Lập / điều chỉnh hóa đơn | 2 | S2-05/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC23 | Áp dụng khuyến mãi | 2 | S2-01/A | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC24 | Quản lý thông tin khách hàng | 4 | S4-01/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC25 | Tiếp nhận đổi trả | 4 | S4-02/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC26 | Quản lý dữ liệu kỹ thuật sản phẩm | 3 | S3-06/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC27 | Nhập hàng / kiểm tra QC | 3 | S3-04/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC28 | Giữ hàng / xuất kho | 2 | S2-04/C | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC29 | Theo dõi / cảnh báo tồn thấp | 3 | S3-07/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC30 | Kiểm kê kho | 4 | S4-04/A | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC31 | Lập đơn đặt hàng nhập | 3 | S3-02/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC32 | Theo dõi vận chuyển | 2 | S2-04/C | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC33 | Tiếp nhận yêu cầu bảo hành | 4 | S4-03/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC34 | Kiểm tra điều kiện bảo hành | 4 | S4-03/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC35 | Lập và xử lý phiếu sửa chữa | 4 | S4-03/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC36 | Xuất / hoàn phụ tùng sửa chữa | 4 | S4-03/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC37 | Cập nhật tiến độ sửa chữa | 4 | S4-03/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC38 | Quản lý hóa đơn | 2 | S2-05/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC39 | Đối soát giao dịch thanh toán | 2 | S2-03/D | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC40 | Quản lý & đối soát công nợ | 3 | S3-05/C | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC41 | Thanh toán cho nhà cung cấp | 3 | S3-05/C | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC42 | Xử lý hoàn tiền | 2 | S2-06/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC43 | Quản lý thu chi / sổ quỹ | 4 | S4-06/C | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC44 | Báo cáo doanh thu / tài chính nội bộ | 4 | S4-07/C | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC45 | Xuất báo cáo (Excel/PDF) | 4 | S4-07/C | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC46 | Quản lý nhân viên | 1 | S1-03/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC47 | Quản lý nhà cung cấp | 3 | S3-01/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC48 | Quản lý chính sách khuyến mãi | 4 | S4-01/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC49 | Quản lý phản hồi / khiếu nại | 4 | S4-05/B | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC50 | Duyệt đơn nhập thông thường | 3 | S3-02/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC51 | Duyệt đổi trả thông thường | 4 | S4-02/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC52 | Xem báo cáo doanh thu | 4 | S4-07/C | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC53 | Xem báo cáo tồn kho | 4 | S4-07/C | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC54 | Xem dashboard tổng quan | 4 | S4-07/C | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC55 | Quyết định giá / chính sách bán | 3 | S3-06/A | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC56 | Duyệt giảm giá vượt mức | 4 | S4-01/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC57 | Duyệt ngoại lệ đổi trả / bảo hành | 4 | S4-02/B | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC58 | Duyệt đơn nhập giá trị lớn | 3 | S3-03/D | IN_PROGRESS | IN_PROGRESS | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC59 | Xem báo cáo lợi nhuận | 4 | S4-07/C | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC60 | Tạo tài khoản nhân sự | 1 | S1-04/D | IN_PROGRESS | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC61 | Phân quyền | 1 | S1-05/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC62 | Khóa / mở khóa tài khoản | 1 | S1-05/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC63 | Đặt lại mật khẩu tài khoản | 1 | S1-05/D | IN_PROGRESS | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |
| UC64 | Xem nhật ký hệ thống | 1 | S1-05/D | TESTED | TESTED | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |  |

## 6. Sổ đối chiếu16 workflow

Các UC và BR dưới đây trích từ tài liệu nghiệp vụ gốc. Ví dụ phân nhóm test chặng3 có UC41 nhưng nguồn WF03 liệt kê UC40/UC53; phải giữ cả phạm vi gốc và phần bổ sung thay vì tự sửa danh sách nguồn. Mỗi WF chạy đến đầu ra cuối và ít nhất các nhánh gốc liên quan; một happy path không đóng WF.

| Workflow | Tên | UC nguồn | BR nguồn | Kết quả thủ công | Nguồn/ảnh/mã lỗi |
|---|---|---|---|---|---|
| WF01 | Mua hàng trực tuyến và giao hàng | UC04, UC05, UC10–13, UC16, UC20, UC22, UC23, UC28, UC32, UC18 | BR01, BR03–12, BR24, BR27–31, BR35 | NOT_RUN |  |
| WF02 | Bán hàng tại quầy (POS) | UC21–24, UC12, UC28, UC40, UC56 | BR05–06, BR11–12, BR18, BR21, BR30, BR32, BR35 | NOT_RUN |  |
| WF03 | Đặt hàng nhập và nhập kho | UC29, UC31, UC47, UC50, UC58, UC32, UC27, UC40, UC53 | BR07, BR17–19, BR22, BR35 | NOT_RUN |  |
| WF04 | Bảo hành và sửa chữa | UC17, UC18, UC33–37, UC57 | BR15–17, BR22, BR24, BR35 | NOT_RUN |  |
| WF05 | Đổi trả và hoàn tiền | UC15, UC25, UC51, UC57, UC28, UC42, UC22, UC44 | BR13–14, BR17–18, BR21–24, BR35 | NOT_RUN |  |
| WF06 | Phê duyệt ngoại lệ | UC26, UC30, UC31, UC48, UC50, UC51, UC55–58, UC61 | BR17, BR20, BR22, BR32, BR35 | NOT_RUN |  |
| WF07 | Đăng nhập, đăng xuất và đổi mật khẩu | UC01–03 | BR20, BR25–26, BR33, BR35 | NOT_RUN |  |
| WF08 | Đăng ký, xác minh và đặt lại mật khẩu | UC06–09 | BR02, BR24–26, BR31, BR33, BR35 | NOT_RUN |  |
| WF09 | Quản lý sản phẩm, giá bán và khuyến mãi | UC04–05, UC26, UC23, UC48, UC55–56 | BR11–12, BR17, BR27–29, BR35 | NOT_RUN |  |
| WF10 | Quản lý tồn kho và kiểm kê | UC28–30, UC53 | BR03–07, BR17, BR19, BR35 | NOT_RUN |  |
| WF11 | Hủy đơn hàng và giải phóng hàng đã giữ | UC14, UC28, UC42 | BR04, BR08–10, BR13, BR18, BR30–31, BR35 | NOT_RUN |  |
| WF12 | Quản lý thanh toán và đối soát | UC12, UC22, UC38, UC39, UC42 | BR08–10, BR18, BR21, BR23, BR33–35 | NOT_RUN |  |
| WF13 | Quản lý công nợ và thu chi | UC40, UC41, UC43 | BR18–19, BR22–23, BR34–35 | NOT_RUN |  |
| WF14 | Tiếp nhận và xử lý phản hồi khách hàng | UC19, UC49 | BR24, BR31, BR33, BR35 | NOT_RUN |  |
| WF15 | Thống kê và báo cáo kinh doanh | UC44–45, UC52–54, UC59 | BR09, BR12, BR18–19, BR24, BR34–35 | NOT_RUN |  |
| WF16 | Quản lý nhân viên, tài khoản và phân quyền | UC46, UC60–64 | BR20, BR24–26, BR32–33, BR35 | NOT_RUN |  |

## 7. Mẫu ghi kết quả mỗi lần thực hiện

| Mã lượt | UC/WF/BR hoặc TC gốc | Người/vai trò | Build/SHA & thời điểm | Chứng từ/URL | Thao tác & số trước | Mong đợi | Thực tế & số sau | Kết quả | Ảnh/log/mã lỗi |
|---|---|---|---|---|---|---|---|---|---|
| S3-02-R01 | UC31/UC50/WF03 | A Kho → B Manager | Ghi thực tế | PO được tạo trong lần chạy | PK002 x10 x70000 | 700000đ; duyệt độc lập; không chi tiền | Chưa chạy | NOT_RUN |  |
| S3-05-R01 | UC40/UC41/WF03/WF13 | C Accountant → A Kho | Ghi thực tế | Phiếu nhận/nợ cùng PO | QC đạt10, nợ700000, thanh toán700000 | Còn nợ0; Accountant xác nhận; Warehouse đóng | Chưa chạy | NOT_RUN |  |

- PASS: đúng kết quả và có evidence; FAIL: đã chạy và sai; BLOCKED: thiếu tiền điều kiện/chức năng/quyết định/quyền hợp lệ; NOT_RUN: chưa thực hiện. Không dùng PASS cho một ca đang bị chặn hoặc chỉ có HTTP200.
- Mức lỗi: P0 mất dữ liệu/rò quyền/sai tiền-tồn-nợ nghiêm trọng: dừng luồng liên quan; P1 chặn luồng chính: ghi lỗi rồi chuyển ca độc lập; P2 chức năng phụ/UI: ghi và xếp lịch. Không dùng nhãn severity thay trạng thái ca.
- Lỗi được sửa phải ghi SHA/build đã triển khai và người chạy lại. Không sửa expected để hợp thức hóa actual. Nếu thay nguồn/giá/policy sau khi chạy, ghi rõ ca phải chạy lại.

## 8. Điều kiện kết thúc

Được kết thúc một vòng rà soát khi mọi hàng64 UC/16 WF đã có kết quả và mọi nhánh chưa chạy có lý do/đầu mối/bước tiếp. Điều này có thể vẫn còn FAIL/BLOCKED và không có nghĩa nghiệm thu xong.
Chỉ đề nghị nghiệm thu toàn bộ khi tất cả yêu cầu và nhánh bắt buộc đạt, lỗi nghiêm trọng đã sửa/kiểm lại, tiền–tồn–nợ/chứng từ khớp, bản tích hợp/build/hồi quy phù hợp và bằng chứng triển khai/email/quyền/visual có thật. VERIFIED của tracker là quyết định có bằng chứng riêng, không tự đổi từ kế hoạch. Main vẫn cần Technical Lead duyệt; không xóa nhánh/dữ liệu chỉ vì chạy xong một vòng.

Nguồn: `docs/handoff/group-closure.md`, `docs/handoff/uc-tracker.csv`, `docs/handoff/fullstack-progress.md`, tài liệu gốc local `docs/context/01_NGHIEP_VU_64UC_16WF.md`, `docs/testing/live-cloud-smoke.md`. Dữ liệu cloud chỉ được đọc trong bước lập kế hoạch; không nạp fixture hoặc thay schema.
