# Chapter 13 interface verification

Application baseline: `f1c76dad13c81714848e7098a4ae38798b6375e2`.
Run date: December 5, 2026. Local runtime: Windows and Node 24.19.0.

## Plan API and account contract

We exercised the final plan handler with the Supabase SDK connected to an
account fixture. The missing and rejected sessions each returned
`401 UNAUTHORIZED`. A disabled profile returned `403 ACCOUNT_DISABLED`.
Malformed JSON returned `400 invalid_json`, and valid JSON with missing
required fields returned `400 invalid_request`. A malformed authenticated
Ask Wayly request returned `400 invalid_request`.

Four fixture clients each sent nine requests in nine concurrent batches using
the published catalog and controlled planner. The 32 calls within the limit
returned itineraries. The ninth call per client returned `429` with a positive
`Retry-After`. Successful calls had a 301 ms p95 in this run. The timing covers
the isolated handler with fixture identity. It does not include a browser or
the live account, model or routing services.

## Live model and street-routing run through the Plan API

We submitted the Chelsea request for December 9, 2026 with eight hours, two
travelers, a $350 group limit and Balanced walking. The final handler used
catalog release `nyc-poi-v1-2026-11-29`, accepted a fixture session, received
two 200 responses from DeepSeek and used three successful Geoapify routing
legs. The SSE stream sent progress stages `0`, `1`, `2`, `3` and a terminal
`200 ai_structured` result after 8.479 s.

The ordered stops were Pier 57 Rooftop Park, ARTECHOUSE NYC, David Zwirner
(19th Street) and Hauser & Wirth (22nd Street). All four had source links.
The result estimated $70 for the group and 1.3 km of walking.

The live forecast attempt produced no forecast in this run. The forecast
adapter separately parsed a known rain payload with 70% precipitation and
4–8 °C temperatures. The controlled HTTP 500 response produced a null
forecast. The API completed planning without forecast data.

## Additional interface evidence

- [TC-W03](../tests/acceptance/tc-w03.test.ts) exercises the live-place cap,
  source and label rules, absent source data, malformed responses and outages
  with controlled Geoapify responses.
- [Planner risk tests](../tests/risk/planner-risk.test.ts) exercise structured
  but invalid model selections, including invented, duplicate and
  out-of-shortlist IDs, and verify controlled fallback.
- The November 28 browser demo is the recorded signed-in UI evidence. The
  December 5 session and API measurements used a controlled identity fixture.

## Public demonstration address

On December 5 the production `workers.dev` route was disabled. We re-enabled
the original production route and opened the [Wayly demonstration site](https://wayly-nyc-mvp1.wayly.workers.dev/).
The welcome screen and the Wayly sign-in form rendered in the browser.
Cloudflare showed the existing deployment `8659f94f`, published November 30
at 04:52 UTC. The route restoration kept that deployment in service. The
separate `f1c76da` API evidence above used the final code baseline. No final-code
authenticated browser replay was performed on the public site.
