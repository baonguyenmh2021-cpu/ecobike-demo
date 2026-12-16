# Hướng dẫn kiểm thử thực tế — Chặng 1: Tài khoản, Khách hàng, Sản phẩm/Giỏ & Quản trị (`UC01–UC10`, `UC60–UC64`)

Tài liệu này ghi lại từng thao tác giống hệt người dùng thật trên trình duyệt Chrome (từ bước đăng nhập → gõ từng ô → bấm từng nút → kiểm tra kết quả sau khi bấm), kèm **36 ảnh chụp màn hình thật** từ hệ thống chạy trên database test cô lập `ecobike_test_codex_nguyen_finance_20261202` (không làm bẩn `neondb` hay `ecobike_db`).

> [!IMPORTANT]
> **Quy đổi tài khoản khi bạn tự bấm lại trên bản Neon (`http://127.0.0.1:5175`):**
> - Trong ảnh chụp từ DB test, tên tài khoản mẫu là `demo_user`, `demo_admin`, `demo_owner`.
> - Khi bạn tự thao tác trên **bản Neon** (với mật khẩu `Demo@1234` bạn đã đổi), thay tương ứng bằng **`ecobike_customer`**, **`ecobike_admin`**, **`ecobike_owner`**.
> - Các sản phẩm công khai trên Neon dùng mã `[DEMO]` (ví dụ **`DEMO-XD-01`** hoặc phụ kiện đang còn hàng) thay cho mã `PK001` trong ảnh test DB.
> - Với luồng gửi mã OTP qua email (`UC06`, `UC07`, `UC08`): trên DB test tắt worker nên hệ thống chỉ xếp hàng outbox; còn trên **local Neon đã bật Google Apps Script**, bạn dùng **địa chỉ Gmail thật** (có thể dùng dạng cộng dấu `+`, ví dụ `tenban+test1@gmail.com`) để nhận mã 6 số trực tiếp trong hộp thư đến.

---

## Tổng quan 15 Use Case trong Chặng 1

| UC | Nghiệp vụ | Kết quả kiểm thử trên Chrome thật | Ghi chú / Giới hạn thực tế |
|---|---|---|---|
| **UC01** | Đăng nhập (`/login`) | Đạt | Chặn sai mật khẩu (`401`); tự điều hướng khách vào `/account`, nhân viên vào `/management` |
| **UC02** | Đăng xuất (`/account`) | Đạt | Yêu cầu xác nhận 2 bước khi đăng xuất toàn bộ thiết bị; vào lại `/account` bị đẩy về `/login` |
| **UC03** | Đổi mật khẩu (`/change-password`) | Đạt | Tài khoản mới/reset (`PASSWORD_CHANGE_ONLY`) bị ép qua `/change-password`, đổi xong phải đăng nhập lại |
| **UC04** | Xem sản phẩm (`/`, `/products/:sku`) | Đạt | Trang chủ và trang chi tiết lấy giá niêm yết, bảo hành và tình trạng tồn từ API |
| **UC05** | Tìm kiếm – Lọc sản phẩm (`/products`) | Đạt | Lọc theo tên/SKU, danh mục, loại xe, thương hiệu, khoảng giá |
| **UC06** | Đăng ký tài khoản (`/register`) | Đạt | Lưu ở trạng thái `PENDING_VERIFICATION` đến khi xác minh xong |
| **UC07** | Xác minh tài khoản OTP (`/verify-account`) | Đạt | Nhập đúng 6 số chuyển về `/login` kèm thông báo xanh `Email đã xác minh` |
| **UC08** | Quên & đặt lại mật khẩu (`/forgot-password`, `/reset-password`) | Đạt | Thu hồi phiên cũ; đăng nhập lại bằng mật khẩu mới |
| **UC09** | Cập nhật thông tin cá nhân (`/account/profile`) | Đạt | Đổi được `Họ và tên` và `Số điện thoại`; đổi email có bước gửi mã 6 số riêng |
| **UC10** | Giỏ hàng & chuyển giỏ khách (`/cart`, `/cart/guest-transfer`) | Đạt | Chặn nhập vượt tồn; không tự gộp giỏ khi login mà mở màn chọn số lượng cuối rõ ràng |
| **UC60** | Tạo nhân viên & đề xuất Owner/Admin (`/management/users/new`, `/management/staff-account-requests`) | Đạt | Admin tạo thẳng nhân sự thường; Owner/Admin mới đi qua 3 bước (Admin trình → Owner duyệt → Admin kích hoạt) |
| **UC61** | Phân quyền (`/management/rbac`, `/management/rbac-changes`) | **Đạt có điều kiện** | Admin tra cứu 64 quyền tiếng Việt & mở form đề xuất được. **Giới hạn gốc:** `OWNER` mặc định chỉ có `UC54–UC59` (chưa cấp `UC61`) nên Owner vào `/management/rbac-changes` sẽ bị chặn `403` |
| **UC62** | Khóa / mở khóa tài khoản (`/management/users/:id`) | Đạt | Khóa thu hồi ngay toàn bộ phiên đang đăng nhập; mở khóa yêu cầu đăng nhập lại |
| **UC63** | Admin đặt lại mật khẩu tạm nhân viên (`/management/users/:id`) | **Đạt phần thường** | Reset được cho nhân viên nghiệp vụ có email; **từ chối** đúng thiết kế với `OWNER`, `ADMIN`, chính mình và khách hàng |
| **UC64** | Xem nhật ký hệ thống (`/management/audit-logs`) | Đạt | Chỉ đọc metadata (ID, giờ VN, người thực hiện, hành động, đối tượng), không lộ mật khẩu hay số tiền |

