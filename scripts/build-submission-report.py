"""Build the honest submission report from the checked manifest and 64-UC ledger.
Install scripts/requirements-report.txt in an isolated Python environment first.
"""
from pathlib import Path
import csv
import html
import json
import os
from collections import Counter
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Image, LongTable

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs' / 'submission'
manifest = json.loads((OUT / 'release-manifest.json').read_text(encoding='utf-8'))
with (ROOT / 'docs/handoff/uc-tracker.csv').open(encoding='utf-8', newline='') as handle:
    rows = list(csv.DictReader(handle))
assert len(rows) == 64 and len({row['UC ID'] for row in rows}) == 64
be = Counter(row['Backend Status'] for row in rows)
fe = Counter(row['Frontend Status'] for row in rows)
font_dir = Path(os.environ.get('ECOBIKE_REPORT_FONT_DIR', 'C:/Windows/Fonts'))
for name, file in [('EcoTimes','times.ttf'),('EcoTimes-Bold','timesbd.ttf'),('EcoTimes-Italic','timesi.ttf')]:
    pdfmetrics.registerFont(TTFont(name, str(font_dir / file)))
pdfmetrics.registerFontFamily('EcoTimes',normal='EcoTimes',bold='EcoTimes-Bold',italic='EcoTimes-Italic',boldItalic='EcoTimes-Bold')
styles = getSampleStyleSheet()
styles.add(ParagraphStyle('EcoBody',fontName='EcoTimes',fontSize=11.2,leading=15.2,spaceAfter=7,alignment=TA_JUSTIFY))
styles.add(ParagraphStyle('EcoTitle',fontName='EcoTimes-Bold',fontSize=22,leading=27,spaceAfter=18,alignment=TA_CENTER))
styles.add(ParagraphStyle('EcoHeading',fontName='EcoTimes-Bold',fontSize=16,leading=20,spaceAfter=12,keepWithNext=True))
styles.add(ParagraphStyle('EcoSub',fontName='EcoTimes-Bold',fontSize=12.5,leading=16,spaceBefore=8,spaceAfter=7,keepWithNext=True))
styles.add(ParagraphStyle('EcoSmall',fontName='EcoTimes',fontSize=9,leading=12,spaceAfter=5))
styles.add(ParagraphStyle('EcoCell',fontName='EcoTimes',fontSize=9,leading=11.7))
styles.add(ParagraphStyle('EcoCellHead',fontName='EcoTimes-Bold',fontSize=9,leading=11.7,textColor=colors.white))
story, md, web = [], [], []

def para(text, style='EcoBody'):
    story.append(Paragraph(escape(text),styles[style]))
    md.append(text+'\n')
    web.append('<p>'+html.escape(text)+'</p>')

def heading(text):
    story.append(Paragraph(escape(text),styles['EcoHeading']))
    md.append('## '+text+'\n')
    web.append('<h2>'+html.escape(text)+'</h2>')

def page():
    story.append(PageBreak())
    web.append('<div class="break"></div>')

def table(headers, values, widths, small=False, compact=False):
    def cell(value, head=False):
        return Paragraph(escape(str(value)),styles['EcoCellHead' if head else 'EcoCell'])
    data = [[cell(value,True) for value in headers]] + [[cell(value) for value in row] for row in values]
    item = LongTable(data,colWidths=widths,repeatRows=1,hAlign='LEFT')
    item.setStyle(TableStyle([
        ('BACKGROUND',(0,0),(-1,0),colors.HexColor('#173d32')),
        ('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f3f5f2')]),
        ('VALIGN',(0,0),(-1,-1),'TOP'),
        ('GRID',(0,0),(-1,-1),.35,colors.HexColor('#d9d9d9')),
        ('LEFTPADDING',(0,0),(-1,-1),6),('RIGHTPADDING',(0,0),(-1,-1),6),
        ('TOPPADDING',(0,0),(-1,-1),3 if compact else 6),('BOTTOMPADDING',(0,0),(-1,-1),3 if compact else 6),
    ]))
    story.append(item)
    md.extend(['| '+' | '.join(headers)+' |','|'+'---|'*len(headers)])
    md.extend('| '+' | '.join(str(v).replace('|','/') for v in row)+' |' for row in values)
    md.append('')
    web.append('<table><thead><tr>'+''.join('<th>'+html.escape(h)+'</th>' for h in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+html.escape(str(v))+'</td>' for v in row)+'</tr>' for row in values)+'</tbody></table>')

