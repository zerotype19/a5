# Appliance cost guide research — December 14, 2026

Draft only. Refresh the existing `/cost-guides/appliance-repair-cost` page with costs by appliance and practical quote/repair decisions. Keep the URL, existing price-source IDs and source history. No new price survey, New Jersey average, brand coverage promise or repair-age rule is introduced.

## Original pricing references

| Source | Existing source ID | Editorial date observed | Verified facts used |
| --- | --- | --- | --- |
| [HomeGuide appliance repair costs](https://homeguide.com/costs/appliance-repair-costs) | `ebdc23b8-130a-51dd-94fa-52bac96c0d5b` | July 14, 2025 | National overall repair range $100–$400. Parts-and-labor appliance ranges: refrigerator $125–$500; dishwasher $100–$300; washer $100–$400; dryer $100–$300; oven $150–$350; stove $100–$300. |
| [Fixr kitchen appliance repair](https://www.fixr.com/costs/kitchen-appliance-repair) | `93ae9fb9-e5be-5dae-afbf-183f51283bf7` | January 30, 2025 | Overall national appliance repair range $100–$300. Retained separately as broad context, not averaged with HomeGuide or substituted for an appliance-specific price. |

Both originals were checked December 14, 2026. HomeGuide’s page title mentions 2026 but the article’s visible editorial date remains July 14, 2025; do not relabel its data as a new 2026 survey. Fixr was unavailable through the web reader, but a normal public HTTPS request returned HTTP 200; visible pricing and JSON-LD `dateModified` confirmed the existing range and January 30, 2025 date. Existing database source records keep their historical timestamps. The refreshed page records this new review and explains the dates.

The page’s six appliance rows all use the existing HomeGuide ID. No call-out fee is automatically added to a parts-and-labor estimate: visitors are prompted to ask what their particular quote includes.

## Manufacturer guidance

- [Whirlpool appliance warranty coverage](https://www.whirlpool.com/blog/kitchen/warranties.html), existing source `8191b80f-ba7f-5141-94b7-3ea6b07af61f`: warranties depend on the model; some refrigeration components have longer coverage. Supports checking the model’s parts/labor terms and arranging covered service before authorizing paid repair. No universal warranty duration is asserted.
- [GE Appliances delivery, installation and removal](https://www.geappliances.com/appliance-delivery-installation), new manufacturer source: dishwasher connections/openings and stacked-laundry kits affect installation scope. Supports comparing delivery, installation, connections and removal with a repair quote. GE’s inclusions and local availability are its own terms, not promises about A5 providers.
- [Whirlpool long dryer drying times](https://producthelp.whirlpool.com/Laundry/Dryers/Product_Info/Dryer_Product_Assistance/Dryer_is_not_Drying_or_Experiencing_Long_Dry_Times), new manufacturer source: restricted ventilation may persist after replacing the dryer. Supports asking whether the quote addresses the machine, vent or both. No disassembly or hazardous testing instructions are reproduced.

Manufacturer sources were checked December 14, 2026. Their visible content did not establish publication dates, so none is invented. New source records contain an ID, title, URL, publisher, MANUFACTURER type, retrieval/review timestamp and creation timestamp.

## Editorial and publication notes

The draft carries the exact current database row as `baseline`, an expected `updated_at`, proposed fields, source associations and one missing supporting-guide relationship. Existing HomeGuide/Fixr COST_INPUT associations remain; new manufacturer sources use SUPPORTS. The old diagnostic-fee page is linked, not rewritten.

Use plain homeowner language. Explain what the estimate covers, what information helps and what changes a replacement comparison. The page does not redefine A5 or its workflow. It keeps the existing request CTA and service category.

Check the six cost cards on mobile, verify internal targets and all source associations, and validate the final manifest before publication. This research is not a publication receipt.
