import {ForbiddenException,Injectable} from '@nestjs/common';
import {graphHash,readGraph} from './rbac-graph';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {UsersService} from '../users/users.service';
import {reviewGraph} from './rbac-review';

@Injectable()
export class RbacReviewService {
  constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly users:UsersService){}
  read(actor:string,token:string|null){
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const asOf=(await c.query('SELECT clock_timestamp() AS "asOf"')).rows[0].asOf;
      await this.sessions.requirePermissionOnClient(c,token,actor,'UC61');
      if(!await this.users.isAdministratorOnClient(c,actor))throw new ForbiddenException('Chỉ Quản trị viên có quyền UC61 được xem cấu hình phân quyền.');
      const graph=await readGraph(c);
      return {...reviewGraph(graph.roles,graph.permissions,graph.inheritance,graph.grants),revision:graphHash(graph),asOf,mode:'READ_ONLY' as const};
    });
  }
}