def link(label,url):
    story.append(Paragraph('<link href="'+escape(url,{'"':'&quot;'})+'" color="#173d32">'+escape(label)+'</link>',styles['EcoSmall']))
    md.append('['+label+']('+url+')\n')
    web.append('<p><a href="'+html.escape(url,quote=True)+'">'+html.escape(label)+'</a></p>')

story.append(Spacer(1,12*mm))
story.append(Paragraph('ECOBIKE',styles['EcoTitle']))
story.append(Paragraph('Báo cáo kỹ thuật và trạng thái bản nộp',styles['EcoTitle']))
md.append('# EcoBike — Báo cáo kỹ thuật và trạng thái bản nộp\n')
web.append('<h1>EcoBike</h1><p class="subtitle">Báo cáo kỹ thuật và trạng thái bản nộp</p>')
para('Hệ thống quản lý cửa hàng xe và phụ kiện, gồm cửa hàng trực tuyến, bán tại quầy và khu vực quản lý. Phạm vi yêu cầu gồm 64 Use Case, 36 nhóm nghiệp vụ và 16 workflow.')
para('Ngày cập nhật: '+manifest['reportDate']+'. Mốc nộp ban đầu: '+manifest['submissionDate']+'.')
para('Bản báo cáo phản ánh source và bằng chứng đã có. Chưa thể tuyên bố hoàn thiện toàn bộ bốn nhóm hoặc nghiệm thu 64/64 UC.')
para('Trạng thái cloud hiện tại: ' + manifest['deploymentStatus'] + '.', 'EcoSmall')
table(['Chỉ tiêu','Trạng thái từ tracker'],[
    ['Backend đã TESTED',f"{be['TESTED']}/64 UC"],
    ['Frontend đã TESTED',f"{fe['TESTED']}/64 UC"],
    ['VERIFIED đầy đủ','0 UC; chưa nghiệm thu toàn bộ workflow'],
    ['Baseline database','57 bảng; không sửa database development'],
    ['Database kiểm thử',f"Lượt mới nhất: {manifest['testDatabaseTables']} bảng, local cô lập; bằng chứng cũ ghi riêng phạm vi60 bảng"],
], [190,290])
para('Nhánh nộp: '+manifest['releaseBranch']+'. SHA code: '+(manifest['releaseCodeCommit'] or 'Chưa chốt; candidate đang được kiểm tra')+'.','EcoSmall')
link('Repository EcoBike','https://github.com/baonguyenmh2021-cpu/ecobike-demo')
link('Bảng theo dõi 64 UC','https://github.com/baonguyenmh2021-cpu/ecobike-demo/blob/codex/fullstack-integration/docs/handoff/uc-tracker.csv')

page(); heading('1. Phạm vi và hiện trạng bốn nhóm')
table(['Nhóm','Chức năng đã có và được kiểm tra ở nhiều phần','Phần còn cần hoàn thiện'],[
 ['1. Tài khoản','Đăng ký/OTP, login/logout, quên/đổi mật khẩu, phiên, quyền, quản trị và duyệt tài khoản nhân sự.','Quy tắc reset Owner/Admin UC63; nhận thư thật trên cloud; nghiệm thu IAM toàn tuyến.'],
 ['2. Bán hàng','Catalog, giỏ, chuyển giỏ rõ lựa chọn, checkout, đơn hàng, xuất/giao, thanh toán và chứng từ.','Cấu hình demo đã chốt. Còn bàn giao đơn online nhận tại cửa hàng/thu tiền tại điểm nhận; nghiệm thu chuỗi đến hóa đơn/bảo hành và bằng chứng bên ngoài.'],
 ['3. Nhập hàng','Nhà cung cấp, PO, ngân sách, nhận/QC, công nợ, thanh toán, xử lý hàng QC bị loại và đóng PO.','Trả NCC hàng đã ghi nợ/thanh toán, chênh lệch giá và full WF03.'],
 ['4. Vận hành','POS, kiểm kê, cảnh báo, đổi trả/sửa chữa, báo cáo, phần quản trị.','Thu chi/chốt kỳ UC43, quản trị bảo hành độc lập, media và đầy đủ workflow còn lại.'],
], [58,220,202])
para('TESTED cho biết phần chức năng được ghi nhận có bằng chứng kiểm thử tương ứng. VERIFIED đòi hỏi nghiệm thu đầy đủ UC, business rules và workflow liên quan. Hai cột Backend/Frontend không cộng lại thành số UC hoàn thành.')
para('Tiêu chí UC10 gốc đã được đối chiếu: giỏ theo account/token, SKU active, quantity hợp lệ, POST/PATCH/DELETE, giá tạm tính và không giữ tồn. Các phần chức năng đã kiểm thử được ghi TESTED; toàn WF01 và nghiệm thu chính thức vẫn được theo dõi riêng.')

