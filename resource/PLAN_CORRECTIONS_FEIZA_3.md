# PLAN_CORRECTIONS_FEIZA_3 — Implementation Plan for Agent

> **Analyst:** Antigravity (planning turn only)
> **Generated:** 2026-11-30
> **Target Agent:** Any code-writing agent that has never seen this project

---

## SECTION 0 — CRITICAL GUARDRAILS (READ FIRST, OBEY ALWAYS)

### 🔴 FROZEN FILES — DO NOT TOUCH EVER
These files are **architecture contracts**. Any edit breaks the whole system.

| File | Why frozen |
|------|-----------|
| `frontend/src/types/contract.ts` | Single source of truth for all API DTOs/types |
| `frontend/vite.config.ts` | Build config, proxy settings |
| `backend/src/main/resources/application.yml` | MongoDB, Redis, JWT, CORS config |
| `frontend/src/features/auth/AuthContext.tsx` | Auth state machine |
| `frontend/src/components/ProtectedRoute.tsx` | Role guards |
| `frontend/src/api/http.ts` | API fetch wrapper |
| `infra/compose.prod.yaml` | Prod infrastructure |
| `frontend/package.json` | Dependency lock |
| `backend/pom.xml` | Maven dependency lock |

### 🟡 SAFE-TO-EDIT FILES (with care)
- All `frontend/src/features/**/*.tsx` page files
- All `frontend/src/components/*.tsx` shared components
- `frontend/src/app/Layout.tsx` (navbar — be careful, it touches all roles)
- `frontend/src/app/App.tsx` (routing — only add routes, never remove)
- Backend controllers/services/repositories — only ADD endpoints, never change existing signatures

### ✅ VERIFICATION COMMANDS (run after EVERY task)
```bash
# Frontend build (must have 0 TypeScript errors, 0 build errors)
cd OliveConnect/frontend && npm run build

# Backend tests (must stay 49/49 green)
cd OliveConnect && .\mvnw.cmd -B test -Dtest=HarvestStatusPolicyTest

# Frozen file check (must show 0 lines changed)
git diff -- frontend/src/types/contract.ts frontend/src/api/http.ts frontend/src/features/auth/AuthContext.tsx frontend/src/components/ProtectedRoute.tsx frontend/vite.config.ts
```

### 🚫 NEVER DO THESE
1. `npm install <package>` without checking if it's already in `package.json`
2. Add Tailwind classes not already used in the codebase without checking `tailwind.config.ts`
3. Create a new API endpoint without adding the TypeScript type in `contract.ts` (unless the type already exists)
4. Rename or delete any existing API endpoint or DTO field
5. Use `any` in TypeScript
6. Modify the existing MongoDB document structure for `orchard`, `harvestRequest`, `fieldAlert`, `notification`, `tour`, `vehicle`, `worker`, `bin`, `press`, `pressReception`
7. Break existing query keys — existing `useQuery` keys: `['orchards','mine']`, `['harvest-requests','mine']`, `['notifications']`, `['alerts','mine']`, `['alerts-queue']`, `['leader-tours']`, `['presses']`, `['press-receptions',page]`, `['tours-for-press']`, etc.

---

## SECTION 1 — PROJECT CONTEXT

### Stack
- **Backend:** Spring Boot 3.4.2, Java 21, MongoDB (spring-data-mongodb), Redis (session cache), port **8085**
- **Frontend:** React 18, TypeScript 5, Vite 6, TailwindCSS v4, React Query v5, React Router v6, React Hook Form + Zod, Lucide icons, port **5173**
- **Dev command:** `.\mvnw.cmd spring-boot:run` (backend), `npm run dev` (frontend)
- **Prod command:** `npm run build && npm run preview` (frontend)

### Roles (in `contract.ts` as `Role` union)
`FARMER | COLLECTION_MANAGER | TEAM_LEADER | LOGISTICS_MANAGER | PRESS_MANAGER | ADMIN`

### UI Architecture
- `Layout.tsx` = top navbar + sidebar + `<Outlet />`
- `App.tsx` = all routes with `<ProtectedRoute allowedRoles={[...]}>`
- All pages use `GlassCard` as the visual container
- Notifications live in `FarmerTrackingPage.tsx` currently (problem 4 wants them moved to global navbar)

