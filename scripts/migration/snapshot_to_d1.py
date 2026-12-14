#!/usr/bin/env python3
"""Validate a private PostgreSQL JSON snapshot, prove a local restore, emit D1 SQL.

No network calls. Output files contain private data and are created mode 0600.
Never writes to an existing SQLite database or silently replaces an output directory.
"""
from __future__ import annotations
import argparse
from contextlib import closing
import datetime as dt
from decimal import Decimal, InvalidOperation
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import uuid

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / 'migrations/d1/0001_initial.sql'
PUBLIC_TABLES = (
    'services','locations','customers','admin_users','leads','lead_status_events',
    'project_photos','problems','problem_services','sources','content_pages',
    'content_sources','content_relationships','lead_notes','vendors','vendor_services',
    'vendor_locations','lead_assignments','assignment_capabilities','lead_acquisition',
    'lead_notification_outbox','vendor_signups','network_invitations','network_reports',
    'network_review_events','vendor_progress_reports',
)
IMPORT_ORDER = PUBLIC_TABLES[:3] + ('admin_identities',) + PUBLIC_TABLES[3:]
BOOL_COLUMNS = {
    'admin_users': {'active'}, 'vendors': {'accepting_leads','insurance_verified'},
    'content_pages': {'indexable','ai_assisted','public_project_approved'},
    'network_reports': {'help_requested','disputed','excluded'},
}
JSON_COLUMNS = {'content_pages': {'sections'}, 'vendor_signups': {'payload'},
                'lead_acquisition': {'first_touch','last_touch'}}
DECIMAL_COLUMNS = {'estimated_project_value','actual_project_value'}
REFERENCE_IDS = {'service_id','location_id','primary_service_id','primary_location_id',
                 'primary_problem_id','problem_id','first_session_id','last_session_id'}

class SnapshotError(ValueError):
    """Safe errors identify the table/column, never print private row values."""


def canonical_json(value):
    # JSONB can contain arbitrary-precision numbers. Serialize Decimal as a JSON
    # number, never as a string or an intermediate binary float.
    if isinstance(value, Decimal):
        if not value.is_finite(): raise ValueError('Non-finite JSON number')
        return str(value)
    if isinstance(value, dict):
        return '{'+','.join(json.dumps(key,ensure_ascii=False)+':'+canonical_json(value[key]) for key in sorted(value))+'}'
    if isinstance(value, list):
        return '['+','.join(canonical_json(item) for item in value)+']'
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical_json(value).encode()).hexdigest()


def timestamp(value, label):
    if not isinstance(value, str) or not re.search(r'(Z|[+-]\d\d:\d\d)$', value):
        raise SnapshotError(f'{label}: expected timezone-aware timestamp')
    try:
        parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
        return parsed.astimezone(dt.timezone.utc).isoformat(timespec='microseconds').replace('+00:00','Z')
    except ValueError as exc:
        raise SnapshotError(f'{label}: invalid timestamp') from exc


def money(value, label):
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise SnapshotError(f'{label}: invalid fixed decimal')
    try:
        number = Decimal(str(value))
        if not number.is_finite() or abs(number) > Decimal('9999999999.99') or number != number.quantize(Decimal('.01')):
            raise SnapshotError(f'{label}: fixed decimal precision/range mismatch')
        return format(number, '.2f')
    except InvalidOperation as exc:
        raise SnapshotError(f'{label}: invalid fixed decimal') from exc