page(); heading('2. Kiến trúc và dữ liệu')
para('Frontend dùng React, TypeScript, Vite và React Router. Backend dùng NestJS và PostgreSQL qua node-postgres. Source hiện tại được tiếp tục phát triển; không chuyển framework chỉ để triển khai trên Vercel.')
table(['Lớp','Trách nhiệm và ranh giới'],[
 ['Storefront','Sản phẩm, tài khoản khách, giỏ, checkout, theo dõi đơn và yêu cầu hậu mãi.'],
 ['POS','Tạo và hoàn tất nghiệp vụ bán tại quầy theo quyền; bảo vệ nháp và chống gửi trùng.'],
 ['Management','Điều phối đơn, kho, PO, duyệt, đối soát, kiểm kê, báo cáo và quản trị.'],
 ['REST API','Validation, session/CSRF/RBAC/ownership; owner service giữ quy tắc của mỗi module.'],
 ['PostgreSQL','Constraint/FK, transaction dùng cùng PoolClient, version và native locks; bảo toàn audit và ledger.'],
], [90,390])
para('Tồn khả dụng = tồn vật lý − lượng giữ − lượng cách ly. Giữ hàng không giảm tồn vật lý; xuất kho mới giảm. Xe giữ danh tính theo số khung; phụ kiện tính số lượng và giá vốn bình quân theo hàng QC đạt.')
para('Cloud dự kiến dùng baseline57 bảng. Ba bảng chi phí additive đã có trên database test, nhưng không tự triển khai sang cloud. Khi storage chưa được duyệt, báo cáo hiển thị dữ liệu chi phí/lợi nhuận hoạt động chưa đầy đủ thay vì giả số0.')
para('Không migrate, reseed hoặc mutation-test trên ecobike_db. Dữ liệu chuẩn bị cho bản demo mới phải được kiểm soát và ghi rõ mục đích; không chuyển nguyên tài khoản/mật khẩu development seed lên internet.')

page(); heading('3. Tài khoản, quyền và an toàn')
table(['Vai trò','Ví dụ trách nhiệm'],[
 ['Khách hàng','Giỏ, đặt/tra cứu đơn của mình, hồ sơ và yêu cầu hậu mãi đủ điều kiện.'],
 ['Sales','Xử lý đơn trực tuyến, POS và chứng từ trong phạm vi được cấp.'],
 ['Warehouse','Nhận/QC, giữ/xuất kho, kiểm kê và các đề xuất cần duyệt.'],
 ['Accountant','Đối soát nghĩa vụ, tiền, chứng từ và dữ liệu kế toán quản trị theo quyền.'],
 ['Technician','Tiếp nhận, đánh giá và tiến độ sửa chữa; phụ tùng theo luồng được giao.'],
 ['Manager','Quản lý vận hành/báo cáo; không tự truy cập giá vốn hoặc lợi nhuận bị hạn chế.'],
 ['Owner','Duyệt độc lập ở đúng workflow; không suy ra mọi quyền quản trị hệ thống.'],
 ['Admin','Quản trị tài khoản/RBAC/audit theo quyền thực tế và quy tắc độc lập.'],
], [95,385])
para('Phiên dùng cookie HttpOnly/Secure trong production; CSRF kiểm tra với phiên hoặc capability khách. Mỗi thao tác phải kiểm tra quyền, ownership và version trên trạng thái database thực tế; không tin cờ quyền do client gửi.')
para('Tạo tài khoản Owner/Admin yêu cầu Owner thực tế duyệt độc lập rồi Admin kích hoạt theo proposal đã đóng băng. Tài khoản tạm chỉ có phiên đổi mật khẩu và không vượt hạn credential. Credentials, OTP và secret không được ghi vào GitHub, audit hoặc báo cáo.')
para('Bản sửa giỏ/checkout kiểm tra lại phiên và đúng giỏ gốc sau khi chờ khóa. Thay đổi capability, hết hạn hoặc thu hồi phiên không được ghi dở dang. UI không dùng phản hồi cũ để thay dữ liệu tài khoản mới.')