### Key Shared Components
- `SearchableSelect.tsx` — single-select searchable dropdown (portal-based, `position: fixed`)
- `SearchableMultiSelect.tsx` — multi-select (same, portal-based)
- `StatusBadge.tsx` — colored label pill
- `GlassCard.tsx` — glass-morphism card container

---

## SECTION 2 — THE 14 PROBLEMS (Analysis + Fix Plan)

---

### PROBLEM 1 — Orchard maturity status can't be changed manually

**What the user said:** The orchard maturity states (Inconnue, Immature, En maturation, Optimale, Surmûre) are only visible on the map but there is no way to modify them in the app — either manually or automatically.

**Root cause:**
- `OrchardsPage.tsx` only has a `createOrchard` form — no edit form at all
- Backend has no `PATCH /orchards/{id}/maturity` endpoint (probably)
- The 5 maturity states map to `maturityStatus` field in `OrchardResponse` from `contract.ts`

**Decision:** Implement **manual edit only** for now (no automatic rules — that is a business logic design question beyond this scope). The admin/farmer can set maturity manually.

**What to implement:**

**Backend (check first if endpoint exists):**
1. Check `OrchardController.java` — look for `PATCH /orchards/{id}` or `PUT /orchards/{id}`
2. If missing: add `PATCH /orchards/{id}/maturity` endpoint that accepts `{ "maturityStatus": "OPTIMAL" }` and updates only that field
3. Check `MaturityStatus` enum exists in `contract.ts` already — if yes use it, if not add it

**Frontend — `OrchardsPage.tsx`:**
1. Add edit icon (pencil from lucide) on each orchard card row
2. When clicked, open an inline edit row (not a modal — keep it simple) with a `<select>` for `maturityStatus`
3. Options: `UNKNOWN → Inconnue`, `IMMATURE → Immature`, `MATURING → En maturation`, `OPTIMAL → Optimale`, `OVERRIPE → Surmûre`
4. Save button calls `PATCH /orchards/{id}/maturity` then `qc.invalidateQueries(['orchards','mine'])`
5. The maturity `<select>` values must match exactly what the backend enum expects

**Files to edit:**
- `frontend/src/features/orchards/OrchardsPage.tsx`
- `backend/src/main/java/tn/oliveconnect/orchard/OrchardController.java` (or equivalent path)
- `backend/src/main/java/tn/oliveconnect/orchard/OrchardService.java`

---

### PROBLEM 2 — Orchard position: add "choose on map" option

**What the user said:** When creating an orchard, instead of typing lon/lat manually, add a button that opens the map and lets you click to pick a position.

**Current state:** `OrchardsPage.tsx` has a "Ma position" GPS button that uses `navigator.geolocation`. The user wants a visual map picker additionally.

**Decision:** Add a **map picker modal** using the existing Leaflet map (already used in `OrchardsMapPage.tsx`). Do NOT introduce a new mapping library.

**What to implement:**

**Frontend:**
1. Create a new component `frontend/src/components/MapPickerModal.tsx`
   - Uses `react-leaflet` (already installed — confirm in `package.json`)
   - Renders a `<MapContainer>` centered on Sfax `[34.74, 10.76]` zoom 11
   - Clicking on the map places a marker and shows coordinate preview
   - "Confirmer" button returns `{lat, lng}` to parent via `onConfirm` callback
   - "Fermer" button closes without change
   - Renders via `createPortal(content, document.body)` with `z-index: 9999` fixed overlay
2. In `OrchardsPage.tsx`:
   - Add state `const [mapPickerOpen, setMapPickerOpen] = useState(false)`
   - Add a button "Choisir sur la carte 🗺️" next to the GPS button
   - On `MapPickerModal` confirm: call `setValue('longitude', lng)` and `setValue('latitude', lat)`

**Files to create:**
- `frontend/src/components/MapPickerModal.tsx`

**Files to edit:**
- `frontend/src/features/orchards/OrchardsPage.tsx`

**⚠️ Guardrail:** Do NOT edit `OrchardsMapPage.tsx` for this. Keep the picker self-contained.

---

### PROBLEM 3 — Orchard page: add edit verger

**What the user said:** "In the same page add edit verger" — meaning the orchard management page should allow editing an existing orchard.

**Root cause:** Currently only creation exists. No edit form.

