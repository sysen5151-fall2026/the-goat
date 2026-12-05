# Per-record sources for the 1000 published places

[`nyc-published-1000-sources-2026-11-23.csv`](./nyc-published-1000-sources-2026-11-23.csv) matches all 1000 places with `published: true` in [`nyc-poi-v1.json`](../nyc-poi-v1.json), one row per place. [The standalone source table for the 500 places added this round](./nyc-added-500-sources-2026-11-23.csv) is there for a separate report. The catalog also keeps 10 unpublished records, which do not count as recommendable places. [The previous 500-place source table](./nyc-published-500-sources-2026-11-23.csv) is kept as a historical snapshot.

| Batch | Count included | Contents |
| --- | ---: | --- |
| Existing catalog | 330 | First batch of sights, food, and public places |
| First addition | 170 | 80 restaurants, 30 cafés, 15 libraries, 35 other indoor places, and 10 parks and waterfront places |
| This round | 500 | 213 restaurants, 148 coffee shops, bakeries, bookstores, and similar places, and 139 libraries, parks, cultural venues, and similar places |

The 500 places added this round cover 122 in Manhattan, 183 in Brooklyn, 104 in Queens, 40 in the Bronx, and 51 on Staten Island. Counted by the catalog's primary tag: 277 food, 35 coffee, 49 shopping, 24 libraries, 66 parks, 29 waterfront, 11 art, 8 museums, and 1 science. Food includes restaurants, bakeries, and similar places.

In the CSV, `catalogSourceUrl` is the main place source the product shows to users. `selectionSourceUrl` and `selectionBasis` record why a place was included (filled in when that evidence exists, for example a restaurant guide). `coordinateSourceUrl` is the basis for the address or map point. `statusSourceUrl` is the basis for status. `hoursSourceUrl` is the basis for regular weekly hours. `verificationStatus` and `verificationNotes` describe what was checked for that row and what is still missing. An empty column means this round did not record that piece of evidence. **It does not mean the place has no business-hours or visit restrictions.** Prices are planning reference values only, not a live menu or ticket price.

The first 500 rows reuse the earlier catalog and source tables. This round did not recheck them page by page. New restaurants were screened from the current official address and from guide-selection records. Address, coordinate, and status evidence for the other shops, libraries, cultural venues, and parks is on the matching row. Some park map points sit on an in-park facility marked by the official source. **They are not a measured street entrance.** Some play areas restrict adults who are not accompanying a child. Stay on the public park paths and follow the signs on site. Gallery runs, holidays, temporary closures, and restaurant reservations can change, so the links should still be checked before a visit.

As of 2026-11-23, 423 of the 1000 published places have a source-backed regular weekly schedule. The other 577 show "Hours not verified" on an itinerary. `npm run verify:catalog` checks catalog structure. It does not open and live-check every source link or temporary operating status.