page(); heading('4. Luồng nghiệp vụ và tính nhất quán')
table(['Luồng','Điều kiện và kết quả chính'],[
 ['Giỏ → checkout','Chọn số lượng cuối cùng rõ ràng, chưa giữ hàng ở giỏ; xác nhận quote rồi mới tạo order/hold. Không tự cộng giỏ khi login.'],
 ['Hold → hết hạn/hủy → xuất','Giải phóng đúng một lần; khóa order trước inventory để tránh deadlock. Chỉ xuất reservation hợp lệ; xe phải đúng frame.'],
 ['PO → nhận/QC → công nợ','Duyệt theo quyền/ngân sách tháng; chỉ QC đạt vào giá vốn bán được và ghi nợ sau xác nhận kế toán. Không chi tiền tự động.'],
 ['Đối soát → đóng PO','Accountant xác nhận đủ nghĩa vụ/chứng cứ, Warehouse đóng độc lập trên đúng source/version; không sửa lịch sử stock/cash/budget.'],
 ['Kiểm kê → duyệt → áp dụng','Snapshot/version phải còn đúng; Owner độc lập, mọi SKU cùng transaction. Hàng bảo vệ chưa đối soát chặn toàn phiếu.'],
 ['Báo cáo','Snapshot đọc nhất quán, giá vốn giao dịch lịch sử, không ghi sửa dữ liệu nguồn; công nợ hiện tại có asOf rõ ràng.'],
], [105,375])
para('Bản candidate bổ sung test từ checkout thật cho cả phụ kiện và xe: tạo hold, hết hạn theo đồng hồ database, release đúng một lần, đặt lại, Sales xác nhận, Warehouse xuất, đối chiếu alert và báo cáo. Serial/lịch sử và số tiền không liên quan được giữ nguyên.')
para('Đã tái hiện một ca hủy đơn đồng thời với expiry trả500. Source sửa thứ tự khóa và đóng băng tập order đủ điều kiện trước khi xử lý inventory; test dùng native barrier và không dùng retry để giấu deadlock.')

page(); heading('5. Bằng chứng kiểm thử')
table(['Bộ kiểm tra','Kết quả','Phạm vi chứng minh'],[[c['name'],c['result'],c['scope']] for c in manifest['checks']], [195,95,190], compact=True)
para('Các bộ trên có thể chồng lặp; không cộng để tuyên bố tổng số test độc lập. Kết quả trước thay đổi source được ghi rõ phạm vi và cần hồi quy phù hợp sau tích hợp. HTTP200 hoặc build thành công không tự chứng minh nghiệm thu nghiệp vụ.')
para('Browser dùng Chrome, API thật và PostgreSQL test riêng; kiểm tra 390/768/1024/1440/1920px, overflow, bàn phím và Axe. Chỉ tuyên bố quan sát trực quan với screenshot thực sự đã xem. Kiểm tra tự động không tương đương chứng nhận screen-reader/WCAG đầy đủ.')
para('Lượt Chrome cũ 6/8 timeout chờ request được giữ nguyên bằng chứng; chạy lại tuần tự không đổi source, timeout hoặc assertion đã đạt 8/8. Không biến lượt lỗi thành PASS. Toàn bộ 64 UC/16 workflow và hồi quy cuối toàn dự án vẫn là gate riêng.','EcoSmall')

