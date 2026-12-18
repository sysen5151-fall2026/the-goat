// Local receiver probe. Run with the approved .env.local, CH10_RULE_ONLY=1 server,
// and supply the test password on stdin; this script never prints it or the JWT.
import { createClient } from '@supabase/supabase-js';

const password = await new Promise((resolve) => process.stdin.once('data', (chunk) => resolve(chunk.toString().trim())));
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await client.auth.signInWithPassword({ email: 'superadmin@wayly.com', password });
if (error || !data.session?.access_token) throw new Error(`Test login failed: ${error?.code ?? 'no token'}`);
const token = data.session.access_token;
const base = {
  cityCode: 'nyc', date: '2026-12-19', duration: 'full_day', durationHours: 8,
  partySize: 2, totalBudgetUsd: 350, interests: ['art'], intentText: 'Art galleries in Chelsea #art',
  transportPreference: 'smart', walkingPreference: 'balanced', dining: 'no_preference', accessibility: false,
};
async function plan(label, payload) {
  const response = await fetch('http://localhost:3217/api/plan', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(payload),
  });
  const body = await response.json();
  const stops = body.itinerary?.stops ?? [];
  const result = {
    label, status: response.status, mode: body.mode ?? null, error: body.error?.code ?? null,
    fields: Object.keys(body.error?.fieldErrors?.properties ?? {}), reason: body.insufficiencyReason ?? null,
    stopIds: stops.map((stop) => stop.placeId), sourceCoverage: stops.length ? stops.filter((stop) => /^https?:\/\//.test(stop.sourceUrl) && /^\d{4}-\d{2}-\d{2}$/.test(stop.place.reviewedOn)).length : null,
    budgetMax: body.itinerary?.estimatedTotalSpendUsd?.max ?? null, routeSource: body.itinerary?.routeSource ?? null,
  };
  console.log(JSON.stringify(result));
  return body;
}
try {
  for (const field of ['date', 'duration', 'partySize', 'totalBudgetUsd', 'intentText', 'transportPreference', 'walkingPreference', 'dining', 'accessibility']) {
    const missing = { ...base }; delete missing[field];
    await plan(`W01 missing ${field}`, missing);
  }
  for (const [field, value] of [['date', '2026-02-30'], ['durationHours', 0], ['partySize', 9], ['totalBudgetUsd', -1]])
    await plan(`W01 invalid ${field}`, { ...base, [field]: value });
  const first = await plan('W08 UC1 initial', base);
  if (first.itinerary) {
    await plan('W08 UC2 shorten', { ...base, adjustment: { itineraryId: first.itinerary.id, action: 'shorten', fewerStops: true, previousPlaceIds: first.itinerary.stops.map((stop) => stop.placeId) } });
  }
  await plan('W02 revised museum', { ...base, intentText: 'Chelsea museums #museums' });
  await plan('W08 impossible accessibility', { ...base, accessibility: true });
} catch (error) {
  console.error('Live API retest failed:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
