# 🛠️ OliveConnect — Implementation Plan for the 11 requests in `machekil_feiza (1).pdf`

> **Audience:** the implementing agent. **Author role:** analyst/planner. This document contains **no implementation**, only analysis, specs, guardrails and acceptance criteria.
> **Read the whole document before touching any file.** Execute phases in order. If any instruction conflicts with a guardrail, **STOP and report** instead of improvising.

---

## 0. How to read the PDF (numbering)

The PDF labels ("2)", "3)"…) are placed *after* each screenshot, so the text under a screenshot belongs to the item **above** the label. The trailing "12)" is empty (unused). Real list = **11 requests**:

| ID | Role(s) | Request (summary) | Page / file area |
|---|---|---|---|
| **R1** | Team leader (+ collection mgr) | "Feuille de route PDF" must print **only the tour with its details**: no logo, no "Déconnexion", no sidebar | `TeamLeaderToursPage.tsx`, `Layout.tsx`, `index.css` |
| **R2** | Farmer | Ability to **delete notifications** (they take too much space) | `FarmerTrackingPage.tsx` + notification API |
| **R3** | Collection mgr | Resource picking in `/collection/tours` is impractical → **searchable dropdown lists** | `TourPlannerPage.tsx` |
| **R4** | Logistics mgr | **Input validation** (types/formats) when adding resources; e.g. `azerty` must be rejected as a plate | `ResourcesPage.tsx` + backend DTOs |
| **R5** | Logistics mgr / admin | **Remove the "Matériel" section** | `ResourcesPage.tsx` |
| **R6** | Logistics / collection | One tour per chef per day → add **chef filter + date** (searchable dropdown) in the calendar | `ResourcesPage.tsx` (calendar tab), planner |
| **R7** | Press mgr | `/press/receptions` is confusing → **simpler, user-friendly UX** | `PressPage.tsx` |
| **R8** | Admin + logistics | **Edit / delete** existing resources | `ResourcesPage.tsx` + backend `DELETE` |
| **R9** | Admin + collection mgr | Click a tour → **details** (stops, resources…) | `TourPlannerPage.tsx` + backend details endpoint |
| **R10** | Admin + collection mgr | **Double-click** an alert / harvest request → go to the **map** at the orchard | `AlertsQueuePage.tsx`, `CollectionRequestsPage.tsx`, `OrchardsMapPage.tsx` |
| **R11** | Admin | Import page: **cannot add files** → proper import from local/drive folder; plus **export** in the same format | `AdminPage.tsx` + `ImportService` + new export endpoint |

---

## 1. GLOBAL GUARDRAILS (absolute — they override everything below)

1. ❌ **Never modify `frontend/src/types/contract.ts`** (frozen). New DTO types go in a **new file** `frontend/src/types/extensions.ts`, clearly commented "additive, not part of contracts-v1".
2. ❌ **Never change** the local port `8085` (`application.yml` → `${SERVER_PORT:${PORT:8085}}`), `frontend/vite.config.ts`, `.env`, `infra/compose.prod.yaml`, `infra/nginx/default.conf`.
3. ❌ **Never add `@Transactional`** on Mongo services (standalone Mongo, no replica set). Use ordering / explicit checks.
4. ❌ **Never relax or move `@PreAuthorize`** on existing endpoints (esp. `PressController`: `POST /press-receptions` and `PATCH /presses/{id}/capacity` stay `PRESS_MANAGER` only). New endpoints get their **own explicit** `@PreAuthorize`.
5. ❌ **Never modify** `HarvestStatusPolicy`, the 4 facades' existing method signatures (`HarvestRequestFacade`, `NotificationFacade`, `TourFacade`, `CacheInvalidator`), `AuthContext.tsx`, `ProtectedRoute.tsx`, JWT code, `SecurityConfig` rules.
6. ❌ **Never rename or remove** existing DTO fields / JSON keys / enum values / error codes (`ApiError` shape, `PageResponse` shape). Additive only. Existing `assertExactKeys` tests must keep passing untouched (they assert exact key sets of *existing* responses).
7. ❌ **Do not install new npm/Maven dependencies.** Check `package.json` / `pom.xml` first; everything below is doable with what exists (React 18, TanStack Query, react-hook-form + zod, lucide-react, Tailwind v4, Leaflet, react-leaflet-cluster, Spring Data Mongo, Jackson). If you believe one is *indispensable*, stop and ask.
8. ❌ **No destructive data operations** (no dropping collections, no mass deletes, no seed changes that wipe data). The only allowed data write outside normal CRUD is the documented `externalId` backfill in R11 (decision D2).
9. ❌ **Never touch** `HarvestRequestService`, `HarvestRequestFacadeImpl`, `PressService.recordReception` business rules, dashboard services, rate limiter, `MongoIndexConfig` (except where a section below explicitly says so).
10. ✅ All user-visible text in **French**. Error messages from backend in French (match existing style: short, "Obligatoire", "Doit être > 0"…).
11. ✅ Follow the **existing architecture**: 4 layers (controller → service → repository/document + DTO records), controllers return DTOs never Documents, ids as `String`, dates `Instant`/`LocalDate`, errors via `ApiException` factories, role check = `@PreAuthorize` (403) / ownership = service (404).
12. ✅ **Environment (Windows):** JDK 21 only:
    ```
    $env:JAVA_HOME = "C:\Program Files\Java\jdk-21"; $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
    ```
    Backend check after each backend step: `.\mvnw.cmd compile -DskipTests` and `.\mvnw.cmd test -Dtest=HarvestStatusPolicyTest`.
    Integration tests (`*IntegrationTest`) need either Docker (`-Dtestcontainers.enabled=true`) or local Mongo+Redis on default ports. Run them if available; if not, say so explicitly in the final report (never claim they passed).