---

## Phần 1 — Đăng nhập, Đăng xuất & Đổi mật khẩu (`UC01`, `UC02`, `UC03`)

### Bước 1 (`UC01`): Kiểm tra báo lỗi sai mật khẩu và đăng nhập khách hàng
1. Mở đường dẫn `/login` (hoặc bấm nút **Tài khoản · Đăng nhập** ở góc phải thanh tiêu đề).
2. **Thử trường hợp sai mật khẩu trước:**
   - **Tên tài khoản hoặc email:** nhập `demo_user` *(trên Neon: `ecobike_customer`)*
   - **Mật khẩu:** nhập `Wrong@123`
   - Bấm nút **Đăng nhập** → Quan sát khung báo lỗi màu đỏ hiện ngay dưới ô mật khẩu, không bị tải lại trang.

![UC01 - Báo lỗi khi nhập sai mật khẩu](./assets/stage1/s01-uc01-login-error.png)

3. **Đăng nhập đúng:**
   - Giữ **Tên tài khoản hoặc email:** `demo_user` *(trên Neon: `ecobike_customer`)*
   - **Mật khẩu:** nhập `Demo@1234`
   - Bấm nút **Đăng nhập** → Hệ thống tự chuyển sang `/account`, hiển thị lời chào, 4 thẻ tác vụ (`Đơn mua của tôi`, `Hồ sơ & liên hệ`, `Bảo hành & hậu mãi`, `Bảo mật tài khoản`) và danh sách `Đơn hàng gần đây`. *(Trên góc phải header nút đổi thành `Tài khoản · demo_user`.)*

![UC01 - Đăng nhập khách thành công vào /account](./assets/stage1/s02-uc01-customer-account.png)

---

### Bước 2 (`UC02`): Đăng xuất toàn bộ thiết bị có xác nhận 2 bước
1. Ngay tại menu bên trái của `/account`, bấm nút **Đăng xuất trên tất cả thiết bị**.
2. Hộp cảnh báo mở ra yêu cầu xác nhận tránh bấm nhầm (`Xác nhận thu hồi phiên đăng nhập trên tất cả thiết bị?`).

![UC02 - Xác nhận đăng xuất toàn bộ thiết bị](./assets/stage1/s03-uc02-logout-confirm.png)