def normalize_value(table, column, value):
    label = f'{table}.{column}'
    if value is None:
        return None
    if column in BOOL_COLUMNS.get(table, set()):
        if type(value) not in (bool, int) or value not in (True,False,0,1):
            raise SnapshotError(f'{label}: expected boolean')
        return int(value)
    if column in JSON_COLUMNS.get(table, set()):
        # PostgreSQL jsonb is exported as JSON, not a JSON-encoded string. JSON strings
        # remain strings; guessing and parsing them would change the source value.
        try:
            return canonical_json(value)
        except (TypeError, ValueError) as exc:
            raise SnapshotError(f'{label}: invalid JSON') from exc
    if table == 'leads' and column in DECIMAL_COLUMNS:
        return money(value, label)
    if column.endswith('_at'):
        return timestamp(value, label)
    if column.endswith('_id') or column in {'id','submission_key'}:
        is_uuid = column not in REFERENCE_IDS and not (table in {'services','locations','problems'} and column == 'id')
        if is_uuid:
            try:
                if not isinstance(value,str): raise ValueError()
                return str(uuid.UUID(value))
            except (ValueError,AttributeError) as exc:
                raise SnapshotError(f'{label}: invalid UUID') from exc
    if isinstance(value, (dict,list,bool,Decimal,float)):
        raise SnapshotError(f'{label}: unexpected scalar type')
    if isinstance(value,str) and '\x00' in value:
        raise SnapshotError(f'{label}: embedded NUL is not supported')
    return value


def load_snapshot(path):
    # Numeric operational amounts become Decimal before conversion; JSON values use
    # normal JSON numbers so their JSONB value survives canonical encoding.
    try:
        return json.loads(Path(path).read_text(), parse_float=Decimal)
    except (ValueError,OSError) as exc:
        raise SnapshotError('Snapshot cannot be read as JSON') from exc


def schema_connection(schema_path=SCHEMA):
    conn = sqlite3.connect(':memory:')
    conn.row_factory = sqlite3.Row
    conn.executescript(Path(schema_path).read_text())
    return conn


def columns_for(conn, table):
    return [dict(r) for r in conn.execute(f'PRAGMA table_info("{table}")')]


def normalized_tables(snapshot, conn, expected_project):
    if snapshot.get('format') != 'a5-postgres-snapshot-v1':
        raise SnapshotError('Snapshot format must be a5-postgres-snapshot-v1')
    if snapshot.get('source_project_ref',snapshot.get('project')) != expected_project:
        raise SnapshotError('Source project identity mismatch')
    timestamp(snapshot.get('captured_at'), 'captured_at')
    tables = snapshot.get('tables')
    if not isinstance(tables,dict) or set(tables) != set(PUBLIC_TABLES):
        supplied = set(tables) if isinstance(tables,dict) else set()
        raise SnapshotError('Public table inventory mismatch: missing=' + ','.join(sorted(set(PUBLIC_TABLES)-supplied)) + '; unexpected=' + ','.join(sorted(supplied-set(PUBLIC_TABLES))))
    identities = snapshot.get('auth_identities')
    direct_identities = snapshot.get('admin_identities')
    if identities is not None and direct_identities is not None:
        raise SnapshotError('Provide auth_identities or admin_identities, not both')
    if direct_identities is not None:
        if not isinstance(direct_identities,list): raise SnapshotError('admin_identities must be an array')
        identities=[]
        for item in direct_identities:
            if not isinstance(item,dict) or set(item)-{'user_id','email','email_normalized','access_subject','created_at'} or not {'user_id','email'} <= set(item):
                raise SnapshotError('admin_identities has unexpected or missing columns')
            if item.get('access_subject') is not None: raise SnapshotError('Source identities cannot prebind an Access subject')
            email=item['email']
            normalized=email.strip().lower() if isinstance(email,str) else None
            if item.get('email_normalized',normalized)!=normalized: raise SnapshotError('Source identity email normalization mismatch')
            identities.append({'id':item['user_id'],'email':email,'created_at':item.get('created_at')})
    if not isinstance(identities,list):
        raise SnapshotError('auth_identities must include all source auth user IDs')
    mapped=[]
    for item in identities:
        if not isinstance(item,dict) or set(item)-{'id','email','created_at'} or not {'id','email'} <= set(item):
            raise SnapshotError('auth_identities expects only id, email and optional created_at')
        email=item['email']
        if email is not None and not isinstance(email,str):
            raise SnapshotError('auth_identities.email: expected string or null')
        mapped.append({'user_id':item['id'], 'email':email, 'email_normalized':email.strip().lower() if email is not None else None, 'access_subject':None, 'created_at':item.get('created_at')})
    supplied_tables={**tables,'admin_identities':mapped}
    result={}
    for table in IMPORT_ORDER:
        columns=columns_for(conn,table)
        names=[c['name'] for c in columns]
        primary=[c['name'] for c in sorted(columns,key=lambda c:c['pk']) if c['pk']]
        rows=supplied_tables[table]
        if not isinstance(rows,list): raise SnapshotError(f'{table}: expected row array')
        normalized=[]
        for row in rows:
            if not isinstance(row,dict) or set(row)!=set(names):
                supplied=set(row) if isinstance(row,dict) else set()
                raise SnapshotError(f'{table}: column mismatch; missing='+','.join(sorted(set(names)-supplied))+'; unexpected='+','.join(sorted(supplied-set(names))))
            normalized.append({name:normalize_value(table,name,row[name]) for name in names})
        # Sort by stable primary keys. Input order or JSON object key order never
        # affects generated SQL, checksums, or reconciliation.
        normalized.sort(key=lambda row:tuple(str(row[c]) for c in primary))
        result[table]=normalized
    return result