**What to implement:**

**Backend:**
1. Check if `PUT /orchards/{id}` or `PATCH /orchards/{id}` exists
2. If not, add `PUT /orchards/{id}` that accepts `OrchardCreateRequest` body and updates all fields
3. Security: only the owner (FARMER who owns it) or ADMIN can update

**Frontend — `OrchardsPage.tsx`:**
1. Add `editingOrchard` state: `useState<OrchardResponse | null>(null)`
2. Add a pencil icon button on each orchard card
3. When clicked: populate a secondary form (same fields as create form) pre-filled with existing values
4. Submit calls `PUT /orchards/{id}` then invalidates `['orchards','mine']`
5. Cancel button returns to list view
6. The edit form can be shown below the create form (or replace it, your choice) — keep it simple

**Files to edit:**
- `frontend/src/features/orchards/OrchardsPage.tsx`
- Backend orchard controller + service

---

### PROBLEM 4 — Notifications: move out of FarmerTrackingPage, add global bell icon to navbar

**What the user said:**
- Remove the notifications panel FROM the tracking page
- Add a bell icon in the TOP navbar (same bar as logo + logout button)
- The bell shows unread count badge
- Clicking the bell opens a **popup/dropdown** showing all notifications with ALL the same functionalities (mark as read, delete one, delete all read, delete all)
- This change must apply to **every role that has notifications** (currently: FARMER — but check if other roles also get notifications)

**Current state:**
- Notifications are hard-coded inside `FarmerTrackingPage.tsx` (lines ~76–455)
- `Layout.tsx` has no notification logic at all

**Root cause:** Notifications were initially scoped to the farmer page but need to be global

**What to implement:**

**Step 1 — Identify which roles have notifications:**
- Check `NotificationController.java` — look at `@PreAuthorize` or security config
- If only FARMER: render bell only when `user.role === 'FARMER'`
- If multiple roles: render bell for all authenticated users

**Step 2 — Create `frontend/src/components/NotificationBell.tsx`:**
- Extract the notification state/queries/mutations from `FarmerTrackingPage.tsx` into this component
- Keep all mutations: `markRead`, `deleteOneNotif`, `deleteScopeNotifs`
- UI: a `<Bell>` icon button with an unread count badge (red circle with number)
- On click: toggle a dropdown panel (absolute/fixed positioned, z-50)
- The dropdown shows the notification list with same card UI as before
- Include: "Supprimer les lues" and "Tout supprimer" buttons with the same confirm flow
- Use `createPortal` if the dropdown gets clipped by navbar overflow

**Step 3 — Add `<NotificationBell />` to `Layout.tsx`:**
- Add it in the top header `<div className="flex items-center gap-3">` after the user name display and BEFORE the logout button
- Only render it when `user` is not null (authenticated)

**Step 4 — Remove notifications section from `FarmerTrackingPage.tsx`:**
- Delete the `notifsQuery`, `markRead`, `deleteOneNotif`, `deleteScopeNotifs`, `confirmDeleteScope` state and mutations
- Delete the entire notifications JSX block from the render
- Keep everything else (harvest request tracking, alert form, alerts list)

**⚠️ Guardrail:** Keep the import of `Bell`, `Check`, `X`, `Trash2` etc. in the new component. Don't delete them from lucide imports in the tracking page until you've confirmed they're not used elsewhere in that file.

**Files to create:**
- `frontend/src/components/NotificationBell.tsx`

**Files to edit:**
- `frontend/src/app/Layout.tsx`
- `frontend/src/features/tracking/FarmerTrackingPage.tsx`

---

### PROBLEM 5 — FarmerTrackingPage: add pagination on harvest requests (3 per page)

**What the user said:** Add pagination on the "Suivi de mes demandes" section — 3 requests per page.

**Current state:** `harvestQuery` fetches `/harvest-requests/mine` with no pagination parameters, displays all results.

**What to implement:**

**Backend (check first):**
1. Check if `/harvest-requests/mine` backend endpoint supports `?page=N&size=3`
2. If yes: proceed. If no: add `Pageable` support to that endpoint.

