import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import type {D1Database,D1PreparedStatement,D1Result,D1Value} from '../../src/lib/db/types.ts';
type NativeStatement={all(...values:D1Value[]):Record<string,unknown>[];run(...values:D1Value[]):{changes:number|bigint;lastInsertRowid:number|bigint}};
type NativeDB={prepare(query:string):NativeStatement;exec(query:string):void;close():void};
const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite') as {DatabaseSync:new(path:string)=>NativeDB};
export class SQLiteD1 implements D1Database {
 readonly native:NativeDB;
 beforeBatch?: (queries:string[])=>void;
 constructor(){this.native=new DatabaseSync(':memory:');this.native.exec('PRAGMA foreign_keys=ON');}
 prepare(query:string):D1PreparedStatement {return new Statement(this,query,[]);}
 async batch<T=Record<string,unknown>>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]> {
  this.beforeBatch?.(statements.map(s=>(s as Statement).query));
  this.native.exec('BEGIN IMMEDIATE');
  try {const out=statements.map(s=>(s as Statement).execute<T>());this.native.exec('COMMIT');return out;}catch(error){this.native.exec('ROLLBACK');throw error;}
 }
 async exec(query:string){this.native.exec(query);return {count:1,duration:0};}
 close(){this.native.close();}
}
class Statement implements D1PreparedStatement {
 readonly db:SQLiteD1;readonly query:string;readonly values:D1Value[];
 constructor(db:SQLiteD1,query:string,values:D1Value[]){this.db=db;this.query=query;this.values=values;}
 bind(...values:D1Value[]){return new Statement(this.db,this.query,values);}
 execute<T>():D1Result<T>{const rows=this.db.native.prepare(this.query).all(...this.values);return {results:rows as T[],success:true,meta:{changes:Number(this.db.native.prepare('SELECT changes() AS n').all()[0].n)}};}
 async all<T=Record<string,unknown>>(){return this.execute<T>();}
 async run<T=Record<string,unknown>>(){return this.execute<T>();}
 async first<T=Record<string,unknown>>(column?:string):Promise<T|null>{const row=this.execute<Record<string,unknown>>().results[0];return (row?(column?row[column]:row):null) as T|null;}
}
export function migrationDB(){const db=new SQLiteD1();for(const name of ['0001_initial.sql','0002_operational_guards.sql'])db.native.exec(readFileSync(new URL(`../../migrations/d1/${name}`,import.meta.url),'utf8'));return db;}