page(); heading('6. Triển khai và email')
neon_info = manifest.get('neonDatabase') or {}
if neon_info.get('initialized') and neon_info.get('seeded'):
    neon_summary = (
        f"Đã khởi tạo baseline {neon_info.get('baselineTables', 57)} bảng, "
        f"{neon_info.get('views', 4)} views, {neon_info.get('constraints', 572)} constraints "
        f"và bootstrap {neon_info.get('bootstrapOption', '1B+2A')} "
        "(9 roles, 64 permissions, 29 settings, 8 tài khoản mật khẩu tạm ngẫu nhiên, "
        "6 SKU [DEMO], 12 xe AVAILABLE, 0 đơn/thanh toán giả tại lúc bootstrap ban đầu) "
        f"trên {neon_info.get('project', 'Neon')} ({neon_info.get('database', 'neondb')}, "
        f"{neon_info.get('region', 'Singapore')})."
    )
elif neon_info.get('initialized'):
    neon_summary = (
        f"Đã khởi tạo baseline {neon_info.get('baselineTables', 57)} bảng, "
        f"{neon_info.get('views', 4)} views, {neon_info.get('constraints', 572)} constraints "
        f"trên {neon_info.get('project', 'Neon')} ({neon_info.get('database', 'neondb')}, "
        f"{neon_info.get('region', 'Singapore')}); chưa seed/tạo dữ liệu."
    )
else:
    neon_summary = 'Chưa tạo database demo và chưa khởi tạo baseline.'
catalogue_info = manifest.get('catalogueDemo') or {}
if catalogue_info.get('applied'):
    neon_summary += (f" Ngày{catalogue_info['recordDate']} đã nạp thêm{catalogue_info['addedProducts']} SKU/"
        f"{catalogue_info['publishedImages']} ảnh gốc theo ngoại lệ demo được người dùng duyệt, "
        f"{catalogue_info['addedSyntheticVehicleUnits']} serial xe minh họa và{catalogue_info['addedSyntheticAccessoryUnits']} phụ kiện OPENING. "
        f"Sau nạp có{catalogue_info['productsAfter']} sản phẩm/{catalogue_info['activeProductsAfter']} ACTIVE, "
        f"{catalogue_info['ordersAfter']} đơn tại mốc bootstrap; không thay lịch sử cũ hoặc giả quyết định UC26/55.")
retirement = manifest.get('catalogueRetirement') or {}
if retirement.get('applied'):
    neon_summary += (f" Sau đó đã ngừng công khai{retirement['unpublished']} mẫu cũ không ảnh; "
        f"hiện còn{retirement['currentActiveProducts']} ACTIVE có ảnh, giữ{retirement['totalProductRowsRetained']} "
        f"bản ghi và toàn bộ lịch sử, không xóa sản phẩm.")
render_summary = (
    manifest['backendUrl']
    or manifest.get('backendStatusText')
    or 'Đang chờ người dùng tạo Web Service trên Render Free (render.yaml đã đồng bộ codex/fullstack-integration); chưa có API cloud.'
)
mail_summary = (
    manifest.get('mailStatusText')
    or 'Đã có source/kiểm thử relay; chưa có chủ Gmail authorize/publish và xác minh nhận thư thật.'
)
table(['Thành phần','Hiện trạng'],[
 ['Vercel frontend',manifest['frontendUrl'] or 'Đã tạo project; chưa có deployment/URL website đã xác minh.'],
 ['Render Backend',render_summary],
 ['Neon PostgreSQL',neon_summary],
 ['Google mail HTTPS',mail_summary],
 ['Public demo','Người dùng đã chấp thuận công khai riêng project Vercel; quyền trong EcoBike vẫn giữ nguyên.'],
], [125,355])
para('Vercel proxy /api sang Backend trước SPA fallback. Browser dùng cùng origin để giảm phụ thuộc cookie bên thứ ba; API không được cache công khai. Render dùng HOST 0.0.0.0, PORT do dịch vụ cấp, TLS PostgreSQL và origin cụ thể.')
para('Người dùng đã duyệt thuế demo 0% và phí giao demo 0đ ngày 14/12/2026, giữ giá niêm yết hiện tại. Hai giá trị nằm trong cấu hình triển khai; đây là chính sách minh họa của bản nộp, chưa áp dụng kinh doanh thật.')
para('Render Free có thể ngủ sau thời gian không có lưu lượng và chặn SMTP 25/465/587. Mail relay dùng HTTPS, HMAC, giới hạn thời gian, ACK gắn ID/namespace và kiểm tra redirect. Google áp dụng quota; provider accepted không chứng minh người nhận đã thấy thư.')
for label,url in [('Render Free','https://render.com/docs/free'),('Vercel rewrites','https://vercel.com/docs/routing/rewrites'),('Google MailApp quota','https://developers.google.com/apps-script/guides/services/quotas')]:link(label,url)

