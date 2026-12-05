export type ReviewRole = {id:string;code:string;name:string;isAbstract:boolean};
export type ReviewPermission = {id:string;code:string;module:string;action:string};
export type Inheritance = {roleId:string;parentRoleId:string};
export type Grant = {roleId:string;permissionId:string};

// Iterative closure terminates even for malformed legacy cycles and diamond graphs.
// These diagnostics describe stored data; this reader never repairs the graph.
export function reviewGraph(roles:ReviewRole[],permissions:ReviewPermission[],edges:Inheritance[],grants:Grant[]) {
  const parents=new Map(roles.map(r=>[r.id,[] as string[]]));
  const direct=new Map(roles.map(r=>[r.id,new Set<string>()]));
  for(const e of edges)parents.get(e.roleId)!.push(e.parentRoleId);
  for(const g of grants)direct.get(g.roleId)!.add(g.permissionId);
  const closure=new Map<string,Set<string>>();
  for(const role of roles){
    const seen=new Set<string>(),pending=[...parents.get(role.id)!];
    while(pending.length){const id=pending.pop()!;if(seen.has(id))continue;seen.add(id);pending.push(...parents.get(id)!);}
    closure.set(role.id,seen);
  }
  const cycleRoleIds=roles.filter(r=>closure.get(r.id)!.has(r.id)).map(r=>r.id);
  return {
    roles:roles.map(role=>{
      const ancestors=closure.get(role.id)!;
      const sources=new Map<string,string[]>();
      for(const source of roles){
        if(source.id!==role.id&&!ancestors.has(source.id))continue;
        for(const permissionId of direct.get(source.id)!){
          const ids=sources.get(permissionId)??[];ids.push(source.id);sources.set(permissionId,ids);
        }
      }
      return {...role,parentRoleIds:parents.get(role.id)!,ancestorRoleIds:roles.filter(r=>r.id!==role.id&&ancestors.has(r.id)).map(r=>r.id),
        directPermissionIds:permissions.filter(p=>direct.get(role.id)!.has(p.id)).map(p=>p.id),
        effectivePermissions:permissions.flatMap(p=>{
          const sourceRoleIds=sources.get(p.id)??[];
          return sourceRoleIds.length?[{permissionId:p.id,code:p.code,sourceRoleIds}]:[];
        }),affectedByCycle:cycleRoleIds.some(id=>id===role.id||ancestors.has(id))};
    }),permissions,inheritance:edges,diagnostics:{cycleRoleIds,hasCycles:cycleRoleIds.length>0}
  };
}
