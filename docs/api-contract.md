# OliveConnect — Contrat d'API v1.1 (Synchronisé avec le code)

Ce document décrit les spécifications exactes des endpoints REST, les rôles autorisés et les structures des requêtes/réponses implémentées dans le backend et reflétées dans `frontend/src/types/contract.ts`.

---

## 1. Rôles et Droits

- `FARMER` : Gestion de ses propres vergers, demandes de récolte et alertes terrain.
- `COLLECTION_MANAGER` : Revue/approbation des demandes de récolte, planification des tournées, suivi des alertes, consultation du tableau de bord.
- `TEAM_LEADER` : Suivi d'exécution terrain des tournées assignées (`start`, `stops/{stopId}/complete`, `complete`).
- `LOGISTICS_MANAGER` : Gestion des ressources (ouvriers, véhicules, bennes, équipements) et file d'alertes.
- `PRESS_MANAGER` : Gestion des pressoirs, réception des récoltes par tournée/benne et consultation des tournées/bennes associées.
- `ADMIN` : Administration globale (utilisateurs, rôles, imports CSV/JSON, tableau de bord).

---

## 2. Authentification, Pagination et Erreurs

- **Jeton** : JWT HS256 (`Authorization: Bearer <accessToken>`), durée par défaut `7200` s.
- **Contrôle d'accès** :
  - `401 Unauthorized` : token absent, expiré ou invalide.
  - `403 Forbidden` : rôle non autorisé (`@PreAuthorize`).
  - `404 Not Found` : ressource inexistante ou n'appartenant pas à l'utilisateur (`FARMER` / `TEAM_LEADER` non assigné).
- **Enveloppe de pagination (`PageResponse<T>`)** :
  ```json
  { "content": [], "page": 0, "size": 20, "totalElements": 0, "totalPages": 0 }
  ```
  *(Taille maximale autorisée : `size <= 100`.)*
- **Enveloppe d'erreur (`ApiError`)** :
  ```json
  {
    "timestamp": "2026-11-26T17:00:00Z",
    "status": 400,
    "code": "VALIDATION_ERROR",
    "message": "...",
    "fieldErrors": { "field": "message" }
  }
  ```

---

## 3. Endpoints Principaux (`/api/v1`)

### 3.1 Authentification & Utilisateurs
- `POST /api/v1/auth/register` *(Public)* — Corps : `{ fullName, email, password, phone }` (le rôle `FARMER` est forcé côté serveur). Réponse `201` : `UserResponse`.
- `POST /api/v1/auth/login` *(Public, rate-limité)* — Corps : `{ email, password }`. Réponse `200` : `{ accessToken, tokenType, expiresInSeconds, user }`.
- `GET /api/v1/users/me` *(Authentifié)* — Profil de l'utilisateur connecté (`UserResponse`).
- `GET /api/v1/users/team-leaders` *(`COLLECTION_MANAGER`)* — Liste des chefs d'équipe actifs (`UserResponse[]`).

### 3.2 Vergers (`/api/v1/orchards`)
- `POST /api/v1/orchards` *(`FARMER`)* — Corps : `{ name, areaHectares, oliveVariety, location: { type: "Point", coordinates: [lon, lat] }, publicVisibility }`.
- `GET /api/v1/orchards/mine` *(`FARMER`)* — Vergers du propriétaire connecté (`PageResponse<OrchardResponse>`).
- `GET /api/v1/orchards/{id}` *(`FARMER` propriétaire, `COLLECTION_MANAGER`, `ADMIN`)*.
- `PATCH /api/v1/orchards/{id}` *(`FARMER` propriétaire, `COLLECTION_MANAGER`, `ADMIN`)* — Seul `COLLECTION_MANAGER` peut modifier `maturityStatus`.
- `GET /api/v1/orchards/map?bbox=minLon,minLat,maxLon,maxLat&maturity=&variety=&harvestStatus=` *(Public / Authentifié)* — Retourne une `FeatureCollection` GeoJSON (`truncated` à 500 résultats, champs privés masqués pour le public).

### 3.3 Demandes de récolte (`/api/v1/harvest-requests`)
- `POST /api/v1/harvest-requests` *(`FARMER`)* — `{ orchardId, type: "PLANNED"|"URGENT", preferredDate, estimatedQuantityKg, urgencyReason }` (`SUBMITTED` forcé).
- `GET /api/v1/harvest-requests` *(Authentifié — filtré par propriétaire pour `FARMER`)*.
- `GET /api/v1/harvest-requests/{id}`, `PATCH /api/v1/harvest-requests/{id}`.
- `POST /api/v1/harvest-requests/{id}/review` *(`COLLECTION_MANAGER`)* — `{ decision: "APPROVE"|"REJECT", reason }`.
- `POST /api/v1/harvest-requests/{id}/cancel` *(`FARMER` propriétaire)*.

### 3.4 Tournées & Ressources (`/api/v1/tours`, `/api/v1/resources`)
- `POST /api/v1/tours` *(`COLLECTION_MANAGER`)* — Crée un brouillon `DRAFT` (`{ tourDate }`).
- `POST /api/v1/tours/{id}/plan` *(`COLLECTION_MANAGER`)* — `{ teamLeaderId, vehicleIds, workerIds, binIds, stops: [{ harvestRequestId, sequence }] }`. Vérifie les conflits le même jour (`409 RESOURCE_CONFLICT`).
- `GET /api/v1/tours`, `GET /api/v1/tours/{id}` *(`COLLECTION_MANAGER`, `LOGISTICS_MANAGER`, `ADMIN`, `TEAM_LEADER` assigné, `PRESS_MANAGER`)*.
- `POST /api/v1/tours/{id}/start`, `POST /api/v1/tours/{id}/stops/{stopId}/complete`, `POST /api/v1/tours/{id}/complete` *(`TEAM_LEADER` / `COLLECTION_MANAGER`)*.
- `POST /api/v1/tours/{id}/cancel` *(`COLLECTION_MANAGER`)* — Annule une tournée `DRAFT` ou `PLANNED`.
- `GET /api/v1/resources/availability?date=YYYY-MM-DD` *(`LOGISTICS_MANAGER`, `COLLECTION_MANAGER`, `ADMIN`)*.
- `GET /api/v1/resources/{kind}` *(`LOGISTICS_MANAGER`, `COLLECTION_MANAGER`, `ADMIN`, `PRESS_MANAGER`)* ; `POST` / `PATCH` *(`LOGISTICS_MANAGER`, `ADMIN`)*.

### 3.5 Alertes, Notifications, Pressoir, Dashboard & Admin
- Alertes : `POST /api/v1/alerts`, `GET /api/v1/alerts`, `POST /api/v1/alerts/{id}/acknowledge|resolve|dismiss`.
- Notifications : `GET /api/v1/notifications`, `POST /api/v1/notifications/{id}/read`.
- Pressoir : `GET /api/v1/presses`, `PATCH /api/v1/presses/{id}/capacity`, `POST /api/v1/press-receptions`, `GET /api/v1/press-receptions`.
- Dashboard : `GET /api/v1/dashboard/{summary,yield-by-orchard,collection-delays,bin-fill-rates}?from=YYYY-MM-DD&to=YYYY-MM-DD` *(plage ≤ 366 jours)*.
- Admin : `GET|POST /api/v1/admin/users`, `PATCH /api/v1/admin/users/{id}/{role,active}`, `GET|POST /api/v1/admin/imports`.