3. Bấm nút đỏ **Xác nhận đăng xuất toàn bộ thiết bị** → Hệ thống thu hồi cookie phiên, đưa về trang chủ `/` và góc phải thanh tiêu đề trở lại nút **Tài khoản · Đăng nhập**. *(Nếu lúc này bạn gõ trực tiếp `/account` trên thanh địa chỉ, trang sẽ tự đẩy về `/login`.)*

![UC02 và UC04 - Về trang chủ sau khi đăng xuất](./assets/stage1/s04-uc02-logged-out-home.png)

---

## Phần 2 — Xem sản phẩm, Lọc tìm kiếm & Giỏ hàng khách (`UC04`, `UC05`, `UC10`)

### Bước 3 (`UC04`, `UC05`): Tìm, lọc và xem chi tiết sản phẩm
1. Trên thanh menu đầu trang bấm **Sản phẩm** → tới `/products`.
2. Ở cột trái **Tìm và lọc**:
   - **Tên hoặc mã SKU:** nhập `PK001` *(trên Neon: nhập `DEMO-XD-01` hoặc bỏ trống để xem toàn bộ 6 SKU mẫu)*
   - Bấm nút **Áp dụng bộ lọc** → URL đổi thành `/products?q=PK001`, danh sách chỉ còn đúng sản phẩm khớp.

![UC05 - Lọc sản phẩm theo SKU PK001](./assets/stage1/s05-uc05-products-filter.png)

3. Bấm trực tiếp vào thẻ sản phẩm (**Xem chi tiết →**) → mở `/products/PK001`.
   - Kiểm tra hiển thị đầy đủ: **Giá niêm yết**, trạng thái kho (`CÒN HÀNG` / `SẮP HẾT HÀNG`, không lộ con số tồn kho nội bộ), **Thương hiệu**, **Màu sắc**, **Bảo hành**, chương trình ưu đãi tham khảo và nút **Thêm vào giỏ**.

![UC04 - Trang chi tiết sản phẩm PK001](./assets/stage1/s06-uc04-product-detail.png)

---

### Bước 4 (`UC10`): Thêm vào giỏ ở trạng thái khách, thử vượt tồn và chuyển giỏ khi đăng nhập
1. Đang ở trạng thái **chưa đăng nhập** trên `/products/PK001`, bấm **Thêm vào giỏ** → xuất hiện thông báo đã thêm và liên kết **Xem giỏ hàng** → bấm để sang `/cart`.
2. Đổi ô **Số lượng** từ `1` thành `2` → bấm **Cập nhật** → hiện thông báo xanh `Đã cập nhật số lượng.` và `Tạm tính` nhảy đúng `500.000 đ` (`2 × 250.000 đ`). Lưu ý nút **Tiếp tục đặt hàng** sáng bình thường.

![UC10 - Giỏ hàng khách chưa đăng nhập](./assets/stage1/s07-uc10-guest-cart.png)

3. **Kiểm tra vượt tồn kho:** nhập **Số lượng** `50` *(vượt mức tồn khả dụng thực tế là `11`)* → bấm **Cập nhật** → backend trả lỗi và màn hình chặn tiếp tục, hiện nút **Tải lại giỏ để đối chiếu** để bạn bấm lấy lại số lượng đã lưu trước đó (`2`).

![UC10 - Nhập quá tồn kho bị chặn rõ](./assets/stage1/s08-uc10-cart-exceed-stock.png)

4. Bấm nút **Tải lại giỏ để đối chiếu**, sau đó bấm liên kết **Đăng nhập để chuyển giỏ này sang tài khoản**.
5. Đăng nhập bằng `demo_user` / `Demo@1234` *(trên Neon: `ecobike_customer`)* → hệ thống **không tự cộng gộp ngầm**, mà tự đưa bạn tới `/cart/guest-transfer`:
   - Tick chọn ô **Chuyển PK001**.
   - Sửa **Số lượng cuối cùng cho PK001** thành `3` *(nhìn rõ so sánh `Giỏ khách: 2 · Giỏ tài khoản: 0`)*.

