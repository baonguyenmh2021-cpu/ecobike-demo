import {requestJson} from '../../services/http-client';
export type AuditFilters={actor:string;action:string;entity:string;entityId:string;from:string;to:string;page:number;limit:number};
export type AuditRow={id:string;actorId:string|null;action:string|null;entity:string|null;entityId:string|null;occurredAt:string;metadataRedacted:boolean;payloadHidden:boolean};
export type AuditResult={rows:AuditRow[];total:number;filters:AuditFilters;asOf:string;timeZone:string;redaction:'METADATA_ONLY';options:{actions:string[];entities:string[]}};
export function auditLogs(query:URLSearchParams){return requestJson<AuditResult>('/admin/audit-logs?'+query.toString());}
