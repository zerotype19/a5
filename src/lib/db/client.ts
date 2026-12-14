/* eslint-disable @typescript-eslint/no-explicit-any -- Dynamic, validated relational projections preserve existing domain call-site shapes. */
import {getCloudflareEnv} from '../cloudflare/context.ts';
import {TABLE_COLUMNS} from './d1-schema.ts';
import type {D1Database,D1Value,DatabaseResult} from './types.ts';
import {executeRpc} from './rpc.ts';

type Row=Record<string,any>;
type Relation={table:string;parent:string;foreign:string;many:boolean};
const RELATIONS:Record<string,Record<string,Relation>>={
 leads:{customers:{table:'customers',parent:'customer_id',foreign:'id',many:false},lead_acquisition:{table:'lead_acquisition',parent:'id',foreign:'lead_id',many:false}},
 vendors:{vendor_services:{table:'vendor_services',parent:'id',foreign:'vendor_id',many:true},vendor_locations:{table:'vendor_locations',parent:'id',foreign:'vendor_id',many:true}},
 lead_assignments:{vendors:{table:'vendors',parent:'vendor_id',foreign:'id',many:false}},
 content_sources:{sources:{table:'sources',parent:'source_id',foreign:'id',many:false}},
 lead_notification_outbox:{leads:{table:'leads',parent:'lead_id',foreign:'id',many:false}},
 network_reports:{lead_assignments:{table:'lead_assignments',parent:'assignment_id',foreign:'id',many:false}},
 vendor_progress_reports:{lead_assignments:{table:'lead_assignments',parent:'assignment_id',foreign:'id',many:false}},
};
const PUBLIC_TABLES=new Set(['content_pages','problems','problem_services','sources','content_sources','content_relationships']);
const quote=(name:string)=>`"${name}"`;
function col(table:string,column:string){if(!TABLE_COLUMNS[table]?.[column])throw Error('database_unknown_column');return quote(column);}
function splitFields(s:string):string[]{let depth=0,start=0;const result:string[]=[];for(let i=0;i<s.length;i++){if(s[i]==='(')depth++;else if(s[i]===')')depth--;else if(s[i]===','&&depth===0){result.push(s.slice(start,i).trim());start=i+1;}if(depth<0)throw Error('database_invalid_projection');}if(depth)throw Error('database_invalid_projection');result.push(s.slice(start).trim());return result;}
function publicPredicate(table:string,alias:string):string{
 if(table==='content_pages')return `${alias}.status='PUBLISHED'`;
 if(table==='content_sources')return `EXISTS(SELECT 1 FROM content_pages p WHERE p.id=${alias}.content_page_id AND p.status='PUBLISHED')`;
 if(table==='content_relationships')return `EXISTS(SELECT 1 FROM content_pages p WHERE p.id=${alias}.from_page_id AND p.status='PUBLISHED') AND EXISTS(SELECT 1 FROM content_pages p WHERE p.id=${alias}.to_page_id AND p.status='PUBLISHED')`;
 return '1=1';
}
function projection(table:string,alias:string,fields:string,publicOnly:boolean):{sql:string;joins:string[]}{
 const parts:string[]=[],joins:string[]=[];
 for(const field of splitFields(fields)){
  if(field==='*'){for(const key of Object.keys(TABLE_COLUMNS[table]))parts.push(`'${key}',${valueSql(table,alias,key)}`);continue;}
  const relation=/^(\w+)(!inner)?\((.*)\)$/.exec(field);
  if(relation){const [,name,inner,nested]=relation;const rel=RELATIONS[table]?.[name];if(!rel)throw Error('database_unknown_relation');const child=`${alias}_${name}`;const childProjection=projection(rel.table,child,nested,publicOnly);const where=[`${child}.${col(rel.table,rel.foreign)}=${alias}.${col(table,rel.parent)}`,...childProjection.joins,publicOnly?publicPredicate(rel.table,child):'1=1'].join(' AND ');const obj=`json_object(${childProjection.sql})`;
   parts.push(`'${name}',json((SELECT ${rel.many?`coalesce(json_group_array(${obj}),'[]')`:obj} FROM ${quote(rel.table)} ${child} WHERE ${where}${rel.many?'':' LIMIT 1'}))`);
   if(inner)joins.push(`EXISTS(SELECT 1 FROM ${quote(rel.table)} ${child} WHERE ${where})`);continue;
  }
  parts.push(`'${field}',${valueSql(table,alias,field)}`);
 }
 return {sql:parts.join(','),joins};
}
function valueSql(table:string,alias:string,key:string){const c=`${alias}.${col(table,key)}`;return ['json','jsonb'].includes(TABLE_COLUMNS[table][key])?`json(${c})`:c;}
function decode(table:string,row:Row):Row{for(const [key,value]of Object.entries(row)){const rel=RELATIONS[table]?.[key];if(rel&&value!=null)row[key]=Array.isArray(value)?value.map(v=>decode(rel.table,v)):decode(rel.table,value);else if(TABLE_COLUMNS[table]?.[key]==='boolean'&&value!=null)row[key]=!!value;else if(TABLE_COLUMNS[table]?.[key]==='numeric'&&value!=null)row[key]=Number(value);}return row;}
function encode(table:string,key:string,value:unknown):D1Value{col(table,key);if(value==null)return null;const type=TABLE_COLUMNS[table][key];if(type==='boolean')return value?1:0;if(['json','jsonb'].includes(type))return JSON.stringify(value);if(type==='timestamp with time zone'&&typeof value==='string'){const match=value.match(/^(.*T\d\d:\d\d:\d\d)\.(\d{1,6})Z$/);if(match)return `${match[1]}.${match[2].padEnd(6,'0')}Z`;}
 if(typeof value==='string'||typeof value==='number')return value;throw Error('database_invalid_value');}