13. ✅ Frontend check after each frontend step: from `frontend/` → `npm run build` → **0 TypeScript errors**.
14. ✅ **One logical change at a time, small commits** (do not commit/push unless asked). Do not reformat or refactor unrelated code. Do not rename files.
15. ✅ **Every new write endpoint must be covered by an integration test** (nominal + at least one 400/403/404/409 as relevant) and added to `SecurityMatrixTest` when it is role-restricted.
16. ✅ Keep MSW mocks (`frontend/src/mocks/handlers.ts`) in sync for every new endpoint (response shapes identical to the real API).

---

## 2. Verified facts about the current code (do not re-discover, do not assume otherwise)

- **Roles → endpoints today:** `GET /tours` & `/tours/{id}`: COLLECTION_MANAGER, LOGISTICS_MANAGER, ADMIN, TEAM_LEADER (own), PRESS_MANAGER. `POST /tours`, `/plan`, `/cancel`: **COLLECTION_MANAGER only**. `DELETE /tours/{id}`: COLLECTION_MANAGER, ADMIN. `GET /users/team-leaders`: **COLLECTION_MANAGER only**. `GET /resources/availability`: LOGISTICS, COLLECTION, ADMIN. `GET /resources/{kind}`: LOGISTICS, COLLECTION, ADMIN, PRESS. `POST/PATCH /resources/{kind}`: LOGISTICS, ADMIN. **No `DELETE /resources`** exists. `GET /orchards/{id}`: owner farmer, COLLECTION, ADMIN.
- `TourResponse` has **ids only** (`vehicleIds`, `workerIds`, `binIds`, `teamLeaderId`); stops have `orchardId/orchardName` but no farmer, no coordinates. A **TEAM_LEADER cannot read `/resources/*`** (403) → names cannot be resolved client-side for the leader → a new backend endpoint is needed (A2).
- **Same-day leader conflict is already enforced server-side** (`TourService.checkSameDayConflicts` → `409 RESOURCE_CONFLICT` with `fieldErrors.teamLeaderId`). R6 is therefore **UI/UX + availability visibility**, not a new business rule.
- `TourPlannerPage` shows `availQuery.data.workers.slice(0, 10)` and `bins.slice(0, 10)` → **only 10 workers/bins are ever selectable** (a real bug, visible in the screenshot: 15 workers free, 10 shown). Selections are also **not cleared when the date changes** (stale ids possible).
- `ResourcesPage` calendar tab calls `/tours?size=50` (sorted `tourDate desc`, page 0) then filters by date **client-side** → tours on the chosen date can be missing if >50 tours exist.
- `TeamLeaderToursPage` print button = `window.print()` on the **whole page**; `Layout` header/sidebar/guided-tour modal are not hidden in print; `index.css` sets a background image on `html`.
- `NotificationController` has only `GET` and `POST /{id}/read`. `NotificationRepository` has `findByIdAndUserId`.
- `ImportService.parseCsv`: `lines.get(0).split(",")`, **no BOM stripping, no `;` delimiter support, no quoted-field support**. `parseJson` only accepts a top-level array and stringifies values (`String.valueOf`) → a JSON array value like `["A","B"]` becomes `"[A, B]"`.
- `skills` convention in CSV = `PICKING|PRUNING|TRACTOR` joined by `|`.
- Existing fixtures that new validation will touch: `ResourceIntegrationTest` (worker phone `"+216 00 000 000"`, plate `"123 TUN 4567"`, bin `"BIN-014"`), `TourIntegrationTest` (worker phones `"1"`, `"2"`; plate `"100 TUN 1"`; bins `"BIN-1"`, `"BIN-2"`), `sample-data/examples/vehicles_sample.csv` (plate `"123 TN 4567"` — uses `TN`, not `TUN`), seed data (`"121 TUN 4501"`, `"BIN-001"`, `"+216 74 101 201"`), `frontend` placeholder `BEN-003` (inconsistent with `BIN-`).
- Map page (`OrchardsMapPage.tsx`) already has filters, clustering, `keepPreviousData`, debounce, `maxBounds`. It does **not** read URL params.
- `PressService.recordReception` does **not** decrement `availableCapacityKg` (capacity is only changed via PATCH).

---

## 3. Decisions & open questions (agent: implement the **default**, mention in final report)

| # | Topic | Default decision | Why / note for the product owner |
|---|---|---|---|
| **D1** | R5 "Remove Matériel" | Remove it **from the UI only** (tab, form, list, KPI "Matériel dispo", labels). **Keep** backend endpoints, `equipment` collection, seed, tests, `ResourceAvailabilityResponse.equipment` and `contract.ts` types untouched. | ⚠️ The professor's subject (§I.4 actors table + §II "Système de gestion des ressources") **does mention matériel (filets, vibrateurs)** for the logistics role. The request says "not in the prof plan" — that is only partly true. UI-only removal is reversible; report this to the user. |
| **D2** | R11 export round-trip | Export in **exactly the import format**. For documents lacking `externalId`, the export service **backfills** `externalId = "OC-" + <mongoId>` (one-time, idempotent, audited) so that re-importing the export updates instead of duplicating. | Alternative (rejected: complex upsert-by-_id). Must be logged + `AuditService.record("EXPORT_BACKFILL"…)`. |
| **D3** | R11 "import from drive" | Provide drag-and-drop + "Parcourir mon ordinateur" (the OS dialog already reaches locally-synced Google Drive/OneDrive folders). **No** Google Drive OAuth/Picker and **no import-from-URL** (SSRF risk, needs credentials). | Ask the user if a real Drive picker is required (separate task). |
| **D4** | R6 interpretation | (a) Calendar tab: date picker + **searchable chef filter** + chef availability for that date; (b) planner chef select shows which chefs are **busy that day** (disabled). | The "one tour per chef/day" rule already exists in the backend. |
| **D5** | R7 capacity | Do **not** change backend semantics (reception does not auto-decrement capacity). UI shows the capacity **before/after as a preview only** and keeps the manual capacity adjustment. | Ask the user whether reception should auto-decrement press capacity (backend change, out of this plan). |
| **D6** | R8 delete | Hard delete **only if never referenced**; otherwise `409` with a message telling to set the status to `MAINTENANCE`. | Avoids orphan ids in tours and silently dropping receptions from dashboard bin-fill-rates (`$lookup`+`$unwind`). |
| **D7** | Formats (R4) | Plate: Tunisian Latin format `NNN TUN NNNN` (1–3 digits, `TUN`, 1–4 digits). Phone: 8 digits, first digit 2–9, optional `+216`. Bin code `BIN-` + 1–4 digits. See R4. | Tests/fixtures listed in §2 **must be updated** accordingly. |
| **D8** | R10 interaction | Implement **double-click** as requested **plus** a visible "Voir sur la carte" button (double-click is undiscoverable and unreliable on mobile). | Must not trigger when clicking inner buttons/inputs. |