def storage_manifest(snapshot, tables):
    objects=snapshot.get('storage_objects')
    buckets=snapshot.get('storage_buckets')
    if not isinstance(objects,list) or not isinstance(buckets,list):
        raise SnapshotError('Snapshot must include storage_objects and storage_buckets, even if empty')
    indexed={}
    for obj in objects:
        if not isinstance(obj,dict) or not isinstance(obj.get('bucket_id'),str) or not isinstance(obj.get('name'),str):
            raise SnapshotError('Invalid storage object metadata')
        key=(obj['bucket_id'],obj['name'])
        if key in indexed: raise SnapshotError('Duplicate storage bucket/object key')
        indexed[key]=obj
    missing=[]; size_mismatch=[]
    for photo in tables['project_photos']:
        obj=indexed.get((photo['storage_bucket'],photo['storage_path']))
        if obj is None:
            missing.append(photo['id']);continue
        size=(obj.get('metadata') or {}).get('size')
        if size is not None and int(size)!=photo['file_size']: size_mismatch.append(photo['id'])
    if missing or size_mismatch:
        raise SnapshotError(f'Storage reconciliation failed: {len(missing)} referenced objects missing; {len(size_mismatch)} photo sizes differ')
    return {'format':'a5-storage-manifest-v1','buckets':buckets,
            'objects':sorted(objects,key=lambda row:(row['bucket_id'],row['name'])),
            'referenced_photo_count':len(tables['project_photos']),
            'object_count':len(objects),
            'note':'Metadata only. Copy bytes separately and verify size plus SHA-256 for every object before cutover.'}


def sql_literal(value):
    if value is None: return 'NULL'
    if isinstance(value,int): return str(value)
    return "'"+value.replace("'","''")+"'"


def restore(tables, conn):
    statements=[]; expected={}
    try:
        with conn:
            for table,rows in tables.items():
                names=[c['name'] for c in columns_for(conn,table)]
                cols=','.join('"'+n+'"' for n in names)
                query=f'INSERT INTO "{table}" ({cols}) VALUES ('+','.join('?' for _ in names)+')'
                for row in rows:
                    values=[row[name] for name in names]
                    conn.execute(query,values)
                    statement=f'INSERT INTO "{table}" ({cols}) VALUES ('+','.join(sql_literal(v) for v in values)+');'
                    if len(statement.encode()) > 95_000:
                        raise SnapshotError(f'{table}: row exceeds conservative D1 95KB SQL statement limit; use bound import for this row')
                    statements.append(statement)
                expected[table]={'count':len(rows),'sha256':digest(rows)}
            if conn.execute('PRAGMA foreign_key_check').fetchall():
                raise SnapshotError('Foreign key reconciliation failed')
            if conn.execute('PRAGMA integrity_check').fetchone()[0]!='ok':
                raise SnapshotError('SQLite integrity check failed')
            actual=reconcile(conn,tables)
            if actual!=expected: raise SnapshotError('Restored row checksums differ from normalized source')
    except sqlite3.DatabaseError as exc:
        # SQLite diagnostics name constraints/columns, not bound values.
        raise SnapshotError('Restore rejected by schema: '+str(exc)) from exc
    return '\n'.join(statements)+'\n', expected