![UC10 - Chuyển giỏ khách sang tài khoản (chọn dòng & số lượng cuối)](./assets/stage1/s09-uc10-guest-transfer-review.png)

6. Bấm nút **Chuyển các dòng đã chọn** → hiện khung xanh `Đã chuyển các dòng đã chọn. Các dòng khác trong giỏ khách được giữ nguyên.` *(Nếu muốn dọn sạch giỏ trước khi sang phần sau, bấm `Xem giỏ tài khoản` → `Bỏ khỏi giỏ` rồi đăng xuất).*

![UC10 - Hoàn tất chuyển giỏ sang tài khoản](./assets/stage1/s10-uc10-guest-transfer-done.png)

---

## Phần 3 — Đăng ký, Xác minh OTP, Hồ sơ & Quên mật khẩu (`UC06`, `UC07`, `UC09`, `UC08`)

### Bước 5 (`UC06`, `UC07`): Đăng ký tài khoản mới và xác minh mã 6 số
1. Ở trạng thái chưa đăng nhập, vào `/register` (hoặc bấm `Đăng ký` ở trang `/login`):
   - **Họ và tên:** `Nguyễn Văn Thử Nghiệm`
   - **Tên đăng nhập:** `w1_cust_608f6273` *(lưu ý chỉ dùng chữ không dấu, số và dấu gạch dưới `_`, không nhập ký tự `@` như email)*
   - **Email:** `w1_cust_608f6273@example.test` *(khi bạn thử trên Neon: điền địa chỉ Gmail thật nhận OTP)*
   - **Mật khẩu:** `Stage1Pass@123` *(8–64 ký tự, đủ chữ hoa, chữ thường, số, ký tự đặc biệt)*
   - **Xác nhận mật khẩu:** `Stage1Pass@123`

![UC06 - Điền form đăng ký tài khoản mới](./assets/stage1/s11-uc06-register-form.png)

2. Bấm **Tạo tài khoản** → chuyển sang `/verify-account`, ô **Email đăng ký** tự điền sẵn.
3. Nhập **Mã xác minh** gồm 6 chữ số *(trên bản Neon của bạn: mở hộp thư Gmail vừa đăng ký lấy mã 6 số mới nhất; trong ảnh test lấy mã giải mã từ hàng chờ thông báo)* rồi bấm **Xác minh**.

![UC07 - Nhập mã xác minh 6 số](./assets/stage1/s12-uc07-verify-otp.png)

4. Khi xác minh đúng, hệ thống chuyển về `/login` kèm hộp thông báo xanh `Email đã xác minh. Bạn có thể đăng nhập.`

![UC07 - Xác minh thành công quay về /login](./assets/stage1/s13-uc07-verified-login.png)

---

### Bước 6 (`UC09`): Cập nhật họ tên và số điện thoại cá nhân
1. Đăng nhập tài khoản vừa xác minh (`w1_cust_608f6273` / `Stage1Pass@123`) → vào `/account` → bấm **Xem và cập nhật hồ sơ** để tới `/account/profile`.
2. Ở mục **Thông tin cá nhân**:
   - **Họ và tên:** sửa thành `Nguyễn Văn Đã Cập Nhật`
   - **Số điện thoại:** nhập `0901234567` *(8–25 ký tự, chứa 8–20 chữ số; để trống nếu muốn xóa SĐT)*
   - Bấm **Lưu thông tin** → xuất hiện thông báo xanh `Thông tin cá nhân đã được cập nhật.`, bảng **Thông tin liên hệ hiện tại** phía trên lập tức hiển thị `0901234567` và phần **Đổi email** bên dưới vẫn giữ nguyên quy trình xác minh 6 chữ số tách biệt.

![UC09 - Cập nhật họ tên & số điện thoại thành công](./assets/stage1/s14-uc09-profile-updated.png)

