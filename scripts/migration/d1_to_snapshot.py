#!/usr/bin/env python3
"""Export a frozen D1 restore to the migration snapshot format and optional PG rollback SQL.

Accept a readonly local SQLite snapshot, or a private Wrangler D1 SQL export.
Preserves IDs, event history, outbox attempts/statuses, capability hashes and paths.
The generated PostgreSQL replay is for a WRITE-FROZEN restored target with its
original schema/auth identities. It does not create accounts or reset delivery state.
"""
from __future__ import annotations
import argparse
import datetime as dt
from decimal import Decimal
import json
from pathlib import Path
import re
import sqlite3
import sys
from urllib.parse import quote
from snapshot_to_d1 import (PUBLIC_TABLES, BOOL_COLUMNS, JSON_COLUMNS, SnapshotError,
                            schema_connection, normalized_tables, restore, reconcile,
                            write_private, digest, canonical_json)


def open_database(sqlite_path=None, sql_path=None):
    if sqlite_path:
        conn=sqlite3.connect('file:'+quote(str(Path(sqlite_path).resolve()))+'?mode=ro',uri=True)
    else:
        conn=sqlite3.connect(':memory:')
        sql=Path(sql_path).read_text()
        # Wrangler exports plain SQL. Defer FK checks until all tables have been
        # recreated; never disable FK checks, even if the source export requested it.
        sql=re.sub(r'^\s*PRAGMA\s+(?:foreign_keys|defer_foreign_keys)\s*=.*?;\s*$','',sql,flags=re.I|re.M)
        sql=re.sub(r'^\s*(?:BEGIN(?: TRANSACTION)?|COMMIT)\s*;\s*$','',sql,flags=re.I|re.M)
        conn.executescript('PRAGMA foreign_keys=ON; BEGIN; PRAGMA defer_foreign_keys=ON;\n'+sql+'\nCOMMIT;')
    conn.row_factory=sqlite3.Row
    if conn.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or conn.execute('PRAGMA foreign_key_check').fetchall():
        conn.close();raise SnapshotError('D1 export integrity/foreign key checks failed')
    return conn


def snapshot_from_db(conn, project, manifest):
    tables={}
    for table in PUBLIC_TABLES:
        rows=[dict(row) for row in conn.execute('SELECT * FROM "'+table+'"')]
        for row in rows:
            for column in BOOL_COLUMNS.get(table,set()): row[column]=bool(row[column])
            for column in JSON_COLUMNS.get(table,set()): row[column]=json.loads(row[column],parse_float=Decimal)
        tables[table]=rows
    identities=[]
    for row in conn.execute('SELECT user_id,email,created_at FROM admin_identities ORDER BY user_id'):
        identities.append({'id':row['user_id'],'email':row['email'],'created_at':row['created_at']})
    return {'format':'a5-postgres-snapshot-v1','source_project_ref':project,
            'captured_at':dt.datetime.now(dt.timezone.utc).isoformat(timespec='microseconds').replace('+00:00','Z'),
            'tables':tables,'auth_identities':identities,
            'storage_objects':manifest['objects'],'storage_buckets':manifest['buckets'],
            'origin':'Cloudflare D1; auth IDs preserved, Access subjects excluded from PostgreSQL replay'}


