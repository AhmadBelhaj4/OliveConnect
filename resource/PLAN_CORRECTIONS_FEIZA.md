# 🛠️ Plan de Corrections — Retours `machekil feiza.pdf`

> **Rôle de ce document :** Guide d'analyse et d'implémentation complet (avec guardrails) répondant aux 4 points remontés dans `machekil feiza.pdf`.  
> **Ne pas coder sans suivre les étapes et guardrails ci-dessous.**

---

## 📋 Résumé des 4 problèmes & causes racines réelles

| # | Symptôme signalé | Cause racine vérifiée dans le code | Zone(s) à corriger |
|---|---|---|---|
| **1** | Données perdues dans MongoDB à chaque redémarrage | `commands.txt` lance `--seed`, et `DataSeeder.java` **supprime 8 collections (`deleteMany`)** à chaque démarrage si `--seed` est présent. | `DataSeeder.java`, `commands.txt`, `a.txt` |
| **2** | Carte non pro + crash au zoom (il ne reste que l'image de fond) | 1) Aucun `ErrorBoundary` → toute exception démonte tout React jusqu'au background CSS.<br>2) Lors du zoom, `data` passe à `undefined` pendant le refetch `bbox`, démontant les `<Marker>` dans `<MarkerClusterGroup>` en pleine animation Leaflet.<br>3) Pas de `maxBounds`, pas de debounce, et les filtres API ne sont pas exposés. | `ErrorBoundary.tsx`, `Layout.tsx`, `OrchardsMapPage.tsx` |
| **3** | Liste des tournées polluée par les annulées, pas de bouton Supprimer ni pagination | `TourController` n'a pas de `DELETE /tours/{id}` ; `TourPlannerPage.tsx` charge page 0 sans pagination ni filtre et n'a pas de bouton Supprimer. | `TourController.java`, `TourService.java`, `TourPlannerPage.tsx`, `handlers.ts` |
| **4** | « Accès refusé. » sur Enregistrer une réception en tant que `COLLECTION_MANAGER` | `PressController` réserve `POST /press-receptions` et `PATCH /presses/{id}/capacity` à `PRESS_MANAGER` (RBAC normal), mais `PressPage.tsx` affiche le formulaire d'écriture à `COLLECTION_MANAGER` / `ADMIN` au lieu de passer en **mode lecture seule**. | `PressPage.tsx` *(ne pas relâcher la sécurité backend)* |

---

## 🚫 GUARDRAILS GLOBAUX