def reconcile(conn, tables):
    result={}
    for table in tables:
        cols=columns_for(conn,table)
        primary=[c['name'] for c in sorted(cols,key=lambda c:c['pk']) if c['pk']]
        rows=[dict(r) for r in conn.execute(f'SELECT * FROM "{table}"')]
        rows.sort(key=lambda row:tuple(str(row[c]) for c in primary))
        result[table]={'count':len(rows),'sha256':digest(rows)}
    return result


def write_private(path, data):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as handle: handle.write(data)


def prepare(snapshot_path, output, expected_project, schema_path=SCHEMA):
    snapshot=load_snapshot(snapshot_path)
    with closing(schema_connection(schema_path)) as conn:
        tables=normalized_tables(snapshot,conn,expected_project)
        manifest=storage_manifest(snapshot,tables)
        data_sql,checks=restore(tables,conn)
        schema=Path(schema_path).read_text()
        receipt={'format':'a5-d1-restore-receipt-v1',
                 'source_project_ref':expected_project,'captured_at':timestamp(snapshot['captured_at'],'captured_at'),
                 'source_snapshot_sha256':hashlib.sha256(Path(snapshot_path).read_bytes()).hexdigest(),
                 'schema_sha256':hashlib.sha256(schema.encode()).hexdigest(),
                 'data_sql_sha256':hashlib.sha256(data_sql.encode()).hexdigest(),
                 'tables':checks,'foreign_key_check':'passed','integrity_check':'passed',
                 'storage_object_count':manifest['object_count'],'referenced_photo_count':manifest['referenced_photo_count'],
                 'storage_bytes_verified':False,'live_d1_verified':False,
                 'import_note':'Empty destination only. Apply 0001, import data.sql, apply 0002; do not enable writers until remote reconciliation.'}
        output=Path(output)
        output.mkdir(mode=0o700,parents=False,exist_ok=False)
        write_private(output/'data.sql',data_sql)
        write_private(output/'receipt.json',json.dumps(receipt,indent=2)+'\n')
        write_private(output/'storage-manifest.json',canonical_json(manifest)+'\n')
        # This restored local SQLite file is an inspection/restore artifact. D1 imports
        # SQL only; it is not uploaded as a raw SQLite database.
        local=output/'restored.sqlite'
        fd=os.open(local,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600);os.close(fd)
        dest=sqlite3.connect(local);conn.backup(dest);dest.close();conn.close()
        return receipt

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshot',required=True,type=Path)
    parser.add_argument('--output',required=True,type=Path,help='New private output directory; must not exist')
    parser.add_argument('--expected-project',default='hfzzudrukeshkzsqhwsg')
    parser.add_argument('--schema',type=Path,default=SCHEMA)
    args=parser.parse_args()
    try:
        receipt=prepare(args.snapshot,args.output,args.expected_project,args.schema)
        print(json.dumps({'result':'local_restore_verified','tables':len(receipt['tables']),
                          'rows':sum(t['count'] for t in receipt['tables'].values()),
                          'storage_objects':receipt['storage_object_count'],
                          'live_d1_verified':False}))
    except (SnapshotError,OSError) as exc:
        print('Migration preparation failed: '+str(exc),file=sys.stderr);return 1
    return 0

if __name__=='__main__':
    raise SystemExit(main())
