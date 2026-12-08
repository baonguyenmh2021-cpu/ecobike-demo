const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');
const { notificationText } = require('../dist/modules/auth/otp-crypto');

test('WF08 + WF07 customer identity lifecycle: UC06 register -> UC07 verify -> UC01 login -> UC09 profile & email -> UC03 password -> UC02 logout -> UC08 recovery', async () => {
  const ctx = await setupWorkflowContext([]);
  try {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const username = `wf08_${suffix}`;
    const initialEmail = `${username}@example.test`;
    const nextEmail = `${username}.updated@example.test`;
    const password = 'WfSecure!1234';
    const changedPassword = 'WfChanged!2345';
    const resetPassword = 'WfReset!34567';

    const postPublic = (path, body) =>
      fetch(`${ctx.base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    // UC06: Register customer -> PENDING_VERIFICATION, no login yet
    const regRes = await postPublic('/auth/register', {
      username,
      email: initialEmail,
      fullName: 'Khách WF08 Ban Đầu',
      password,
      confirmPassword: password,
    });
    assert.equal(regRes.status, 201);
    assert.equal((await postPublic('/auth/login', { identifier: username, password })).status, 401);

    const regNotice = (
      await ctx.db.query(
        "SELECT body FROM notifications WHERE recipient = $1 AND event_key LIKE 'account-verification:%' ORDER BY id DESC LIMIT 1",
        [initialEmail],
      )
    ).rows[0];
    assert.ok(regNotice);
    const verifyOtp = notificationText(regNotice.body).match(/\b\d{6}\b/)[0];

    // UC07: Verify registration OTP -> ACTIVE & login returns FULL session
    assert.equal((await postPublic('/auth/verify', { email: initialEmail, code: verifyOtp })).status, 200);

    // UC01: Login
    const actor = await ctx.loginAs(username, password);
    assert.equal(actor.sessionScope, 'FULL');

    // UC09: Update customer profile name & verified email change
    const patchName = await ctx.request(
      '/customers/me',
      { fullName: 'Khách WF08 Đã Cập Nhật' },
      { cookie: actor.cookie, csrf: actor.csrfToken, method: 'PATCH', key: false },
    );
    assert.equal(patchName.status, 200);
    assert.equal((await patchName.json()).fullName, 'Khách WF08 Đã Cập Nhật');

    const reqEmailRes = await ctx.request(
      '/customers/me/email-change',
      { newEmail: nextEmail },
      { cookie: actor.cookie, csrf: actor.csrfToken, key: false },
    );
    assert.equal(reqEmailRes.status, 201);
    const emailNotice = (
      await ctx.db.query(
        "SELECT body FROM notifications WHERE user_id = $1 AND event_key LIKE 'contact-verification:%' ORDER BY id DESC LIMIT 1",
        [actor.user.id],
      )
    ).rows[0];
    assert.ok(emailNotice);
    const emailOtp = notificationText(emailNotice.body).match(/\b\d{6}\b/)[0];

    const verifyEmailRes = await ctx.request(
      '/customers/me/email-change/verify',
      { code: emailOtp },
      { cookie: actor.cookie, csrf: actor.csrfToken, key: false },
    );
    assert.equal(verifyEmailRes.status, 201);

    // Old email rejected; new email succeeds
    assert.equal((await postPublic('/auth/login', { identifier: initialEmail, password })).status, 401);
    const afterEmailLogin = await ctx.loginAs(nextEmail, password);

    // UC03: Password change revokes current session
    const chPassRes = await ctx.request(
      '/auth/change-password',
      { currentPassword: password, newPassword: changedPassword, confirmPassword: changedPassword },
      { cookie: afterEmailLogin.cookie, csrf: afterEmailLogin.csrfToken, key: false },
    );
    assert.equal(chPassRes.status, 200);
    assert.equal((await fetch(`${ctx.base}/auth/me`, { headers: { cookie: afterEmailLogin.cookie } })).status, 401);

    // UC02: Fresh login then explicit logout revokes session
    const reLogged = await ctx.loginAs(username, changedPassword);
    const logoutRes = await ctx.request(
      '/auth/logout',
      undefined,
      { cookie: reLogged.cookie, csrf: reLogged.csrfToken, method: 'POST', key: false },
    );
    assert.equal(logoutRes.status, 204);
    assert.equal((await fetch(`${ctx.base}/auth/me`, { headers: { cookie: reLogged.cookie } })).status, 401);

    // UC08: Forgot-password OTP flow resets credentials and restores login access
    assert.equal((await postPublic('/auth/request-password-reset', { email: nextEmail })).status, 200);
    const resetNotice = (
      await ctx.db.query(
        "SELECT body FROM notifications WHERE user_id = $1 AND event_key LIKE 'password-reset:%' ORDER BY id DESC LIMIT 1",
        [actor.user.id],
      )
    ).rows[0];
    assert.ok(resetNotice);
    const resetOtp = notificationText(resetNotice.body).match(/\b\d{6}\b/)[0];

    const resetDone = await postPublic('/auth/reset-password', {
      email: nextEmail,
      code: resetOtp,
      newPassword: resetPassword,
      confirmPassword: resetPassword,
    });
    assert.equal(resetDone.status, 200);
    const finalSession = await ctx.loginAs(username, resetPassword);
    assert.equal(finalSession.sessionScope, 'FULL');
  } finally {
    await ctx.app.close();
  }
});

test('WF14 customer complaint & manager triage resolution: UC19 submit -> UC49 assign, reply, resolve -> customer views result', async () => {
  const ctx = await setupWorkflowContext(['user', 'manager']);
  try {
    // Customer owns seeded ORD101 or create clean owned order; check tracking for ORD101 or fall back cleanly
    const ownedOrder = (
      await ctx.db.query(
        `SELECT o.code
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         JOIN users u ON u.id = c.user_id
         WHERE u.username = 'demo_user'
         ORDER BY o.id DESC LIMIT 1`,
      )
    ).rows[0];
    assert.ok(ownedOrder, 'demo_user needs an owned order for WF14 feedback test');

    const track = await (
      await ctx.request(`/orders/${ownedOrder.code}/tracking`, undefined, { actor: 'user' })
    ).json();
    assert.ok(track.feedbackToken);

    // UC19: Customer submits complaint linked to owned order
    const fbRes = await ctx.request(
      '/feedback',
      {
        orderCode: ownedOrder.code,
        type: 'COMPLAINT',
        content: 'Cần xác nhận lịch giao phụ kiện kèm theo đơn hàng này',
      },
      { actor: 'user', csrf: track.feedbackToken, key: false },
    );
    assert.equal(fbRes.status, 201);
    const fb = await fbRes.json();
    const fbId = fb.code.slice(2);

    // UC49: Manager selects eligible assignee, assigns, replies and resolves
    const assignees = await (
      await ctx.request('/staff/feedback/assignees', undefined, { actor: 'manager' })
    ).json();
    assert.ok(assignees.employees.length > 0);
    const assigneeId = assignees.employees[0].id;

    assert.equal(
      (
        await ctx.request(
          `/staff/feedback/${fbId}/assign`,
          { employeeId: assigneeId },
          { actor: 'manager', key: false },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await ctx.request(
          `/staff/feedback/${fbId}/messages`,
          { message: 'Cửa hàng đã kiểm tra kiện hàng và hẹn giao trong chiều nay.' },
          { actor: 'manager', key: false },
        )
      ).status,
      201,
    );
    const resolveRes = await ctx.request(
      `/staff/feedback/${fbId}/resolve`,
      { outcome: 'Đã xác nhận thời gian giao phụ kiện bổ sung cho khách hàng.' },
      { actor: 'manager', key: false },
    );
    assert.equal(resolveRes.status, 201);
    assert.equal((await resolveRes.json()).status, 'RESOLVED');

    // Further staff reply after closure is refused (409)
    assert.equal(
      (
        await ctx.request(
          `/staff/feedback/${fbId}/messages`,
          { message: 'Thử gửi tin nhắn sau khi đã đóng' },
          { actor: 'manager', key: false },
        )
      ).status,
      409,
    );

    // UC19: Customer views resolved timeline
    const custView = await (await ctx.request(`/feedback/${fbId}`, undefined, { actor: 'user' })).json();
    assert.equal(custView.status, 'RESOLVED');
    assert.ok(custView.messages.length >= 2);
  } finally {
    await ctx.app.close();
  }
});

test('WF16 IAM & audit lifecycle: UC60 onboard -> temp change -> UC46 profile -> UC61 RBAC -> UC62 lock/unlock -> UC63 reset -> UC64 metadata audit', async () => {
  const ctx = await setupWorkflowContext(['admin', 'manager', 'owner']);
  let ownerUc61Added = false;
  let customRoleId = null;

  try {
    // 1) UC60: Admin creates ordinary SALES_STAFF onboarding package -> encrypted invitation -> limited login -> change password -> FULL session
    const options = await (
      await ctx.request('/admin/staff-account-options', undefined, { actor: 'admin' })
    ).json();
    const salesRole = options.roles.find((r) => r.code === 'SALES_STAFF');
    assert.ok(salesRole?.eligible);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const staffUsername = `wf16_${suffix}`;
    const staffEmail = `${staffUsername}@example.test`;

    const onboardRes = await ctx.request(
      '/admin/users',
      {
        username: staffUsername,
        email: staffEmail,
        roleId: salesRole.id,
        expectedRoleRevision: options.revision,
        employeeCode: `WF16-${suffix}`,
        department: 'Kinh doanh WF16',
        reason: 'Tạo nhân sự mới quy trình WF16',
      },
      { actor: 'admin' },
    );
    assert.equal(onboardRes.status, 201);
    const onboarded = await onboardRes.json();

    const invRow = (
      await ctx.db.query('SELECT body FROM notifications WHERE id = $1', [onboarded.invitationId])
    ).rows[0];
    const tempSecret = notificationText(invRow.body).split('\n')[1].split(': ')[1];
    const tempSession = await ctx.loginAs(staffUsername, tempSecret);
    assert.equal(tempSession.sessionScope, 'PASSWORD_CHANGE_ONLY');

    const staffPassword = 'Wf16Staff!9876';
    assert.equal(
      (
        await ctx.request(
          '/auth/change-password',
          { currentPassword: tempSecret, newPassword: staffPassword, confirmPassword: staffPassword },
          { cookie: tempSession.cookie, csrf: tempSession.csrfToken, key: false },
        )
      ).status,
      200,
    );
    let staffSession = await ctx.loginAs(staffUsername, staffPassword);
    assert.equal(staffSession.sessionScope, 'FULL');

    // 2) UC46: Manager edits employee department safely without changing user role/session
    const empBefore = await (
      await ctx.request(`/employees/${onboarded.employeeId}`, undefined, { actor: 'manager' })
    ).json();
    const empEditRes = await ctx.request(
      `/employees/${onboarded.employeeId}`,
      {
        employeeCode: empBefore.employeeCode,
        department: 'Bán hàng tại quầy WF16',
        status: empBefore.status,
        expectedRevision: empBefore.revision,
        reason: 'Điều chuyển bộ phận nhân sự trong WF16',
      },
      { actor: 'manager', method: 'PATCH' },
    );
    assert.equal(empEditRes.status, 200);

    // 3) UC61: Isolated custom role RBAC change -> Owner (temp UC61 restored in finally) approves -> Admin applies -> revokes affected user session
    const graphMeta = await (await ctx.request('/admin/rbac', undefined, { actor: 'admin' })).json();
    const uc61Perm = graphMeta.permissions.find((p) => p.code === 'UC61');
    const uc21Perm = graphMeta.permissions.find((p) => p.code === 'UC21');
    const uc20Perm = graphMeta.permissions.find((p) => p.code === 'UC20');
    const ownerRole = graphMeta.roles.find((r) => r.code === 'OWNER');
    const acctUserRole = graphMeta.roles.find((r) => r.code === 'ACCOUNT_USER');

    const roleClient = await ctx.db.acquireClient();
    try {
      await roleClient.query('BEGIN');
      await roleClient.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
      ownerUc61Added = Boolean(
        (
          await roleClient.query(
            'INSERT INTO role_permissions(role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING role_id',
            [ownerRole.id, uc61Perm.id],
          )
        ).rowCount,
      );
      const customRoleRow = (
        await roleClient.query('INSERT INTO roles(code, name) VALUES ($1, $1) RETURNING id::text AS id', [
          `WF16_ROLE_${suffix.toUpperCase()}`,
        ])
      ).rows[0];
      customRoleId = customRoleRow.id;
      await roleClient.query('INSERT INTO role_inheritance(role_id, parent_role_id) VALUES ($1, $2)', [
        customRoleId,
        acctUserRole.id,
      ]);
      await roleClient.query('INSERT INTO role_permissions(role_id, permission_id) VALUES ($1, $2)', [
        customRoleId,
        uc20Perm.id,
      ]);
      await roleClient.query('UPDATE users SET role_id = $2 WHERE id = $1', [onboarded.id, customRoleId]);
      await roleClient.query('COMMIT');
    } catch (e) {
      await roleClient.query('ROLLBACK');
      throw e;
    } finally {
      roleClient.release();
    }

    staffSession = await ctx.loginAs(staffUsername, staffPassword);
    const freshGraph = await (await ctx.request('/admin/rbac', undefined, { actor: 'admin' })).json();
    const rbacPropRes = await ctx.request(
      '/admin/rbac/requests',
      {
        roleId: customRoleId,
        expectedRevision: freshGraph.revision,
        permissionIds: [uc21Perm.id],
        parentRoleIds: [acctUserRole.id],
        reason: 'Chuyển quyền thử nghiệm từ UC20 sang UC21 trong WF16',
      },
      { actor: 'admin' },
    );
    assert.equal(rbacPropRes.status, 201);
    const rbacProp = await rbacPropRes.json();

    assert.equal(
      (
        await ctx.request(
          `/approvals/${rbacProp.id}/decision`,
          {
            expectedVersion: rbacProp.version,
            expectedRevision: rbacProp.sourceRevision,
            decision: 'APPROVED',
            reason: 'Chủ cửa hàng duyệt thay đổi phân quyền WF16',
          },
          { actor: 'owner' },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await ctx.request(
          '/admin/rbac/apply',
          {
            requestId: rbacProp.id,
            expectedVersion: rbacProp.version,
            expectedRevision: rbacProp.sourceRevision,
            reason: 'Quản trị viên áp dụng phân quyền WF16',
          },
          { actor: 'admin' },
        )
      ).status,
      201,
    );
    assert.equal((await fetch(`${ctx.base}/auth/me`, { headers: { cookie: staffSession.cookie } })).status, 401);

    // 4) UC62: Lock -> old session revoked & login denied -> Unlock -> old session still dead
    staffSession = await ctx.loginAs(staffUsername, staffPassword);
    const userView1 = await (
      await ctx.request(`/admin/users/${onboarded.id}`, undefined, { actor: 'admin' })
    ).json();
    const lockRes = await ctx.request(
      `/admin/users/${onboarded.id}/status`,
      {
        status: 'LOCKED',
        expectedRevision: userView1.revision,
        reason: 'Khóa tạm thời để kiểm tra UC62 trong WF16',
      },
      { actor: 'admin', method: 'PATCH' },
    );
    assert.equal(lockRes.status, 200);
    assert.equal((await fetch(`${ctx.base}/auth/me`, { headers: { cookie: staffSession.cookie } })).status, 401);

    const lockedView = await (
      await ctx.request(`/admin/users/${onboarded.id}`, undefined, { actor: 'admin' })
    ).json();
    assert.equal(
      (
        await ctx.request(
          `/admin/users/${onboarded.id}/status`,
          {
            status: 'ACTIVE',
            expectedRevision: lockedView.revision,
            reason: 'Mở khóa lại sau xác minh trong WF16',
          },
          { actor: 'admin', method: 'PATCH' },
        )
      ).status,
      200,
    );
    assert.equal((await fetch(`${ctx.base}/auth/me`, { headers: { cookie: staffSession.cookie } })).status, 401);

    // 5) UC63: Operational staff password reset issues encrypted temporary credential & PASSWORD_CHANGE_ONLY scope
    const resetTarget = await (
      await ctx.request(`/admin/staff-password-resets/${onboarded.id}`, undefined, { actor: 'admin' })
    ).json();
    const resetOpRes = await ctx.request(
      `/admin/staff-password-resets/${onboarded.id}`,
      { expectedRevision: resetTarget.revision, reason: 'Cấp lại mật khẩu tạm nhân sự trong WF16' },
      { actor: 'admin' },
    );
    assert.equal(resetOpRes.status, 201);
    const resetOp = await resetOpRes.json();
    const resetNotice = (
      await ctx.db.query('SELECT body FROM notifications WHERE id = $1', [resetOp.invitationId])
    ).rows[0];
    const nextTempSecret = notificationText(resetNotice.body).split('\n')[1].split(': ')[1];
    assert.ok(nextTempSecret);
    const tempAfterReset = await ctx.loginAs(staffUsername, nextTempSecret);
    assert.equal(tempAfterReset.sessionScope, 'PASSWORD_CHANGE_ONLY');

    // 6) UC64: Metadata-only audit reader sees all lifecycle actions cleanly without credential/PII exposure
    const auditRes = await ctx.request(
      `/admin/audit-logs?entity=users&entityId=${encodeURIComponent(onboarded.id)}&limit=20`,
      undefined,
      { actor: 'admin' },
    );
    assert.equal(auditRes.status, 200);
    const auditText = await auditRes.text();
    const auditJson = JSON.parse(auditText);
    assert.ok(auditJson.rows.length >= 4);
    assert.equal(auditText.includes(tempSecret), false);
    assert.equal(auditText.includes(nextTempSecret), false);
    assert.equal(auditText.includes('beforeJson'), false);
    assert.equal(auditText.includes('afterJson'), false);
  } finally {
    if (ownerUc61Added) {
      const cleanupClient = await ctx.db.acquireClient();
      try {
        await cleanupClient.query('BEGIN');
        await cleanupClient.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
        await cleanupClient.query(
          `DELETE FROM role_permissions
           WHERE role_id = (SELECT id FROM roles WHERE code = 'OWNER')
             AND permission_id = (SELECT id FROM permissions WHERE code = 'UC61')`,
        );
        await cleanupClient.query('COMMIT');
      } finally {
        cleanupClient.release();
      }
    }
    await ctx.app.close();
  }
});
