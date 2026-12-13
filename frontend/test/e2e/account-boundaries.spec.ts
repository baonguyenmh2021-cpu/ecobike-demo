import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {codeFor,monitor,poolFor,seedIdentity} from './helpers/account-acceptance';

async function positiveSetting(pool:Pool,key:string){
  const n=Number((await pool.query('SELECT setting_value FROM system_settings WHERE setting_key=$1',[key])).rows[0]?.setting_value);
  expect(Number.isSafeInteger(n)&&n>0&&n<=10000).toBe(true);return n;
}
async function advanceOwnSend(pool:Pool,id:string,seconds:number){
  const client=await pool.connect();try{
    expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);await client.query('BEGIN');
    expect((await client.query("UPDATE password_resets SET last_sent_at=clock_timestamp()-($2::int*interval '1 second') WHERE id=$1 AND used_at IS NULL",[id,seconds])).rowCount).toBe(1);
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
async function loginPage(page:Page,watch:ReturnType<typeof monitor>){
  await watch.step(401,'GET',/\/api\/auth\/me$/,async()=>{
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/auth/me')&&r.status()===401),page.goto('/login')]);await expect(page.getByLabel('Tên tài khoản hoặc email')).toBeVisible();await page.waitForLoadState('networkidle');
  });
}

test('login block expiry allows a real successful login and resets attempts/deadline without changing account authority',async({page})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page);
  try{
    const username=`expiry_${randomUUID().replaceAll('-','').slice(0,12)}`,id=await seedIdentity(pool,username),limit=await positiveSetting(pool,'LOGIN_MAX_ATTEMPTS');expect(limit).toBeLessThanOrEqual(20);
    const authority=(await pool.query('SELECT role_id,status,must_change_password FROM users WHERE id=$1',[id])).rows[0];
    await loginPage(page,watch);await page.getByLabel('Tên tài khoản hoặc email').fill(username);await page.getByLabel('Mật khẩu',{exact:true}).fill('Wrong!23456');
    for(let i=0;i<limit;i++)await watch.step(401,'POST',/\/api\/auth\/login$/,async()=>{await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('alert')).toBeVisible();await page.waitForLoadState('networkidle');});
    await page.getByLabel('Mật khẩu',{exact:true}).fill('Demo@1234');
    await watch.step(429,'POST',/\/api\/auth\/login$/,async()=>{await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Vui lòng thử lại sau');await page.waitForLoadState('networkidle');});
    expect((await pool.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=$1',[id])).rows[0].n).toBe(0);
    const client=await pool.connect();try{expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);await client.query('BEGIN');expect((await client.query("UPDATE users SET login_blocked_until=clock_timestamp()-interval '1 second' WHERE id=$1 AND failed_login_attempts=$2",[id,limit])).rowCount).toBe(1);await client.query('COMMIT');}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
    const success=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();expect((await success).status()).toBe(200);
    await expect(page).toHaveURL(/\/account$/);await page.waitForLoadState('networkidle');expect((await page.request.get('/api/auth/me')).status()).toBe(200);
    expect((await pool.query('SELECT failed_login_attempts,login_blocked_until FROM users WHERE id=$1',[id])).rows[0]).toEqual({failed_login_attempts:0,login_blocked_until:null});
    expect((await pool.query('SELECT role_id,status,must_change_password FROM users WHERE id=$1',[id])).rows[0]).toEqual(authority);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1 AND action='LOGIN_FAILED'",[id])).rows[0].n).toBe(limit);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1 AND action='LOGIN_SUCCESS'",[id])).rows[0].n).toBe(1);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});

