/** Minimal native Cloudflare binding contracts; no browser credentials or SDK. */
export type D1Value = string | number | null | ArrayBuffer | Uint8Array;
export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: { changes?: number; last_row_id?: number; duration?: number; [key: string]: unknown };
  error?: string;
}
export interface D1PreparedStatement {
  bind(...values: D1Value[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{count: number; duration: number}>;
}
export type DatabaseError = {code?: string; message: string};
export type DatabaseResult<T> = {data: T | null; error: DatabaseError | null; count?: number | null};
export interface R2ObjectBody {
  key: string; size: number; etag: string; httpEtag: string;
  body: ReadableStream<Uint8Array>;
  httpMetadata?: {contentType?: string; cacheControl?: string};
  customMetadata?: Record<string,string>;
  writeHttpMetadata(headers: Headers): void;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<Omit<R2ObjectBody, 'body'|'arrayBuffer'> | null>;
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream | string, options?: {httpMetadata?: {contentType?: string; cacheControl?: string}; customMetadata?: Record<string,string>; onlyIf?: {etagDoesNotMatch?: string}}): Promise<unknown>;
  delete(key: string | string[]): Promise<void>;
}
