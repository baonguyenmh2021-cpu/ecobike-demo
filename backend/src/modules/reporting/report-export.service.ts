import {BadRequestException,Injectable} from '@nestjs/common';
import {Workbook} from 'exceljs';
import PDFDocument from 'pdfkit';
import {join} from 'node:path';
import {FinanceReportService} from './finance-report.service';
import {financeReportQuery} from './finance-report.query';

type Section={name:string;headers:string[];rows:string[][]};
type Finance=Awaited<ReturnType<FinanceReportService['read']>>;
const value=(v:unknown)=>v===null||v===undefined?'Chưa xác định':v instanceof Date?v.toISOString():String(v);
const rows=(data:Record<string,unknown>[],keys:string[])=>data.map(row=>keys.map(key=>value(row[key])));
export function exportQuery(q:Record<string,unknown>){
 const {format,...filters}=q;
 if(format!=='xlsx'&&format!=='pdf')throw new BadRequestException('Định dạng phải là xlsx hoặc pdf.');
 if(Object.keys(filters).some(k=>!['from','to','channel'].includes(k)))throw new BadRequestException('Chỉ nhận kỳ và kênh; file xuất gồm toàn bộ dòng trong phạm vi.');
 return {format,query:financeReportQuery(filters)} as const;
}
export function financeExportSections(d: Finance): Section[] {
  const expenses = d.expenses;
  const operatingProfit = d.operatingProfit as {
    status?: string;
    amount?: string | null;
  } | undefined;

  const expenseEntries =
    (expenses?.entries as unknown as Record<string, unknown>[] | undefined) ?? [];

  const expenseLabel =
    expenses?.amount !== null && expenses?.amount !== undefined
      ? `${expenses.amount} (${expenses.status ?? 'PROVISIONAL'})`
      : expenses?.status === 'OPEN_PERIOD_UNCLOSED'
        ? 'Chưa khả dụng - kỳ mở chưa có chi phí hoặc chưa chốt tháng'
        : 'Chưa xác định - chưa có chứng từ và lịch phân bổ';

  const operatingProfitLabel =
    operatingProfit?.amount !== null && operatingProfit?.amount !== undefined
      ? `${operatingProfit.amount} (${operatingProfit.status ?? 'PROVISIONAL'})`
      : 'Chưa xác định';

  const statusLabel = d.complete
    ? 'ĐẦY ĐỦ'
    : operatingProfit?.status === 'PROVISIONAL'
      ? 'TẠM TÍNH (KỲ CHƯA CHỐT HOẶC CẦN ĐỐI SOÁT)'
      : 'CHƯA ĐẦY ĐỦ';

  const sections: Section[] = [
    {
      name: 'Phạm vi',
      headers: ['Tiêu chí', 'Giá trị'],
      rows: [
        ['EcoBike', 'Báo cáo tài chính nội bộ - UC45'],
        ['Snapshot / asOf', value(d.at)],
        ['Múi giờ', d.timezone],
        ['Từ ngày (gồm)', d.from],
        ['Đến ngày (không gồm)', d.to],
        ['Kênh', d.channel],
        ['Tiền tệ', 'VND - số tiền dạng văn bản chính xác'],
        ['Trạng thái', statusLabel],
        ['Chi phí vận hành', expenseLabel],
        ['Chi phí chưa phân kênh (chung)', value(expenses?.unallocatedAmount ?? null)],
        ['Lợi nhuận hoạt động', operatingProfitLabel],
        ['Doanh thu đủ bằng chứng', String(d.revenue.complete)],
        ['Nguồn bán lệch view', value(d.viewDiagnostics.mismatchedSales)],
        ['Thiếu ngày sự kiện', JSON.stringify(d.revenue.timing)],
        ['Đối soát thu / hoàn', JSON.stringify(d.revenue.posting)],
        ['Công nợ', 'CURRENT_BALANCE / STORE - không lọc theo kỳ hoặc kênh'],
        ['Sổ tiền', 'POSTED_LEDGER - không đồng nhất doanh thu hoặc chi phí'],
        ['Sổ tiền đủ bằng chứng', String(d.cash.complete)],
        ['Bút toán chưa phân kênh (toàn kỳ)', value(d.cash.unallocated)],
        ['Sổ tiền cần đối soát', value(d.cash.issues)],
        ['Cơ sở', 'SALE/RETURN lưu tại giao dịch; COGS snapshot; chi phí theo lịch phân bổ xác nhận'],
        ['Lưu ý', 'Bản xuất đọc snapshot mới tại thời điểm tải; có thể khác màn hình đã mở trước đó.'],
        ['Pháp lý', 'Quản trị nội bộ; không phải báo cáo tài chính hoặc báo cáo thuế chính thức.'],
      ],
    },
    {
      name: 'Doanh thu',
      headers: ['Kênh', 'SALE', 'RETURN', 'Thuần', 'VAT', 'Phí giao', 'Cần đối soát'],
      rows: rows(d.revenue.summary, ['channel', 'sales', 'returns', 'net', 'vat', 'shipping', 'issues']),
    },
    {
      name: 'Giá vốn',
      headers: ['Kênh', 'Bán', 'Hoàn', 'Ròng', 'Cần đối soát'],
      rows: rows(d.costs, ['channel', 'sold', 'reversed', 'net', 'issues']),
    },
    {
      name: 'Sổ tiền tổng hợp',
      headers: ['Thu', 'Chi', 'Thu trừ chi'],
      rows: [[d.cash.inflow, d.cash.outflow, d.cash.net]],
    },
    {
      name: 'Công nợ hiện tại',
      headers: ['Đối tượng', 'Số khoản', 'Nghĩa vụ', 'Đã trả', 'Còn lại', 'Cần đối soát'],
      rows: rows(d.debts.rows, ['party', 'count', 'total', 'paid', 'outstanding', 'issues']),
    },
    {
      name: 'Sự kiện doanh thu',
      headers: ['Loại', 'ID', 'Đơn', 'Kênh', 'Thời điểm UTC', 'Giá trị', 'VAT', 'Hợp lệ'],
      rows: rows(d.revenue.entries, ['type', 'id', 'code', 'channel', 'at', 'amount', 'vat', 'valid']),
    },
    {
      name: 'Sự kiện giá vốn',
      headers: ['Loại', 'ID', 'Đơn', 'Kênh', 'Thời điểm UTC', 'Giá vốn', 'Hợp lệ'],
      rows: rows(d.costEntries, ['type', 'id', 'code', 'channel', 'at', 'amount', 'valid']),
    },
    {
      name: 'Bút toán sổ tiền',
      headers: ['ID', 'Hướng', 'Giá trị', 'Thời điểm UTC', 'Quỹ', 'Nguồn', 'ID nguồn', 'Đảo dòng'],
      rows: rows(d.cash.entries, ['id', 'direction', 'amount', 'at', 'account', 'source', 'sourceId', 'reversalOfId']),
    },
  ];

  if (expenses?.storageReady && expenseEntries.length > 0) {
    sections.push({
      name: 'Chi tiết phân bổ chi phí',
      headers: [
        'Mã chứng từ',
        'Loại chi phí',
        'Phạm vi kênh',
        'Ngày dịch vụ',
        'Tháng',
        'Tổng lịch',
        'ONLINE',
        'POS',
        'Chưa phân kênh',
        'Trạng thái',
      ],
      rows: rows(expenseEntries, [
        'expenseCode',
        'expenseCategory',
        'channelScope',
        'serviceDate',
        'periodMonth',
        'scheduledAmount',
        'onlineAmount',
        'posAmount',
        'unallocatedAmount',
        'effectiveStatus',
      ]),
    });
  }

  return sections;
}
export async function renderWorkbook(sections:Section[]){
 const workbook=new Workbook();workbook.creator='EcoBike';
 for(const section of sections){
  const sheet=workbook.addWorksheet(section.name,{views:[{state:'frozen',ySplit:1}],pageSetup:{orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0}});
  sheet.addRow(section.headers);for(const row of section.rows)sheet.addRow(row);
  sheet.columns=section.headers.map((_,i)=>({width:section.name==='Phạm vi'?(i?100:32):i===4?28:22}));
  sheet.eachRow((row,index)=>{row.eachCell(cell=>{cell.numFmt='@';cell.font={name:'Calibri',size:11,color:{argb:index===1?'FFFFFFFF':'FF182B25'}};cell.alignment={vertical:'top',wrapText:true};if(index===1)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF19553E'}};});row.height=index===1?30:section.name==='Phạm vi'?34:44;});
  sheet.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,sheet.rowCount),column:section.headers.length}};
  sheet.pageSetup.printTitlesRow='1:1';
 }
 return Buffer.from(await workbook.xlsx.writeBuffer());
}
export async function renderPdf(sections:Section[]){
 return new Promise<Buffer>((resolve,reject)=>{
  const doc=new PDFDocument({size:'A4',layout:'landscape',margin:40,bufferPages:true,info:{Title:'EcoBike - Báo cáo tài chính nội bộ',Author:'EcoBike'},lang:'vi-VN'});
  const chunks:Buffer[]=[];doc.on('data',c=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
  doc.font(join(__dirname,'fonts','NotoSans-Regular.ttf'));
  const width=doc.page.width-80,bottom=doc.page.height-55;
  for(const [index,section] of sections.entries()){
   if(index){if(doc.y>bottom-100)doc.addPage();else doc.moveDown(1.5);}
   doc.fontSize(16).fillColor('#19553e').text('EcoBike | '+section.name);doc.moveDown(0.6);
   const cellWidth=width/section.headers.length;
   const draw=(row:string[],header=false)=>{
    doc.fontSize(header?9:8);
    const height=Math.max(26,...row.map(text=>doc.heightOfString(text,{width:cellWidth-12})+14));
    if(doc.y+height>bottom){doc.addPage();doc.fontSize(12).fillColor('#19553e').text(section.name+' (tiếp)');doc.moveDown();if(!header)draw(section.headers,true);}
    doc.fontSize(header?9:8);
    const y=doc.y;
    row.forEach((text,i)=>{const x=40+i*cellWidth;doc.rect(x,y,cellWidth,height).fill(header?'#19553e':'#f3f6f3');doc.fillColor(header?'white':'#182b25').text(text,x+6,y+6,{width:cellWidth-12});});
    doc.x=40;doc.y=y+height+2;
   };
   draw(section.headers,true);for(const row of section.rows)draw(row);if(!section.rows.length)draw(['Không có dữ liệu']);
  }
  const pages=doc.bufferedPageRange();for(let i=0;i<pages.count;i++){doc.switchToPage(i);doc.fontSize(8).fillColor('#42564c').text(`EcoBike | Nội bộ | ${i+1}/${pages.count}`,40,doc.page.height-35,{lineBreak:false});}
  doc.end();
 });
}
@Injectable()
export class ReportExportService{
 constructor(private readonly finance:FinanceReportService){}
 async read(q:Record<string,unknown>){
  const {format,query}=exportQuery(q),data=await this.finance.read(query,true);
  const expenseTotal =
   (data.expenses as { totalAllocations?: number } | undefined)?.totalAllocations ?? 0;
  if (Math.max(data.revenue.total, data.costTotal, data.cash.total, expenseTotal) > 5000) {
   throw new BadRequestException('Báo cáo vượt 5000 dòng mỗi nguồn. Hãy thu hẹp kỳ hoặc kênh. Không có dòng nào bị cắt khỏi file.');
  }
  const sections=financeExportSections(data);
  return {buffer:await(format==='xlsx'?renderWorkbook(sections):renderPdf(sections)),
   filename:`ecobike-finance-${query.from}-${query.to}-${query.channel}.${format}`,
   type:format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf'};
 }
}
