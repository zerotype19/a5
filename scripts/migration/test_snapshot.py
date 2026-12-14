import copy
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import uuid

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('migration',ROOT/'scripts/migration/snapshot_to_d1.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
A='10000000-0000-4000-8000-000000000001'
C='20000000-0000-4000-8000-000000000001'
L='30000000-0000-4000-8000-000000000001'
V='40000000-0000-4000-8000-000000000001'
AS='50000000-0000-4000-8000-000000000001'
KEY='60000000-0000-4000-8000-000000000001'


def fixture():
 c=m.schema_connection()
 c.execute("INSERT INTO services(id,name,slug) VALUES('electrical','Electrical','electrical')")
 c.execute("INSERT INTO locations(id,name,slug,state) VALUES('town','Town','town','NJ')")
 c.execute("INSERT INTO admin_identities(user_id,email,email_normalized) VALUES(?, 'owner@example.invalid','owner@example.invalid')",(A,))
 c.execute('INSERT INTO admin_users(user_id) VALUES(?)',(A,))
 c.execute("INSERT INTO customers(id,full_name,email) VALUES(?,'Fixture Owner','home@example.invalid')",(C,))
 c.execute("INSERT INTO leads(id,customer_id,service_id,location_id,project_description,service_selection_status,submission_key,estimated_project_value) VALUES(?,?,'electrical','town','Fixture only','NOT_SURE',?,'0.10')",(L,C,KEY))
 c.execute("INSERT INTO vendors(id,business_name,email,status) VALUES(?,'Fixture Vendor','vendor@example.invalid','ACTIVE')",(V,))
 c.execute("INSERT INTO vendor_services(vendor_id,service_id) VALUES(?,'electrical')",(V,))
 c.execute("INSERT INTO vendor_locations(vendor_id,location_id) VALUES(?,'town')",(V,))
 c.commit()
 return c


def source(c):
 tables={}
 for table in m.PUBLIC_TABLES:
  rows=[dict(r) for r in c.execute('SELECT * FROM '+table)]
  for row in rows:
   for col in m.BOOL_COLUMNS.get(table,set()): row[col]=bool(row[col])
   for col in m.JSON_COLUMNS.get(table,set()): row[col]=json.loads(row[col])
  tables[table]=rows
 return {'format':'a5-postgres-snapshot-v1','project':'fixture','captured_at':'2026-12-14T10:00:00.123456-05:00','tables':tables,
         'admin_identities':[{'user_id':A,'email':'owner@example.invalid','email_normalized':'owner@example.invalid','access_subject':None}],
         'storage_objects':[],'storage_buckets':[]}

class MigrationTests(unittest.TestCase):
 def setUp(self):
  original=m.schema_connection
  self.addCleanup(setattr,m,'schema_connection',original)
  def tracked(*args,**kwargs):
   conn=original(*args,**kwargs);self.addCleanup(conn.close);return conn
  m.schema_connection=tracked

 def test_snapshot_restore_is_complete_and_deterministic(self):
  snapshot=source(fixture()); c=m.schema_connection()
  tables=m.normalized_tables(snapshot,c,'fixture'); sql,receipt=m.restore(tables,c)
  shuffled=copy.deepcopy(snapshot)
  shuffled['tables']={k:[dict(reversed(list(r.items()))) for r in reversed(v)] for k,v in reversed(list(shuffled['tables'].items()))}
  other=m.schema_connection();other_sql,other_receipt=m.restore(m.normalized_tables(shuffled,other,'fixture'),other)
  self.assertEqual(sql,other_sql);self.assertEqual(receipt,other_receipt)
  self.assertEqual(len(receipt),27)
  self.assertEqual(c.execute('SELECT estimated_project_value FROM leads').fetchone()[0],'0.10')
  self.assertEqual(m.timestamp(snapshot['captured_at'],'fixture'),'2026-12-14T15:00:00.123456Z')

 def test_schema_drift_and_wrong_identity_are_rejected(self):
  snapshot=source(fixture());snapshot['tables']['leads'][0]['unexpected']='x'
  with self.assertRaises(m.SnapshotError):m.normalized_tables(snapshot,m.schema_connection(),'fixture')
  with self.assertRaises(m.SnapshotError):m.normalized_tables(source(fixture()),m.schema_connection(),'other')
  snapshot=source(fixture());del snapshot['tables']['sources']
  with self.assertRaises(m.SnapshotError):m.normalized_tables(snapshot,m.schema_connection(),'fixture')

 def test_historical_actor_foreign_keys_are_not_active_allowlist(self):
  c=fixture();historical=str(uuid.uuid4())
  c.execute('INSERT INTO admin_identities(user_id) VALUES(?)',(historical,))
  c.execute("INSERT INTO lead_notes(lead_id,body,created_by) VALUES(?,'Historical note',?)",(L,historical))
  with self.assertRaises(sqlite3.IntegrityError):c.execute("INSERT INTO lead_notes(lead_id,body,created_by) VALUES(?,'Missing identity',?)",(L,str(uuid.uuid4())))

 def test_duplicate_intake_and_open_assignment_rejected(self):
  c=fixture()
  with self.assertRaises(sqlite3.IntegrityError):c.execute("INSERT INTO leads(customer_id,project_description,submission_key) VALUES(?,'Duplicate',?)",(C,KEY))
  c.execute('INSERT INTO lead_assignments(id,lead_id,vendor_id,assigned_by) VALUES(?,?,?,?)',(AS,L,V,A))
  with self.assertRaises(sqlite3.IntegrityError):c.execute('INSERT INTO lead_assignments(lead_id,vendor_id,assigned_by) VALUES(?,?,?)',(L,V,A))

 def test_classification_preserves_not_sure_signal(self):
  c=fixture()
  self.assertEqual(c.execute('SELECT service_selection_status FROM leads').fetchone()[0],'NOT_SURE')
  with self.assertRaises(sqlite3.IntegrityError):c.execute("UPDATE leads SET service_selection_status='SELECTED',service_id=NULL")

 def test_batch_assertion_rolls_back_all_mutations(self):
  c=fixture()
  with self.assertRaises(sqlite3.IntegrityError):
   with c:
    c.execute("UPDATE leads SET status='QUALIFIED'")
    c.execute("INSERT INTO lead_status_events(lead_id,to_status,event_type) VALUES(?,'QUALIFIED','LeadQualified')",(L,))
    c.execute("INSERT INTO _transaction_guards(id,success) VALUES('failed-condition',0)")
  self.assertEqual(c.execute('SELECT status FROM leads').fetchone()[0],'NEW')
  self.assertEqual(c.execute('SELECT count(*) FROM lead_status_events').fetchone()[0],0)

 def test_live_guards_keep_matching_and_receipt_idempotency(self):
  c=fixture();c.executescript((ROOT/'migrations/d1/0002_operational_guards.sql').read_text())
  c.execute('DELETE FROM vendor_locations')
  with self.assertRaises(sqlite3.IntegrityError):c.execute('INSERT INTO lead_assignments(lead_id,vendor_id,assigned_by) VALUES(?,?,?)',(L,V,A))
  c.execute("INSERT INTO vendor_locations VALUES(?,'town')",(V,))
  c.execute("UPDATE vendors SET email='not-an-email'")
  with self.assertRaises(sqlite3.IntegrityError):c.execute('INSERT INTO lead_assignments(lead_id,vendor_id,assigned_by) VALUES(?,?,?)',(L,V,A))
  c.execute("UPDATE vendors SET email='vendor@example.invalid'")
  c.execute('INSERT INTO lead_assignments(lead_id,vendor_id,assigned_by) VALUES(?,?,?)',(L,V,A))
  c.execute("INSERT INTO lead_notification_outbox(lead_id,kind,public_reference) VALUES(?,'operations_new_lead','A5-FIXTURE')",(L,))
  c.execute("INSERT INTO lead_notification_outbox(lead_id,kind,public_reference) VALUES(?,'homeowner_receipt','A5-FIXTURE') ON CONFLICT(lead_id,kind) DO NOTHING",(L,))
  self.assertEqual(c.execute('SELECT count(*) FROM lead_notification_outbox').fetchone()[0],2)

 def test_signup_review_and_json_constraints(self):
  c=fixture()
  with self.assertRaises(sqlite3.IntegrityError):c.execute("INSERT INTO vendor_signups(submission_key,payload,consent_version) VALUES(?,'[]','fixture')",(KEY,))
  with self.assertRaises(sqlite3.IntegrityError):c.execute("INSERT INTO vendor_signups(submission_key,payload,consent_version,status) VALUES(?,'{}','fixture','CREATED')",(KEY,))
  with self.assertRaises(sqlite3.IntegrityError):c.execute("INSERT INTO content_pages(slug,page_type,title,h1,indexable) VALUES('draft','GUIDE','Draft','Draft',1)")

 def test_source_price_and_time_precision_is_preserved(self):
  self.assertEqual(m.money(9999999999.99,'price'),'9999999999.99')
  with self.assertRaises(m.SnapshotError):m.money('0.001','price')
  with self.assertRaises(m.SnapshotError):m.timestamp('2026-12-14T10:00:00','time')
  c=fixture()
  with self.assertRaises(sqlite3.IntegrityError):c.execute("UPDATE leads SET actual_project_value='0.001'")

 def test_missing_photo_blocks_restore_and_outputs_are_private(self):
  c=fixture();c.execute("INSERT INTO project_photos(lead_id,storage_path,mime_type,file_size) VALUES(?,'fixture/photo.jpg','image/jpeg',123)",(L,))
  snapshot=source(c);tables=m.normalized_tables(snapshot,m.schema_connection(),'fixture')
  with self.assertRaises(m.SnapshotError):m.storage_manifest(snapshot,tables)
  snapshot['storage_objects']=[{'bucket_id':'lead-uploads','name':'fixture/photo.jpg','metadata':{'size':123}}]
  with tempfile.TemporaryDirectory() as temp:
   src=Path(temp)/'snapshot.json';src.write_text(json.dumps(snapshot));dest=Path(temp)/'prepared'
   m.prepare(src,dest,'fixture')
   for file in dest.iterdir():self.assertEqual(file.stat().st_mode & 0o777,0o600)
   with self.assertRaises(FileExistsError):m.prepare(src,dest,'fixture')

if __name__=='__main__':unittest.main()
