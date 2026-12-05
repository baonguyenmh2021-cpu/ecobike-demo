import {ConflictException,Injectable,ServiceUnavailableException} from '@nestjs/common';
import {randomBytes} from 'node:crypto';
import type {PoolClient} from 'pg';
import {PasswordHashService} from './password-hash.service';
import {encryptNotification} from './otp-crypto';
@Injectable()
export class StaffCredentialsService {
 constructor(private readonly passwords:PasswordHashService){}
 async policy(c:PoolClient,lock=false){
  const row=(await c.query(`SELECT setting_value FROM system_settings WHERE setting_key='TEMP_PASSWORD_HOURS'${lock?' FOR SHARE':''}`)).rows[0];
  const hours=Number(row?.setting_value),ready=Number.isSafeInteger(hours)&&hours>=1&&hours<=8760;
  return {ready,hours:ready?hours:null,encryptionReady:(process.env.OTP_SECRET?.length??0)>=32};
 }
 async prepare(c:PoolClient,username:string){
  const policy=await this.policy(c,true);
  if(!policy.ready)throw new ConflictException('TEMP_PASSWORD_POLICY_INVALID: Chưa có thời hạn mật khẩu tạm hợp lệ.');
  if(!policy.encryptionReady)throw new ServiceUnavailableException('Chưa cấu hình mã hóa thông tin đăng nhập.');
  const password='T!a9'+randomBytes(24).toString('base64url'),passwordHash=await this.passwords.hash(password);
  const expiresAt=(await c.query('SELECT clock_timestamp()+($1::int*interval \'1 hour\') AS at',[policy.hours])).rows[0].at as Date;
  const encryptedMessage=encryptNotification(`Tài khoản nhân sự EcoBike: ${username}\nMật khẩu tạm: ${password}\nHết hạn: ${expiresAt.toISOString()}\nChỉ dùng để đăng nhập và đổi mật khẩu. Không chia sẻ thông tin này.`);
  return {passwordHash,expiresAt,encryptedMessage};
 }
}
