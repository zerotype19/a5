import { randomUUID } from 'node:crypto';
import type { D1Database, D1Value } from '../types.ts';
export type Args = Record<string, unknown>;
export type SQL = { sql: string; params: unknown[] };
export type Check = SQL & { code: string };
export class RpcFailure extends Error { readonly code:string; constructor(code: string) { super(code); this.code=code; } }
export function fail(code: string): never { throw new RpcFailure(code); }
export const id = () => randomUUID();
export const stamp = () => new Date().toISOString().replace('Z', '000Z');
/** A revision must change even when two updates occur inside one clock millisecond. */
export function stampAfter(previous:unknown):string {const now=stamp();const old=Date.parse(typeof previous==='string'?previous:'');return Number.isFinite(old)&&old>=Date.parse(now)?new Date(old+1).toISOString().replace('Z','000Z'):now;}
export const text = (value: unknown) => typeof value === 'string' ? value : '';
export const nullable = (value: unknown) => text(value).trim() || null;
export const sql = (query: string, ...params: unknown[]): SQL => ({sql:query,params});
export const check = (code: string, query: string, ...params: unknown[]): Check => ({code,sql:query,params});
export function prepared(db: D1Database, statement: SQL) { return db.prepare(statement.sql).bind(...statement.params.map((v):D1Value => { if(v==null)return null;if(typeof v==='boolean')return v?1:0;if(typeof v==='string'||typeof v==='number'||v instanceof ArrayBuffer||v instanceof Uint8Array)return v;throw new Error('Unsupported SQL parameter'); })); }
export async function rows<T = Record<string, unknown>>(db: D1Database, statement: SQL): Promise<T[]> { return (await prepared(db,statement).all<T>()).results ?? []; }
export async function one<T = Record<string, unknown>>(db: D1Database, statement: SQL): Promise<T | null> { return (await rows<T>(db,statement))[0] ?? null; }
export const activeActor = (actor: unknown) => check('forbidden','EXISTS(SELECT 1 FROM admin_users WHERE user_id=? AND active=1)',actor ?? null);
export const leadExists = (lead: unknown) => check('lead_not_found','EXISTS(SELECT 1 FROM leads WHERE id=?)',lead ?? null);
export const ok = (extra: Record<string, unknown> = {}) => [{ok:true,error_code:null,...extra}];
export const isEmail = (value: unknown) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(value));
export const isUuid = (value:unknown) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text(value));
/** Column expressions are module literals, never caller input. Matches the existing one-@/nonspace email check. */
export function emailPredicate(column:string,trim=false):string {const e=trim?`trim(${column})`:column;return `${e} IS NOT NULL AND instr(${e},'@')>1 AND instr(substr(${e},instr(${e},'@')+1),'@')=0 AND instr(substr(substr(${e},instr(${e},'@')+1),2,length(substr(${e},instr(${e},'@')+1))-2),'.')>0 AND ${e} NOT GLOB ('*['||char(9)||char(10)||char(11)||char(12)||char(13)||' '||']*')`; }
export const isHash = (value: unknown) => /^[0-9a-f]{64}$/.test(text(value));
export function requireText(value: unknown, code: string, max = 2000): string { const s=text(value).trim(); if(!s || s.length>max)fail(code); return s; }
async function rejected(db:D1Database, checks:Check[]):Promise<string|null> {
 if(!checks.length)return null;
 const results=await db.batch(checks.map(c=>prepared(db,sql(`SELECT CASE WHEN (${c.sql}) THEN 1 ELSE 0 END AS valid`,...c.params))));
 return checks.find((_,i)=>Number(results[i]?.results?.[0]?.valid)!==1)?.code ?? null;
}
/** All checks are repeated inside the same transaction as every write. Preflight is only for useful errors. */
export async function atomic(db:D1Database, checks:Check[], writes:SQL[], read?:SQL):Promise<Record<string,unknown>[]> {
 const preflight=await rejected(db,checks); if(preflight)fail(preflight);
 const guard=id();
 const guards=checks.map((c,i)=>sql(`INSERT INTO _transaction_guards(id,success) SELECT ?,CASE WHEN (${c.sql}) THEN 1 ELSE 0 END`,`${guard}:${i}`,...c.params));
 const statements=[...guards,...writes,...(read?[read]:[]),sql('DELETE FROM _transaction_guards WHERE id GLOB ?',`${guard}:*`)];
 try { const result=await db.batch(statements.map(s=>prepared(db,s)));return read ? result[guards.length+writes.length]?.results ?? [] : []; }
 catch(error) { const code=await rejected(db,checks); if(code)fail(code); throw error; }
}
export function event(lead:unknown, from:unknown, to:unknown, type:string, actor:unknown, note:unknown, now:string):SQL {
 return sql('INSERT INTO lead_status_events(id,lead_id,from_status,to_status,event_type,occurred_at,note,actor_user_id) VALUES(?,?,?,?,?,?,?,?)',id(),lead,from??null,to,type,now,note??null,actor??null);
}
export function sameLeadEvent(lead:unknown,type:string,actor:unknown,note:unknown,now:string):SQL {
 return sql('INSERT INTO lead_status_events(id,lead_id,from_status,to_status,event_type,occurred_at,note,actor_user_id) SELECT ?,id,status,status,?,?,?,? FROM leads WHERE id=?',id(),type,now,note??null,actor??null,lead);
}
