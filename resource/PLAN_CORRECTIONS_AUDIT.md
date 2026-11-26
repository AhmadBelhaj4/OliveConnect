# 🛡️ Plan de Corrections Complet — Audit OliveConnect (Avec Guardrails)

> **Rôle de ce document :** Guide d'exécution strict pour l'agent implémenteur, basé sur la contre-vérification réelle du code suite à `OliveConnect_Audit_Resultat.md`.  
> **Règle d'or :** Suivre les phases dans l'ordre exact (`Phase 1 → Phase 2 → Phase 3 → Phase 4`), ne **jamais** improviser hors périmètre, et respecter **tous les guardrails** pour ne casser aucune fonctionnalité déjà validée.

---

## 🚫 GUARDRAILS ABSOLUS (À LIRE AVANT TOUTE ÉDITION)

Ces règles priment sur tout le reste. Violer l'une d'elles cassera l'application ou le poste de dev Windows :

1. ❌ **Ne JAMAIS modifier `frontend/src/types/contract.ts`** — Le contrat TypeScript est gelé (`// NE RIEN RENOMMER`).
2. ❌ **Ne JAMAIS casser la config locale Windows (port `8085`)** :
   - Dans `backend/src/main/resources/application.yml`, **conserver** `server.port: ${SERVER_PORT:${PORT:8085}}` (le port `8080` est occupé localement sous Windows par MiniTool ShadowMaker).
   - Dans `frontend/vite.config.ts` et `.env`, **ne pas toucher** le proxy backend vers `8085`.
   - L'alignement Docker prod (`8080`) se fait **uniquement** via `SERVER_PORT: "8080"` dans `infra/compose.prod.yaml`.