Existing bad data (`azerty`, 4321 kg) is **not** auto-cleaned: after R8 the user deletes/edits it from the UI.

---

## 4. Execution order (dependencies)

```
PHASE A  Backend (additive)        A1 notifications delete (R2)
                                   A2 tour details endpoint (R9, R1)
                                   A3 tours filters + leaders availability (R6, R3)
                                   A4 resources: validation + uniqueness + DELETE (R4, R8)
                                   A5 import hardening + export endpoint (R11)
                                   A6 docs + tests + security matrix
PHASE B  Frontend shared           B1 SearchableSelect / SearchableMultiSelect (R3, R6, R7, R8)
                                   B2 print infrastructure (R1, R9)
                                   B3 apiDownload helper + extensions.ts types + MSW mocks
PHASE C  Pages                     C1 R1  C2 R2  C3 R3+R9+R6(planner)  C4 R4+R5+R6+R8
                                   C5 R7  C6 R10  C7 R11
PHASE D  Verification              build, tests, manual UAT per role
```
Do R5 (removal) **before** R4/R8 in `ResourcesPage` so you don't validate/edit code that will be deleted.

---

# PHASE A — BACKEND (additive only)

## A1 · Notifications: delete (R2)

**Endpoints (new)** in `NotificationController` / `NotificationService` / `NotificationRepository`:
- `DELETE /api/v1/notifications/{id}` → `204`. Owner only; someone else's or unknown id → **404** (ownership rule). Any authenticated role.
- `DELETE /api/v1/notifications?scope=read|all` → `204`. Deletes **only the caller's** notifications (`read` = those with `readAt != null`; `all` = every one). Missing/invalid `scope` → `400 VALIDATION_ERROR`.
- Repository: add derived methods (delete by `id`+`userId`, by `userId`, by `userId` + `readAt` not null). Never delete by id alone (would allow cross-user deletion).
- No audit needed. No cache. Must not change `NotificationFacade`.

**Tests:** extend `NotificationIntegrationTest` — owner deletes (204, then list shows 0), other user → 404 and the notification still exists, `scope=read` keeps unread, `scope=all` clears only the caller's, bad scope → 400. Add rows to `SecurityMatrixTest` only if you add role-restricted routes (these are "any authenticated": VISITOR → 401).

## A2 · Tour details endpoint (R9 + feeds R1)

**`GET /api/v1/tours/{id}/details`** → new DTO `TourDetailsResponse` in `TourDtos` (new record, **do not touch `TourResponse`**):
- tour core: `id, tourDate, status, startedAt, completedAt`
- `teamLeader`: `{id, fullName, phone}` or `null`
- `vehicles[]`: `{id, type, registration, capacityKg, status}`; `workers[]`: `{id, fullName, phone, skills[], status}`; `bins[]`: `{id, code, capacityKg, status}`
- `stops[]` (ordered by `sequence`): `{stopId, sequence, harvestRequestId, orchardId, orchardName, farmerId, farmerName, farmerPhone, location{type,coordinates[lon,lat]}|null, plannedQuantityKg, actualQuantityKg, status, note}`
- `totals`: `{plannedKg, actualKg, vehicleCapacityKg, binCapacityKg}` (computed server-side, `BigDecimal`/numbers consistent with existing money-like fields).

**Access:** `@PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN','LOGISTICS_MANAGER','TEAM_LEADER')")`. **TEAM_LEADER must be the assigned leader, otherwise 404** (same rule as `TourService.get`). `PRESS_MANAGER` and `FARMER` are **not** allowed (farmer phone numbers are PII).
**Implementation hints (follow existing patterns):** reuse the repositories already injected in `TourService` for workers/vehicles/bins (`findAllById`); resolve leader/farmers from the `users` collection and orchard coordinates from `orchards` via the already-injected `MongoTemplate` (precedent: `verifyTeamLeader`). Missing/deleted referenced docs must **not** crash: return the id with a placeholder name (e.g. `"(supprimé)"`). Handle stops whose `farmerId`/`orchardId` is null or not a valid ObjectId defensively. Bounded by contract limits (≤30 workers, ≤20 stops) → no pagination needed. Respect JSON `null` inclusion convention (keys always present).