1. ❌ **Ne JAMAIS modifier `frontend/src/types/contract.ts`** (contrat figé).
2. ❌ **Ne JAMAIS changer le port local `8085`** dans `backend/src/main/resources/application.yml` (`${SERVER_PORT:${PORT:8085}}`) ni toucher `frontend/vite.config.ts`.
3. ❌ **Ne JAMAIS relâcher `@PreAuthorize("hasRole('PRESS_MANAGER')")`** sur `POST /press-receptions` et `PATCH /presses/{id}/capacity` dans `PressController.java`.
4. ❌ **Ne JAMAIS autoriser la suppression (`DELETE`) d'une tournée active** (`PLANNED`, `IN_PROGRESS`, `COMPLETED`) — seules les tournées `DRAFT` ou `CANCELLED` peuvent être supprimées.
5. ❌ **Ne JAMAIS retirer `@EnableMongoAuditing`** de `OliveconnectApplication.java`.
6. ✅ **Compiler/tester le backend uniquement avec JDK 21** :
   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Java\jdk-21"
   $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
   .\mvnw.cmd -B test -Dtest=HarvestStatusPolicyTest
   ```
7. ✅ **Exécuter `npm run build`** dans `OliveConnect/frontend/` après les modifications frontend (**0 erreur TypeScript** requise).

---

## FIX 1 — Persistance MongoDB au redémarrage (`DataSeeder.java`)

### Diagnostic exact
Dans `OliveConnect/commands.txt`, la commande fournie lance :
`.\mvnw.cmd spring-boot:run "-Dspring-boot.run.arguments=--seed --farmers=20"`  
Or `DataSeeder.java` (lignes 67–69) exécute systématiquement `deleteMany(new Document())` sur `users`, `orchards`, `harvest_requests`, `workers`, `vehicles`, `bins`, `equipment`, `presses` dès que `--seed` est présent ! Toutes les données créées manuellement sont donc détruites (et les IDs référencés par `tours` / `press_receptions` deviennent orphelins).

### Actions à réaliser
1. **Fichier :** `backend/src/main/java/tn/oliveconnect/data/seed/DataSeeder.java`
   - Ajouter un flag explicite pour la réinitialisation destructive :
     ```java
     boolean forceReset = args.containsOption("reset-seed") || raw.contains("--reset-seed");
     if (!requested && !forceReset) return;

     if (!forceReset && users.count() > 0) {
         log.info("Base déjà peuplée ({} utilisateurs) — seed ignoré pour préserver vos données. Passez --reset-seed pour réinitialiser.", users.count());
         return;
     }
     ```
   - Placer cette vérification **avant** la boucle `deleteMany(...)` (ligne 67).
   - *(Si `forceReset` est passé, inclure aussi `"tours"`, `"press_receptions"`, `"field_alerts"`, `"notifications"`, `"audit_events"` dans le reset si nécessaire pour éviter les références orphelines lors d'un vrai reset).*
2. **Fichiers :** `OliveConnect/commands.txt` et `OliveConnect/a.txt` (et `../commands.txt` si présent)
   - Garder `--seed --farmers=20` (désormais sûr : ne peuple que si la base est vide), et documenter en commentaire `--reset-seed --farmers=20` uniquement si l'utilisateur veut volontairement tout remettre à zéro.

### Guardrails FIX 1
- ❌ Ne pas modifier `MongoIndexConfig.java` (il assure les index de manière idempotente sans supprimer de documents).
- ❌ Ne pas modifier `infra/compose.yaml` (le volume `mongo_data:/data/db` est déjà persistant).

---

## FIX 2 — Carte (`/map`) professionnelle, optimisée & anti-crash au zoom

### Diagnostic exact
1. **Écran vide avec uniquement l'image de fond :** Aucun composant React `ErrorBoundary` n'existe dans `App.tsx` / `Layout.tsx`. Lorsqu'une erreur survient dans `/map`, toute l'arborescence React crashe, ne laissant visible que le fond CSS de `<html>` (`olive-bg.jpg`).
2. **Crash au zoom :**
   - `OrchardsMapPage.tsx` appelle `setBbox` dans `BboxWatcher` (`moveend`) **sans debounce** et **sans `placeholderData: keepPreviousData`**.
   - À chaque zoom, `bbox` change → `data` redevient `undefined` pendant le chargement → `<MarkerClusterGroup>` tente de démonter tous les `<Marker>` pendant que `leaflet.markercluster` joue l'animation de zoom → exception Leaflet non interceptée (`TypeError`).
   - Absence de `maxBounds` / `minZoom` : dézoomer au-delà des bornes `[-180,180] / [-90,90]` génère une erreur HTTP 400 `Bornes géographiques invalides`.
3. **UX basique :** Pas de filtres (maturité, variété, statut de récolte pourtant déjà implémentés dans `OrchardMapService.java`), pas de bouton "Recentrer sur Sfax", pas de styles dédiés aux clusters/popups.

### Actions à réaliser

#### 2A — Créer un `ErrorBoundary` global
- **Nouveau fichier :** `frontend/src/components/ErrorBoundary.tsx`
  - Class component React standard (`componentDidCatch`, `getDerivedStateFromError`).
  - Affiche une `<GlassCard>` propre en français avec un bouton **"Réessayer"** (qui réinitialise l'erreur) et un bouton **"Retour à l'accueil"**.
- **Fichier :** `frontend/src/app/Layout.tsx`
  - Envelopper `<Outlet />` (ligne 197) avec `<ErrorBoundary>` (et lui passer `key={location.pathname}` via `useLocation()` pour qu'un changement de route réinitialise automatiquement l'état d'erreur).

#### 2B — Optimiser et stabiliser `OrchardsMapPage.tsx`
- **Fichier :** `frontend/src/features/map/OrchardsMapPage.tsx`
  1. **Éviter le démontage pendant le zoom :**
     - Importer `keepPreviousData` depuis `@tanstack/react-query` et ajouter `placeholderData: keepPreviousData` sur `useQuery`.
     - Ajouter un debounce (`300 ms` via `useEffect` / `setTimeout`) sur la mise à jour de `bbox` dans `BboxWatcher`.
     - Borner les coordonnées dans `BboxWatcher` (`Math.max(-179.9, Math.min(179.9, ...))` pour `lon` et `[-89.9, 89.9]` pour `lat`).
     - Dans `<MapContainer>`, ajouter `minZoom={6}`, `maxZoom={18}`, `worldCopyJump={false}`, `maxBounds={[[-85, -180], [85, 180]]}`, `maxBoundsViscosity={1.0}`.
     - Sur `<MarkerClusterGroup>`, passer `chunkedLoading` et `removeOutsideVisibleBounds={false}`.
  2. **Rendre la carte professionnelle :**
     - Ajouter une barre de filtres connectée aux query params déjà supportés par le backend (`/orchards/map?bbox=...&maturity=...&variety=...&harvestStatus=...`) :
       - Sélecteur **Maturité** (`Toutes`, `OPTIMAL`, `APPROACHING`, `IMMATURE`, `OVERRIPE`, `UNKNOWN`)
       - Sélecteur **Variété** (`Toutes`, `Chemlali`, `Chetoui`, `Oueslati`, `Zalmati`)
       - Sélecteur **Statut récolte** (`Tous`, `SUBMITTED`, `APPROVED`, `SCHEDULED`, `IN_PROGRESS`)
     - Afficher un badge compteur propre (**`{data?.features.length ?? 0} verger(s) affiché(s)`**) et un indicateur discret de chargement (`isFetching`) sans masquer la carte.
     - Ajouter un bouton **"Recentrer sur Sfax"** (via un sous-composant interne utilisant `useMap().setView([34.73, 10.76], 11)`).
     - Améliorer la hauteur de la carte (`style={{ height: 540, width: '100%' }}`) et le design des `<Popup>` (badges colorés pour maturité/statut récolte, surface, variété).

### Guardrails FIX 2
- ❌ **Ne JAMAIS supprimer la route `/map`** de `App.tsx` ou `Layout.tsx`.
- ❌ Conserver impérativement `[lon, lat]` → `[lat, lon]` lors du passage des coordonnées GeoJSON à Leaflet `<Marker position={[lat, lon]}>`.
- ❌ Conserver `maturityStyles` depuis `../_shared/statusStyles`.

---

## FIX 3 — Tournées planifiées : Supprimer, filtrer les annulées & Pagination

### Diagnostic exact
Sur le panneau droit de `TourPlannerPage.tsx`, toutes les tournées annulées s'affichent (`Tournées planifiées (10)` avec 8 `Annulée` à `0 arrêt(s)`), il n'y a ni bouton Supprimer, ni filtre, ni pagination (`TourPlannerPage.tsx` appelle `/tours` sans `page`/`size`).

### Actions à réaliser

#### 3A — Backend : Endpoint `DELETE /api/v1/tours/{id}` (+ filtre statut optionnel)
- **Fichier :** `backend/src/main/java/tn/oliveconnect/tour/controller/TourController.java`
  - Ajouter :
    ```java
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN')")
    public void delete(@PathVariable String id) {
        service.delete(id);
    }
    ```
  - Sur `list(...)`, ajouter un paramètre optionnel `@RequestParam(required = false) TourStatus status` et le passer à `service.list(me, status, pageable)`.
- **Fichier :** `backend/src/main/java/tn/oliveconnect/tour/repository/TourRepository.java`
  - Ajouter si absentes :
    - `Page<TourDocument> findByStatus(TourStatus status, Pageable pageable);`
    - `Page<TourDocument> findByStatusNot(TourStatus status, Pageable pageable);`
    - `Page<TourDocument> findByTeamLeaderIdAndStatus(String teamLeaderId, TourStatus status, Pageable pageable);`
- **Fichier :** `backend/src/main/java/tn/oliveconnect/tour/service/TourService.java`
  - Mettre à jour `list(...)` (et conserver l'overload 2 args si utilisé ailleurs) pour filtrer par `status` si non null (et optionnellement supporter `excludeCancelled` ou laisser le filtre `status` gérer).
  - Ajouter `public void delete(String id)` :
    ```java
    public void delete(String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (t.getStatus() != TourStatus.DRAFT && t.getStatus() != TourStatus.CANCELLED) {
            throw ApiException.invalidTransition("Seule une tournée DRAFT ou CANCELLED peut être supprimée. Annulez-la d'abord.");
        }
        tours.deleteById(id);
        cache.dashboardChanged();
    }
    ```

#### 3B — Frontend : Pagination, filtre & bouton Supprimer (`TourPlannerPage.tsx`)
- **Fichier :** `frontend/src/features/tours/TourPlannerPage.tsx`
  1. Ajouter états :
     - `const [toursPage, setToursPage] = useState(0);`
     - `const [tourFilter, setTourFilter] = useState<'ALL' | 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'DRAFT'>('ALL');`
     - `const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);`
  2. Mettre à jour `toursQuery` :
     - `queryKey: ['tours', toursPage, tourFilter]`
     - `queryFn: () => apiFetch<PageResponse<TourResponse>>(\`/tours?page=${toursPage}&size=5${tourFilter !== 'ALL' ? `&status=${tourFilter}` : ''}\`)`
     - Ajouter un sélecteur / onglets rapides de filtre (et si l'utilisateur change le filtre, remettre `setToursPage(0)`).
  3. Ajouter `deleteMutation` :
     - Appelle `apiFetch<void>(\`/tours/${tourId}\`, { method: 'DELETE' })` *(vérifier que `apiFetch` gère bien `204 No Content` sans appeler `res.json()` sur un corps vide ! → **TRÈS IMPORTANT :** vérifier `http.ts` ligne 49 : `if (res.status === 204) return undefined as T;`)*
     - `onSuccess` : `setDeleteConfirmId(null)`, si `tourId === draftTourId` faire `setDraftTourId(null)`, invalider `['tours']`.
     - `onError` : afficher l'erreur dans `conflictBanner`.
  4. Ajouter sur chaque carte de tournée :
     - Pour `DRAFT` ou `CANCELLED` : bouton **Supprimer** (`Trash2` + confirmation `Oui / Non`).
     - Conserver le bouton **Annuler** pour `DRAFT` ou `PLANNED`.
  5. Ajouter une barre de pagination sous la liste (`Précédent`, `Page ${page + 1} / ${totalPages}`, `Suivant`).
- **Fichier :** `frontend/src/api/http.ts`
  - **Critique :** Gérer `res.status === 204` avant `await res.json()` :
    ```ts
    if (res.status === 204) return undefined as T;
    ```
- **Fichier :** `frontend/src/mocks/handlers.ts`
  - Ajouter `http.delete('/api/v1/tours/:id', () => new HttpResponse(null, { status: 204 }))`.

### Guardrails FIX 3
- ❌ **Ne JAMAIS supprimer une tournée `PLANNED`, `IN_PROGRESS` ou `COMPLETED`** directement en base (risque de laisser des demandes `SCHEDULED` ou des réceptions pressoir orphelines).
- ❌ Ne pas oublier la gestion du statut HTTP `204 No Content` dans `http.ts` (sinon `res.json()` lancera `SyntaxError: Unexpected end of JSON input` lors de la suppression).
- ❌ Ne pas casser les appels existants à `toursQuery` (garder `invalidateQueries({ queryKey: ['tours'] })` qui invalide toutes les pages par préfixe).

---

## FIX 4 — « Accès refusé. » sur Pressoir en `COLLECTION_MANAGER`

### Explication claire du bug
- Le backend (`PressController.java`) autorise `COLLECTION_MANAGER` et `ADMIN` à **lire** les pressoirs (`GET /presses`) et l'historique (`GET /press-receptions`), mais réserve les **écritures** (`POST /press-receptions` et `PATCH /presses/{id}/capacity`) uniquement à `PRESS_MANAGER`.
- Or `PressPage.tsx` affiche le formulaire *"Enregistrer une réception"* et les boutons `-1 000 kg` à tous les rôles ayant accès à `/press/receptions` (`Layout.tsx:46`, `App.tsx:100`).
- Résultat : quand `collection@example.test` (`COLLECTION_MANAGER`) soumet le formulaire, le backend renvoie légitimement `403 Accès refusé.`.

### Actions à réaliser
- **Fichier :** `frontend/src/features/press/PressPage.tsx`
  1. Importer `useAuth` depuis `../auth/AuthContext`.
  2. Récupérer `const { user } = useAuth();` et `const canManagePress = user?.role === 'PRESS_MANAGER';`.
  3. Conditionner les requêtes d'écriture :
     - `toursQuery` et `binsQuery` : ajouter `enabled: canManagePress` (évite des appels réseau inutiles en mode lecture).
  4. Conditionner l'UI :
     - N'afficher la carte `<GlassCard>` *"Enregistrer une réception"* **que si `canManagePress === true`**.
     - Si `!canManagePress`, élargir la colonne droite à `lg:col-span-12` (au lieu de `lg:col-span-7`) et afficher un bandeau informatif sobre :
       *"Mode consultation — Seul le responsable pressoir (`PRESS_MANAGER`) peut ajuster les capacités ou enregistrer une réception."*
     - Dans *"Capacité des pressoirs"*, n'afficher le bouton `-1 000 kg` **que si `canManagePress === true`**.

### Guardrails FIX 4
- ❌ **NE PAS** modifier `@PreAuthorize("hasRole('PRESS_MANAGER')")` dans `PressController.java` — la séparation des privilèges backend est volontaire et sécurisée.
- ❌ **NE PAS** retirer `/press/receptions` du menu de `COLLECTION_MANAGER` dans `Layout.tsx` (il doit pouvoir consulter l'état des pressoirs et l'historique des réceptions).
- ❌ Conserver intactes les listes déroulantes liées (`Tournée` → `Benne`) pour `PRESS_MANAGER`.

---

## ✅ Checklist de validation finale

1. **Backend (`OliveConnect/backend` avec JDK 21) :**
   - [ ] `.\mvnw.cmd -B test -Dtest=HarvestStatusPolicyTest` → **49/49 passent, BUILD SUCCESS**
   - [ ] Relancer le backend avec `--seed --farmers=20` quand la DB contient déjà des données → **aucune donnée perdue**, log confirmant que le seed a été ignoré.
2. **Frontend (`OliveConnect/frontend`) :**
   - [ ] `npm run build` (`tsc && vite build`) → **0 erreur TypeScript**
   - [ ] Sur `/map` : zoom avant/arrière rapide ne provoque ni flash vide ni crash ; filtres + bouton "Recentrer sur Sfax" fonctionnels.
   - [ ] Sur `/collection/tours` : pagination, filtre des annulées et bouton Supprimer sur `DRAFT`/`CANCELLED` fonctionnels.
   - [ ] Sur `/press/receptions` : connecté en `collection@example.test`, plus de formulaire d'écriture ni d'erreur *"Accès refusé."* ; connecté en `press@example.test`, le formulaire complet avec listes déroulantes fonctionne.
3. **Guardrails :**
   - [ ] `git diff frontend/src/types/contract.ts frontend/vite.config.ts` est vide.
   - [ ] `application.yml` conserve `server.port: ${SERVER_PORT:${PORT:8085}}`.