page(); heading('7. Kịch bản trình bày và giới hạn')
para('Chuẩn bị credentials riêng cho từng vai trò và SKU có tồn hợp lệ trên database demo hiện có; không bootstrap hoặc seed lại. Khởi động service trước buổi trình bày; ghi đúng mã đơn/PO được tạo trong lần demo, không dùng mã cũ từ ảnh.')
table(['Thứ tự','Điểm trình bày'],[
 ['1','Catalog → giỏ; thử số lượng hợp lệ/vượt tồn; lưu rõ trước checkout.'],
 ['2','Email được phép → OTP thật → login; chuyển giỏ khách bằng lựa chọn rõ ràng.'],
 ['3','Checkout → Sales xác nhận → Warehouse xuất/serial; kiểm tra giữ và tồn.'],
 ['4','Thanh toán/chứng từ chỉ theo chứng cứ thực tế; không giả SUCCESS.'],
 ['5','PO/ngân sách → nhận/QC → công nợ/đối soát → đóng PO đủ điều kiện.'],
 ['6','Snapshot kiểm kê → Owner độc lập → báo cáo; F5, đổi tài khoản và logout.'],
], [45,435])
para('Kịch bản chi tiết nằm trong docs/submission/demo-script.md. Chỉ đánh dấu bước cloud đã chạy sau khi thực hiện và quan sát kết quả. Nếu email/cloud/chính sách chưa sẵn sàng, ghi BLOCKED và trình bày bằng chứng local đúng phạm vi.')
for gate in manifest['openGates']:para('• '+gate,'EcoSmall')

page(); heading('8. Minh họa trạng thái giao diện đã kiểm tra')
para('Ảnh từ kiểm thử cô lập trên bản tích hợp, minh họa mất phản hồi sau khi lưu giỏ. Đây là dữ liệu kiểm thử, không phải chứng từ giao dịch thật hay bằng chứng deploy cloud.')
assets=OUT/'assets'
desktop,mobile=assets/'cart-recovery-1440.png',assets/'cart-recovery-390.png'
def picture(path,width):
    image=Image(str(path));image.drawHeight=image.imageHeight*width/image.imageWidth;image.drawWidth=width;return image
if desktop.exists() and mobile.exists():
    item=Table([[picture(desktop,330),picture(mobile,115)]],colWidths=[350,130])
    item.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0)]));story.append(item)
    web.append('<div class="screens"><img src="assets/cart-recovery-1440.png" alt="Giỏ cần đối chiếu ở1440px"><img src="assets/cart-recovery-390.png" alt="Giỏ cần đối chiếu ở390px"></div>')
    md.append('Ảnh minh họa: assets/cart-recovery-1440.png và assets/cart-recovery-390.png.\n')
else:para('Ảnh chưa được gắn vào artifact; không suy ra đã có kiểm tra trực quan cho bản báo cáo này.')
para('UI giữ số lượng người dùng đã nhập, chặn thao tác tiếp và yêu cầu tải lại giỏ để xem dữ liệu đã lưu. Một tab khác có thể đã cập nhật số lượng; không tự gửi lại giá trị cũ để ghi đè.')

