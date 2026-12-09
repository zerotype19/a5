BEGIN;
DO $a5$
DECLARE changed integer;
BEGIN
  UPDATE public.content_pages
  SET title = 'Appliance diagnostic fees: what to ask before you pay',
      meta_title = 'Appliance Diagnostic Fees: What to Ask Before Repair',
      h1 = 'Appliance diagnostic fees: what to ask before you pay',
      primary_question = 'What should I ask before paying an appliance diagnostic fee?',
      updated_at = now()
  WHERE id = '12f8d42f-d4ac-59d3-bd0c-ff801ab62eb6'
    AND slug = 'appliance-diagnostic-fee-repair-or-replace'
    AND updated_at = '2026-11-09T15:08:21.248696+00:00'::timestamptz
    AND status = 'PUBLISHED' AND indexable = true;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Diagnostic guide changed; abort and reconcile'; END IF;

  UPDATE public.content_pages
  SET sections = jsonb_insert(
    (SELECT jsonb_agg(CASE WHEN item->>'type' = 'CTA'
       THEN item || '{"title":"Find a home pro","description":"Free to request. No obligation to hire.","primaryLabel":"Find a home pro"}'::jsonb
       ELSE item END ORDER BY ord)
     FROM jsonb_array_elements(sections) WITH ORDINALITY AS s(item,ord)),
    '{1}',
    '{"type":"RICH_TEXT","heading":"Before you book a visit","paragraphs":[],"links":[{"label":"Appliance diagnostic fees: what to ask before you pay","href":"/cost-guides/appliance-diagnostic-fee-repair-or-replace"},{"label":"Compare estimates for the same work","href":"/guides/compare-home-service-estimates"}]}'::jsonb),
    updated_at = now()
  WHERE id = '570985db-3529-5ac2-bffc-0bf8465f1145'
    AND slug = 'home-service-estimates-faq'
    AND updated_at = '2026-11-11T15:11:32.138375+00:00'::timestamptz
    AND status = 'PUBLISHED' AND indexable = true;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Estimate FAQ changed; abort and reconcile'; END IF;
END $a5$;
COMMIT;
SELECT slug, meta_title, updated_at FROM public.content_pages
WHERE id IN ('12f8d42f-d4ac-59d3-bd0c-ff801ab62eb6','570985db-3529-5ac2-bffc-0bf8465f1145');
