import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ReviewRole,ReviewPermission,Inheritance,Grant} from './rbac-review';
export const graphHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function proofHash(value:unknown):string {
 const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
 return graphHash(canonical(JSON.parse(JSON.stringify(value))));
}
export type Graph={roles:ReviewRole[];permissions:ReviewPermission[];inheritance:Inheritance[];grants:Grant[];generation:string};
export async function readGraph(c:PoolClient):Promise<Graph>{
 const roles=(await c.query<ReviewRole>('SELECT r.id::text AS id,r.code,r.name,r.is_abstract AS "isAbstract" FROM roles r ORDER BY r.id')).rows;
 const permissions=(await c.query<ReviewPermission>('SELECT p.id::text AS id,p.code,p.module,p.action FROM permissions p ORDER BY p.id')).rows;
 const inheritance=(await c.query<Inheritance>('SELECT ri.role_id::text AS "roleId",ri.parent_role_id::text AS "parentRoleId" FROM role_inheritance ri ORDER BY ri.role_id,ri.parent_role_id')).rows;
 const grants=(await c.query<Grant>('SELECT rp.role_id::text AS "roleId",rp.permission_id::text AS "permissionId" FROM role_permissions rp ORDER BY rp.role_id,rp.permission_id')).rows;
 const generation=(await c.query("SELECT a.id::text AS id FROM audit_logs a WHERE a.action='RBAC_APPLIED' AND a.entity='approval_requests' ORDER BY a.id DESC LIMIT 1")).rows[0]?.id??'0';
 return {roles,permissions,inheritance,grants,generation};
}
