# Offline-First Connectivity and Network Capability Contract

## Product rule

Sam Travels is a local-first, offline-capable application. Core driver and business workflows must remain usable without internet. Connectivity is an environmental condition, not a user-controlled in-app capability. The application must not expose or persist an Internet Access master toggle, and Timeline locality enrichment must not require a per-session opt-in.

Removing the in-app toggle does not bypass Android permissions, browser security, OS network restrictions, provider authentication, capability-specific consent, or explicit user confirmation for sensitive operations such as cloud restore.

## Connectivity awareness

- The PWA uses browser connectivity signals (online/offline) and lifecycle opportunities (focus, pageshow, visibility changes) to resume durable work while active.
- The PWA must not use recurring timers, periodic fetches, repeated reachability probes or equivalent polling to detect connectivity.
- A browser/WebView that is suspended, frozen, closed or killed cannot guarantee background execution. Pending work resumes on the next eligible foreground/lifecycle event.
- Android uses platform network constraints/callbacks and unique WorkManager work for durable background processing. Do not keep a permanent service, wake lock or recurring timer solely to discover connectivity.
- OS/browser connectivity is not proof that a provider is reachable. Attempt eligible work through its approved security boundary; preserve it on transport failure and use bounded retry backoff.
- Connectivity notifications and concurrent drain requests must be deduplicated. Queue processing is bounded and idempotent.
- Dropbox backup requires a valid connected Dropbox OAuth account, required recovery material and an eligible network/scheduler opportunity. Automatic backup is best-effort; restore remains explicitly user-initiated, reviewed and confirmed.
- Future online capabilities must declare their purpose, data scope, authentication/consent requirements and offline fallback. Do not introduce a replacement master switch.

## GPS evidence and reverse geocoding

- Capture event-scoped GPS evidence locally at the source-defined driver transitions and Fuel submission. Preserve coordinates, accuracy, provider/source and the actual GPS-fix timestamp separately from the business event/purchase timestamp.
- GPS capture and local persistence must not depend on internet or reverse geocoding. A driver action or Fuel purchase must never wait for geocoding.
- Reverse geocoding is automatic deferred enrichment for captured coordinates. It runs when connectivity and the relevant platform scheduler permit; it does not require a Timeline session opt-in.
- Persist enrichment work separately from immutable source events/evidence. Use stable source identity, idempotency and restart-safe queue state.
- Store provider, lookup time, normalized locality and status as derived data. Never rewrite source coordinates, event timestamps, purchase timestamps or GPS-fix timestamps.
- Preserve pending work across offline periods, WebView reload/closure, Android process death/restart, retries and supported backup/restore flows.
- Never fabricate a GPS fix, reuse another event's fix, silently substitute last-known coordinates or present a later recovery fix as proof of the original event-time location.
- The PWA uses online/focus/pageshow/visibility/queue-update events plus one-shot timers only for persisted retry deadlines after actual failures. Android uses unique WorkManager jobs with a CONNECTED constraint, bounded batches and bounded backoff.

## Geocoding security and privacy

- Send only the individual event's latitude/longitude to the Sam Travels server-side Geoapify proxy.
- The proxy validates coordinate bounds and allowed origins, applies per-IP rate limiting, adds the Geoapify API key server-side and returns only a normalized locality label.
- The Geoapify API key remains a Cloudflare Worker secret. It must never appear in the PWA bundle, Vite environment variables, Android APK/resources, client requests, repository, logs or CI artifacts.
- If the proxy URL or server secret is not configured, enrichment remains unavailable; never fall back to a direct client-to-Geoapify request.
- Retain the actual failure class (offline/transport, authentication/configuration, provider unavailable, permanent not-found) without leaking credentials or unnecessary personal/financial data.

## Acceptance tests

- With the device/browser offline, verify all core workflows and local GPS evidence capture remain usable and durable.
- When connectivity returns, verify pending enrichment and configured backup work resume without polling or a user toggle.
- Verify PWA online/focus/pageshow/visibility and queue-update opportunities trigger bounded work; verify no recurring 60-second timer or reachability probe exists.
- Verify Android unique WorkManager processing uses network constraints, survives process interruption/restart within OS guarantees and applies bounded backoff.
- Verify Timeline enrichment runs automatically without a session opt-in and does not mutate source GPS evidence or timestamps.
- Verify Fuel purchase time and GPS-fix time remain distinct, including delayed or recovered GPS capture.
- Verify Dropbox OAuth, recovery material, backup scheduling and explicit restore confirmation remain enforced without a master Internet Access setting.
- Verify proxy origin/coordinate validation, rate limiting, secret isolation and minimal response behaviour.
- Verify browser and Room queue semantics, retry behaviour, source identity and backup/restore parity.
