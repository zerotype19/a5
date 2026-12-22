# Admin town suggestions

The lead form uses a local snapshot. Loading a request sends no customer information to a geocoder. A saved town always wins. Staff confirm or change the suggestion and choose **Save town** before vendor matching uses it.

## Source and refresh

Credit goes to the [NJ Office of Information Technology, Office of GIS (NJOGIS)](https://www.nj.gov/njgin/edata/addresses/). This snapshot uses the November 30, 2026 update of the [statewide Address Points layer](https://services2.arcgis.com/XVOqAjTOJ5P6ngMu/arcgis/rest/services/AddressPoints/FeatureServer/0), retrieved December 21. The postal community and incorporated municipality are different fields. A ZIP cannot establish a particular job address.

1. Query active primary points with a postal code (`STATUS='A' AND PRIMARYPT='Y' AND POST_CODE IS NOT NULL`). Group counts by `POST_CODE, POST_COMM, INC_MUNI`. Use disjoint object ID ranges across the whole state and reject truncated responses. No street addresses or geometry are needed.
2. Decode the layer’s `INC_MUNI` domain by county and municipality. Match the registry by county and exact town first, accounting for municipal suffixes, Orange and South Orange. Require a one-to-one match to all 226 current municipalities. Exclude historical combined areas.
3. Keep five-digit ZIPs with a majority of points inside the service region. List municipalities with at least ten primary points to limit stray address records. Keep all other towns accessible in the county groups. Flag shared ZIPs if multiple towns qualify or at least ten points fall outside the region.
4. Prefer the most frequent mailing name when it matches one listed town with at least 10% of points. Otherwise suggest a town only when it accounts for at least 90% of all points. These are display heuristics. List alternatives in descending order by count. Never write a suggestion automatically or infer eligibility from a ZIP.
5. Review the updated `src/lib/admin/zip-towns.ts` and run the admin town tests and full project checks. This snapshot has 250 ZIPs, including 17 with a shortlist and no preselection. ZIPs outside the table retain manual selection.

## Review examples

For 07950, the postal town is Morris Plains. The list also includes Parsippany-Troy Hills, Morris Township, Hanover Township and Denville. For 07928, leave the selection blank and list Chatham Township and Chatham Borough first. A saved location, including a historical one, must remain unchanged on reload.
