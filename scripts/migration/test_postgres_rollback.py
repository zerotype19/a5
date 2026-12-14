#!/usr/bin/env python3
"""Verify an A5 PostgreSQL replay in a throwaway local, Unix-socket-only clone.

Never accepts a database URL or host. Data/logs stay in the selected private state
directory; the temporary cluster and socket are removed after the check. No TCP.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from snapshot_to_d1 import PUBLIC_TABLES, load_snapshot, normalized_tables, restore, schema_connection, canonical_json, write_private
from d1_to_snapshot import rollback_sql


def run(snapshot_path, output, replay_path=None):
    output=Path(output);output.mkdir(mode=0o700,exist_ok=False)
    snapshot=load_snapshot(snapshot_path)
    project=snapshot.get('source_project_ref',snapshot.get('project'))
    schema=schema_connection()
    expected_rows=normalized_tables(snapshot,schema,project)
    _,expected=restore(expected_rows,schema);schema.close()
    # PG environment variables must not redirect this isolated test to a service.
    env={k:v for k,v in os.environ.items() if not k.startswith('PG')}
    bin_dir=Path(subprocess.check_output(['pg_config','--bindir'],text=True,env=env).strip())
    data=output/'cluster';log=output/'postgres.log';started=False
    socket=Path(tempfile.mkdtemp(prefix='a5-pg-rollback-sock-'))
    os.chmod(socket,0o700)
    port='54389'
    command=[str(bin_dir/'psql'),'-X','-h',str(socket),'-p',port,'-d','postgres','-v','ON_ERROR_STOP=1','-A','-t']
    def sql(text,quiet=True):
        result=subprocess.run(command,input=text,text=True,capture_output=True,env=env)
        if result.returncode:
            write_private(output/'failure.log',result.stdout+'\n'+result.stderr)
            raise RuntimeError('Local PostgreSQL replay check failed; see private failure.log')
        return result.stdout
    try:
        with (output/'bootstrap.log').open('w') as bootstrap:
            subprocess.run([str(bin_dir/'initdb'),'-D',str(data),'-A','trust','--no-locale','--encoding=UTF8'],stdout=bootstrap,stderr=subprocess.STDOUT,env=env,check=True)
            subprocess.run([str(bin_dir/'pg_ctl'),'-D',str(data),'-l',str(log),'-o',f"-k {socket} -p {port} -c listen_addresses='' -c unix_socket_permissions=0700",'start'],stdout=bootstrap,stderr=subprocess.STDOUT,env=env,check=True)
        started=True
        sql('''CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,created_at TIMESTAMPTZ);
CREATE SCHEMA storage; CREATE TABLE storage.buckets(id TEXT PRIMARY KEY,name TEXT,public BOOLEAN,file_size_limit BIGINT,allowed_mime_types TEXT[]);
CREATE TABLE storage.objects(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id TEXT);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
''')
        root=Path(__file__).resolve().parents[2]
        migrations=sorted((root/'supabase/migrations').glob('*.sql'))
        for migration in migrations:sql(migration.read_text())
        # Seed only the stable historical identities. No passwords, sessions, or
        # real authentication are needed by an isolated data rollback test.
        for identity in expected_rows['admin_identities']:
            obj=canonical_json({'id':identity['user_id'],'email':identity['email'],'created_at':identity['created_at']}).replace("'","''")
            sql("INSERT INTO auth.users SELECT * FROM jsonb_populate_record(NULL::auth.users,'"+obj+"'::jsonb);")
        replay=Path(replay_path).read_text() if replay_path else rollback_sql(snapshot)
        write_private(output/'tested-replay.sql',replay)
        sql(replay)
        pairs=','.join("'"+table+"',(SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) FROM public.\""+table+'\" t)' for table in PUBLIC_TABLES)
        export_query="SELECT jsonb_build_object('format','a5-postgres-snapshot-v1','source_project_ref','"+project+"','captured_at',current_timestamp,'tables',jsonb_build_object("+pairs+"),'auth_identities',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'email',email,'created_at',created_at)),'[]'::jsonb) FROM auth.users),'storage_objects','[]'::jsonb,'storage_buckets','[]'::jsonb);"
        exported=sql(export_query).strip()
        write_private(output/'postgres-roundtrip.json',exported+'\n')
        actual_snapshot=load_snapshot(output/'postgres-roundtrip.json')
        actual_schema=schema_connection()
        actual_rows=normalized_tables(actual_snapshot,actual_schema,project)
        _,actual=restore(actual_rows,actual_schema);actual_schema.close()
        if actual!=expected:
            raise RuntimeError('Local PostgreSQL replay row/count checksum mismatch: '+','.join(t for t in expected if actual.get(t)!=expected[t]))
        triggers=json.loads(sql("SELECT jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled)) FROM pg_trigger WHERE tgname IN ('homeowner_receipt','assignment_coverage');").strip())
        if len(triggers)!=2 or any(t['enabled']!='O' for t in triggers):raise RuntimeError('Rollback did not restore enabled operational triggers')
        receipt={'format':'a5-postgres-recovery-test-v1','verified_at':dt.datetime.now(dt.timezone.utc).isoformat(),
                 'source_project_ref':project,'postgres_version':subprocess.check_output([str(bin_dir/'postgres'),'--version'],text=True,env=env).strip(),
                 'transport':'private Unix socket; listen_addresses empty; no TCP',
                 'source_migration_count':len(migrations),'tables':actual,
                 'all_normalized_row_checksums_match':True,'both_operational_triggers_enabled':True,
                 'live_database_contacted':False,
                 'scope':'All 26 public application tables and 4 historical identities. Auth/storage are minimal local stubs; photo byte recovery verified separately.'}
        write_private(output/'receipt.json',json.dumps(receipt,indent=2)+'\n')
        return {'result':'postgres_rollback_clone_verified','tables':len(actual),'rows':sum(t['count'] for t in actual.values()),'live_database_contacted':False}
    finally:
        if started:subprocess.run([str(bin_dir/'pg_ctl'),'-D',str(data),'stop','-m','immediate'],capture_output=True,env=env,check=False)
        if data.exists():shutil.rmtree(data)
        shutil.rmtree(socket)


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--snapshot',required=True,type=Path);parser.add_argument('--output',required=True,type=Path);parser.add_argument('--replay',type=Path)
    args=parser.parse_args();old=os.umask(0o077)
    try:print(json.dumps(run(args.snapshot,args.output,args.replay)))
    except (OSError,RuntimeError,ValueError,subprocess.CalledProcessError) as exc:
        print('Recovery test failed: '+str(exc));return 1
    finally:os.umask(old)
    return 0
if __name__=='__main__':raise SystemExit(main())
