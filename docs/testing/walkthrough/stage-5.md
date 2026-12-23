# Chặng 5 — Thanh toán QR: khách hàng, kế toán và POS

Chặng riêng này hướng dẫn **tìm QR, tải/gửi QR cho khách, xem lại khoản phải trả và đối chiếu chuyển khoản**, kèm **7 ảnh chụp Chrome thật** ngày 23/12/2026. Đây là phần bổ sung cho [Chặng 2](./stage-2.md), liên quan UC11/UC12/UC13/UC16/UC21; tổng phạm vi dự án vẫn là 64 UC.

**Website thao tác:** [EcoBike online](https://ecobike-demo-baonguyen.vercel.app).

> [!IMPORTANT]
> Ảnh bên dưới được chụp trên API và PostgreSQL test riêng, không phải giao dịch ngân hàng thật trên website online. Tên tài khoản, sản phẩm, mã đơn, số tiền và thời hạn trong ảnh là dữ liệu kiểm thử. Khi làm lại, dùng **đơn mới và số tiền của chính nhóm bạn**, không nhập cố định các mã trong ảnh. Các đơn ở những phần minh họa khác nhau không nhất thiết là cùng một đơn.
>
> Có thể hoàn thành phần **hiển thị/quét QR** mà không chuyển tiền. Chỉ bấm xác nhận thu trên website online sau khi người phụ trách đã kiểm tra tiền thực nhận; không dùng mã giao dịch mẫu để giả lập đã nhận tiền.

## 1. Chuẩn bị và chia người test

| Người thao tác | Tài khoản online | Việc làm |
|---|---|---|
| Khách hàng | Tài khoản khách đã xác minh của bạn, hoặc `ecobike_customer` | Đặt đơn, xem/copy/tải QR, xem lại đơn của mình |
| Kế toán | `ecobike_accountant` | Tìm đơn chuyển khoản, đối chiếu và ghi nhận tiền khi có chứng từ hợp lệ |
| Bán hàng | `ecobike_sales` | Kiểm tra đơn sau thanh toán; mở QR của nháp POS |
| Người ghi kết quả | Không cần tài khoản riêng | Ghi mã đơn, kết quả, ảnh và bước bị chặn |

Dùng mật khẩu hiện hành đã được cấp riêng. Các tài khoản `demo_*` trong ảnh thuộc database test; không dùng chúng để suy ra mật khẩu online. Dùng máy hoặc hồ sơ trình duyệt riêng cho khách và nhân viên để tránh đổi nhầm phiên.

Chọn sản phẩm đang bán, còn hàng trên danh mục hiện tại. Không cần thêm dữ liệu trực tiếp vào database. Nếu chỉ xem QR POS, có thể chọn phụ kiện để không phải chuẩn bị số khung; trường hợp xe phải dùng số khung hợp lệ khi chốt bán.

## 2. Khách hàng tạo đơn chuyển khoản để thấy QR

1. Đăng nhập tài khoản **Khách hàng** trên website.
2. Vào **Sản phẩm** → mở sản phẩm còn hàng → bấm **Thêm vào giỏ**.
3. Bấm **Xem giỏ hàng** → kiểm tra số lượng → **Tiếp tục đặt hàng**.
4. Chọn phương thức **Chuyển khoản, chờ nhân viên đối chiếu**. Chọn cách nhận hàng phù hợp.
5. Điền **Tên người nhận**, **Số điện thoại**, **Email nhận mã xác minh đơn hàng** và thông tin giao hàng nếu có.
6. Kiểm tra tổng tiền → bấm **Xác nhận đặt hàng** một lần.
7. Ghi lại mã `ORD...` vừa tạo và thời hạn giữ hàng. Khối **Chuyển khoản ngân hàng** xuất hiện sau khi đặt đơn thành công.

**Kết quả mong đợi:** có mã đơn, số tiền cần chuyển, nội dung riêng theo đơn và ảnh QR. Đơn vẫn **Chưa thanh toán**. Việc xuất hiện QR không đồng nghĩa đã nhận tiền.

![Ảnh 1 — Khách vừa đặt đơn chuyển khoản, thấy thông tin nhận tiền và QR](./assets/stage5/01-checkout-qr-1440.png)

*Ảnh 1: màn hình desktop; `ORD4802` và 22.000.000đ là dữ liệu test minh họa, không phải số tiền cần chuyển khi bạn chạy lại.*

## 3. Quét, tải và gửi QR cho khách như thế nào?

Kiểm tra thông tin công khai được chủ tài khoản cung cấp:

| Trường | Nội dung |
|---|---|
| Ngân hàng | BIDV |
| Chủ tài khoản | TRAN THI BAO NGUYEN |
| Số tài khoản | `8893454322` |
| Số tiền | Lấy từ **Số tiền cần chuyển** của đơn hiện tại |
| Nội dung | Lấy nguyên văn từ **Nội dung chuyển khoản**, dạng `ECO ORD...` |

**QR hiện tại là QR cố định:** mã chứa thông tin tài khoản nhận; số tiền và nội dung đơn phải nhập riêng trong ứng dụng ngân hàng.

1. Bấm **Sao chép nội dung** để lấy đúng nội dung chuyển khoản.
2. Bấm **Sao chép thông tin thanh toán** nếu cần gửi đầy đủ ngân hàng, người nhận, tài khoản, số tiền và nội dung cho khách.
3. Bấm **Tải ảnh QR** để tải file `ecobike-bidv-qr-co-dinh.png`.
4. Khi gửi khách, gửi **cả ảnh QR và thông tin vừa sao chép**. Ảnh QR riêng không chứa số tiền hoặc mã đơn.
5. Khách có thể dùng ứng dụng ngân hàng quét ảnh, đối chiếu người nhận rồi nhập đúng số tiền/nội dung. Nếu chỉ test giao diện, dừng trước bước xác nhận chuyển tiền của ngân hàng.

**Kết quả mong đợi:** copy báo **Đã sao chép.**, ảnh tải xuống mở được, QR không méo. Nếu trình duyệt chặn clipboard, chọn và sao chép thủ công phần thông tin đang hiển thị.

![Ảnh 2 — QR và các nút sao chép, tải ảnh trên điện thoại 390px](./assets/stage5/02-checkout-qr-390.png)

*Ảnh 2: trên màn hình nhỏ, cuộn xuống để thấy QR và nút Tải ảnh QR. Không có thao tác ngân hàng hoặc chuyển tiền trong ảnh này.*

## 4. Rời trang rồi tìm lại QR ở đâu?

1. Giữ đúng tài khoản khách đã đặt đơn.
2. Bấm **Đơn hàng** trên thanh trên cùng, hoặc mở [Đơn mua của tôi](https://ecobike-demo-baonguyen.vercel.app/account/orders).
3. Tìm mã `ORD...` vừa ghi → bấm **Xem chi tiết**.
4. Cuộn đến **Chuyển khoản ngân hàng**. Kiểm tra lại số tiền cần chuyển và thời hạn trước khi dùng QR.
5. Thử F5: trang phải giữ đúng tài khoản và dữ liệu đơn. Nếu đã ghi nhận một phần tiền, tải lại để lấy **phần còn phải trả** mới nhất.

**Kết quả mong đợi:** chỉ xem được đơn thuộc tài khoản; QR xuất hiện khi đơn chuyển khoản còn đủ điều kiện. Đơn đã thanh toán đủ, hủy hoặc hết hạn giữ hàng ở trạng thái mới đặt không tiếp tục hiện hướng dẫn trả tiền sau khi tải lại.

Với đơn đặt khi chưa đăng nhập, dùng **Tra cứu đơn hàng** (`/track-order`) và hoàn thành xác minh email theo luồng riêng. Không dùng mã đơn để bỏ qua xác minh.

![Ảnh 3 — QR trong chi tiết đơn thuộc tài khoản khách](./assets/stage5/03-account-order-qr-1440.png)

*Ảnh 3: đơn vẫn Đã đặt / Chưa thanh toán; nội dung và số tiền tương ứng với đơn ở Ảnh 1.*

## 5. Kế toán tìm đúng đơn để đối chiếu

1. Trên máy/hồ sơ trình duyệt khác, đăng nhập **`ecobike_accountant`**.
2. Vào menu **Thanh toán**, hoặc mở [Đối chiếu thanh toán](https://ecobike-demo-baonguyen.vercel.app/management/payments).
3. Trong **Đơn chờ xác nhận thu**, tìm đúng mã `ORD...` do khách vừa tạo.
4. Bấm **Đối chiếu** trên dòng đó. Không nhập mã `ORD...` thay cho ID số vào URL.
5. So sánh **Tổng đơn**, **Đã ghi nhận**, **Còn phải thu**, người nhận và thời hạn giữ hàng với đơn khách đang xem.

![Ảnh 4 — Danh sách chuyển khoản của Kế toán, chọn Đối chiếu ở đúng dòng](./assets/stage5/04-payment-list-1440.png)

*Ảnh 4: chọn dòng `ORD4804` trong ca test kế toán. Các dòng “QR fixture” có số tiền rất lớn là ca kiểm tra biên ở database cô lập; không phải hàng bán hoặc khoản cần chuyển của bản online.*

**Nếu thấy 0 đơn:** kiểm tra đơn có chọn chuyển khoản không, có còn nợ không, có bị hủy/hết hạn giữ hàng không, và đang đăng nhập đúng Kế toán trên cùng website không. Nếu đơn mới đặt đã hết hạn, tạo đơn thử mới còn hiệu lực; không sửa database để kéo dài hạn hoặc giả thanh toán.

## 6. Khi nào được bấm “Xác nhận đã thu”?

Nếu nhóm chỉ thử hiển thị QR, **dừng ở màn này** và ghi phần xác nhận tiền là **NOT_RUN — chưa có chứng từ thực nhận**. Không phải tất cả bước đều cần thực hiện bằng tiền thật để kiểm tra giao diện.

Khi có giao dịch thực nhận được người phụ trách kiểm tra:

1. Mở đúng đơn theo phần 5; kiểm tra lại số dư và điều kiện hiện tại.
2. Tại **Số tiền thực nhận (VND)**, nhập số tiền thực tế được phép ghi nhận, dùng số nguyên VND; không vượt phần còn phải thu.
3. Điền **Mã giao dịch ngân hàng** từ giao dịch/sao kê thực tế. Đây không phải mã đơn hoặc nội dung `ECO ORD...`.
4. Điền **Căn cứ đối chiếu** đủ rõ để truy vết; không ghi mật khẩu, OTP hoặc số tài khoản người trả đầy đủ.
5. Bấm **Xác nhận đã thu** một lần. Nếu kết quả mạng chưa rõ, tải lại chi tiết và kiểm tra **Khoản đã ghi nhận** trước khi thực hiện thao tác khác.

![Ảnh 5 — Biểu mẫu xác nhận chuyển khoản, trước khi ghi nhận](./assets/stage5/05-payment-awaiting-1440.png)

*Ảnh 5: ở ca test riêng, số tiền là 750.000đ. Khi chạy online, nhập theo chứng từ và đơn của bạn; không sao chép số tiền trong ảnh.*

**Kết quả mong đợi khi ghi nhận đủ tiền:** hiện **Đã ghi nhận khoản chuyển và bút toán sổ tiền.**, phần còn phải thu về 0 và có dòng giao dịch. Thanh toán đủ không tự thay thế bước nhân viên bán hàng xác nhận/xử lý đơn.

![Ảnh 6 — Kết quả ghi nhận đủ tiền trong ca kiểm thử cô lập](./assets/stage5/06-payment-recorded-1440.png)

*Ảnh 6: giao dịch `BANK...` được tạo bởi bộ kiểm thử trên database test để kiểm tra phần mềm, không phải sao kê hoặc chuyển tiền thật. Không dùng mã này làm chứng từ trên website online.*

Khách tải lại chi tiết đơn để kiểm tra trạng thái thanh toán; khi đã trả đủ, hướng dẫn chuyển khoản không còn hiển thị. Nhân viên **Bán hàng** tiếp tục xử lý đơn ở `/management/orders`, theo [Chặng 2](./stage-2.md). Kế toán không mặc nhiên có quyền xác nhận bán hàng.

## 7. QR tại quầy POS nằm ở đâu?

1. Đăng nhập **`ecobike_sales`** → **Bán tại quầy (POS)**, hoặc mở [POS](https://ecobike-demo-baonguyen.vercel.app/management/pos).
2. Chọn khách hàng đúng hồ sơ nếu muốn liên kết lịch sử mua; chọn sản phẩm còn hàng và số lượng → **Thêm dòng**.
3. Với ca đơn giản, không đề xuất giảm giá thêm. Kiểm tra đơn rồi bấm **Lưu đơn nháp**.
4. Trong phần thanh toán, chọn **Hình thức thanh toán** → **Chuyển khoản thủ công (đối chiếu mã giao dịch)**.
5. Xem khối **Chuyển khoản ngân hàng**: số tiền lấy từ nháp đã lưu, nội dung dạng **`ECO POS <ID nháp>`**.
6. Dùng **Sao chép thông tin thanh toán** và **Tải ảnh QR** để đưa khách. Nếu sửa dòng hàng/số lượng, bấm **Lưu cập nhật nháp** và kiểm tra tổng mới trước khi dùng QR.

**Chỉ xem hoặc tải QR thì chưa cần đánh dấu đã thu đủ hay bấm Chốt bán hàng & xuất kho.** Chốt bán là bước có tác động tiền/tồn; chỉ thực hiện khi đáp ứng điều kiện nghiệp vụ và có căn cứ thu tiền. Đơn có giảm giá vượt hạn mức phải được duyệt; nháp chưa được duyệt, đã sửa chưa lưu hoặc hết hạn có thể bị chặn hướng dẫn trả tiền.

![Ảnh 7 — Khối QR POS với nội dung gắn ID nháp, chụp trực tiếp từ giao diện](./assets/stage5/07-pos-qr-block.png)

*Ảnh 7: đây là khối giao diện POS được chụp riêng cho dễ đọc, không phải QR được vẽ lại. Ca test có giảm giá được Owner duyệt, nên hiện 9.500.000đ; ca của bạn dùng tổng nháp hiện tại.*

## 8. Phân biệt các mã để tránh nhập nhầm

| Loại mã | Lấy ở đâu | Dùng làm gì |
|---|---|---|
| `ORD...` | Kết quả đặt hàng / lịch sử đơn | Nhận diện đơn online |
| `ECO ORD...` | Nội dung chuyển khoản của đơn | Nhập nội dung khi chuyển tiền cho đơn online |
| `ECO POS ...` | Hướng dẫn chuyển khoản của nháp POS | Nhập nội dung khi chuyển tiền tại quầy |
| Mã giao dịch ngân hàng | Giao dịch/sao kê ngân hàng thực tế | Căn cứ ghi nhận và đối chiếu tiền |

QR đang dùng chung một tài khoản nhận tiền. Chính số tiền và nội dung riêng giúp đối chiếu đơn; QR không tự sinh mã giao dịch ngân hàng và hệ thống chưa tự xác nhận tiền bằng webhook ngân hàng.

## 9. Phiếu ghi kết quả cho nhóm tự test online

Tất cả dòng dưới đây bắt đầu **NOT_RUN**; nhóm tự cập nhật sau khi thao tác. Bằng chứng tự động tại phần 10 không thay thế kết quả chạy online của nhóm.

| Ca | Thao tác / kết quả cần kiểm tra | Trạng thái ban đầu |
|---|---|---|
| QR-01 | Đặt đơn chuyển khoản mới → đúng QR, tài khoản, tiền và nội dung | NOT_RUN |
| QR-02 | Copy hai nút, tải PNG, mở lại ảnh → thông tin đúng, ảnh rõ | NOT_RUN |
| QR-03 | Vào Đơn hàng → Xem chi tiết → F5 → vẫn đúng đơn của mình | NOT_RUN |
| QR-04 | Điện thoại 390px và desktop; Tab/Enter đến được các nút, không tràn ngang | NOT_RUN |
| QR-05 | Quét bằng ứng dụng ngân hàng, đối chiếu người nhận; có thể dừng trước chuyển tiền | NOT_RUN |
| QR-06 | Kế toán tìm đúng đơn mới, đối chiếu số tiền; không tự tạo chứng từ khi chưa nhận tiền | NOT_RUN |
| QR-07 | Có chứng từ thực nhận hợp lệ → ghi nhận một lần, phần còn phải thu chính xác | NOT_RUN |
| QR-08 | Khách tải lại sau khi trả đủ → trạng thái đúng, không còn hướng dẫn trả thêm | NOT_RUN |
| QR-09 | POS nháp đã lưu + chuyển khoản → đúng tổng tiền và nội dung ECO POS | NOT_RUN |
| QR-10 | Đơn COD/nhận tại cửa hàng trả sau → không hiện hướng dẫn chuyển khoản này | NOT_RUN |
| QR-11 | Đơn chuyển khoản mới đặt hết hạn/hủy → tải lại, không còn hướng dẫn trả tiền | NOT_RUN |
| QR-12 | Đổi tài khoản khách → không xem được chi tiết riêng của tài khoản trước | NOT_RUN |

Mỗi ca ghi: **thời điểm, người/vai trò, mã đơn hoặc ID nháp, SKU, số tiền, kết quả thực tế, tên ảnh và PASS/FAIL/BLOCKED**. Khi chụp ứng dụng ngân hàng, che số dư, OTP và thông tin người trả không cần thiết. Chỉ đưa ảnh/chứng từ đã loại thông tin nhạy cảm vào báo cáo công khai.

## 10. Nguồn ảnh và bằng chứng tự động

- 7 ảnh ở `assets/stage5/` được chụp ngày 23/12/2026 bằng Chrome thật, API thật và PostgreSQL local `ecobike_test_codex_nguyen_finance_20261202`; không migrate/reseed `ecobike_db`, không tạo giao dịch cloud để chụp ảnh. Đã mở và quan sát cả 7 ảnh.
- Root `npm.cmd run build`: PASS. Strict TypeScript của hai file E2E được bổ sung điểm chụp: PASS.
- Bộ Chrome liên quan: **5/5 PASS (1,1 phút)**, gồm hướng dẫn QR/clipboard/download/đơn riêng/hết hạn, tra cứu khách vãng lai, đối chiếu chuyển khoản trước khi xác nhận đơn, POS có duyệt giảm giá và từ chối vai trò không có quyền. Ca POS chụp QR ở chế độ chuyển khoản rồi đổi sang tiền mặt để chạy các assertion chốt bán/hóa đơn sẵn có; không phải bằng chứng chốt POS bằng chuyển khoản. Giữ nguyên các assertion tiền, tồn, hóa đơn và bảo mật.
- Các suite QR/POS kiểm tra năm chiều rộng **390/768/1024/1440/1920**, Axe và overflow. Ảnh trong hướng dẫn được chọn từ kết quả đó. Đây không phải chứng nhận screen reader hoặc bằng chứng ngân hàng đã nhận tiền.
- Log chạy: `logs/stage5-qr-build.log`, `logs/bank-transfer-stage5-capture-browser.log` (local, không đưa toàn bộ log vào Git). Manifest/hash ảnh: [`stage-5-evidence.json`](./stage-5-evidence.json).
- Chi tiết kỹ thuật: [API hướng dẫn chuyển khoản](../../api/bank-transfer-instructions.md), [kiểm tra UI/UX](../../ui-ux/bank-transfer-guidance.md), [bằng chứng kiểm tra ảnh QR gốc](../../submission/bank-transfer-qr-verification.json).

Chặng này chưa xác nhận việc quét bằng ứng dụng ngân hàng vật lý hoặc nhận tiền thực tế. Không nâng trạng thái UC/WF lên VERIFIED chỉ từ bộ hướng dẫn hay ảnh chụp. File Word/PDF của bốn chặng trước chưa bao gồm phần bổ sung Stage 5 này.