**Frontend — `FarmerTrackingPage.tsx`:**
1. Add state: `const [harvestPage, setHarvestPage] = useState(0)`
2. Update `harvestQuery` queryKey to `['harvest-requests', 'mine', harvestPage]`
3. Update queryFn to `apiFetch('/harvest-requests/mine?page=' + harvestPage + '&size=3')`
4. Render pagination below the list (see SECTION 5 for the copy-paste pattern)
5. Use `ChevronLeft` / `ChevronRight` from lucide (already imported in many pages)

**Files to edit:**
- `frontend/src/features/tracking/FarmerTrackingPage.tsx`

---

### PROBLEM 6 — Alerts (farmer side): add sort and filter on the "Mes alertes" section

**What the user said:** On the FarmerTrackingPage alerts list ("Mes alertes"), add:
- Sort by: date, priority, mass (note: "mass" may not apply to alerts — interpret as "severity level" or omit)
- Filter by: date range, priority, mass (same caveat)
- If you have more ideas, add them

**Current state:** `alertsQuery` fetches `/alerts` with no sort/filter, shows flat list.

**What to implement:**

**Frontend — `FarmerTrackingPage.tsx`:**
1. Add filter/sort controls bar above the alerts list:
   - `<select>` for sort: `createdAt,desc` (Récent → Ancien), `createdAt,asc` (Ancien → Récent), `priority,asc` (Haute → Basse), `priority,desc` (Basse → Haute)
   - `<select>` for status filter: `Toutes`, `Non résolues`, `Résolues`
   - Date range: two `<input type="date">` for "du" and "au" (optional, only filter client-side if backend doesn't support it)
2. Add state: `const [alertSort, setAlertSort] = useState('createdAt,desc')`
3. Add state: `const [alertStatusFilter, setAlertStatusFilter] = useState<'ALL'|'OPEN'|'RESOLVED'>('ALL')`
4. Update `alertsQuery` queryFn to append `&sort=${alertSort}` to the URL
5. For status filter: apply client-side if backend doesn't support it, or add `?status=OPEN` query param if the backend does

**Check backend:** Does `/alerts` accept `?status=OPEN&sort=priority,asc`? If not, do client-side filtering for status.

**Files to edit:**
- `frontend/src/features/tracking/FarmerTrackingPage.tsx`

---

### PROBLEM 7 — ResourcesPage Bennes tab: add capacity preview like Vehicles tab

**What the user said:** "Why in the Bin section it doesn't show preview capacity like it shows in the vehicle section? If I'm wrong explain it, if I'm right add it."

**Current state:** In `ResourcesPage.tsx`, the Vehicles tab shows `capacityKg` prominently. The Bennes (bins) tab likely shows the bin code and status but NOT the capacity.

**Analysis:** The user is correct — `BinResponse` has a `capacityKg` field. It should be displayed in the bin list just like vehicles show theirs.

**What to implement:**

**Frontend — `ResourcesPage.tsx` (Bennes tab section):**
1. Find the bin list rendering (search for `binSearch` or the tab `bennes`)
2. Add `{b.capacityKg} kg` display on each bin card, same style as vehicle cards
3. Also add a **visual capacity bar** if the bin has a `currentFillKg` or similar field — check `BinResponse` in `contract.ts`
4. If `BinResponse` has no fill field, just show `capacityKg` (max capacity) prominently

**Files to edit:**
- `frontend/src/features/logistics/ResourcesPage.tsx`

---

### PROBLEM 8 — AlertsQueuePage (Collection Manager): add pagination, toggle, and date sort

**What the user said:**
- Add pagination: 5 alerts per page
- Add toggle button: "Show all" vs "Show not resolved yet"
- Sort by date

**Current state:** `AlertsQueuePage.tsx` fetches all alerts with `sort=priority,asc&sort=createdAt,desc`, renders flat list with no pagination.

**What to implement:**

**Backend (check first):**
1. Does `GET /alerts` support `?page=N&size=5&status=OPEN`?
2. If not, add pagination support and optional status filter

**Frontend — `AlertsQueuePage.tsx`:**
1. Add state: `const [alertPage, setAlertPage] = useState(0)`
2. Add state: `const [showOnlyOpen, setShowOnlyOpen] = useState(false)`
3. Add sort state: `const [sortDir, setSortDir] = useState<'asc'|'desc'>('desc')` (by date)
4. Update queryKey: `['alerts-queue', alertPage, showOnlyOpen, sortDir]`
5. Update URL: `/alerts?page=${alertPage}&size=5&sort=createdAt,${sortDir}${showOnlyOpen ? '&status=OPEN' : ''}`
6. Add toggle button above the list: "Toutes les alertes" / "Non résolues uniquement"
7. Add a sort button: "Récent → Ancien" / "Ancien → Récent"
8. Add pagination controls: `< Prev [page X/Y] Next >`

**Files to edit:**
- `frontend/src/features/alerts/AlertsQueuePage.tsx`

---

### PROBLEM 9 — TeamLeaderToursPage: clarify "valider quantité" side effects + "clôturer" button logic

**What the user said:**
- "What are the side effects of validating the quantity/weight of the harvest? What happens if they found less or more?"
- "What is the difference between COMPLETED (with clôturer button) and COMPLETED (already clôturé)? If the button is useless, remove it."

**Analysis (do NOT code yet — clarify first, then implement):**

**Regarding quantity validation:**
Looking at `TeamLeaderToursPage.tsx`, the `qtyByStop` state stores a quantity per stop. When submitted, it likely calls a backend endpoint (check `/tours/{id}/stops/{stopId}/complete` or similar) that records `actualQuantityKg`.

The business logic question: what triggers when actual ≠ estimated? Check the backend service for any downstream effects (alerts? notifications to farmer? press capacity updates?).

**Decision for the agent:** Add explanatory text in the UI:
- When a stop is validated with a quantity, show a small info note: "La quantité réelle sera enregistrée. Tout écart par rapport à l'estimation initiale sera journalisé mais ne bloquera pas la progression."
- If the backend DOES trigger notifications or alerts on discrepancy, show that too.

**Regarding clôturer button:**
- If `t.status === 'COMPLETED'` and there's a "Clôturer" button that calls some endpoint — check if that endpoint exists and what it does
- If clicking "Clôturer" just marks the tour as `CLOSED` or `ARCHIVED` and nothing else happens, AND if `COMPLETED` already means the tour is fully done, then the button is redundant
- **Recommended action:** Remove the "Clôturer" button if it only changes status from `COMPLETED` to some equivalent final state without meaningful side effects. If it DOES have side effects (releasing resources, sending notifications), keep it but add a tooltip explaining what it does.

**Files to check:**
- `frontend/src/features/leader/TeamLeaderToursPage.tsx` (find `clôturer` or `close` button)
- `backend/src/main/java/tn/oliveconnect/tour/TourController.java`
- `backend/src/main/java/tn/oliveconnect/tour/TourService.java`

**Files to edit:**
- `frontend/src/features/leader/TeamLeaderToursPage.tsx`

---

### PROBLEM 10 — TeamLeaderToursPage: add pagination (5 per page) + map deep-link

**What the user said:**
- Add pagination: 5 tours per page
- Add the same "double-tap to see on map" and "map button" that other pages have

**Current state:** `toursQuery` fetches `/tours` with no pagination. No map deep-link.

**What to implement:**

**Backend:**
- Check if `/tours` for TEAM_LEADER role supports pagination. It should if it uses Spring Data Page.

**Frontend — `TeamLeaderToursPage.tsx`:**
1. Add state: `const [toursPage, setToursPage] = useState(0)`
2. Update queryKey: `['leader-tours', toursPage]`
3. Update queryFn: `/tours?page=${toursPage}&size=5`
4. Add pagination controls below the list
5. For map deep-link: each tour has `stops` array; each stop has `location` with coordinates
   - Add a map icon button on each tour card
   - Add `onDoubleClick` handler on the tour card (same pattern as `AlertsQueuePage.tsx`)
   - On click/double-click: navigate to `/map?lat=${lat}&lon=${lon}&zoom=14&label=${encodeURIComponent('Tournée ' + t.tourDate)}`
   - Use the first stop's location as the map target (or the orchard's centroid if available)