**Tests:** new `TourDetailsIntegrationTest`: plan a tour (reuse helpers from `TourIntegrationTest`), assert exact top-level keys, names resolved, `404` for another leader, `403` for farmer/press, `401` anonymous, `404` unknown id, deleted resource doesn't crash. Add the route to `SecurityMatrixTest` (needs an existing tour id → keep it in the dedicated test instead if the matrix has no fixtures).

## A3 · Tours list filters + leaders availability (R6, R3)

1. **`GET /api/v1/tours`**: add **optional** params `date` (ISO `yyyy-MM-dd`) and `teamLeaderId`; keep `status`, paging, sorting, roles and the TEAM_LEADER auto-scope exactly as is. Implement through a small `TourSearchRepository` on `MongoTemplate` (same pattern as `HarvestRequestSearchRepository` / `FieldAlertSearchRepository`) so combinations don't explode derived-method names. Existing indexes `idx_tours_date_status` and `idx_tours_leader_date` already cover this — **do not touch `MongoIndexConfig`**. A TEAM_LEADER passing another `teamLeaderId` is ignored (still scoped to self). Invalid `date` → 400.
2. **`GET /api/v1/tours/leaders-availability?date=YYYY-MM-DD`** (literal path; declared so it doesn't collide with `/{id}` — Spring picks literal first, same trick as `/resources/availability`). Roles: COLLECTION_MANAGER, LOGISTICS_MANAGER, ADMIN. Returns **all active TEAM_LEADERs**: `[{leaderId, fullName, phone, busy, tourId|null, tourStatus|null}]` where `busy` = assigned to a non-`CANCELLED` tour on that date. `date` required (400 if missing).
   - Rationale: `GET /users/team-leaders` is COLLECTION-only and returns no availability; **don't change it** (existing planner + `PLAN_CORRECTIONS_BUGS` guardrail).
3. Do **not** change `checkSameDayConflicts` (server rule stays the source of truth).

**Tests:** list filtered by `date`, by `teamLeaderId`, both, with `status`; leader scoping unchanged; availability marks busy/free, ignores cancelled tours; 400 on missing/invalid date; roles (farmer 403, visitor 401).

## A4 · Resources: validation, uniqueness, DELETE (R4, R8)

All in `resource/dto/ResourceDtos.java` + `ResourceService` + controller. Messages in French. **Validation lives in the backend (authoritative); the frontend mirrors it.** Because `ResourceService.parseAndValidate` validates records manually, annotations on `*Request` and `*Patch` records work for both create and PATCH (nullable fields in Patch are skipped by `@Pattern`/`@Min`).

**Formats (D7) — `Request` and `Patch`:**

| Resource | Field | Rule |
|---|---|---|
| Vehicle | `registration` | regex `^\d{1,3} ?TUN ?\d{1,4}$` (case-insensitive input) → **normalized** to uppercase with single spaces (`NNN TUN NNNN`). Message: *"Format attendu : 123 TUN 4567"* |
| Vehicle | `type` | enum already (TRACTOR/TRUCK) |
| Vehicle | `capacityKg` | integer 100–30 000 |
| Worker | `fullName` | 2–100 chars, Unicode letters, spaces, `'` and `-` only (no digits) |
| Worker | `phone` | after stripping spaces: `^(\+216)?[2-9]\d{7}$`; stored normalized as `+216 XX XXX XXX` |
| Worker | `skills` | ≥1 entry, ≤10, each `^[A-Z_]{2,30}$` (UPPERCASE tokens, deduplicated). UI offers a fixed list: `PICKING`, `PRUNING`, `TRACTOR` |
| Bin | `code` | `^BIN-\d{1,4}$`, uppercase-normalized |
| Bin | `capacityKg` | integer 50–2 000 |

**Uniqueness (application-level, case/space-insensitive on normalized value, excluding the document itself on PATCH) → `409 DUPLICATE_RESOURCE` with `fieldErrors.{registration|code|phone}`:** vehicle `registration`, bin `code`, worker `phone` (recommended). Do **not** add Mongo unique indexes (existing data may contain duplicates).

**New `DELETE /api/v1/resources/{kind}/{id}`** → `204`; roles `LOGISTICS_MANAGER`, `ADMIN`; unknown kind → 400; unknown id → 404; **blocked with 409 `INVALID_STATE_TRANSITION`** if referenced (D6): workers/vehicles/bins referenced by **any tour** (add `exists…Containing` derived methods to `TourRepository`, additive), bins also referenced by any `press_receptions.binId` (use `MongoTemplate.exists` on the collection to avoid depending on the press module). Message e.g. *"Cette benne est utilisée par une tournée ou une réception : passez-la en Maintenance au lieu de la supprimer."* Keep `equipment` kind working (D1).
**PATCH rules to keep/add:** do not accept `status = IN_USE` from the API (tours own that state) → 400 (planned decision J2 in the contract doc). Editing is allowed for any other field.

**Import alignment:** apply the **same normalization + format checks to `ImportService` VEHICLES / WORKERS rows** (reuse one shared validator/normalizer class; don't duplicate regexes). Update `sample-data/examples/vehicles_sample.csv` plate to `123 TUN 4567` (it currently uses `TN`).

**Fixtures/tests to update (in the same change):** `ResourceIntegrationTest` (phone `"+216 00 000 000"` → a valid number such as `"+216 98 111 222"`; keep plate/bin valid), `TourIntegrationTest` (worker phones `"1"`/`"2"` → valid distinct numbers; bins `BIN-1`/`BIN-2` remain valid under `BIN-\d{1,4}`), MSW mock workers. **Add tests:** each invalid format → 400 with the right `fieldErrors` key; duplicate plate/code/phone → 409; PATCH to a duplicate → 409; PATCH keeping own value → 200; DELETE free resource → 204; DELETE referenced by a tour → 409; DELETE bin with a reception → 409; DELETE by COLLECTION_MANAGER/PRESS → 403; IN_USE patch → 400.

## A5 · Import hardening + Export (R11)

**Import (`ImportService`, no new dependency):**
- Strip UTF-8 **BOM**; accept `\r\n`; **auto-detect delimiter** (`,` or `;`, from the header line); support **RFC-4180 quoted fields** (commas/quotes/newlines inside quotes) with a small hand-written parser; trim header names.
- JSON: accept a top-level array of flat objects; if a value is a JSON array (e.g. `skills`), join with `|` instead of `String.valueOf`; if the root is not an array → `400` with a clear French message.
- Unknown/missing header columns → a clear job-level error (one `RowError(row=1, field=<column>, …)`), not 100 identical "Champ obligatoire" lines.
- Keep idempotency semantics, `MAX_ERRORS=100`, statuses and the `ImportJobResponse` 11-key shape **unchanged** (`ImportIntegrationTest` must still pass untouched).
- Add tests: BOM file, `;`-delimited file, quoted comma in a name, JSON with array `skills`, wrong root type.

**Export (new)** — `GET /api/v1/admin/exports/{type}?format=csv|json` (`@PreAuthorize("hasRole('ADMIN')")`; `type` = `ImportType`; default `csv`; invalid → 400):
- **Same columns, same value encodings as the import contract** (`docs/data-dictionary.md`): ORCHARDS (`farmerEmail` resolved from `users`, booleans as `true/false`), WORKERS (`skills` joined by `|`), VEHICLES, PRESSES, MATURITY_READINGS (`orchardExternalId`), WEATHER_OBSERVATIONS, PRESS_CAPACITY (`pressExternalId`, `availableCapacityKg`). JSON export = array of flat objects with the same keys; numbers as numbers, `skills` as the `|`-joined **string** (so it re-imports).
- CSV: UTF-8, `,` delimiter, proper quoting/escaping (write one escape function, unit-tested), header row first.
- **Backfill (D2):** before exporting a collection, assign `externalId = "OC-" + id` to documents lacking one (bulk, only where missing); log count; `AuditService.record(actor, "EXPORT", …)` and `"EXPORT_BACKFILL"` when >0. For `MATURITY_READINGS` the referenced orchard must have an `externalId` (backfill orchards too, or skip rows whose orchard cannot be resolved and say so in a response header `X-Export-Skipped`).
- Response headers: `Content-Disposition: attachment; filename="<TYPE>_<yyyyMMdd>.<ext>"` (filename starts with the TYPE so it also matches the `ScheduledInboxImporter` naming convention), correct `Content-Type`. Cap at 50 000 rows (stream or reject with 400/413 beyond).
- Accepted risk to document: CSV cells starting with `=`,`+`,`-`,`@` (phones start with `+`) are **not** prefixed, to keep round-trip fidelity; mention in the report.
- **Tests:** round-trip test = export ORCHARDS/WORKERS/VEHICLES → import the produced file → `insertedCount = 0`, `updatedCount = N`, no duplicates; exact header set equals the data dictionary; non-admin 403; bad type/format 400.

## A6 · Docs
Update `docs/api-contract.md` (new endpoints: notifications DELETE, `tours/{id}/details`, `tours/leaders-availability`, `tours` new query params, `resources` DELETE + validation rules, `admin/exports`), `docs/data-dictionary.md` (validated formats + export), and `sample-data/examples/vehicles_sample.csv`. **Docs follow the code, never the reverse.**

---

# PHASE B — FRONTEND SHARED PIECES

## B1 · `SearchableSelect` and `SearchableMultiSelect` (`frontend/src/components/`)

One accessible, reusable pair (no new library). Used by R3, R6, R7, R8.

**Common behavior:** text input that filters options; **accent- and case-insensitive** matching on `label` + optional `description` (e.g. plate + capacity, worker skills/phone); dropdown panel `max-h` ~15rem with its own scroll; closes on outside click / `Esc` / selection (single); keyboard: ↑/↓/Enter/Esc/Tab, `role="combobox"`, `aria-expanded`, `aria-controls`, `role="listbox"/"option"`; renders at most ~100 matches with an "Affinez la recherche (N autres)" footer; "Aucun résultat" empty state; loading + disabled states; per-option `disabled` + `hint` (e.g. *"Déjà affecté ce jour"*); `z-index` above sibling cards but **below** the sticky header (header is `z-40`); works inside `GlassCard` (backdrop-filter creates a stacking context — verify the panel isn't clipped); touch targets ≥ 40 px; works at 360 px width.
**Multi-select extras:** selected items shown as removable **chips** above/inside the field in selection order; "Tout sélectionner (filtrés)" / "Effacer"; `max` prop (blocks extra selections and shows "x / max"); optional count summary. Props are generic (`options: {value, label, description?, badge?, disabled?, hint?}[]`, `value`, `onChange`, `placeholder`, `max?`, `isLoading?`, `id`, `aria-label`).
**Guardrail:** purely presentational; no data fetching inside the component.

## B2 · Print infrastructure (R1, R9)

- Add a **global `@media print`** block in `index.css` (do not alter the screen styles): hide everything except a dedicated print root (`body * {visibility:hidden}` pattern, or an equivalent that also removes layout space), set `html` background to white/no image, disable `backdrop-filter`/box-shadow, set `@page` margins (~12 mm, A4 portrait), avoid page breaks inside stop rows.
- A `TourRoadmapSheet` component (plain white, black text, **no logo, no user name, no "Déconnexion", no sidebar, no buttons**) rendered **only on demand through a portal** into the print root, from a `tourDetails` object (A2). Content: title "Feuille de route — Tournée du <date>", status, chef (name + phone), vehicles (plate, capacity), workers (name, phone), bins (code, capacity), **stops table** (n°, orchard, farmer + phone, planned kg, a **blank "Récolté (kg)" column** for handwriting when not yet completed, else the actual kg), totals, signature/notes box, generation timestamp in plain text.
- A small `usePrintTour` helper: set the tour → wait for render (details loaded) → `window.print()` → clear on `afterprint`. Print only the selected tour, never the whole page.

## B3 · Misc shared
- `frontend/src/types/extensions.ts`: `TourDetailsResponse`, `LeaderAvailability`, etc. (mirrors A2/A3 exactly).
- `frontend/src/api/download.ts`: `apiDownload(path, filename)` using `tokenStore` + `fetch` + `Blob` + temporary anchor; parses `ApiError` JSON on failure. **Do not modify `http.ts`.**
- `frontend/src/mocks/handlers.ts`: add handlers for every new endpoint (notifications DELETE, tours details, leaders-availability, tours filters, resources DELETE/PATCH, exports). Keep `VITE_USE_MOCKS=false` default.

---

# PHASE C — PAGES (per request: diagnosis → spec → edge cases → acceptance)

## R1 · Roadmap print = only the tour (`TeamLeaderToursPage.tsx`)
- **Diagnosis:** `window.print()` prints the app shell (logo, user block, "Déconnexion", sidebar) and the *whole list*.
- **Spec:** replace the button action with `usePrintTour(tour.id)` (B2). Fetch `/tours/{id}/details` (A2; leader is allowed for own tour) on click, show a small "Préparation…" state on the button, then print the sheet. Button label keeps "Feuille de route (PDF)" + tooltip "Imprimer ou enregistrer en PDF". Available for every status (planned / in progress / completed). Same button reused by R9 for collection mgr/admin.
- **Edge cases:** details request fails → inline error, no empty print; tour with 0 stops; very long names wrap; 20 stops → multi-page without cutting a row.
- **Do not:** touch the leader's start/complete/validate logic, quantity inputs, or `StatusBadge`.
- **Acceptance:** print preview (Chrome) shows **only** the roadmap, no header/logo/logout/sidebar/buttons/background; other tours are absent; works on mobile print-to-PDF.

## R2 · Delete notifications (`FarmerTrackingPage.tsx`)
- Per-notification delete (X / trash icon, `aria-label`), **"Supprimer les lues"** and **"Tout supprimer"** (confirm step, same Oui/Non inline pattern already used in the planner), disabled when nothing to delete.
- Make the list compact: scroll container (`max-h` ~ 28rem, `overflow-y-auto`), collapse long messages; unread count badge in the card title.
- Mutations get `onError` → existing `errorMsg` banner; success → invalidate `['notifications']`. Keep `refetchInterval` and "Marquer lu".
- **Acceptance:** deleting removes the item immediately; other users' notifications unaffected; empty state "Aucune notification." appears; page doesn't jump/crash on `createdAt` null (keep the existing null-safe slice).

## R3 · Searchable resource pickers (`TourPlannerPage.tsx`)
- Replace the four checkbox blocks + chef `<select>` with **searchable selects** (B1):
  1. Demandes APPROVED → multi-select (label = orchard name, badge URGENT, description = `kg · preferredDate`), max 20. Order of selection = stop `sequence`; show an ordered list below with ↑/↓ reorder and remove (sequence must stay 1..n contiguous).
  2. Vehicles → multi, max 10, description = capacity; show **sum capacity vs sum planned kg** as an informational line (warn, don't block).
  3. Workers → multi, max 30 (description = skills/phone). **Remove the `.slice(0, 10)`**.
  4. Bins → multi, max 20 (description = capacity). **Remove the `.slice(0, 10)`**.
  5. Chef → single-select (from R6/A3 availability, busy ones disabled with hint).
- **Fix stale selections:** when `tourDate` or availability data changes, drop selected ids that are no longer available.
- Keep untouched: two-step creation (`POST /tours` → `POST /tours/{id}/plan`), `draftTourId` logic, conflict banner (`409` fields), disabled-button rule, cancel/delete/pagination/filter on the right panel, `teamLeaderId` state name and payload keys.
- **Admin read-only:** `ADMIN` can open this route but backend plan/cancel/team-leaders are COLLECTION-only. For ADMIN: hide the planning form (show "Mode consultation" banner like `PressPage`), skip the team-leaders / planning queries (`enabled: role === 'COLLECTION_MANAGER'`), hide "Annuler", keep "Supprimer" (allowed) and details (R9).
- **Acceptance:** with 15 workers/19 bins/7 vehicles all are searchable and selectable; typing "ouvrier 1" filters; chips removable; limits enforced; 360 px usable.

## R9 · Tour details (`TourPlannerPage.tsx`, right panel)
- Clicking a tour card (outside its buttons — stop propagation on Annuler/Supprimer/confirm buttons) opens a **details modal/side sheet** (`Esc` closes, focus restored) loading `/tours/{id}/details` lazily (`enabled` only when opened).
- Sections: header (date, status badge, started/completed times), **Chef** (name, phone), **Véhicules**, **Ouvriers**, **Bennes**, **Arrêts** (n°, orchard, farmer + phone, planned vs actual kg, status, note, per-stop **"Voir sur la carte"** → R10 deep link), totals, buttons **"Imprimer la feuille de route"** (R1 sheet) and Close. Loading/error/empty states. Visible for COLLECTION_MANAGER and ADMIN (and also reachable for LOGISTICS if that role ever opens the page — not required).
- Cards show `cursor-pointer` + keyboard activation (Enter/Space, `role="button"`, `tabIndex=0`).
- **Acceptance:** a tour with 3 stops shows 3 stops with farmer info; deleted resource shows "(supprimé)" not a crash; a tour with unknown id shows the 404 message.

## R4 + R5 + R6 + R8 · Resources page (`ResourcesPage.tsx`)
Do in this order: **R5 → R4 → R8 → R6**. Consider splitting the file into small components in `features/logistics/` (tab components + a shared `resourceSchemas.ts`) — allowed since it reduces risk; keep the route and exported `ResourcesPage` name.

**R5 — remove Matériel (D1):** delete the `materiel` tab, its form/list/mutation/queries/state, `EQUIPMENT_LABELS`, the unused imports (`Wrench`, `EquipmentType`, `EquipmentResponse`), and the **"Matériel dispo" KPI** (grid becomes 3 KPIs). Do **not** touch backend, contract types, seed, tests, or `ResourceAvailabilityResponse`. Mention D1 caveat in the report.

**R4 — input control:** implement forms with **react-hook-form + zod** (already used elsewhere) with schemas mirroring A4 exactly (single source in `resourceSchemas.ts`); inline field errors in French; normalize on blur/submit (uppercase plate, spaced phone, `BIN-` uppercase); submit disabled until valid; show backend `fieldErrors` (409 duplicate → under the right field). Vehicle form gets a **type select** (Tracteur/Camion) — the button label becomes "Ajouter véhicule" (currently hardcoded TRACTOR). Worker skills = multi-select chips from the fixed list (B1). Fix the bin placeholder to `BIN-001`. Numeric inputs: integer only, `min`/`max`/`step`.
**Acceptance:** `azerty` → "Format attendu : 123 TUN 4567" and cannot be submitted; `123 tun 4567` is accepted and stored as `123 TUN 4567`; duplicate plate → inline 409 message.

**R8 — edit/delete:** every row in Ouvriers/Véhicules/Bennes gets **Modifier** (inline row editor or modal, same validated form pre-filled; status selectable `AVAILABLE`/`MAINTENANCE` only) and **Supprimer** (inline Oui/Non confirm). Backend 409 (D6) message displayed verbatim with the hint to use Maintenance. Add a **search box + server pagination** (`page`/`size`) to each list (lists can be long). Roles: page is LOGISTICS_MANAGER + ADMIN (already the route rule) — no extra gating needed; do not show these controls to anyone else.
**Acceptance:** edit a plate → persisted + list refreshed; delete an unused bin → gone; delete a bin used by a tour/reception → friendly 409; the bad `azerty` record can now be fixed or deleted.

**R6 — calendar tab:** keep the date picker; add a **searchable chef filter** (single-select, "Tous les chefs") fed by `/tours/leaders-availability?date=`; show a chef availability list for the date (free / busy + link to the tour), and the tours list fetched **server-side** with `date` (+ `teamLeaderId`) params (A3) instead of `?size=50` client filtering. Keep the three availability KPIs. Show tour status for all non-cancelled tours that day (planned/in progress/completed), clearly labelled.
**Acceptance:** choosing a chef + date shows only that chef's tour(s); a chef already on a tour that day is flagged busy; correct even with >50 tours in DB.

## R7 · Press reception UX (`PressPage.tsx`)
- **Diagnosis:** one dense form (5 fields + unlabeled IDs), truncated option text ("Tournée du 2026-12-06 [COMPLETED] — 1 b…"), cryptic error "Réception déjà enregistrée…", history shows only weight/date (no tour/bin/press names), capacity adjusted by an unexplained "-1 000 kg" button.
- **Spec (PRESS_MANAGER only; keep read-only mode for COLLECTION/ADMIN exactly as now):** a **guided 4-step form** with a visible progress indicator and a live summary card:
  1. **Pressoir** — cards (name, available / daily capacity, % bar); selected highlighted.
  2. **Tournée** — searchable single-select (B1), only `IN_PROGRESS`/`COMPLETED`, readable label "06/12/2026 · Chef X · 1 arrêt · 450 kg récoltés"; empty state explaining why no tour is eligible.
  3. **Benne** — only the tour's bins; each shows code + capacity and **"✓ déjà réceptionnée" (disabled)** computed from the receptions list (tourId+binId) → prevents the duplicate error before it happens; progress "2/3 bennes réceptionnées". Auto-select when only one remains.
  4. **Pesée & qualité** — weight input (kg, integer/decimal > 0, `max` = bin capacity, inline error), quality as **three large buttons A/B/C** with one-line meanings, optional notes. Summary + **"Confirmer la réception"**; show press capacity before → after as a **preview only (D5)**.
- Friendly error mapping: `DUPLICATE_RESOURCE` → "Cette benne a déjà été réceptionnée pour cette tournée.", validation → field-level; success toast/banner + form reset to step 3 (same tour) for fast successive entries.
- **History:** table/cards with date-time, tour date, bin code, press name, weight, grade badge, with names resolved from the already-fetched tours/bins/presses (graceful "(inconnu)" fallback); pagination.
- **Capacity:** replace "-1 000 kg" with an explicit "Ajuster la capacité disponible" inline input (0…daily, integer, inline error) + Enregistrer, calling the existing PATCH; keep the existing `onError`.
- **Do not:** change `PressController` roles, `recordReception` semantics, or the receptions payload keys.
- **Acceptance:** a first-time user completes a reception without help; duplicate bins can't be selected; history is readable.

## R10 · Double-click → map (`AlertsQueuePage.tsx`, `CollectionRequestsPage.tsx`, `OrchardsMapPage.tsx`)
- **Deep link contract (map):** `/map?lat=<>&lon=<>&zoom=<n>&orchard=<id>&label=<text>`. Validate (lat ∈ [-90,90], lon ∈ [-180,180], zoom 6–18, defaults 17); ignore invalid params. The map must **fly to** the target (inner component using `useMap().flyTo`, reacting to param changes — `MapContainer` center is initial-only), then let the existing debounced `BboxWatcher` refresh the bbox. Add a **highlight marker** (pulsing ring, not inside the cluster group) with popup (label) at the target, and a **"← Retour"** button when arriving from a deep link. Do not alter existing filters, clustering, `keepPreviousData`, `[lon,lat]→[lat,lon]` swap, `maxBounds`.
- **Alerts page:** the alert already carries `location` → navigate directly using alert coordinates (label = type + short description).
- **Requests page:** the response has no coordinates (contract frozen) → on activation call `GET /orchards/{orchardId}` (allowed for COLLECTION_MANAGER and ADMIN), show a short loading state on the card, then navigate; 404/failure → inline error, no navigation.
- **Interaction (D8):** `onDoubleClick` on the card **and** a visible "Voir sur la carte" icon button; ignore events whose target is inside `button, input, select, textarea, a`; add `touch-action: manipulation` and `user-select: none` on the clickable header area (avoid text selection on double-click and double-tap zoom). Add `title`/hint text "Double-clic : voir sur la carte".
- **Acceptance:** double-click an alert/request → map opens centered on the orchard, marker highlighted, popup open; works for admin and collection manager; map still public for visitors.

## R11 · Import / Export (`AdminPage.tsx`)
- **Diagnosis (verified in code):** native unstyled file input; and server-side CSV parser rejects typical locally-created files (French Excel uses `;`, UTF-8 BOM, quoted fields) with a wall of "Champ obligatoire" errors — see A5.
- **Import UI:** a **drop zone** (drag & drop + big "Parcourir mon ordinateur" button; mention "dossier local ou Drive synchronisé" in help text — D3) with: client checks (extension `.csv`/`.json`, ≤ 5 MB, non-empty), selected file card (name, size, remove), **preview of the first 5 rows + detected row count** (parse client-side with the same delimiter/BOM tolerance; for JSON verify array root), a **"Télécharger un modèle"** link per import type (client-generated from a constant map of headers + one example row, kept in sync with `docs/data-dictionary.md`), the type select with a one-line description of the columns, and "Importer" (disabled until valid). Result card with the 4 counters and the **full scrollable error list** (row, field, message) + "Télécharger le rapport d'erreurs (CSV)" (client-side).
- **Export UI:** "Exporter" block: type select + format (CSV/JSON) + button → `apiDownload('/admin/exports/{type}?format=…', '<TYPE>_<date>.<ext>')`; loading + error states; note "Le fichier exporté peut être ré-importé tel quel".
- **Keep:** the users/roles block, `uploadMutation` payload (`type` + `file` multipart), `onError` handlers.
- **Acceptance:** a semicolon/BOM CSV from French Excel imports correctly; exported ORCHARDS re-imports with 0 inserted / N updated; templates download; errors are readable.

---

# PHASE D — VERIFICATION

**Automated**
- Backend (JDK 21): `compile`, `HarvestStatusPolicyTest` (49/49), all `*IntegrationTest` if Mongo/Redis (or Docker) available — including the **unchanged** existing ones (`ImportIntegrationTest`, `NotificationIntegrationTest`, `TourIntegrationTest`, `SecurityMatrixTest`) plus the new tests above. State clearly if some could not run.
- Frontend: `npm run build` → 0 errors.
- Guardrail diff checks: `git diff` empty for `contract.ts`, `vite.config.ts`, `application.yml` port, `PressController` annotations, `HarvestStatusPolicy`, facades, `AuthContext`, `ProtectedRoute`, `http.ts`, `compose.prod.yaml`; no new dependency in `package.json`/`pom.xml`; no `@Transactional` added.

**Manual UAT (real backend, seeded data `--seed --farmers=20`, password `Secret#123`)**

| Account | Checks |
|---|---|
| `leader@example.test` | R1: print preview of one tour = roadmap only (no logo/logout/sidebar) |
| `farmer@example.test` | R2: delete one / read / all notifications; no crash |
| `collection@example.test` | R3 pickers (search, limits, 15 workers all visible, stale selection cleared, busy chefs disabled); R9 tour details + print; R10 double-click on request and alert → map highlight |
| `logistics@example.test` | R4 `azerty` rejected, duplicates rejected; R5 no Matériel anywhere; R8 edit/delete (+409 on used); R6 calendar chef+date |
| `press@example.test` | R7 4-step flow, duplicate bin disabled, readable history, capacity adjust |
| `admin@example.test` | R9 details (read-only planner); R10; R8; R11 import `;`-CSV + BOM, export→re-import 0 duplicates |
| any other role | new endpoints return 401/403/404 as specified |
| 360 px viewport | pickers, press wizard, details modal, drop zone usable without horizontal scroll |

---

## 5. Out of scope — observed but **do not fix** (mention in the report only)

- `AlertsQueuePage` requests `sort=priority,asc`, which sorts the strings alphabetically (HIGH, LOW, MEDIUM) so "triées par priorité" is not truly by severity.
- `PressService.recordReception` does not consume press capacity (D5).
- Real Google Drive picker / import by URL (D3).
- `docs/openapi.yaml` is an outdated skeleton (springdoc `/v3/api-docs` is the live source) — don't rewrite it.

## 6. Final report the agent must return

For each of R1–R11: **Done / Partially / Not done**, files changed, endpoints added, tests added (and whether they were actually executed), fixtures changed, any guardrail that blocked work, and the answers/assumptions for **D1–D8** (especially D1 — matériel is mentioned in the professor's subject — and D2 — `externalId` backfill on export).