3. Về `/account` thực hiện **Đăng xuất trên tất cả thiết bị** → xác nhận thoát để chuẩn bị test quên mật khẩu.

---

### Bước 7 (`UC08`): Quên mật khẩu & đặt lại mật khẩu mới
1. Trên `/login`, bấm **Quên mật khẩu?** → vào `/forgot-password`.
2. Ô **Email đã xác minh:** nhập đúng email vừa xác minh (`w1_cust_608f6273@example.test`, hoặc Gmail thật của bạn nếu test trên Neon).

![UC08 - Yêu cầu mã khôi phục mật khẩu](./assets/stage1/s15-uc08-forgot-password.png)

3. Bấm **Gửi mã khôi phục** → chuyển sang `/reset-password`.
4. Điền:
   - **Mã khôi phục:** nhập mã 6 số vừa nhận *(trong ảnh: `150666`)*
   - **Mật khẩu mới:** `Stage1Reset@123`
   - **Xác nhận mật khẩu mới:** `Stage1Reset@123`

![UC08 - Nhập mã khôi phục & mật khẩu mới](./assets/stage1/s16-uc08-reset-password.png)

5. Bấm **Đặt lại mật khẩu** → quay về `/login`. Đăng nhập lại bằng `w1_cust_608f6273` và mật khẩu mới `Stage1Reset@123` → vào thành công `/account` *(mọi phiên đăng nhập cũ trước đó đã bị thu hồi)*.

![UC08 - Đăng nhập lại bằng mật khẩu vừa đặt lại](./assets/stage1/s17-uc08-login-after-reset.png)

---

## Phần 4 — Quản trị nhân sự, Đặc quyền, Khóa/Reset & Phân quyền (`UC60`, `UC03`, `UC62`, `UC63`, `UC61`, `UC64`)

### Bước 8 (`UC01` quản trị & `UC60` nhánh A): Admin tạo nhân viên nghiệp vụ
1. Đăng xuất khách, vào `/login` đăng nhập bằng **`demo_admin`** / **`Demo@1234`** *(trên Neon: `ecobike_admin`)*.
2. Hệ thống tự chuyển sang `/management` (**Khu vực làm việc**), thanh bên trái hiện nhóm **Nhân sự & Quản trị** gồm 6 mục đúng quyền `UC60–UC64`.

![UC01 - Khu vực quản trị của Admin sau khi đăng nhập](./assets/stage1/s18-uc01-admin-workspace.png)

3. Ở menu bên trái bấm **Tạo nhân sự** (`/management/users/new`), điền tạo nhân viên tác nghiệp thường:
   - **Tên đăng nhập:** `w1_staff_608f6273`
   - **Email nhận thông tin đăng nhập:** `w1_staff_608f6273@example.test` *(khi test thật trên Neon có thể dùng Gmail phụ)*
   - **Vai trò nhân viên:** chọn `SALES_STAFF` *(chú ý vai trò `OWNER`/`ADMIN` không cho tạo trực tiếp ở đây)*
   - **Mã nhân viên:** `NV-608f6273`
   - **Bộ phận:** `Bán hàng`
   - **Lý do cấp tài khoản:** `Cấp tài khoản nhân viên bán hàng kiểm thử chặng 1`

![UC60 - Điền thông tin tạo nhân viên thường](./assets/stage1/s19-uc60-create-staff-form.png)

4. Bấm **Tạo nhân viên** → Hiện màn hình biên nhận `Đã tạo tài khoản w1_staff_608f6273`, ghi rõ thời hạn mật khẩu tạm (`24` giờ) và mật khẩu tạm đã được mã hóa đưa vào hàng đợi gửi email (không lộ mật khẩu trên màn hình quản trị).

![UC60 - Tạo tài khoản thành công & xếp hàng gửi thông tin đăng nhập](./assets/stage1/s20-uc60-staff-created.png)

---

