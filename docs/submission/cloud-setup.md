# Thiết lập cloud miễn phí

## 1. Neon: database demo độc lập

Trạng thái kiểm tra READ ONLY ngày22/12/2026: `neondb` ở Singapore giữ đúng57 bảng,4 views,572 constraints; đã có9 roles,64 permissions,29 settings,13 users,9 employees,20 bản ghi sản phẩm và0 orders tại thời điểm kiểm tra. Trong20 sản phẩm có12 mẫu đang công khai với24 ảnh thật;6 SKU không ảnh đã INACTIVE, không xóa lịch sử. Không khởi tạo/seed lại database này. Chi tiết mới nhất ở `docs/handoff/submission-progress.md`; các bước đăng ký dưới đây chỉ hướng dẫn tái lập môi trường mới.

Script khởi tạo `scripts/init-neon-demo.cjs` nhận `--check` hoặc `--apply`, đường dẫn file `.env.release.private` và tên database mong đợi. Chỉ nhận PostgreSQL trên Neon qua TLS với xác minh chứng chỉ, từ chối `ecobike_db`, database test và mọi target đã có public objects. Áp dụng nguyên DDL57 bảng, kiểm tra tập tên bảng trước commit, không seed và không tự rerun trên database có dữ liệu. Không dùng nó để reset dữ liệu. Connection string chỉ đọc từ file private, không truyền qua command line.

Đăng nhập `https://console.neon.tech/`, tạo project Free mới dành riêng cho EcoBike. Dùng region gần Singapore nếu có. Đặt tên database demo khác `ecobike_db`. Lưu thông tin kết nối vào biến môi trường riêng; không gửi connection string qua chat, GitHub, log hoặc báo cáo.

Chưa chạy SQL trong bước đăng ký. Trước khi khởi tạo, kiểm tra host, TLS, `SELECT current_database()` và số bảng hiện có. Chỉ baseline57 bảng được phép chuẩn bị ở thời điểm này. Seed development chứa tài khoản demo công khai, nên không dùng nguyên seed đó trên website internet; cần bootstrap mới với credentials riêng và dữ liệu minh họa có kiểm soát. Không tự áp dụng ba bảng chi phí.

## 2. Google Apps Script: HTTPS email từ Gmail hệ thống

Đăng nhập đúng Gmail hệ thống rồi mở `https://script.google.com/`. Tạo project "EcoBike mail relay", dùng đúng `deployment/mail-relay/Code.gs` và `appsscript.json` đã review. Script chỉ xin quyền gửi email, không cần quyền đọc toàn bộ hộp thư.

Trong Project Settings, thêm Script Property `ECOBIKE_MAIL_SECRET` với giá trị ngẫu nhiên tối thiểu32 ký tự. Dùng cùng giá trị trong `EMAIL_RELAY_SECRET` của Backend; giữ bí mật ở hai nơi này, không chép vào source. Chủ Gmail tự cấp quyền gửi thư và deploy Web app: thực thi với tài khoản chủ; endpoint nhận anonymous nhưng mọi yêu cầu gửi đều bắt buộc chữ ký HMAC, timestamp hợp lệ, một địa chỉ nhận và dữ liệu hợp lệ. Sao chép URL kết thúc `/exec` vào `EMAIL_RELAY_URL` của Render.

Relay trả ACK đúng namespace/ID sau khi MailApp chấp nhận; Backend không chuyển sang SENT khi ACK sai, HTML đăng nhập, hết quota, lỗi mạng hoặc redirect lạ. Relay chỉ cache dấu vân tay thư trong6 giờ để hạn chế gửi lại; cache có thể bị loại bỏ, nên không tuyên bố email exactly-once. Google áp dụng quota người nhận mỗi ngày; kiểm tra quota thật trước buổi trình bày.

Chỉ gửi thử tới địa chỉ người dùng cho phép. Không bật worker trên hàng chờ có địa chỉ minh họa/không được phép; không gửi toàn bộ notification seed ra internet. Chỉ sau khi có người nhận xác nhận thư thật mới ghi `mailLiveDeliveryVerified=true`.

## 3. Render: Backend Node

Đăng nhập `https://dashboard.render.com/`, kết nối GitHub. Blueprint `render.yaml` tạo đúng một Web Service `plan: free`; không khai báo Postgres trả phí hay disk. Dùng nhánh nộp đã push. Không bật nâng cấp hay trial trả phí.

Các biến cần nhập riêng: `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `FRONTEND_ORIGINS`, URL/secret relay. Thuế demo0% và phí giao demo0đ đã được người dùng chấp thuận ngày14/12/2026 và ghi trong Blueprint; chưa dùng kinh doanh thật. `DB_SSL=true`, `DB_POOL_MAX=5`, `HOST=0.0.0.0`; giữ PORT do Render cấp. Không tắt kiểm tra chứng chỉ TLS.

Nếu tạo Web Service thủ công, Root Directory để trống; Build Command là `npm ci --include=dev --ignore-scripts && npm run build --workspace backend`, Start Command là `node backend/dist/main.js`, Health Check Path `/api/health`. `--include=dev` giữ Nest CLI/TypeScript cho bước build dù `NODE_ENV=production`. Không chạy `npm ci` trên workspace local đang phục vụ ứng dụng; kiểm tra cài đặt dùng fixture tách riêng.

Không bật worker trước khi dữ liệu đích và email đã được rà soát. Sau kiểm tra, bật có chủ đích notification worker và hold sweep cho riêng database demo. Pricing worker vẫn là opt-in. Kiểm tra `/api/health` và database health trước khi lấy URL Backend làm target cho Vercel.

## 4. Vercel: frontend và API cùng origin ở trình duyệt

Project đã chuẩn bị: `ecobike-demo-baonguyen`, tài khoản/team do người dùng xác nhận. Dùng Node24.x, build `npm run build --workspace frontend`, output `frontend/dist`, install không chạy lifecycle script. Source không công khai qua cài đặt Vercel.

Khi có URL Render thật, chạy từ root repo:

```powershell
node scripts/configure-vercel.mjs https://TEN-BACKEND-THAT.onrender.com
```

Script tạo root `vercel.json` với API rewrite trước SPA fallback. Để trống `VITE_API_BASE_URL` khi dùng proxy này; browser gọi `/api` trên domain frontend. Cookie production vẫn Secure/HttpOnly, `SameSite=lax`, không cần phụ thuộc cookie bên thứ ba. Không thêm header bật cache rewrite API.

Deploy đúng SHA nhánh nộp, không merge main. Kiểm tra F5 tại `/account`, assets, API JSON404, session401 khi chưa đăng nhập, cookie production, login thật và đăng xuất. Chỉ cập nhật URL/report sau khi quan sát website chạy thực tế.

## Giới hạn dịch vụ đã xác minh

- Render Free có thể ngủ sau15 phút không có lưu lượng; mở health để khởi động trước buổi demo. Không có cam kết uptime hoặc thời gian cold start.
- Render Free chặn SMTP25/465/587; relay dùng HTTPS, không mở/tắt bảo vệ cổng.
- Google MailApp tài khoản cá nhân thường có100 người nhận/ngày; giới hạn có thể thay đổi. Chưa có chứng cứ quota/nhận thư thật của project cho đến khi chủ tài khoản thiết lập.

Nguồn: [Render Free](https://render.com/docs/free), [Render Blueprint](https://render.com/docs/blueprint-spec), [Vercel rewrites](https://vercel.com/docs/routing/rewrites), [Google quota](https://developers.google.com/apps-script/guides/services/quotas), [MailApp](https://developers.google.com/apps-script/reference/mail/mail-app).