for(const mode of ['verify','recovery'] as const)test(`${mode} UI respects configured cooldown/send cap while the latest issued code remains usable`,async({page})=>{
  test.setTimeout(120_000);const pool=await poolFor(page),watch=monitor(page);
  try{
    const username=`cap_${randomUUID().replaceAll('-','').slice(0,12)}`,email=`${username}@example.test`,password='CapAcceptance!23456';
    let id:string;
    if(mode==='verify'){
      expect((await page.request.post('/api/auth/register',{data:{username,email,fullName:'Send cap acceptance customer',password,confirmPassword:password}})).status()).toBe(201);
      id=String((await pool.query('SELECT id FROM users WHERE username=$1',[username])).rows[0].id);
    }else{
      id=await seedIdentity(pool,username);expect((await page.request.post('/api/auth/request-password-reset',{data:{email}})).status()).toBe(200);
    }
    const purpose=mode==='verify'?'VERIFY_ACCOUNT':'RESET_PASSWORD',prefix=mode==='verify'?'account-verification:%':'password-reset:%';
    const challenge=String((await pool.query('SELECT id FROM password_resets WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL ORDER BY password_resets.id DESC LIMIT 1',[id,purpose])).rows[0].id);
    const cap=await positiveSetting(pool,'OTP_MAX_SENDS'),cooldown=await positiveSetting(pool,'OTP_RESEND_SECONDS');expect(cap).toBeLessThanOrEqual(20);
    const source=async()=>({
      challenge:(await pool.query('SELECT id,send_count,attempts,expires_at,last_sent_at,used_at,verified_at FROM password_resets WHERE id=$1',[challenge])).rows[0],
      outbox:(await pool.query('SELECT id,status FROM notifications WHERE user_id=$1 AND event_key LIKE $2 ORDER BY notifications.id',[id,prefix])).rows,
      status:(await pool.query('SELECT status FROM users WHERE id=$1',[id])).rows[0].status,
      count:(await pool.query('SELECT count(*)::int AS n FROM password_resets WHERE user_id=$1 AND purpose=$2',[id,purpose])).rows[0].n,
    });
    async function requestFromUi(){
      if(mode==='verify'){
        const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/resend-verification')&&r.request().method()==='POST');await page.getByRole('button',{name:'Gửi lại mã',exact:true}).click();expect((await response).status()).toBe(200);await expect(page.getByRole('status')).toContainText('Nếu tài khoản');
      }else{
        await page.goto('/forgot-password',{waitUntil:'networkidle'});await page.getByLabel('Email đã xác minh').fill(email);
        const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/request-password-reset')&&r.request().method()==='POST');await page.getByRole('button',{name:'Gửi mã khôi phục',exact:true}).click();expect((await response).status()).toBe(200);await expect(page).toHaveURL(/\/reset-password$/);await expect(page.getByLabel('Email đã xác minh')).toHaveValue(email);
      }
      await page.waitForLoadState('networkidle');
    }
    if(mode==='verify'){await page.goto('/verify-account',{waitUntil:'networkidle'});await page.getByLabel('Email đăng ký').fill(email);}
    const original=await source();expect(original.challenge.send_count).toBe(1);expect(original.outbox).toHaveLength(1);
    await requestFromUi();expect(await source()).toEqual(original);
    for(let count=2;count<=cap;count++){
      await advanceOwnSend(pool,challenge,cooldown+1);await requestFromUi();const next=await source();expect(next.challenge.send_count).toBe(count);expect(next.outbox).toHaveLength(count);expect(next.outbox.filter(row=>row.status==='PENDING')).toHaveLength(1);expect(next.outbox.filter(row=>row.status==='CANCELLED')).toHaveLength(count-1);expect(next.count).toBe(1);
    }
    await advanceOwnSend(pool,challenge,cooldown+1);const capped=await source();
    const hash=(await pool.query('SELECT token_hash FROM password_resets WHERE id=$1',[challenge])).rows[0].token_hash;
    await requestFromUi();await requestFromUi();expect(await source()).toEqual(capped);
    expect((await pool.query('SELECT token_hash=$2 AS unchanged FROM password_resets WHERE id=$1',[challenge,hash])).rows[0].unchanged).toBe(true);
    const code=await codeFor(pool,id,prefix);
    const response=mode==='verify'?await page.request.post('/api/auth/verify',{data:{email,code}}):await page.request.post('/api/auth/reset-password',{data:{email,code,newPassword:password,confirmPassword:password}});
    expect(response.status()).toBe(200);expect((await pool.query('SELECT used_at IS NOT NULL AS used FROM password_resets WHERE id=$1',[challenge])).rows[0].used).toBe(true);
    expect((await page.request.post('/api/auth/login',{data:{identifier:username,password}})).status()).toBe(200);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