### Bước 9 (`UC03` phiên `PASSWORD_CHANGE_ONLY`): Nhân viên mới đăng nhập lần đầu bắt buộc đổi mật khẩu
1. Mở một cửa sổ trình duyệt ẩn danh mới (hoặc tab khác), vào `/login` đăng nhập bằng **`w1_staff_608f6273`** và mật khẩu tạm server vừa sinh *(trên Neon: lấy từ Gmail; hoặc thử với tài khoản `ecobike_*` chưa đổi mật khẩu)*.
2. Hệ thống tự đẩy ngay sang `/change-password` với phạm vi phiên giới hạn (**chỉ được đổi mật khẩu hoặc đăng xuất**, chưa được vào `/management`).
3. Điền:
   - **Mật khẩu hiện tại:** mật khẩu tạm vừa dùng để đăng nhập
   - **Mật khẩu mới:** `StaffNew@1234`
   - **Nhập lại mật khẩu mới:** `StaffNew@1234`

![UC03 - Bị ép đổi mật khẩu tạm lần đầu đăng nhập](./assets/stage1/s21-uc03-force-change-pw.png)

4. Bấm **Đổi mật khẩu** → Hệ thống xóa cookie phiên tạm, đưa về `/login?changed=1` với banner xanh `Mật khẩu đã đổi. Vui lòng đăng nhập lại.`

![UC03 - Đổi mật khẩu thành công, yêu cầu đăng nhập lại](./assets/stage1/s22-uc03-password-changed.png)

5. Đăng nhập lại bằng `w1_staff_608f6273` và mật khẩu mới `StaffNew@1234` → mở khóa đầy đủ quyền `SALES_STAFF` (nhóm **Bán hàng & Khuyến mãi** và **Kế toán & Công nợ** tương ứng `UC12, UC20..UC25`).

![UC03 - Nhân viên vào được khu vực làm việc sau khi đổi mật khẩu](./assets/stage1/s23-uc03-staff-workspace.png)

---

### Bước 10 (`UC60` nhánh B — Quy trình 3 bước): Tạo tài khoản đặc quyền `OWNER` / `ADMIN`
1. Quay lại cửa sổ **`demo_admin`** *(Neon: `ecobike_admin`)*, menu trái bấm **Đề xuất tài khoản** (`/management/staff-account-requests`) → bấm liên kết **Đề xuất Owner/Admin mới**.
2. Điền form đề xuất:
   - **Tên đăng nhập:** `w1_priv_608f6273`
   - **Email nhận thông tin đăng nhập:** `w1_priv_608f6273@example.test`
   - **Vai trò nhân viên:** chọn `ADMIN` *(hoặc `OWNER`)*
   - **Mã nhân viên:** `NV-PRIV-608f6273`
   - **Bộ phận:** `Quản trị hệ thống`
   - **Lý do cấp tài khoản:** `Đề xuất Admin dự phòng để Owner phê duyệt độc lập`
   - Bấm **Trình Owner duyệt** → Chuyển sang chi tiết đề xuất `#5038` ở trạng thái `Chờ Owner duyệt` (chưa tạo user hay mật khẩu).

![UC60 - Admin trình đề xuất tạo tài khoản đặc quyền mới](./assets/stage1/s24-uc60-privileged-propose.png)

3. Sang tab/cửa sổ khác đăng nhập **`demo_owner`** *(Neon: `ecobike_owner`)* → menu trái bấm **Đề xuất tài khoản** → cột Thao tác bấm **Xem `#5038`**:
   - **Quyết định:** giữ `Duyệt đề xuất`
   - **Lý do thao tác:** `Owner kiểm tra thông tin nhân sự và duyệt độc lập`
   - Tick checkbox **Tôi đã đối chiếu gói đề xuất và thực hiện quyết định độc lập.**
   - Bấm **Ghi quyết định Owner** → Trạng thái đổi thành `Đã duyệt · chờ kích hoạt` *(Owner chỉ duyệt, không tự tạo tài khoản)*.

![UC60 - Owner xem đề xuất & ghi quyết định duyệt](./assets/stage1/s25-uc60-privileged-owner-decide.png)

