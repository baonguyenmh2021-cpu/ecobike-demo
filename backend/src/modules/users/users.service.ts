import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {RBAC_GRAPH_LOCK_KEY} from '../rbac/rbac.service';
import {AccountStatusDto} from './users.dto';
import {ADMIN_STATUS_LOCK_KEY,Account,UsersRepository} from './users.repository';

const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function assertAccountTransition(actor:string,target:Account,status:string,otherAdmins:number) {
  if(!['ACTIVE','LOCKED'].includes(target.status))throw new ConflictException('Chỉ khóa tài khoản ACTIVE hoặc mở tài khoản LOCKED; không kích hoạt trạng thái khác.');
  if(target.status===status)throw new ConflictException('Tài khoản đã ở trạng thái yêu cầu.');
  if(status==='LOCKED'&&actor===target.id)throw new ConflictException('Không được tự khóa tài khoản.');
  if(status==='LOCKED'&&target.role==='ADMIN'&&otherAdmins<1)throw new ConflictException('Không được khóa quản trị viên cuối cùng.');
}

@Injectable()
export class UsersService {
  constructor(private readonly tx:TransactionService,private readonly repository:UsersRepository,private readonly sessions:SessionService){}
  isAdministratorOnClient(c:PoolClient,id:string){return this.repository.isAdministrator(c,id);}
  lockForRbacOnClient(c:PoolClient){return this.repository.lockForRbac(c);}
  rbacActorOnClient(c:PoolClient,id:string){return this.repository.rbacActor(c,id);}
  private async authorize(c:PoolClient,actor:string,token:string|null) {
    await this.sessions.requirePermissionOnClient(c,token,actor,'UC62');
    if(!await this.repository.isAdministrator(c,actor))throw new ForbiddenException('Chỉ Quản trị viên có quyền UC62 được quản lý trạng thái tài khoản.');
  }
  private read<T>(actor:string,token:string|null,work:(c:PoolClient)=>Promise<T>) {
    return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.authorize(c,actor,token);return work(c);});
  }
  private async current(c:PoolClient,id:string) {
    const account=await this.repository.account(c,id);
    if(!account)throw new NotFoundException('Không tìm thấy tài khoản.');
    return {...account,revision:digest({account,key:await this.repository.latestMarker(c,id)})};
  }
  list(actor:string,token:string|null,q:string,status:string,page:number) {
    return this.read(actor,token,c=>this.repository.list(c,q,status,page));
  }
  detail(actor:string,token:string|null,id:string) {
    return this.read(actor,token,async c=>{
      const account=await this.current(c,id),otherAdmins=await this.repository.otherActiveAdmins(c,id);
      return {...account,profile:await this.repository.workingProfile(c,id),
        canLock:account.status==='ACTIVE'&&id!==actor&&(account.role!=='ADMIN'||otherAdmins>0),
        canUnlock:account.status==='LOCKED'};
    });
  }
  change(actor:string,token:string|null,id:string,input:AccountStatusDto,key:string) {
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const reason=typeof input.reason==='string'?input.reason.trim():'';
    if(reason.length<5||reason.length>500||/[\x00-\x1f\x7f]/.test(reason)||!['ACTIVE','LOCKED'].includes(input.status))throw new BadRequestException('Trạng thái hoặc lý do không hợp lệ.');
    const payload={id,status:input.status,expectedRevision:input.expectedRevision,reason},operationKey='UC62:'+key.toLowerCase(),fingerprint=digest({actor,payload});
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
      await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[ADMIN_STATUS_LOCK_KEY]);
      await this.repository.lockAccounts(c,actor,id);
      await this.authorize(c,actor,token);
      const prior=await this.repository.previous(c,operationKey);
      if(prior){if(prior.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng cho yêu cầu khác.');return prior.result;}
      const before=await this.current(c,id);
      if(before.revision!==input.expectedRevision)throw new ConflictException('Tài khoản đã thay đổi; tải lại trước khi thao tác.');
      assertAccountTransition(actor,before,input.status,await this.repository.otherActiveAdmins(c,id));
      await this.repository.setStatus(c,id,input.status);
      if(input.status==='LOCKED')await this.sessions.revokeForAccountLock(c,id);
      const {revision:_oldRevision,...oldAccount}=before,account={...oldAccount,status:input.status};
      const result={...account,revision:digest({account,key:operationKey})};
      await this.repository.audit(c,actor,id,before,{operationKey,fingerprint,payload,result});
      return result;
    });
  }
}