3. ❌ **Ne JAMAIS supprimer ou restreindre les correctifs UX déjà livrés** :
   - Garder `GET /api/v1/users/team-leaders` dans `UserController.java` + `UserRepository.findByRoleAndActiveTrue`.
   - Garder `'PRESS_MANAGER'` dans `@PreAuthorize` de `TourController.java` (`list`, `get`) et `ResourceController.java` (`list`).
   - Garder les listes déroulantes de `TourPlannerPage.tsx` (chef d'équipe + validation bouton + annulation) et `PressPage.tsx` (tournée + benne liées).
   - Garder le clustering `MarkerClusterGroup` dans `OrchardsMapPage.tsx`.
4. ❌ **Ne JAMAIS ajouter `@Transactional` sur les services MongoDB** — MongoDB en mode standalone (local / dev / container simple sans replica set `rs0`) **lève une exception** sur les transactions multi-documents. Gérer la cohérence par ordre d'opérations ou compensation applicative.
5. ❌ **Ne JAMAIS modifier la logique métier de `HarvestStatusPolicy.java` ni les signatures des façades** (`HarvestRequestFacade`, `NotificationFacade`, `TourFacade`, `CacheInvalidator`).
6. ❌ **Ne JAMAIS remplacer le secret JWT de dev par une valeur vide qui empêche `./mvnw spring-boot:run` local de démarrer** — garder `${JWT_SECRET:...}` en profil local/dev, et imposer `JWT_SECRET` obligatoire uniquement en prod (`compose.prod.yaml` l'exige déjà via `${JWT_SECRET}`).
7. ✅ **Environnement Java obligatoire (Windows)** : Toujours compiler/tester le backend avec **JDK 21** :
   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Java\jdk-21"
   $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
   .\mvnw.cmd compile -DskipTests
   ```
   *(Le JDK par défaut système fait échouer Lombok avec `TypeTag :: UNKNOWN`.)*
8. ✅ **Vérification obligatoire après chaque phase** :
   - Backend : `.\mvnw.cmd compile -DskipTests` + `.\mvnw.cmd test -Dtest=HarvestStatusPolicyTest`
   - Frontend : `npm run build` (depuis `OliveConnect/frontend/`, **0 erreur TS** exigée).

---

## 📋 Vue d'ensemble des corrections obligatoires

| Phase | ID | Problème corrigé | Fichiers ciblés | Criticité |
|---|---|---|---|---|
| **P1** | FIX-1 | `createdAt` / `updatedAt` toujours `null` | `OliveconnectApplication.java` | **P0** (crashe l'UI notifications + tris cassés) |
| **P1** | FIX-2 | Port Docker prod `8085` vs `8080` (502 Nginx) | `infra/compose.prod.yaml` | **P0** |
| **P1** | FIX-3 | CORS `*` avec `allowCredentials(true)` | `SecurityConfig.java` | **P0** |
| **P1** | FIX-4 | `NullPointerException` → 500 si claim `role` absent du JWT | `JwtService.java` | **P1 Sécurité** |
| **P2** | FIX-5 | Carte : `truncated` faux sous filtre `harvestStatus` + statut non déterministe | `OrchardMapService.java` | **P1** |
| **P2** | FIX-6 | Cache dashboard périmé après `plan`/`start`/`cancel` | `TourService.java` | **P1** |
| **P2** | FIX-7 | Conflit ressources même jour : fenêtre de course + validation atomique | `TourService.java`, `MongoIndexConfig.java` (optionnel) | **P1** |
| **P2** | FIX-8 | Fuite `ex.getMessage()` import + `size <= 100` + Actuator + off-by-one 366j | `ImportService.java`, `DashboardService.java`, `application.yml`, `SecurityConfig.java` | **P1/P2** |
| **P3** | FIX-9 | Crash `.slice()` sur dates nulles + `onError` manquants | `FarmerTrackingPage.tsx`, `PressPage.tsx`, `TourPlannerPage.tsx`, `AdminPage.tsx` | **P0/P1 Front** |
| **P3** | FIX-10 | `DRAFT` orphelin après un `409 RESOURCE_CONFLICT` sur tournée | `TourPlannerPage.tsx` | **P1 Front** |
| **P3** | FIX-11 | Gestion globale du `401` (déconnexion auto) + polish UX/i18n | `http.ts`, `AuthContext.tsx`, `statusStyles.ts`, `index.html` | **P1/P2 Front** |
| **P3** | FIX-12 | Mocks MSW manquants (`team-leaders`, `cancel`, `bins`, `alerts`) + `.env.example` | `frontend/src/mocks/handlers.ts`, `frontend/.env.example` | **P1 Front** |
| **P4** | FIX-13 | Tests d'intégration exécutables + dossiers `inbox`/`processed` + sync `api-contract.md` | `application-test.yml`, `sample-data/`, `docs/api-contract.md` | **P0/P1 Qualité** |

---

## PHASE 1 — Correctifs critiques P0 (Backend & Infra)

### FIX-1 · Activer `@EnableMongoAuditing` (P0-1)

- **Problème :** `@CreatedDate` et `@LastModifiedDate` existent dans les documents (`OrchardDocument`, `UserDocument`, `FieldAlertDocument`, etc.), mais l'auditing MongoDB n'est activé nulle part → tous les `createdAt`/`updatedAt` valent `null` en base, les tris `?sort=createdAt,desc` sont invalides, et `FarmerTrackingPage.tsx:162` plante (`null.slice(...)`).
- **Fichier :** `backend/src/main/java/tn/oliveconnect/OliveconnectApplication.java`
- **Action :**
  1. Importer `org.springframework.data.mongodb.config.EnableMongoAuditing;`
  2. Ajouter `@EnableMongoAuditing` sur la classe `OliveconnectApplication`.
- **Guardrail FIX-1 :**
  - ❌ Ne pas retirer `@SpringBootApplication`, `@EnableScheduling`, ni `@EnableConfigurationProperties(JwtProperties.class)`.
  - ❌ Ne pas modifier les champs des `*Document.java` ni les constructeurs.

---

### FIX-2 · Aligner le port Docker prod sans casser Windows `8085` (P0-3)

- **Problème :** `backend/Dockerfile` (`EXPOSE 8080`, `HEALTHCHECK ... 8080`), `infra/nginx/default.conf` (`proxy_pass http://backend:8080`) et `k6/load-test.js` attendent `8080`, mais `application.yml` a `server.port: ${SERVER_PORT:${PORT:8085}}` et `infra/compose.prod.yaml` ne définit pas `SERVER_PORT`.
- **Fichier :** `infra/compose.prod.yaml` (lignes 42–50)
- **Action :**
  Dans `services.backend.environment`, ajouter :
  ```yaml
  SERVER_PORT: "8080"
  ```
- **Guardrail FIX-2 :**
  - ❌ **INTERDIT** de changer `server.port: ${SERVER_PORT:${PORT:8085}}` dans `backend/src/main/resources/application.yml`.
  - ❌ **INTERDIT** de modifier `frontend/vite.config.ts` ou `OliveConnect/.env`.
  - ❌ Ne pas changer `infra/nginx/default.conf` (qui pointe déjà sur `backend:8080`).

---

### FIX-3 · Corriger le CORS dans `SecurityConfig.java` (P0-4b)

- **Problème :** `SecurityConfig.java:21-22` injecte `@Value("${oliveconnect.cors.allowed-origins:...}") private String allowedOrigins;`, mais `corsConfigurationSource()` (ligne 50) l'ignore et fait `config.setAllowedOriginPatterns(List.of("*"))` avec `setAllowCredentials(true)`.
- **Fichier :** `backend/src/main/java/tn/oliveconnect/security/SecurityConfig.java`
- **Action :**
  Dans `corsConfigurationSource()` (lignes 47–59), parser `allowedOrigins` :
  ```java
  List<String> origins = java.util.Arrays.stream(allowedOrigins.split(","))
          .map(String::trim)
          .filter(s -> !s.isBlank())
          .toList();
  config.setAllowedOriginPatterns(origins.isEmpty() ? List.of("http://localhost:5173") : origins);
  ```
- **Guardrail FIX-3 :**
  - ❌ Ne pas modifier `securityFilterChain(...)` (règles `permitAll()`, `JwtAuthenticationFilter`, `RestSecurityErrorHandler`).
  - ❌ Garder `http://localhost:5173,http://localhost:3000` comme valeur par défaut dans `application.yml` et `SecurityConfig` pour que Vite en local continue de fonctionner.

---

### FIX-4 · Éviter le `NullPointerException` dans `JwtService.java` (P2 sécurité)

- **Problème :** `JwtService.java:49-50` exécute `Role.valueOf(c.get("role", String.class))`. Si le claim `"role"` est absent/nul, `Role.valueOf(null)` lève une `NullPointerException` non capturée par `catch (JwtException | IllegalArgumentException)` → renvoie HTTP 500 au lieu de 401.
- **Fichier :** `backend/src/main/java/tn/oliveconnect/security/JwtService.java` (lignes 46–54)
- **Action :**
  ```java
  String subject = c.getSubject();
  String roleStr = c.get("role", String.class);
  if (subject == null || subject.isBlank() || roleStr == null || roleStr.isBlank()) {
      return Optional.empty();
  }
  return Optional.of(new AuthUser(subject, c.get("email", String.class), Role.valueOf(roleStr)));
  ```
- **Guardrail FIX-4 :**
  - ❌ Ne pas changer le format des claims générés dans `generate(...)` ni la durée d'expiration (`7200L`).

> 🔁 **Point de contrôle Phase 1 :** Exécuter avec JDK 21 :  
> `.\mvnw.cmd compile -DskipTests` et `.\mvnw.cmd test -Dtest=HarvestStatusPolicyTest`

---

## PHASE 2 — Correctifs fonctionnels P1 (Backend Services & Config)

### FIX-5 · Corriger le filtre `harvestStatus` et `truncated` sur la carte (P1-1)

- **Problème :** Dans `OrchardMapService.java:71-91`, `q.limit(MAX_RESULTS + 1)` est exécuté sur MongoDB *avant* le filtrage par `harvestStatusFilter` en Java (ligne 85). Si les 501 premiers vergers n'ont pas ce statut, la réponse renvoie `< 500` éléments avec `truncated = false` alors que d'autres vergers correspondants existent plus loin. De plus, `loadActiveHarvestStatuses` (lignes 117–124) utilise `putIfAbsent` sans tri → résultat non déterministe si un verger a plusieurs demandes actives.
- **Fichier :** `backend/src/main/java/tn/oliveconnect/map/service/OrchardMapService.java`
- **Action :**
  1. Si `harvestStatusFilter != null` **avant** `mongo.find(q, Document.class, "orchards")` :
     - Récupérer d'abord les `orchardId` distincts de `harvest_requests` où `status == harvestStatusFilter.name()` (via `mongo.findDistinct(new Query(Criteria.where("status").is(harvestStatusFilter.name())), "orchardId", "harvest_requests", ObjectId.class)`).
     - Si la liste est vide → retourner directement `new OrchardMapFeatureCollection("FeatureCollection", false, List.of())`.
     - Sinon ajouter `q.addCriteria(Criteria.where("_id").in(matchingIds))` **avant** `q.limit(MAX_RESULTS + 1)`.
  2. Dans `loadActiveHarvestStatuses(List<ObjectId> orchardIds)` :
     - Ajouter `.with(Sort.by(Sort.Direction.DESC, "requestedAt"))` sur la query pour que `putIfAbsent` prenne toujours la demande la plus récente de façon déterministe.
- **Guardrail FIX-5 :**
  - ❌ Ne pas modifier la signature de `findInBbox(...)`, la clé de cache Redis (`oliveconnect:map:...`), le format GeoJSON `[lon, lat]`, ni les règles de masquage `canSeePrivate`.
  - ❌ Ne pas toucher à `OrchardMapController.java`.

---

### FIX-6 · Invalider le cache dashboard sur `TourService` (P1-2)

- **Problème :** `TourService.java` appelle `cache.dashboardChanged()` uniquement dans `complete()` (ligne 194), mais **pas** dans `plan()`, `start()`, ni `cancel()`. Les compteurs `requestsByStatus` et `completedTours` restent périmés jusqu'à 90 s.
- **Fichier :** `backend/src/main/java/tn/oliveconnect/tour/service/TourService.java`
- **Action :**
  1. Appeler `cache.dashboardChanged();` et `cache.mapChanged();` à la fin de `plan(...)` (juste avant `return TourResponse.from(tour);`).
  2. Appeler `cache.dashboardChanged();` et `cache.mapChanged();` à la fin de `start(...)`.
  3. Appeler `cache.dashboardChanged();` et `cache.mapChanged();` à la fin de `cancel(...)`.
- **Guardrail FIX-6 :**
  - ❌ **NE PAS** ajouter `@Transactional` (cf. Guardrail global #4 — pas de replica set garanti).
  - ❌ Ne pas supprimer les notifications ni les appels aux façades `harvestRequests.*`.

---

### FIX-7 · Renforcer `checkSameDayConflicts` & ordre dans `TourService` (P1-3 & P1-4 partiel)

- **Problème :** Si deux appels `/tours/{id}/plan` arrivent au même instant, la vérification de conflit `checkSameDayConflicts` puis `tours.save(tour)` ne verrouille pas la logique en Java (en mono-instance), et si `harvestRequests.markScheduled(...)` échoue après `tours.save(tour)`, la tournée reste `PLANNED` avec des demandes encore `APPROVED`.
- **Fichier :** `backend/src/main/java/tn/oliveconnect/tour/service/TourService.java`
- **Action :**
  1. Extraire ou synchroniser le bloc critique de planification (ex. un `private final Object planLock = new Object();` autour de la section vérification de conflit + `tours.save(tour)` dans `plan(...)`, suffisant pour un monolithe JVM mono-instance sans replica set).
  2. Encapsuler `harvestRequests.markScheduled(reqIds, tour.getId());` dans un `try/catch (RuntimeException ex)` : en cas d'échec de la façade, restaurer `tour` à `DRAFT` (vider `stops/vehicleIds/workerIds/binIds` et sauvegarder) avant de relancer `ex` (compensation applicative sans `@Transactional`).
- **Guardrail FIX-7 :**
  - ❌ Ne pas changer les codes d'erreur HTTP (`409 RESOURCE_CONFLICT` avec `fieldErrors` pour `teamLeaderId`, `vehicleIds`, `workerIds`, `binIds`).
  - ❌ Ne pas modifier la signature de `TourService.plan(...)`.

---

### FIX-8 · Sécurité & Pagination (`ImportService`, `DashboardService`, `application.yml`, `SecurityConfig`)

- **Actions ciblées (4 mini-fixes sans risque) :**
  1. **`ImportService.java` (ligne 91)** : Dans `catch (Exception ex)`, remplacer `ex.getMessage()` par un message générique sûr : `"Ligne invalide ou contrainte non respectée"` (éviter la fuite de stack/message interne Mongo). Logger l'erreur côté serveur avec `log.warn(...)`.
  2. **`DashboardService.java` (ligne 182)** : `ChronoUnit.DAYS.between(from, to)` compte les intervalles entre jours (du 1er jan au 1er jan suivant = 365 ou 366 selon bissextile ; 367 jours calendaires inclusifs donnent `between == 366`). Corriger en `if (ChronoUnit.DAYS.between(from, to) >= 366)` (max 366 jours calendaires inclusifs).
  3. **`backend/src/main/resources/application.yml`** :
     - Ajouter sous `spring.data`:
       ```yaml
       web:
         pageable:
           max-page-size: 100
           default-page-size: 20
       ```
       *(Vérifié : le frontend demande au maximum `size=100` dans `PressPage.tsx`, donc `max-page-size: 100` est 100% compatible.)*
     - Modifier `management.endpoint.health.show-details` de `always` à `when-authorized`.
  4. **Code mort hors contrat (optionnel, seulement s'il n'est référencé nulle part)** : Vérifier par grep avant toute suppression si `common/dto/PageResponse.java`, `common/dto/ErrorResponse.java`, `user/dto/AuthResponse.java`, `user/document/Role.java`, `common/facade/ContractFacade.java` ont 0 import dans `src/` avant de les supprimer.
- **Guardrail FIX-8 :**
  - ❌ **NE PAS** supprimer un fichier Java sans avoir vérifié avec une recherche globale (`Select-String`/`rg`) qu'il a **0 référence** dans `src/main` ET `src/test`.
  - ❌ **NE PAS** bloquer `/actuator/health` dans `SecurityConfig` (le healthcheck Docker l'appelle sans token ; `show-details: when-authorized` renvoie juste `{"status":"UP"}` sans fuite de détails).
  - ❌ **NE PAS** mettre `max-page-size` en dessous de `100` (car `PressPage.tsx` utilise `?size=100`).

> 🔁 **Point de contrôle Phase 2 :** Exécuter avec JDK 21 :  
> `.\mvnw.cmd compile -DskipTests` et `.\mvnw.cmd test -Dtest=HarvestStatusPolicyTest`

---

## PHASE 3 — Correctifs Frontend Critiques (Stabilité, UX & Mocks)

### FIX-9 · Null-safety sur les dates & `onError` sur toutes les mutations (P0/P1 Front)

- **Problème :**
  1. Si un document en base a `createdAt: null` (ex. données seedées avant FIX-1), `n.createdAt.slice(0, 16)` crashe React (page blanche).
  2. Plusieurs `useMutation` n'ont aucun `onError` → l'utilisateur ne voit aucun message si le backend répond 400/403/409/500.
- **Fichiers & modifications précises :**
  1. **`frontend/src/features/tracking/FarmerTrackingPage.tsx`** :
     - Ligne 162 : `{n.createdAt ? n.createdAt.slice(0, 16).replace('T', ' ') : '—'}`
     - `markRead` (ligne 33) : ajouter `onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur notification')`.
     - Ajouter des états simples de chargement/vide pour `alertsQuery` et `notifsQuery` (`isLoading`, `isError`).
  2. **`frontend/src/features/press/PressPage.tsx`** :
     - Ligne 238 : `{r.receivedAt ? r.receivedAt.slice(0, 16).replace('T', ' ') : '—'}`
     - `capacityMutation` (lignes 80–87) : ajouter `onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur capacité')`.
  3. **`frontend/src/features/tours/TourPlannerPage.tsx`** :
     - `cancelMutation` : ajouter un état `[cancelError, setCancelError]` (ou réutiliser `conflictBanner`) dans `onError` pour afficher l'erreur si l'annulation échoue.
  4. **`frontend/src/features/admin/AdminPage.tsx`** :
     - `roleMutation` et `activeMutation` : ajouter `onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur mise à jour utilisateur')`.
     - Ligne 99 (`j.errors.slice(0, 5)`): afficher les erreurs dans une zone scrollable (`max-h-40 overflow-y-auto`) jusqu'à 100 (`j.errors.map(...)`) au lieu de tronquer à 5.
- **Guardrail FIX-9 :**
  - ❌ **NE PAS** toucher aux `<select>` et validations ajoutés précédemment dans `TourPlannerPage.tsx` et `PressPage.tsx`.
  - ❌ **NE PAS** modifier les clés de requête TanStack existantes sans invalider les bonnes clés (`['approved-requests']`, `['tours']`, `['press-receptions']`, `['alerts-queue']`, etc.).

---

### FIX-10 · Éviter les `DRAFT` orphelins après un `409 RESOURCE_CONFLICT` (C8)

- **Problème :** Dans `TourPlannerPage.tsx`, `planMutation` exécute `POST /tours` (qui crée un nouveau `DRAFT` en base) à *chaque* clic, même si l'étape suivante `POST /tours/{id}/plan` a échoué juste avant avec `409 RESOURCE_CONFLICT`. Résultat : si l'utilisateur ajuste un véhicule et reclique, un nouveau `DRAFT` est créé à chaque tentative.
- **Fichier :** `frontend/src/features/tours/TourPlannerPage.tsx`
- **Action :**
  1. Ajouter un état : `const [draftTourId, setDraftTourId] = useState<string | null>(null);`
  2. Quand `tourDate` change (`onChange` de `#tourDate`), faire `setTourDate(val); setDraftTourId(null);`.
  3. Dans `planMutation.mutationFn` :
     ```tsx
     let id = draftTourId;
     if (!id) {
       const draft = await apiFetch<TourResponse>('/tours', {
         method: 'POST',
         body: JSON.stringify({ tourDate }),
       });
       id = draft.id;
       setDraftTourId(id);
     }
     return apiFetch<TourResponse>(`/tours/${id}/plan`, {
       method: 'POST',
       body: JSON.stringify({
         teamLeaderId,
         vehicleIds: selectedVehicles,
         workerIds: selectedWorkers,
         binIds: selectedBins,
         stops: selectedRequests.map((reqId, i) => ({ harvestRequestId: reqId, sequence: i + 1 })),
       }),
     });
     ```
  4. Dans `onSuccess` de `planMutation`, appeler `setDraftTourId(null);`.
  5. Dans `onSuccess` de `cancelMutation`, si `tourId === draftTourId`, appeler `setDraftTourId(null);`.
- **Guardrail FIX-10 :**
  - ❌ Conserver impérativement la séquence API `POST /tours` → `POST /tours/{id}/plan`.
  - ❌ Si le `POST /tours/{id}/plan` renvoie `404` (ex. brouillon supprimé entre-temps), vider `draftTourId` dans `onError` (`if (err instanceof ApiClientError && err.apiError.status === 404) setDraftTourId(null);`).

---

### FIX-11 · Gestion globale du `401 Unauthorized` + Polish `lang="fr"` (P1-9 / P2)

- **Problème :** Quand le JWT expire après 7200 s, les requêtes retournent `401` sans déconnecter l'utilisateur (`http.ts` lance juste une erreur). De plus, `index.html:5` référence `/vite.svg` qui n'existe pas (404 console) et `statusStyles.ts` a des labels en anglais.
- **Fichiers & actions :**
  1. **`frontend/src/api/http.ts`** :
     Avant `throw new ApiClientError(err);` (ligne 43), si `res.status === 401 && !path.startsWith('/auth/')`:
     ```ts
     tokenStore.clear();
     window.dispatchEvent(new CustomEvent('oliveconnect:unauthorized'));
     ```
  2. **`frontend/src/features/auth/AuthContext.tsx`** :
     Dans `useEffect`, écouter `window.addEventListener('oliveconnect:unauthorized', ...)` pour faire `setUser(null)` (ce qui déclenche la redirection vers `/login` via `ProtectedRoute`), et nettoyer l'écouteur au `return`.
  3. **`frontend/index.html`** : Retirer la ligne `<link rel="icon" type="image/svg+xml" href="/vite.svg" />` (ou la remplacer par un lien valide existant dans `public/`).
  4. **`frontend/src/features/_shared/statusStyles.ts`** (optionnel mais propre) : Traduire les `label` anglais restants en français (`Submitted` → `Soumise`, `Approved` → `Approuvée`, `Rejected` → `Rejetée`, `Scheduled` → `Planifiée`, `In progress` → `En cours`, `Completed` → `Terminée`, `Cancelled` → `Annulée`, `Open` → `Ouverte`, `Acknowledged` → `Prise en charge`, `Resolved` → `Résolue`, `Dismissed` → `Écartée`, `Low/Medium/High` → `Basse/Moyenne/Haute`, `Draft` → `Brouillon`, `Planned` → `Planifiée`, `Unknown/Immature/Approaching/Overripe` → `Inconnue/Immature/En maturation/Surmûre`).
- **Guardrail FIX-11 :**
  - ❌ **NE PAS** déclencher l'événement `oliveconnect:unauthorized` sur `/auth/login` (sinon un mauvais mot de passe provoquerait un cycle inutile).
  - ❌ **NE PAS** modifier les clés des `Record<HarvestStatus, StatusStyle>` dans `statusStyles.ts` (uniquement les valeurs `.label`).

---

### FIX-12 · Compléter les handlers MSW manquants + `frontend/.env.example` (P1-5 / P1-6)

- **Problème :** Les nouveaux écrans appellent `/api/v1/users/team-leaders`, `/api/v1/tours/:id/cancel`, `/api/v1/resources/bins`, et les boutons alertes appellent `/api/v1/alerts/:id/acknowledge|resolve|dismiss` — aucun de ces handlers n'existe dans `frontend/src/mocks/handlers.ts`.
- **Fichiers :**
  1. **`frontend/src/mocks/handlers.ts`** :
     Ajouter les handlers manquants :
     - `http.get('/api/v1/users/team-leaders', ...)` → retourne le tableau des utilisateurs avec `role === 'TEAM_LEADER'` (ex. `[DEMO_USERS['leader@example.test']]` ou liste filtrée de `Object.values(DEMO_USERS)`).
     - `http.get('/api/v1/resources/bins', ...)` → retourne une `PageResponse` avec au moins 2 bennes (`bin-01`, `bin-02`).
     - `http.post('/api/v1/tours/:id/cancel', ({ params }) => ...)` → retourne une `TourResponse` complète avec `status: 'CANCELLED'`.
     - `http.post('/api/v1/alerts/:id/acknowledge', ...)`, `resolve`, `dismiss` → retournent une `FieldAlertResponse` complète avec le nouveau statut.
  2. **`frontend/.env.example`** (nouveau fichier) :
     ```env
     VITE_USE_MOCKS=false
     VITE_BACKEND_URL=http://localhost:8085
     ```
- **Guardrail FIX-12 :**
  - ❌ **NE PAS** activer `VITE_USE_MOCKS=true` par défaut ; en environnement réel, le frontend doit parler au backend Spring Boot.
  - ❌ Respecter exactement les structures DTO de `frontend/src/types/contract.ts` dans les réponses MSW.

> 🔁 **Point de contrôle Phase 3 :** Depuis `OliveConnect/frontend/`, exécuter `npm run build` → **0 erreur TypeScript, 0 erreur Vite**.

---

## PHASE 4 — Tests, Dossiers d'import & Contrat documentaire (P0-2 / P0-5 / §4.3)

### FIX-13 · Rendre les dossiers d'import prêts + documenter/corriger les tests et le contrat

1. **Dossiers `sample-data/inbox` et `sample-data/processed` (P1-7) :**
   - Vérifier que `OliveConnect/sample-data/inbox/.gitkeep` et `OliveConnect/sample-data/processed/.gitkeep` existent pour que `ScheduledInboxImporter` et `compose.prod.yaml` trouvent les répertoires au démarrage.
2. **Configuration des tests d'intégration (P0-2) :**
   - **NE PAS** forcer `testcontainers.enabled: true` si Docker n'est pas garanti sur le poste local sans en avertir l'utilisateur !
   - Vérifier comment l'utilisateur lance ses tests :
     - Si Docker Desktop est démarré → lancer `.\mvnw.cmd test -Dtestcontainers.enabled=true` pour valider les 17 `*IntegrationTest`.
     - Si MongoDB + Redis locaux tournent sur `localhost:27017` / `6379` → `.\mvnw.cmd test` passe avec `application-test.yml` actuel.
   - Ajouter une note claire dans `README.md` sur ces 2 modes d'exécution des tests.
3. **Synchroniser `docs/api-contract.md` (P0-5 / §4.3) :**
   - Mettre à jour `docs/api-contract.md` pour qu'il reflète le contrat réel (`accessToken`, `areaHectares`, GeoJSON, `PageResponse`, et les ajouts `GET /api/v1/users/team-leaders` + accès `PRESS_MANAGER` sur `/tours` et `/resources/{kind}`).
- **Guardrail FIX-13 :**
  - ❌ **NE PAS** modifier le contrat réel (`contract.ts` ou les DTO Java) pour coller à l'ancien `docs/api-contract.md` — c'est la doc qui doit être mise à jour d'après le code réel !
  - ❌ **NE PAS** supprimer les données d'exemple existantes dans `sample-data/`.

---

## ✅ Checklist de validation finale (à exécuter avant de rendre la main)

1. `cd OliveConnect\backend` avec `JAVA_HOME = C:\Program Files\Java\jdk-21` :
   - [ ] `.\mvnw.cmd compile -DskipTests` → `BUILD SUCCESS`
   - [ ] `.\mvnw.cmd test -Dtest=HarvestStatusPolicyTest` → `0 Failures, 0 Errors`
   - [ ] *(Si Docker ou Mongo/Redis local actif)* `.\mvnw.cmd test` → tous les `*IntegrationTest` passent
2. `cd OliveConnect\frontend` :
   - [ ] `npm run build` (`tsc && vite build`) → **0 erreur**
3. Vérification des guardrails (par `git diff`) :
   - [ ] `frontend/src/types/contract.ts` non modifié (`git diff frontend/src/types/contract.ts` vide)
   - [ ] `backend/src/main/resources/application.yml` conserve `${SERVER_PORT:${PORT:8085}}`
   - [ ] `frontend/vite.config.ts` non modifié
   - [ ] Aucun `@Transactional` ajouté sur MongoDB
   - [ ] Les dropdowns (`TourPlannerPage.tsx`, `PressPage.tsx`) et le clustering (`OrchardsMapPage.tsx`) sont intacts et fonctionnels.