4. Quay lại cửa sổ **`demo_admin`**: bấm **Tải lại đề xuất** → nhập **Lý do thao tác:** `Admin kích hoạt đúng gói đã được Owner phê duyệt` → tick checkbox xác nhận → bấm **Kích hoạt tài khoản đã duyệt** → Đề xuất chuyển sang **`Đã kích hoạt`**, tạo tài khoản + nhân sự + mật khẩu tạm cùng lúc.

![UC60 - Admin kích hoạt xong tài khoản đặc quyền](./assets/stage1/s26-uc60-privileged-activated.png)

---

### Bước 11 (`UC62` & `UC63`): Khóa/Mở khóa và Đặt lại mật khẩu tạm nhân viên
1. Ở cửa sổ **`demo_admin`**, menu trái bấm **Tài khoản** (`/management/users`).
2. Gõ `w1_staff_608f6273` vào ô **Tìm tài khoản hoặc mã nhân viên** → bấm **Lọc tài khoản** → bấm **Xem `w1_staff_608f6273`** để vào `/management/users/2543`.
3. **Khóa tài khoản (`UC62`):**
   - Trong khung **Khóa tài khoản**, nhập **Lý do thay đổi tài khoản:** `Tạm khóa tài khoản để kiểm thử thu hồi phiên`
   - Tick checkbox **Tôi xác nhận khóa tài khoản `w1_staff_608f6273`**
   - Bấm **Khóa và thu hồi phiên** → Trạng thái đổi thành **`LOCKED`** (mọi phiên đăng nhập trước đó của `w1_staff_608f6273` bị thu hồi tức thì, nút đổi thành `Mở khóa tài khoản`).

![UC62 - Khóa tài khoản thành công (trạng thái LOCKED)](./assets/stage1/s27-uc62-user-locked.png)

4. **Mở khóa tài khoản (`UC62`):**
   - Nhập **Lý do thay đổi tài khoản:** `Mở khóa lại sau khi kiểm tra xong`
   - Tick checkbox **Tôi xác nhận mở khóa tài khoản `w1_staff_608f6273`**
   - Bấm **Mở khóa tài khoản** → Trạng thái trở về **`ACTIVE`** *(không tự khôi phục phiên cũ, nhân viên vẫn phải đăng nhập lại từ đầu)*.

![UC62 - Mở khóa tài khoản thành công (trạng thái ACTIVE)](./assets/stage1/s28-uc62-user-unlocked.png)

5. **Admin đặt lại mật khẩu nhân viên (`UC63`):**
   - Ngay bên dưới trang chi tiết `w1_staff_608f6273`, bấm **Tải lại đích reset** (để cập nhật trạng thái vừa mở khóa) → cuộn xuống khung **Đặt lại mật khẩu nhân viên**:
   - **Lý do reset:** `Nhân viên quên mật khẩu; Admin cấp lại mật khẩu tạm`
   - Tick checkbox **Tôi đã kiểm tra đúng nhân viên và email nhận thông tin đăng nhập.**
   - Bấm **Reset và thu hồi phiên cũ** → Hiện thông báo thành công `Đã reset và thu hồi phiên cũ; email được xếp hàng...`

![UC63 - Admin reset mật khẩu tạm cho nhân viên thường](./assets/stage1/s29-uc63-reset-staff-ok.png)

6. **Kiểm tra giới hạn bảo vệ (`UC63`):** nếu Admin mở trang chi tiết của **`demo_owner`** (`/management/users/7`) hoặc chính **`demo_admin`**, khung **Đặt lại mật khẩu nhân viên** hiển thị rõ `Đích được bảo vệ hoặc chưa có email hợp lệ; không thể reset.` và không có nút reset. *(Đây là hành vi chủ đích do chính sách reset đặc quyền chưa mở.)*

![UC63 - Giới hạn: từ chối reset mật khẩu tài khoản đặc quyền](./assets/stage1/s30-uc63-protected-target.png)

---

