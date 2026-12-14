/** EcoBike demo HTTPS mail relay. Review before deploying on the sender's account.
 * Script property ECOBIKE_MAIL_SECRET must match the backend (32+ characters).
 * Deploy as yourself; anonymous endpoint requests still require a valid HMAC.
 * Never log the request, signature, email text, recipient or secret.
 */
function doPost(event) {
  function reply(value) {
    return ContentService.createTextOutput(JSON.stringify(value))
      .setMimeType(ContentService.MimeType.JSON);
  }
  try {
    var raw = event && event.postData && event.postData.contents;
    if (!raw || raw.length > 70000) return reply({accepted:false});
    var input = JSON.parse(raw);
    if (typeof input.payload !== 'string' || typeof input.signature !== 'string' ||
        input.payload.length > 60000) return reply({accepted:false});
    var secret = PropertiesService.getScriptProperties().getProperty('ECOBIKE_MAIL_SECRET');
    if (!secret || secret.length < 32) return reply({accepted:false});
    var expected = Utilities.base64EncodeWebSafe(
      Utilities.computeHmacSha256Signature(input.payload,secret,Utilities.Charset.UTF_8))
      .replace(/=+$/,'');
    var mismatch = expected.length ^ input.signature.length;
    for (var i=0;i<expected.length;i++) mismatch |= expected.charCodeAt(i) ^ (input.signature.charCodeAt(i)||0);
    if (mismatch !== 0) return reply({accepted:false});
    var mail = JSON.parse(input.payload);
    if (typeof mail.timestamp !== 'number' || !isFinite(mail.timestamp) ||
        Math.abs(Date.now()-mail.timestamp)>300000 ||
        typeof mail.namespace !== 'string' || !/^[a-z0-9_-]{3,64}$/.test(mail.namespace) ||
        typeof mail.id !== 'string' || !/^[A-Za-z0-9:_-]{1,128}$/.test(mail.id) ||
        typeof mail.to !== 'string' || mail.to.length>254 ||
        !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(mail.to) ||
        typeof mail.subject !== 'string' || !mail.subject || mail.subject.length>200 || /[\r\n]/.test(mail.subject) ||
        typeof mail.text !== 'string' || !mail.text || mail.text.length>40000) return reply({accepted:false});
    var key = 'mail:'+mail.namespace+':'+mail.id;
    var fingerprint = Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
        JSON.stringify([mail.to,mail.subject,mail.text]),Utilities.Charset.UTF_8));
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(1000)) return reply({accepted:false});
    try {
      var cache = CacheService.getScriptCache(), previous = cache.get(key);
      if (previous && previous !== fingerprint) return reply({accepted:false});
      if (!previous) {
        if (MailApp.getRemainingDailyQuota()<1) return reply({accepted:false});
        MailApp.sendEmail({to:mail.to,subject:mail.subject,body:mail.text,name:'EcoBike'});
        cache.put(key,fingerprint,21600);
      }
      return reply({accepted:true,namespace:mail.namespace,id:mail.id});
    } finally { lock.releaseLock(); }
  } catch (ignored) { return reply({accepted:false}); }
}