def rollback_sql(snapshot):
    # jsonb_populate_record applies the original PostgreSQL column and enum types.
    # The whole rollback is one transaction. Preflight requires all historical actor
    # identities to exist; an account/auth-schema mutation is never inferred.
    ids=[row['id'] for row in snapshot['auth_identities']]
    quoted=','.join("'"+value.replace("'","''")+"'::uuid" for value in ids)
    table_list=','.join('public."'+name+'"' for name in PUBLIC_TABLES)
    out=['-- PRIVATE A5 rollback replay. Requires frozen writers and retained source schema/auth.',
         '-- Reconcile a fresh D1 export first. This replaces all 26 public application tables.',
         '-- Delivery states and token hashes are retained exactly; no email is sent by this script.',
         'BEGIN;', 'LOCK TABLE '+table_list+' IN ACCESS EXCLUSIVE MODE;']
    if ids:
        out.append("DO $a5$ BEGIN IF EXISTS (SELECT 1 FROM unnest(ARRAY["+quoted+"]) expected(id) LEFT JOIN auth.users u ON u.id=expected.id WHERE u.id IS NULL) THEN RAISE EXCEPTION 'Missing historical auth identities; rollback aborted'; END IF; END $a5$;")
    out+=['ALTER TABLE public.lead_assignments DISABLE TRIGGER assignment_coverage;',
          'ALTER TABLE public.lead_notification_outbox DISABLE TRIGGER homeowner_receipt;',
          'TRUNCATE TABLE '+table_list+';']
    for table in PUBLIC_TABLES:
        for row in snapshot['tables'][table]:
            encoded=canonical_json(row).replace("'","''")
            out.append(f'INSERT INTO public."{table}" SELECT * FROM jsonb_populate_record(NULL::public."{table}",\'{encoded}\'::jsonb);')
    out+=['ALTER TABLE public.lead_assignments ENABLE TRIGGER assignment_coverage;',
          'ALTER TABLE public.lead_notification_outbox ENABLE TRIGGER homeowner_receipt;',
          'COMMIT;']
    return '\n'.join(out)+'\n'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    inputs=parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--sqlite',type=Path);inputs.add_argument('--sql',type=Path)
    parser.add_argument('--storage-manifest',required=True,type=Path)
    parser.add_argument('--output',required=True,type=Path)
    parser.add_argument('--expected-receipt',type=Path,help='Require all table checksums/counts to match this pre-cutover receipt')
    parser.add_argument('--project',default='hfzzudrukeshkzsqhwsg')
    parser.add_argument('--postgres-replay',action='store_true',help='Also emit private transactionally replacing rollback SQL; never executes it')
    args=parser.parse_args();conn=None;validation=None
    try:
        conn=open_database(args.sqlite,args.sql)
        manifest=json.loads(args.storage_manifest.read_text())
        snapshot=snapshot_from_db(conn,args.project,manifest)
        validation=schema_connection()
        normalized=normalized_tables(snapshot,validation,args.project)
        _,checks=restore(normalized,validation)
        # Include Access mapping separately for Cloudflare recovery. It does not
        # belong in the PostgreSQL auth replay or public application tables.
        access_identities=[dict(r) for r in conn.execute('SELECT * FROM admin_identities ORDER BY user_id')]
        current=reconcile(conn,normalized)
        # admin identities legitimately gain access_subject after login. Source
        # row checksum verification before cutover must still be exact when asked.
        if args.expected_receipt:
            expected=json.loads(args.expected_receipt.read_text())['tables']
            if current!=expected:
                changed=[t for t in expected if current.get(t)!=expected[t]]
                raise SnapshotError('D1 reconciliation mismatch in: '+','.join(changed))
        args.output.mkdir(mode=0o700,parents=False,exist_ok=False)
        write_private(args.output/'snapshot.json',canonical_json(snapshot)+'\n')
        write_private(args.output/'access-identities.json',json.dumps(access_identities,indent=2)+'\n')
        write_private(args.output/'receipt.json',json.dumps({'format':'a5-d1-reverse-export-v1','captured_at':snapshot['captured_at'],
                      'tables':current,'foreign_key_check':'passed','integrity_check':'passed',
                      'normalized_reimport_check':'passed','storage_bytes_verified':False,
                      'postgres_replay_executed':False,'snapshot_sha256':digest(snapshot)},indent=2)+'\n')
        if args.postgres_replay:write_private(args.output/'rollback-postgres.sql',rollback_sql(snapshot))
        print(json.dumps({'result':'reverse_export_and_reimport_verified','tables':len(checks),'rows':sum(t['count'] for t in checks.values()),'postgres_replay_executed':False}))
    except (SnapshotError,OSError,ValueError,sqlite3.DatabaseError) as exc:
        print('Reverse export failed: '+str(exc),file=sys.stderr);return 1
    finally:
        if conn:conn.close()
        if validation:validation.close()
    return 0
if __name__=='__main__':raise SystemExit(main())