6. Import `useNavigate` from react-router-dom (already available)
7. Import `MapPin` from lucide (already in project)

**Files to edit:**
- `frontend/src/features/leader/TeamLeaderToursPage.tsx`

---

### PROBLEM 11 — ResourcesPage: "Ouvrier" status "MAINTENANCE" is illogical

**What the user said:** "Is it logical that an ouvrier (seasonal worker) has a MAINTENANCE state? I think it's not correct."

**Analysis:** 
- `MAINTENANCE` status makes sense for machines (vehicles, bins) but NOT for human workers
- For workers, the statuses should be: `AVAILABLE` and `UNAVAILABLE` (sick, absent, etc.)
- The current `ResourceStatus` enum in `contract.ts` likely has `AVAILABLE | MAINTENANCE`

**Decision:** 
- Do NOT change `contract.ts` (frozen)
- Do NOT change the backend enum (would break existing data)
- Instead: **relabel "MAINTENANCE" to "Indisponible" only for the workers tab** in the UI
- For vehicles and bins, keep "MAINTENANCE" / "En maintenance" as the label

**What to implement:**

**Frontend — `ResourcesPage.tsx`:**
1. Find where `resourceStatusStyles` is used in the workers tab
2. For the workers edit form `<select>` for status: change the option label from "Maintenance" to "Indisponible" (but keep value as `MAINTENANCE`)
3. For the workers list display: replace the "Maintenance" badge label with "Indisponible" only in the workers context
4. Create a separate style map for workers: `workerStatusStyles` where `MAINTENANCE` → label `Indisponible`, same colors as before

