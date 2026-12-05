const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {setup}=require('./helpers/employee-fixture.cjs');
test('UC60 temporary login session cannot outlive the credential deadline',async()=>{
 const c=await setup();try{const user=await c.user();await c.guard();const deadline=(await c.db.query("UPDATE users SET must_change_password=true,temporary_password_expires_at=clock_timestamp()+interval '2 minutes' WHERE id=$1 RETURNING temporary_password_expires_at AS deadline",[user.id])).rows[0].deadline;
 const limited=await c.login(user);assert.equal(limited.sessionScope,'PASSWORD_CHANGE_ONLY');assert.deepEqual(limited.permissions,['UC02','UC03']);assert.ok(new Date(limited.expiresAt).getTime()<=deadline.getTime(),'Limited session must be capped at the temporary credential deadline');
 }finally{await c.app.close();}
});
test('UC60 expired temporary credentials cannot change password through an existing limited session',async()=>{
 const c=await setup();try{const user=await c.user();await c.guard();await c.db.query("UPDATE users SET must_change_password=true,temporary_password_expires_at=clock_timestamp()+interval '2 minutes' WHERE id=$1",[user.id]);const limited=await c.login(user);await c.guard();await c.db.query("UPDATE users SET temporary_password_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[user.id]);
 const digest=async()=>createHash('sha256').update(JSON.stringify((await c.db.query('SELECT password_hash,must_change_password,temporary_password_expires_at,password_changed_at FROM users WHERE id=$1',[user.id])).rows)).digest('hex'),before=await digest();
 const result=await c.request('/auth/change-password',{currentPassword:'Demo@1234',newPassword:'NewStaff!234',confirmPassword:'NewStaff!234'},{actor:limited});assert.equal(result.status,401);assert.equal(await digest(),before);
 }finally{await c.app.close();}
});
