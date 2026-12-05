const {test}=require('node:test'),assert=require('node:assert/strict'),{Workbook}=require('exceljs');
const {exportQuery,renderWorkbook,renderPdf,ReportExportService}=require('../dist/modules/reporting/report-export.service');
for(const input of [{},{format:'csv'},{format:['pdf','xlsx']},{format:'pdf',page:'2'},{format:'xlsx',from:'2026-02-30'},{format:'pdf',channel:'SHARED'},{format:'pdf',scope:'ALL'}])test('UC45 rejects unsupported or unscoped export '+JSON.stringify(input),()=>assert.throws(()=>exportQuery(input),e=>e.getStatus()===400));
test('UC45 exact XLSX text is never interpreted as formulas, hyperlinks or rounded numeric cells',async()=>{
 const dangerous=['=1+1','+SUM(A1)','@SUM(A1)','-1+2','https://example.com','9999999999999999.99','Chưa xác định'];
 const buffer=await renderWorkbook([{name:'Kiểm tra',headers:['Giá trị'],rows:dangerous.map(x=>[x])}]),book=new Workbook();await book.xlsx.load(buffer);
 dangerous.forEach((x,i)=>{const cell=book.worksheets[0].getCell(i+2,1);assert.equal(cell.value,x);assert.equal(cell.type,3);assert.equal(cell.numFmt,'@');assert.equal(cell.hyperlink,undefined);});
});
test('UC45 actual PDF includes embedded font and paginates long source rows',async()=>{
 const pdf=await renderPdf([{name:'Báo cáo',headers:['Chứng từ','Số tiền'],rows:Array.from({length:90},(_,i)=>['Đối chiếu phiếu nhập hàng '+i,'9999999999999999.99'])}]);
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.match(pdf.toString('latin1'),/FontFile2/);assert.ok((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>1);
});
test('UC45 rejects overflow without rendering or silently truncating a file',async()=>{
 const service=new ReportExportService({read:async()=>({revenue:{total:5001},costTotal:1,cash:{total:0}})});
 await assert.rejects(()=>service.read({format:'xlsx'}),e=>e.getStatus()===400);
});
test('UC45 export requires BOTH effective read and export permissions',()=>{
 require('reflect-metadata');const {ReportExportController}=require('../dist/modules/reporting/report-export.controller'),{REQUIRED_PERMISSIONS}=require('../dist/modules/auth/permissions.decorator'),{PermissionGuard}=require('../dist/modules/auth/permission.guard');
 assert.deepEqual(Reflect.getMetadata(REQUIRED_PERMISSIONS,ReportExportController),['UC44','UC45']);
 for(const permissions of [[],['UC44'],['UC45'],['UC52','UC45']]){const guard=new PermissionGuard({getAllAndOverride:()=>['UC44','UC45']});assert.throws(()=>guard.canActivate({getHandler(){},getClass(){},switchToHttp:()=>({getRequest:()=>({auth:{permissions}})})}),e=>e.getStatus()===403);}
});