**Files to edit:**
- `frontend/src/features/logistics/ResourcesPage.tsx`

**⚠️ Guardrail:** Do NOT change `contract.ts`. Do NOT change the enum value sent to the backend. Only change display labels.

---

### PROBLEM 12 — TourPlannerPage: confusing UX when no bins left but étapes remain

**What the user said:** "This page is confusing — I'm stuck because there are still étapes (stops) but I can't proceed because there are no bins left. Explain this page more and recommend solutions."

**Analysis:**
- The TourPlannerPage assigns: requests (orchards), vehicles, workers, and bins to a tour
- A tour stop may require a bin to hold the harvested olives
- If all bins are assigned and there are still stops, the user is blocked
- This is a real UX/business logic gap — the UI doesn't explain why they're stuck

**What to implement (UI improvement + guidance):**
1. When the number of selected requests > number of selected bins, show a **warning banner**:
   > ⚠️ Vous avez {N} demandes sélectionnées mais seulement {M} bennes. Chaque arrêt nécessite au moins une benne. Ajoutez des bennes ou réduisez le nombre de demandes.
2. The "Créer & Planifier" button should be disabled when this condition is true
3. Add a small info icon (ℹ️) next to each section header explaining what that section is for:
   - **Demandes APPROVED**: Les vergers à récolter lors de cette tournée
   - **Véhicules LIBRES**: Les camions qui transporteront les bennes
   - **Ouvriers LIBRES**: L'équipe de cueillette
   - **Bennes LIBRES**: Les conteneurs pour stocker les olives (1 benne min. par arrêt)

**Files to edit:**
- `frontend/src/features/tours/TourPlannerPage.tsx`

---

### PROBLEM 13 — PressPage: add pagination + delete options

**What the user said:**
- Add pagination: 2 per page for "Capacité des pressoirs" (with sort/filter option)
- Add pagination: 5 per page for "Historique des réceptions"
- Add delete option for both sections

**Current state:**
- `pressesQuery` fetches all presses (usually < 10, so pagination is less critical)
- `receptionsQuery` already paginates with `page=${historyPage}&size=10` — but user wants 5 per page and needs delete

**What to implement:**

**A) Capacité des pressoirs:**
1. If there are many presses, add client-side pagination (usually there are only 2-3 presses per cooperative, so show all but add sort by capacity)
2. Add sort by: name A-Z, capacity (high→low), fill percentage
3. Add a "Supprimer pressoir" button (only for ADMIN role) with confirmation
4. Backend: add `DELETE /presses/{id}` endpoint (check if it exists first)

**B) Historique des réceptions:**
1. Change `size=10` to `size=5` in the receptionsQuery
2. Add a "Supprimer" button on each reception entry (only for PRESS_MANAGER or ADMIN)
3. Backend: check if `DELETE /press-receptions/{id}` exists; if not, add it
4. On delete: invalidate `['press-receptions', historyPage]` and `['press-receptions', 'all-for-dedup']`

**Security rule:** Delete buttons must only render when `canManagePress` is true (already defined in `PressPage.tsx` as `user?.role === 'PRESS_MANAGER' || user?.role === 'ADMIN'`).

