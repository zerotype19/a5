-- Install only AFTER importing the PostgreSQL snapshot. Existing historical
-- assignments are retained even when vendors/coverage have subsequently changed.
-- These two source triggers were both ENABLED in the 2026-12-14 live inventory.
CREATE TRIGGER assignment_coverage
BEFORE INSERT ON lead_assignments
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1
  FROM leads l JOIN vendors v ON v.id=NEW.vendor_id
  WHERE l.id=NEW.lead_id
    AND l.archived_at IS NULL AND v.archived_at IS NULL
    AND v.status='ACTIVE' AND l.service_id IS NOT NULL AND l.location_id IS NOT NULL
    AND instr(trim(v.email),'@')>1
    AND instr(substr(trim(v.email),instr(trim(v.email),'@')+1),'@')=0
    AND instr(substr(substr(trim(v.email),instr(trim(v.email),'@')+1),2,
        length(substr(trim(v.email),instr(trim(v.email),'@')+1))-2),'.')>0
    AND trim(v.email) NOT GLOB ('*['||char(9)||char(10)||char(11)||char(12)||char(13)||' '||']*')
    AND EXISTS(SELECT 1 FROM vendor_services vs WHERE vs.vendor_id=v.id AND vs.service_id=l.service_id)
    AND EXISTS(SELECT 1 FROM vendor_locations vl WHERE vl.vendor_id=v.id AND vl.location_id=l.location_id)
)
BEGIN
  SELECT RAISE(ABORT,'Vendor must be active with email and match the requested service and town');
END;

CREATE TRIGGER homeowner_receipt
AFTER INSERT ON lead_notification_outbox
FOR EACH ROW WHEN NEW.kind='operations_new_lead'
BEGIN
  INSERT INTO lead_notification_outbox(lead_id,kind,public_reference)
  VALUES(NEW.lead_id,'homeowner_receipt',NEW.public_reference)
  ON CONFLICT(lead_id,kind) DO NOTHING;
END;
