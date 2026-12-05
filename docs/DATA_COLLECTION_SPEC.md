# Wayly NYC Place Data Collection Specification (Expansion Draft)

The current official catalog is `data/nyc-poi-v1.json`. It contains 1010 records: 1000 are currently published, and 10 are temporarily not recommended because they are paused or duplicates. Per-record sources are in `data/sources/nyc-published-1000-sources-2026-11-23.csv`, and field types follow `lib/nyc-types.ts`. This specification also keeps collection fields for future expansion. Fields that are not in the catalog must not be treated as current functionality. Candidate places can be organized in CSV, but the repository has no official CSV import script, and `data/*.csv` under the repository root is Git-ignored. Before publishing, reviewed records must be written into JSON and validated.

**Principle: record only facts that have a source. If you cannot find it, leave it blank. Do not guess.** The current validation script mainly checks that fields exist and that basic numbers are valid. It does not verify page content, coordinate location, or image rights.

## A. Current catalog core fields and collection guidance

The table below is not a field-by-field checklist for `verify:catalog`. `expectedSpendSemantics` can be filled in by code for older records. Future fields are listed separately in section B.

| Field | Type / format | Example | How the planner uses it |
|---|---|---|---|
| `id` | Lowercase English plus hyphens, unique, and not changed after publishing | `brooklyn-bridge` | Saved itineraries and the AI allowlist both join on it |
| `name` | Official English name | `Brooklyn Bridge` | Display; recognized when the user names it (+200 points) |
| `neighborhood` | Neighborhood name | `DUMBO / Lower Manhattan` | Display |
| `latitude` / `longitude` | WGS84 decimal degrees; prefer a reachable entrance | `40.70608` / `-73.99686` | Distance, spatial radius, and routing; existing records do not all use the same coordinate precision |
| `interests` | Separated by `\|` in CSV and stored as an array in JSON; **the first value is the primary category**. The 15 values are in `lib/nyc-types.ts` | `landmark\|architecture\|waterfront` | Interest matching, coverage, and category art; `performance` is shown in the interface as `#shows` |
| `planningAllowanceUsd` | A non-negative amount in US dollars, interpreted through `expectedSpendSemantics` | `0` | Budget feasibility check; a per-person reference is multiplied by party size, and a group-fixed amount is not |
| `expectedSpendSemantics` | `per_person_reference` (per person) / `group_fixed` (fixed for the whole group) / `free` / `unknown` | `free` | Decides whether the amount is multiplied by party size. `unknown` is not placed on an itinerary. 40 current records do not set this field explicitly. When the amount is 0, code fills in `free`; otherwise it fills in a per-person reference. `category_estimate` is used only for runtime map places |
| `priceNote` | One sentence on what the money is for | `Free to walk across.` | Detail page "Budget note" |
| `suggestedMinutes` | Integer; suggested dwell time in minutes | `45` | Time window, and the calculation of how many stops fit in a day |
| `sourceName` | Name of the source organization | `NYC DOT` | Source page |
| `sourceUrl` | Official page URL (prefer the official website, then a government page or Wikipedia) | `https://www.nyc.gov/...` | Source page; a clickable check |
| `reviewedOn` | `YYYY-MM-DD`, the date the source was checked | `2026-10-05` | Shown to the user; there is currently no automatic 180-day review rule |
| `accessNote` | One sentence: entrance, queue, security screening, reservation required, and so on | `Enter the walkway from City Hall Park...` | Detail page "Access note" |

The current 15 interest tags are `landmark`, `museum`, `park`, `waterfront`, `food`, `coffee`, `library`, `shopping`, `views`, `architecture`, `history`, `art`, `science`, `performance`, and `family`.

## B. Optional fields and future expansion

| Field | Format | How the planner uses it |
|---|---|---|
| `aliases` | Common names separated by `\|` | `the met\|met museum` → if the user's input mentions one, treat it as "named" |
| `keywordTags` | Theme words separated by `\|`, in lowercase English | `skyline\|sunset\|kids\|rainy-day` → matches a theme in the user's "Anything specific?" (+60 points) |
| `borough` | `Manhattan` / `Brooklyn` / `Queens` / `Bronx` / `Staten Island` | Future field; not stored in the current JSON, and not used for area filtering |
| `openingHoursText` | Copied as written, for example `Mo-Th 10:00-17:00; Fr-Sa 10:00-21:00` | Future field; not used by the current JSON or interface |
| `closedWeekdays` | Separated by `\|`: `mon` `tue` `wed` `thu` `fri` `sat` `sun`. **Enter only fixed closed days that the official site states explicitly** | A stop that falls on a closed day is excluded immediately. Blank means unknown, not "open every day" |
| `ticketUrl` | Ticket or reservation link | Future field; the current interface does not offer a ticket link |
| `reservationRequired` | `yes` / `no` / blank | Future field; the current interface does not judge reservation status from this |
| `priceSourceUrl` | Price source page (fill this in when it differs from sourceUrl) | Future field; not used by the current JSON |
| `wheelchairAccessible` / `accessibilityEvidenceUrl` | Accessibility judgment and its source | Future field; checking accessibility currently returns insufficient evidence and does not generate a certified route |
| `dietaryTags` / `dietaryEvidenceUrl` | Dietary attributes and the menu source | Future field; a vegetarian request currently returns insufficient evidence. A coffee preference is not a dietary certification |
| `address` | Full street address | Currently optional; used to display place information |

## C. Images (for "no photo on the detail page")

| Field | Format | Notes |
|---|---|---|
| `wikipediaTitle` | English Wikipedia article title, copied exactly | **The simplest option**: if this is filled in, the app pulls the lead image from Wikipedia, and `imageUrl` can be left blank |
| `wikidataId` | Starts with `Q` | For later multilingual names and coordinate checks |
| `imageUrl` | Direct image URL (https); prefer Wikimedia Commons | Used first when present. While collecting, check that the place matches and record the rights source |
| `imageCreditUrl` | Original image page (the Commons file page) | Required when `imageUrl` is set |
| `imageLicense` | `CC BY-SA 4.0` / `CC BY 2.0` / `Public domain`, and so on | A collection-draft field; not stored in the current JSON. Commercial use still needs a rights check for each image |

Image fallback order: `imageUrl` → the Wikipedia lead image for `wikipediaTitle` → the local category illustration. A record with neither a direct image nor a Wikipedia article can still use a local category illustration. Current validation only requires `imageCreditUrl` when `imageUrl` is present.

## D. Review fields (filled in by the collector, not shown to users)

| Field | Format | Notes |
|---|---|---|
| `reviewedBy` | Name or initials | A collection-draft field; not stored in the current JSON |
| `reviewStatus` | `draft` / `reviewed` / `published` / `retired` | A collection-draft field. The current JSON uses a boolean `published`, and only catalog records with `true` enter the planner |
| `notes` | Free text | A collection-draft field; not stored in the current JSON |

## Collection guidance

1. **Keep reviewing.** Use the sources, coordinates, price notes, and image rights of the 1010 current records as the baseline. Per-record sources are in `data/sources/nyc-published-1000-sources-2026-11-23.csv`. Set the review priority from real usage problems.
2. **Price.** The cost source should correspond to `priceNote`. If a price cannot be found, do not write it down as free. `planningAllowanceUsd` is a planning estimate, not a ticket quote.
3. **Coordinates.** Prefer a checked, reachable entrance, and record the source. Do not infer coordinates from the place name alone.
4. **Publishing.** After a human check, update the JSON, run `npm run verify:catalog`, and recheck hours, prices, and accessibility on the real place source pages. The validation script does not replace human verification.