**Files to edit:**
- `frontend/src/features/press/PressPage.tsx`
- Backend press controller + service

---

### PROBLEM 14 — OrchardsMapPage: improve clustering visual for nearby orchards

**What the user said:** "The numbers and idea of grouping nearby orchards is good but it doesn't look professional. Find another way to make it better."

**Current state:** The map uses Leaflet with some clustering (probably using numbers on markers). The user finds the cluster markers look unprofessional.

**Decision:** Improve cluster marker styling. Options (pick the best):

**Option A (Recommended — no new library):** Use custom divIcon for clusters with a styled circle that looks like this:
- Large olive-colored circle background
- Bold number inside in white
- Subtle drop shadow
- Scale with count (small: ≤10, medium: 11-50, large: >50)

**Option B:** Install `react-leaflet-cluster` (a wrapper around `leaflet.markercluster`) for polished clusters with spiderfy on click.

**Decision default:** Go with **Option A first** (no new dependency). If the result still doesn't look right, then install the cluster library.

**What to implement:**

**Frontend — `OrchardsMapPage.tsx`:**
1. Find where cluster icons are created (search for `divIcon`, `L.divIcon`, or cluster marker code)
2. Replace the icon HTML with a styled div:
```html
<div style="
  width: 40px; height: 40px;
  border-radius: 50%;
  background: rgba(85, 107, 47, 0.85);
  border: 2px solid rgba(255,255,255,0.7);
  backdrop-filter: blur(4px);
  color: white;
  font-weight: 700;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 8px rgba(0,0,0,0.25);
">42</div>
```
3. Scale the circle size based on count
4. For single orchards (not clustered): use a small olive-leaf icon or a solid olive-green pin

**Files to edit:**
- `frontend/src/features/map/OrchardsMapPage.tsx`

---

## SECTION 3 — IMPLEMENTATION ORDER (Priority)

Do these in this exact order to minimize merge conflicts:

| Priority | Task | Complexity | Files |
|----------|------|------------|-------|
| 1 | **P4** — Global notification bell (Layout.tsx) | High | Layout.tsx, FarmerTrackingPage.tsx, new NotificationBell.tsx |
| 2 | **P5** — Harvest request pagination | Low | FarmerTrackingPage.tsx |
| 3 | **P6** — Alerts filter/sort (farmer) | Low | FarmerTrackingPage.tsx |
| 4 | **P8** — AlertsQueuePage pagination + toggle | Medium | AlertsQueuePage.tsx |
| 5 | **P10** — TeamLeaderToursPage pagination + map | Medium | TeamLeaderToursPage.tsx |
| 6 | **P9** — Clôturer button clarification | Low | TeamLeaderToursPage.tsx |
| 7 | **P13** — PressPage pagination + delete | Medium | PressPage.tsx + backend |
| 8 | **P11** — Worker status label fix | Low | ResourcesPage.tsx |
| 9 | **P7** — Bin capacity display | Low | ResourcesPage.tsx |
| 10 | **P12** — TourPlannerPage UX warnings | Medium | TourPlannerPage.tsx |
| 11 | **P1** — Orchard maturity manual edit | Medium | OrchardsPage.tsx + backend |
| 12 | **P3** — Orchard edit form | Medium | OrchardsPage.tsx + backend |
| 13 | **P2** — Map picker modal for orchard position | High | new MapPickerModal.tsx |
| 14 | **P14** — Map cluster visual improvement | Medium | OrchardsMapPage.tsx |

---

## SECTION 4 — DECISION DEFAULTS

When you are unsure what to do, follow these defaults:

| Situation | Default decision |
|-----------|-----------------|
| Backend endpoint missing | Add a new minimal endpoint, don't modify existing ones |
| Type needed that isn't in contract.ts | Add to `contract.ts` ONLY if it's a new DTO; never modify existing types |
| New npm package needed | Only add if absolutely no alternative; prefer existing lucide/react-query/react-hook-form/zod tools |
| Ambiguous role permission | ADMIN can always do everything; match existing role guards in similar pages |
| Ambiguous UI design | Copy the exact same pattern from another page (e.g., AlertsQueuePage pagination → copy to LeaderToursPage) |
| "Show only X per page" | Use Spring Data `Pageable` on backend: `?page=0&size=N` |
| Client-side vs server-side filter | Prefer server-side; fall back to client-side only if adding backend param is complex |
| Modal vs inline UI | Prefer inline (no modal) unless the content is large; keep UI simple |
| Delete with confirmation | Always require a second click/confirmation; never delete on first click |