function dbError(error:unknown){const message=error instanceof Error?error.message:'database_failure';return {code:/UNIQUE constraint failed/.test(message)?'23505':/FOREIGN KEY constraint failed/.test(message)?'23503':'database_failure',message};}
export class DatabaseQuery<T=any[]> implements PromiseLike<DatabaseResult<T>>{
 private fields='*';private filters:{column:string;op:string;value:unknown}[]=[];private orders:{column:string;ascending:boolean}[]=[];private take?:number;private offset=0;private cardinality:'many'|'single'|'maybe'='many';private countExact=false;private head=false;private mutation?:{kind:'insert'|'update';values:Row};private returning=false;
 private db:D1Database; private table:string; private publicOnly:boolean;
 constructor(db:D1Database,table:string,publicOnly=false){this.db=db;this.table=table;this.publicOnly=publicOnly;if(!TABLE_COLUMNS[table]||(publicOnly&&!PUBLIC_TABLES.has(table)))throw Error('database_forbidden_table');}
 select(fields='*',options?:{count?:'exact';head?:boolean}){this.fields=fields;this.returning=!!this.mutation;this.countExact=options?.count==='exact';this.head=options?.head??false;return this;}
 eq(column:string,value:unknown){return this.filter(column,'=',value);}neq(column:string,value:unknown){return this.filter(column,'<>',value);}gte(column:string,value:unknown){return this.filter(column,'>=',value);}lte(column:string,value:unknown){return this.filter(column,'<=',value);}is(column:string,value:null|boolean){return this.filter(column,'IS',value);}in(column:string,value:unknown[]){return this.filter(column,'IN',value);}
 private filter(column:string,op:string,value:unknown){this.filters.push({column,op,value});return this;}
 order(column:string,options?:{ascending?:boolean}){this.orders.push({column,ascending:options?.ascending!==false});return this;}range(from:number,to:number){this.offset=from;this.take=Math.max(0,to-from+1);return this;}limit(n:number){this.take=n;return this;}single():DatabaseQuery<any>{this.cardinality='single';return this as unknown as DatabaseQuery<any>;}maybeSingle():DatabaseQuery<any>{this.cardinality='maybe';return this as unknown as DatabaseQuery<any>;}
 insert(values:Row){if(this.publicOnly||this.table!=='project_photos')throw Error('database_write_not_allowed');this.mutation={kind:'insert',values};return this;}
 update(values:Row){if(this.publicOnly||this.table!=='lead_notification_outbox')throw Error('database_write_not_allowed');this.mutation={kind:'update',values};return this;}
 private where(alias:string,bind:D1Value[]){const conditions=this.filters.map(f=>{const path=f.column.split('.');let table=this.table,field=path[0],target=alias,rel:Relation|undefined;
  if(path.length===2){rel=RELATIONS[table]?.[path[0]];if(!rel)throw Error('database_unknown_relation');table=rel.table;field=path[1];target=`${alias}_${path[0]}`;}else if(path.length!==1)throw Error('database_invalid_column');
  const column=`${target}.${col(table,field)}`;let condition:string;
  if(f.op==='IN'){if(!Array.isArray(f.value))throw Error('database_invalid_filter');bind.push(JSON.stringify(f.value.map(v=>encode(table,field,v))));condition=`${column} IN (SELECT value FROM json_each(?))`;}
  else if(f.op==='IS'&&f.value===null)condition=`${column} IS NULL`;
  else{bind.push(encode(table,field,f.value));condition=`${column} ${f.op} ?`;}
  return rel?`EXISTS(SELECT 1 FROM ${quote(table)} ${target} WHERE ${target}.${col(table,rel.foreign)}=${alias}.${col(this.table,rel.parent)} AND ${condition})`:condition;
 });if(this.publicOnly)conditions.push(publicPredicate(this.table,alias));return conditions;}
 private async execute():Promise<DatabaseResult<any>>{try{
  const bind:D1Value[]=[],alias='t';const p=projection(this.table,alias,this.fields,this.publicOnly);const where=[...this.where(alias,bind),...p.joins];let rows:Row[]=[],count:number|undefined;
  if(this.mutation){if(splitFields(this.fields).some(field=>field.includes('(')))throw Error('database_mutation_relation_not_supported');if(getCloudflareEnv().A5_WRITE_FREEZE==='true')throw Error('writes_paused');const values={...this.mutation.values};if(this.mutation.kind==='insert'&&TABLE_COLUMNS[this.table].id&&!values.id)values.id=crypto.randomUUID();const keys=Object.keys(values);const args=keys.map(k=>encode(this.table,k,values[k]));let sql:string;
   if(this.mutation.kind==='insert')sql=`INSERT INTO ${quote(this.table)} (${keys.map(k=>col(this.table,k)).join(',')}) VALUES (${keys.map(()=>'?').join(',')}) RETURNING *`;
   else{if(!this.filters.length)throw Error('database_update_requires_filter');sql=`UPDATE ${quote(this.table)} AS t SET ${keys.map(k=>`${col(this.table,k)}=?`).join(',')} WHERE ${where.join(' AND ')} RETURNING *`;args.push(...bind);}
   const result=await this.db.prepare(sql).bind(...args).all<Row>();rows=result.results.map(row=>{for(const[k,v]of Object.entries(row))if(['json','jsonb'].includes(TABLE_COLUMNS[this.table][k])&&typeof v==='string')row[k]=JSON.parse(v);return decode(this.table,row);});if(!this.returning)return {data:null,error:null};const selected=splitFields(this.fields);if(!selected.includes('*'))rows=rows.map(row=>Object.fromEntries(selected.map(key=>[key,row[key]])));
  }else{
   const tail=`FROM ${quote(this.table)} ${alias}${where.length?' WHERE '+where.join(' AND '):''}`;
   if(this.countExact)count=(await this.db.prepare(`SELECT COUNT(*) AS n ${tail}`).bind(...bind).first<{n:number}>())?.n??0;
   if(!this.head){let sql=`SELECT json_object(${p.sql}) AS row ${tail}`;if(this.orders.length)sql+=' ORDER BY '+this.orders.map(o=>`${alias}.${col(this.table,o.column)} ${o.ascending?'ASC':'DESC'}`).join(',');if(this.take!==undefined){if(!Number.isSafeInteger(this.take)||this.take<0||!Number.isSafeInteger(this.offset)||this.offset<0)throw Error('database_invalid_limit');sql+=' LIMIT ? OFFSET ?';bind.push(this.take,this.offset);}
    rows=(await this.db.prepare(sql).bind(...bind).all<{row:string}>()).results.map(r=>decode(this.table,JSON.parse(r.row)));
   }
  }
  if(this.head)return {data:null,error:null,count};if(this.cardinality!=='many'){if(rows.length>1||(this.cardinality==='single'&&rows.length!==1))return {data:null,error:{code:'PGRST116',message:'Expected one row'},count};return {data:rows[0]??null,error:null,count};}return {data:rows,error:null,count};
 }catch(error){return {data:null,error:dbError(error)};}}
 then<TResult1=DatabaseResult<T>,TResult2=never>(onfulfilled?:((value:DatabaseResult<T>)=>TResult1|PromiseLike<TResult1>)|null,onrejected?:((reason:any)=>TResult2|PromiseLike<TResult2>)|null):PromiseLike<TResult1|TResult2>{return this.execute().then(onfulfilled,onrejected);}
}
export function createDatabase(db:D1Database,publicOnly=false){return {from:(table:string)=>new DatabaseQuery(db,table,publicOnly),rpc:async(name:string,args:Record<string,unknown>={})=>{if(publicOnly)throw Error('database_public_write_forbidden');if(getCloudflareEnv().A5_WRITE_FREEZE==='true')return {data:null,error:{code:'writes_paused',message:'Requests are temporarily paused for maintenance.'}};return executeRpc(db,name,args);}};}
export function getDatabase(){const db=getCloudflareEnv().DB;if(!db)throw Error('database_binding_missing');return createDatabase(db);}
export function getPublicDatabase(){const db=getCloudflareEnv().DB;return db?createDatabase(db,true):null;}
