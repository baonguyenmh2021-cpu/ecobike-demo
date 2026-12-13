import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {codeFor,monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';

const scenarios=[
  {mode:'register',path:'/register',endpoint:'/api/auth/register',button:'Tạo tài khoản'},
  {mode:'verify',path:'/verify-account',endpoint:'/api/auth/verify',button:'Xác minh'},
  {mode:'verify-resend',path:'/verify-account',endpoint:'/api/auth/resend-verification',button:'Gửi lại mã'},
  {mode:'forgot',path:'/forgot-password',endpoint:'/api/auth/request-password-reset',button:'Gửi mã khôi phục'},
  {mode:'reset',path:'/reset-password',endpoint:'/api/auth/reset-password',button:'Đặt lại mật khẩu'},
  {mode:'reset-resend',path:'/reset-password',endpoint:'/api/auth/request-password-reset',button:'Gửi lại mã'},
] as const;
type Scenario=typeof scenarios[number];
const inputValues=(page:Page)=>page.locator('input').evaluateAll(inputs=>inputs.map(input=>{
  if(!(input instanceof HTMLInputElement))throw Error('Expected an input element');return input.value;
}));
async function prepare(page:Page,pool:Pool,spec:Scenario){
  const username=`transport_${randomUUID().replaceAll('-','').slice(0,10)}`,email=`${username}@example.test`,password='TransportAcceptance!23456';
  let id:string|undefined,code='';
  if(spec.mode.startsWith('verify')){
    expect((await page.request.post('/api/auth/register',{data:{username,email,password,confirmPassword:password,fullName:'Transport acceptance customer'}})).status()).toBe(201);
    id=String((await pool.query('SELECT id FROM users WHERE username=$1',[username])).rows[0].id);code=await codeFor(pool,id,'account-verification:%');
  }else if(spec.mode!=='register'){
    id=await seedIdentity(pool,username);
    if(spec.mode.startsWith('reset')){
      expect((await page.request.post('/api/auth/request-password-reset',{data:{email}})).status()).toBe(200);code=await codeFor(pool,id,'password-reset:%');
    }
  }
  if(spec.mode.endsWith('resend')){
    const seconds=Number((await pool.query("SELECT setting_value FROM system_settings WHERE setting_key='OTP_RESEND_SECONDS'")).rows[0]?.setting_value);expect(Number.isSafeInteger(seconds)&&seconds>0).toBe(true);
    const client=await pool.connect();try{
      expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);await client.query('BEGIN');
      expect((await client.query("UPDATE password_resets SET last_sent_at=clock_timestamp()-($2::int*interval '1 second') WHERE user_id=$1 AND used_at IS NULL",[id,seconds+1])).rowCount).toBe(1);await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }
  await page.goto(spec.path,{waitUntil:'networkidle'});
  if(spec.mode==='register'){
    await page.getByLabel('Họ và tên').fill('Transport acceptance customer');await page.getByLabel('Tên đăng nhập').fill(username);await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Mật khẩu',{exact:true}).fill(password);await page.getByLabel('Xác nhận mật khẩu',{exact:true}).fill(password);
  }else if(spec.mode.startsWith('verify')){
    await page.getByLabel('Email đăng ký').fill(email);await page.getByLabel('Mã xác minh').fill(code);
  }else{
    await page.getByLabel('Email đã xác minh').fill(email);
    if(spec.mode.startsWith('reset')){await page.getByLabel('Mã khôi phục').fill(code);await page.getByLabel('Mật khẩu mới',{exact:true}).fill(password);await page.getByLabel('Xác nhận mật khẩu mới').fill(password);}
  }
  const snapshot=async()=>({
    users:(await pool.query('SELECT id,status,must_change_password FROM users WHERE username=$1',[username])).rows,
    challenges:(await pool.query('SELECT id,purpose,send_count,attempts,expires_at,last_sent_at,used_at,verified_at FROM password_resets WHERE user_id=(SELECT id FROM users WHERE username=$1) ORDER BY password_resets.id',[username])).rows,
    outbox:(await pool.query('SELECT id,status,event_key FROM notifications WHERE user_id=(SELECT id FROM users WHERE username=$1) ORDER BY notifications.id',[username])).rows,
    audit:(await pool.query('SELECT id,action FROM audit_logs WHERE user_id=(SELECT id FROM users WHERE username=$1) ORDER BY audit_logs.id',[username])).rows,
    sessions:(await pool.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=(SELECT id FROM users WHERE username=$1)',[username])).rows[0].n,
  });
  return {id,username,email,password,code,snapshot,button:page.getByRole('button',{name:spec.button,exact:true})};
}

for(const spec of scenarios)test(`${spec.mode} controlled HTTP503 preserves all inputs and source; explicit real retry completes`,async({page})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page);
  try{
    const f=await prepare(page,pool,spec),before=await f.snapshot(),values=await inputValues(page);
    const pattern=`**${spec.endpoint}`,message='Dịch vụ đang bận, vui lòng thử lại.';let count=0;
    page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith(spec.endpoint))count++;});
    await page.route(pattern,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message})}));
    await watch.step(503,'POST',new RegExp(`${spec.endpoint}$`),async()=>{await f.button.click();await expect(page.getByRole('alert')).toHaveText(message);await page.waitForLoadState('networkidle');});
    expect(count).toBe(1);expect(await inputValues(page).then(current=>JSON.stringify(current)===JSON.stringify(values))).toBe(true);expect(await f.snapshot()).toEqual(before);await expect(f.button).toBeEnabled();await expect(page).toHaveURL(new RegExp(`${spec.path}$`));
    if(spec.mode==='verify')for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/account-503-verify-${width}.png`,fullPage:true,mask:[page.getByLabel('Mã xác minh')]});
    }
    await page.unroute(pattern);
    const real=page.waitForResponse(r=>r.url().endsWith(spec.endpoint)&&r.request().method()==='POST');
    if(spec.mode==='verify'||spec.mode==='reset')await watch.step(401,'GET',/\/api\/auth\/me$/,async()=>{await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/auth/me')&&r.status()===401),f.button.click()]);await expect(page).toHaveURL(/\/login$/);await page.waitForLoadState('networkidle');});
    else{await f.button.click();if(spec.mode==='register')await expect(page).toHaveURL(/\/verify-account$/);else if(spec.mode==='forgot')await expect(page).toHaveURL(/\/reset-password$/);else await expect(page.getByRole('status')).toContainText(spec.mode==='verify-resend'?'Nếu tài khoản':'Nếu email');await page.waitForLoadState('networkidle');}
    expect((await real).status()).toBe(spec.mode==='register'?201:200);expect(count).toBe(2);
    const after=await f.snapshot();expect(after.users).toHaveLength(1);expect(after.challenges).toHaveLength(1);
    if(spec.mode.endsWith('resend')){expect(after.challenges[0].send_count).toBe(2);expect(after.outbox.filter(row=>row.status==='CANCELLED')).toHaveLength(1);expect(after.outbox.filter(row=>row.status==='PENDING')).toHaveLength(1);}
    if(spec.mode==='verify')expect(after.users[0].status).toBe('ACTIVE');if(spec.mode==='reset')expect(after.audit.filter(row=>row.action==='PASSWORD_RESET')).toHaveLength(1);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});

for(const spec of scenarios.filter(s=>['verify','verify-resend','forgot','reset-resend'].includes(s.mode)))test(`${spec.mode} real committed response loss does not retry automatically or lose typed input`,async({page})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page);
  try{
    const f=await prepare(page,pool,spec),values=await inputValues(page);
    let count=0,release!:()=>void,committed!:()=>void,failed!:(e:unknown)=>void;
    const gate=new Promise<void>(r=>{release=r;}),done=new Promise<void>((resolve,reject)=>{committed=resolve;failed=reject;});
    const pattern=`**${spec.endpoint}`;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith(spec.endpoint))count++;});
    await page.route(pattern,async route=>{try{expect((await route.fetch({maxRetries:0,maxRedirects:0})).status()).toBe(200);committed();await gate;}catch(e){failed(e);}finally{await route.abort('failed');}});
    await watch.step('abort','POST',new RegExp(`${spec.endpoint}$`),async()=>{
      try{await f.button.click();await done;const activeButton=spec.mode.endsWith('resend')?f.button:page.getByRole('button',{name:'Đang xử lý…',exact:true});await expect(activeButton).toBeDisabled();
        if(spec.mode.endsWith('resend'))await activeButton.evaluate(button=>{button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));});
        else await activeButton.evaluate(button=>button.closest('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      }finally{release();}
      await expect(page.getByRole('alert')).toContainText('Chưa nhận được kết quả');await page.waitForLoadState('networkidle');
    });await page.unroute(pattern);expect(count).toBe(1);await expect(f.button).toBeEnabled();expect(await inputValues(page).then(current=>JSON.stringify(current)===JSON.stringify(values))).toBe(true);
    const after=await f.snapshot();expect(after.users).toHaveLength(1);expect(after.challenges).toHaveLength(1);
    if(spec.mode==='verify'){
      expect(after.users[0].status).toBe('ACTIVE');expect(after.audit.filter(row=>row.action==='ACCOUNT_VERIFIED')).toHaveLength(1);await expect(page.getByRole('alert')).toContainText('thử đăng nhập');expect((await page.request.post('/api/auth/login',{data:{identifier:f.username,password:f.password}})).status()).toBe(200);
    }else{
      expect(after.challenges[0].send_count).toBe(spec.mode==='forgot'?1:2);expect(after.outbox.filter(row=>row.status==='PENDING')).toHaveLength(1);expect(after.outbox).toHaveLength(spec.mode==='forgot'?1:2);
      const code=await codeFor(pool,f.id!,spec.mode==='verify-resend'?'account-verification:%':'password-reset:%');
      const verified=spec.mode==='verify-resend'?await page.request.post('/api/auth/verify',{data:{email:f.email,code}}):await page.request.post('/api/auth/reset-password',{data:{email:f.email,code,newPassword:f.password,confirmPassword:f.password}});
      expect(verified.status()).toBe(200);
    }
    expect(count).toBe(1);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