---

## SECTION 5 — PATTERNS TO REUSE

### Pagination controls pattern (copy from ResourcesPage.tsx Ouvriers tab):
```tsx
<div className="flex items-center justify-between pt-3 border-t border-olive-900/10">
  <span className="text-xs text-olive-700/70 tabnum">
    Page {page + 1} / {data?.totalPages ?? 1} · {data?.totalElements ?? 0} éléments
  </span>
  <div className="flex items-center gap-1">
    <button
      onClick={() => setPage(p => p - 1)}
      disabled={page === 0}
      className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10"
    >
      <ChevronLeft className="h-4 w-4" />
    </button>
    <button
      onClick={() => setPage(p => p + 1)}
      disabled={!data || page >= data.totalPages - 1}
      className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10"
    >
      <ChevronRight className="h-4 w-4" />
    </button>
  </div>
</div>
```

### Map deep-link navigation pattern (copy from AlertsQueuePage.tsx):
```tsx
const navigate = useNavigate();
const openOnMap = (lat: number, lon: number, label: string) => {
  navigate(`/map?lat=${lat}&lon=${lon}&zoom=14&label=${encodeURIComponent(label)}`);
};
// On card:
onDoubleClick={(e) => { if (!shouldIgnoreDblClick(e.target)) openOnMap(lat, lon, label); }}
```

### Toggle button pattern:
```tsx
<div className="flex items-center gap-2">
  <button
    onClick={() => setShowOnlyOpen(false)}
    className={cn("px-3 h-8 rounded-lg text-xs font-semibold transition-colors",
      !showOnlyOpen ? "bg-olive-600 text-cream-50" : "glass-subtle text-olive-800 hover:bg-olive-600/10"
    )}
  >Toutes</button>
  <button
    onClick={() => setShowOnlyOpen(true)}
    className={cn("px-3 h-8 rounded-lg text-xs font-semibold transition-colors",
      showOnlyOpen ? "bg-olive-600 text-cream-50" : "glass-subtle text-olive-800 hover:bg-olive-600/10"
    )}
  >Non résolues</button>
</div>
```

### Delete with confirmation pattern (copy from FarmerTrackingPage.tsx):
```tsx
{confirmDeleteId === item.id ? (
  <div className="flex items-center gap-1.5">
    <span className="text-xs text-[#b33a3a]">Confirmer ?</span>
    <button onClick={() => deleteOne.mutate(item.id)} className="...">Oui</button>
    <button onClick={() => setConfirmDeleteId(null)} className="...">Non</button>
  </div>
) : (
  <button onClick={() => setConfirmDeleteId(item.id)} className="...">
    <Trash2 className="h-4 w-4" />
  </button>
)}
```

---

## SECTION 6 — FINAL CHECKLIST

After ALL tasks are done:

- [ ] `npm run build` → 0 errors, 0 TypeScript errors
- [ ] `.\mvnw.cmd -B test -Dtest=HarvestStatusPolicyTest` → 49/49 pass
- [ ] `git diff -- frontend/src/types/contract.ts` → 0 changes (unless a new DTO was needed and added cleanly)
- [ ] `git diff -- frontend/src/api/http.ts frontend/vite.config.ts backend/src/main/resources/application.yml` → 0 changes
- [ ] Notifications work in the bell icon for FARMER role
- [ ] The notification panel no longer appears in FarmerTrackingPage
- [ ] Harvest requests paginate at 3 per page
- [ ] Orchard list shows edit and maturity controls
- [ ] Bin capacity is visible in ResourcesPage Bennes tab
- [ ] Workers show "Indisponible" instead of "Maintenance" in label (but backend still receives MAINTENANCE)
- [ ] AlertsQueuePage has pagination 5/page + toggle
- [ ] TeamLeaderToursPage has pagination 5/page + map button
- [ ] PressPage historique is 5/page + delete works
- [ ] No new console errors introduced
- [ ] `git add -A && git commit -m "feat: corrections feiza plan 3"` → clean commit
- [ ] `git push origin main`