live_desktop,live_mobile=assets/'live-product-1440.png',assets/'live-product-390.png'
if manifest.get('frontendUrl') and live_desktop.exists() and live_mobile.exists():
    page(); heading('9. Website công khai đã triển khai')
    link('Mở website EcoBike',manifest['frontendUrl'])
    para('Screenshot Chrome thực tế ngày22/12/2026, màn hình1440px và390px. Ảnh sản phẩm gốc do người dùng cung cấp; giá/tồn/serial được ghi rõ là dữ liệu demo. Đây là kiểm tra public chỉ đọc trên Vercel/Render/Neon, không phải bằng chứng thanh toán hoặc nghiệm thu64UC.')
    item=Table([[picture(live_desktop,330),picture(live_mobile,115)]],colWidths=[350,130])
    item.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0)]));story.append(item)
    web.append('<div class="screens"><img src="assets/live-product-1440.png" alt="Website công khai ở1440px"><img src="assets/live-product-390.png" alt="Website công khai ở390px"></div>')
    md.append('Ảnh website công khai: assets/live-product-1440.png và assets/live-product-390.png.\n')
    para('12 API sản phẩm,24 hash ảnh gốc và5 độ rộng đã kiểm tra. Truy cập tài khoản khi chưa đăng nhập chuyển về login và F5 đúng; staff API trả401. Chưa kiểm tra cookie sau đăng nhập, nhận OTP cloud hoặc workflow giao dịch; worker gửi thư/giữ hàng còn chờ bật có kiểm soát.')

page(); heading('Phụ lục A. Bảng64 Use Case')
para('Snapshot trực tiếp từ uc-tracker.csv của candidate. Bảng này không thay thế tiêu chí gốc, business rules hoặc chứng cứ từng workflow. Các trạng thái IN_PROGRESS vẫn cần hoàn thiện/đối chiếu; không đổi thành VERIFIED bằng cách xuất báo cáo.','EcoSmall')
table(['UC','Tên nghiệp vụ','Module','Backend','Frontend'],[[r['UC ID'],r['Tên nghiệp vụ'],r['Module'],r['Backend Status'],r['Frontend Status']] for r in rows],[38,190,91,80,81],True)

def footer(canvas,doc):
    canvas.saveState();canvas.setFont('EcoTimes',8);canvas.setFillColor(colors.HexColor('#4a5950'))
    canvas.drawString(18*mm,13*mm,'EcoBike — báo cáo theo bằng chứng; cloud chưa xác minh' if not manifest['frontendUrl'] else 'EcoBike — báo cáo bản nộp')
    canvas.drawRightString(A4[0]-18*mm,13*mm,str(doc.page));canvas.restoreState()

pdf=OUT/'EcoBike-report.pdf'
SimpleDocTemplate(str(pdf),pagesize=A4,leftMargin=18*mm,rightMargin=18*mm,topMargin=18*mm,bottomMargin=20*mm,title='EcoBike - Báo cáo kỹ thuật và trạng thái bản nộp',author='Nhóm EcoBike').build(story,onFirstPage=footer,onLaterPages=footer)
(OUT/'report.md').write_text('\n'.join(md),encoding='utf-8')
css='body{max-width:980px;margin:40px auto;padding:0 24px;font:18px/1.55 "Times New Roman",serif;color:#172a21}h1,h2{color:#173d32}h1,.subtitle{text-align:center}h2{margin-top:36px}table{border-collapse:collapse;width:100%;font-size:15px;margin:18px 0}th,td{border:1px solid #d9d9d9;padding:8px;text-align:left;vertical-align:top}th{background:#173d32;color:white}tbody tr:nth-child(even){background:#f3f5f2}a{color:#173d32}.screens{display:grid;grid-template-columns:3fr 1fr;gap:20px}.screens img{max-width:100%}@media(max-width:700px){.screens{grid-template-columns:1fr}table{font-size:12px}}@media print{body{margin:0;font-size:12pt}.break{break-before:page}thead{display:table-header-group}tr{break-inside:avoid}}'
(OUT/'report.html').write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><title>EcoBike — báo cáo bản nộp</title><style>'+css+'</style><main>'+'\n'.join(web)+'</main></html>',encoding='utf-8')
print('Generated report PDF, HTML and Markdown from64-row ledger. Deployment status: '+manifest['deploymentStatus'])