### Bước 12 (`UC61`): Tra cứu phân quyền tiếng Việt & Quy trình đổi quyền
1. Trên cửa sổ **`demo_admin`**, menu trái bấm **Vai trò và phân quyền** (`/management/rbac`).
2. Trong phần **Chọn vai trò**:
   - **Vai trò:** chọn `SALES_STAFF — SALES_STAFF`
   - **Tìm quyền:** gõ `Bán hàng tại quầy` *(có thể tìm theo tiếng Việt, mã `UC21`, module hoặc hành động)*
   - Quan sát bảng hiển thị rõ tên tiếng Việt **Bán hàng tại quầy (POS)** kèm thẻ `UC21`, module **Đơn hàng**, cột `CẤP TRỰC TIẾP: Có`, `NGUỒN CẤP QUYỀN: SALES_STAFF`.

![UC61 - Tra cứu phân quyền tiếng Việt trên /management/rbac](./assets/stage1/s31-uc61-rbac-review.png)

3. Menu trái bấm **Thay đổi phân quyền** (`/management/rbac-changes`):
   - Chọn **Vai trò cần đổi**, chọn danh sách **Quyền trực tiếp** (hiện tên chức năng kèm mã `(UCxx)`), nhập **Lý do đề xuất** rồi có thể bấm **Trình Owner duyệt**.

![UC61 - Form đề xuất đổi quyền của Admin (/management/rbac-changes)](./assets/stage1/s32-uc61-rbac-changes-admin.png)

4. **Ghi nhận thực tế ở tab `Owner` (`demo_owner` / `ecobike_owner`):**
   - Theo cấu hình phân quyền gốc của hệ thống, vai trò `OWNER` chỉ có `UC54–UC59` và **không được tự động cấp `UC61`**.
   - Do đó bên menu trái của `Owner` sẽ không có mục **Thay đổi phân quyền**, và nếu gõ tay `/management/rbac-changes`, màn hình chặn đúng quyền bằng thẻ **`Không có quyền truy cập trang này`** (`403 Forbidden`). Chỉ khi có quy trình cấp `UC61` riêng cho Owner thì bước Owner duyệt mới chạy tiếp được trên `/management/rbac-changes`.

![UC61 - Thực tế cấu hình gốc: Owner chưa được cấp UC61 nên bị chặn khi vào /management/rbac-changes](./assets/stage1/s33-uc61-owner-requires-uc61.png)

---

### Bước 13 (`UC64`): Xem nhật ký hệ thống
1. Quay lại cửa sổ **`demo_admin`**, menu trái bấm **Nhật ký hệ thống** (`/management/audit-logs`).
2. Trong mục **Lọc nhật ký**:
   - **Hành động:** chọn `ACCOUNT_STATUS_CHANGED` *(hoặc để `Tất cả` để xem thao tác mới nhất)*
   - Bấm **Lọc nhật ký** → Bảng **Kết quả nhật ký** hiện ID, thời điểm giờ Việt Nam, `Người thực hiện` (`ID 8`), hành động và `Phạm vi hiển thị: Có payload được bảo vệ` — tuyệt đối không lộ mật khẩu tạm, ciphertext hay số tiền.

![UC64 - Tra cứu nhật ký hệ thống (metadata-only, không lộ bí mật)](./assets/stage1/s34-uc64-audit-logs.png)

---

## Phần 5 — Kiểm tra giao diện trên màn hình điện thoại (`390px`)

Khi bạn thu gọn trình duyệt (hoặc bấm `F12` chọn chiều rộng `390px`), trang đăng nhập tự xếp 1 cột gọn gàng và trang quản trị tự chuyển bảng thành dạng thẻ có nút **Menu quản lý** trên đầu trang, không bị tràn ngang.

![Responsive 390px - Quản trị trên điện thoại](./assets/stage1/s35-mobile-rbac-390.png)

![Responsive 390px - Màn hình đăng nhập trên điện thoại](./assets/stage1/s36-mobile-login-390.png)
