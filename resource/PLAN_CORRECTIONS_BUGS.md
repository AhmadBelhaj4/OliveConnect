# 🛠️ Plan de Corrections — OliveConnect Frontend (4 Bugs)

> **Pour l'agent implémenteur.** Ce document est un guide d'analyse et d'instructions rédigé par un analyste.  
> **Ne pas improviser** : chaque section indique précisément ce qu'il faut faire et ce qu'il ne faut surtout pas toucher.  
> Lire l'intégralité du document avant de commencer à coder.

---

## 📋 Résumé des bugs à corriger

| # | Titre | Fichier(s) principal(aux) | Complexité |
|---|-------|--------------------------|-----------|
| B1 | Clustering des marqueurs sur la carte | `OrchardsMapPage.tsx` | Faible |
| B2 | Champ teamLeaderId → liste déroulante avec recherche | `TourPlannerPage.tsx` + backend | Moyenne |
| B3 | Bouton "Planifier" actif même si rien n'est sélectionné | `TourPlannerPage.tsx` | Très faible |
| B4 | Tournées planifiées sans actions Annuler/Éditer | `TourPlannerPage.tsx` | Moyenne |

---

## 🚫 GUARDRAILS GLOBAUX — À lire avant toute modification

Ces règles sont absolues. Toute violation risque de casser le contrat API ou la sécurité :

1. ❌ **Ne JAMAIS modifier** `frontend/src/types/contract.ts` — ce fichier est gelé (`// NE RIEN RENOMMER`). Les types sont le reflet exact du contrat backend.

2. ❌ **Ne JAMAIS modifier** la logique de création de tournée en deux étapes :  
   `POST /tours` → `POST /tours/{id}/plan`  
   Cette séquence est intentionnelle (création du brouillon puis planification atomique).

3. ❌ **Ne JAMAIS toucher** `AuthContext.tsx`, `ProtectedRoute.tsx`, les hooks JWT ni aucun fichier dans `src/api/http.ts` pour résoudre ces bugs. Ces fichiers ne sont pas concernés.

4. ❌ **Ne JAMAIS changer les rôles RBAC** sur les routes existantes. Les `@PreAuthorize` backend sont corrects.

5. ❌ **Ne JAMAIS modifier** `TeamLeaderToursPage.tsx` pour ces correctifs — uniquement `TourPlannerPage.tsx` pour le rôle `COLLECTION_MANAGER`.

6. ❌ **Ne PAS installer de librairie npm sans vérifier** qu'elle n'est pas déjà présente dans `frontend/package.json`.

7. ✅ **Après chaque bug corrigé**, exécuter depuis `OliveConnect/frontend/` :  
   ```
   npm run build
   ```  
   Zéro erreur TypeScript est obligatoire avant de passer au bug suivant.

8. ✅ **Corriger les bugs dans l'ordre numéroté** : B1 → B2 → B3 → B4. L'ordre minimise les risques de régression.

9. ✅ **Maintenir le français** dans tous les labels, messages et textes UI visibles par l'utilisateur.

---

## BUG 1 — Clustering des marqueurs sur la carte

### Symptôme
Quand la zone visible contient >40 vergers, les `CircleMarker` se superposent, rendant la carte illisible.

### Localisation
- **Fichier** : `frontend/src/features/map/OrchardsMapPage.tsx`
- **Zone problématique** : le `data?.features.map(...)` qui rend un `<CircleMarker>` pour chaque verger

### État actuel du code (extrait)
```tsx
{data?.features.map((f) => {
  const [lon, lat] = f.geometry.coordinates;
  const mat = maturityStyles[f.properties.maturityStatus];
  return (
    <CircleMarker key={f.properties.orchardId} center={[lat, lon]} radius={9} ...>
      <Popup>...</Popup>
    </CircleMarker>
  );
})}
```

### Librairie à utiliser
**`react-leaflet-cluster`** — wrapper de MarkerClusterGroup pour react-leaflet v4+.

### Instructions d'installation
> ⚠️ Sous Windows, l'installation npm doit se faire **en dehors du sandbox** (BypassSandbox: true)

Depuis le répertoire `OliveConnect/frontend/` :
```bash
npm install react-leaflet-cluster
```
Vérifier ensuite que `package.json` contient bien `"react-leaflet-cluster"` dans les dépendances.

### Transformation attendue
1. Importer `MarkerClusterGroup` depuis `react-leaflet-cluster` **et** importer son CSS.
2. Transformer les `CircleMarker` en `Marker` standard (requis pour le clustering).  
   Remplacer le `pathOptions` color par une icône Leaflet colorée via `L.divIcon`.
3. Encapsuler l'ensemble des markers dans `<MarkerClusterGroup>`.
4. Les `<Popup>` restent **inchangés** à l'intérieur de chaque marker.

### Ce qu'il NE FAUT PAS modifier
- ❌ La fonction `BboxWatcher` et son callback `onChange={setBbox}` — toucher cela casse le rechargement automatique par zone
- ❌ L'appel API `apiFetch<OrchardMapFeatureCollection>(\`/orchards/map?bbox=${encodeURIComponent(bbox)}\`)` — le paramètre bbox est critique
- ❌ La logique `maturityStyles[f.properties.maturityStatus]` — les couleurs doivent rester les mêmes
- ❌ La légende (bloc `Object.keys(maturityStyles).map(...)`) — elle est correcte et indépendante des markers
- ❌ Le `data?.truncated` banner d'avertissement — le laisser tel quel
- ❌ Les coordonnées `[lon, lat]` → `[lat, lon]` : cette inversion est **intentionnelle** (GeoJSON vs Leaflet)

### Vérification attendue
- La carte affiche des clusters numérotés quand plusieurs vergers sont proches
- En zoomant, les clusters éclatent et les markers individuels apparaissent avec leur popup intact
- `npm run build` → 0 erreurs TS

---

## BUG 2 — Champ teamLeaderId : remplacer le texte libre par une liste déroulante

### Symptôme
Le champ "ID du chef d'équipe" est un `<input type="text">` où l'utilisateur doit coller un ObjectId MongoDB manuellement. C'est inutilisable en production.

### Localisation
- **Fichier** : `frontend/src/features/tours/TourPlannerPage.tsx`
- **Zone problématique** : le `<input id="leaderId" ...>` dans la section de formulaire (chercher `htmlFor="leaderId"`)

### État actuel du code (extrait)
```tsx
// État actuel — input texte libre
<input
  id="leaderId"
  type="text"
  value={teamLeaderId}
  onChange={(e) => setTeamLeaderId(e.target.value)}
  placeholder="ObjectId du chef d'équipe"
  className="..."
/>
```

### Analyse backend — Endpoints disponibles

> ⚠️ **Problème critique identifié** : il n'existe **aucun** endpoint accessible au rôle `COLLECTION_MANAGER` pour lister les utilisateurs par rôle.
>
> - `GET /api/v1/admin/users` → réservé au rôle `ADMIN` uniquement (`@PreAuthorize("hasRole('ADMIN')")`)
> - `GET /api/v1/users/me` → retourne uniquement l'utilisateur connecté
> - `UserRepository` n'a pas de méthode `findByRole(Role role)` → aucune query par rôle existante

**Un nouvel endpoint backend est requis.**

### ➡️ Étape 2A — Créer l'endpoint backend

**Fichier à modifier** : `backend/src/main/java/tn/oliveconnect/user/repository/UserRepository.java`

Ajouter la méthode suivante à l'interface `UserRepository` :
```java
List<UserDocument> findByRoleAndActiveTrue(Role role);
```
> ✅ Spring Data MongoDB génère automatiquement l'implémentation à partir du nom de la méthode.  
> Import nécessaire : `import java.util.List;` et `import tn.oliveconnect.common.enums.Role;`

---

**Fichier à créer ou modifier** : `backend/src/main/java/tn/oliveconnect/user/controller/UserController.java`

Ajouter une méthode GET dans le contrôleur existant `UserController` (qui mappe `/api/v1/users`) :

```java
@GetMapping("/team-leaders")
@PreAuthorize("hasRole('COLLECTION_MANAGER')")
public List<UserResponse> listTeamLeaders() {
    return users.findByRoleAndActiveTrue(Role.TEAM_LEADER)
                .stream()
                .map(UserResponse::from)
                .toList();
}
```

Injecter `UserRepository users` dans le constructeur de `UserController` (ajouter le champ et le paramètre constructeur).

> ⚠️ **Guardrails backend** :
> - ❌ Ne pas modifier `AdminUserController` — il est réservé à l'admin
> - ❌ Ne pas supprimer le `@PreAuthorize("hasRole('COLLECTION_MANAGER')")` — ce serait une faille de sécurité
> - ❌ Ne pas changer le record `UserResponse` (id, fullName, email, role, active, createdAt) — il est gelé

**Endpoint résultant** : `GET /api/v1/users/team-leaders` → `UserResponse[]`

---

### ➡️ Étape 2B — Modifier le frontend

**Fichier** : `frontend/src/features/tours/TourPlannerPage.tsx`

#### 2B-1. Ajouter le type dans l'import depuis `contract.ts`
Vérifier que `UserResponse` est bien exporté depuis `frontend/src/types/contract.ts`. Si oui, l'importer dans `TourPlannerPage.tsx`.

> ⚠️ **Ne JAMAIS modifier contract.ts**. Vérifier uniquement que `UserResponse` y est défini.  
> `UserResponse` a les champs : `id`, `fullName`, `email`, `role`, `active`, `createdAt`

#### 2B-2. Ajouter un `useQuery` pour récupérer les chefs d'équipe

Ajouter ce hook à côté des autres `useQuery` existants (approvedQuery, availQuery, toursQuery) :
```tsx
const teamLeadersQuery = useQuery({
  queryKey: ['team-leaders'],
  queryFn: () => apiFetch<UserResponse[]>('/users/team-leaders'),
});
```

#### 2B-3. Remplacer le `<input>` par un `<select>`

Remplacer le bloc `<input id="leaderId" ...>` par :
```tsx
<select
  id="leaderId"
  value={teamLeaderId}
  onChange={(e) => setTeamLeaderId(e.target.value)}
  className="w-full h-9 rounded-lg border border-white/60 bg-white/40 px-3 text-sm text-olive-900 focus:outline-none focus:ring-2 focus:ring-olive-500"
>
  <option value="">— Sélectionner un chef d'équipe —</option>
  {teamLeadersQuery.data?.filter(u => u.active).map(u => (
    <option key={u.id} value={u.id}>{u.fullName}</option>
  ))}
</select>
```

> **Points critiques** :
> - `value={teamLeaderId}` → la variable d'état **ne doit pas être renommée** (elle est utilisée dans le body du `planMutation`)
> - `setTeamLeaderId(e.target.value)` → la valeur soumise sera le `id` (ObjectId), pas le `fullName`
> - Filtrer sur `u.active` pour ne pas proposer de chefs d'équipe désactivés

#### 2B-4. Ne PAS modifier
- ❌ La variable `teamLeaderId` et son `useState('')`
- ❌ La clé `teamLeaderId` dans le body du `planMutation` (c'est le nom de champ attendu par `TourPlanRequest`)
- ❌ Les autres `useQuery` : `approvedQuery`, `availQuery`, `toursQuery`

### Vérification attendue
- Le champ affiche une liste des chefs d'équipe actifs avec leur nom complet
- La soumission envoie toujours l'`id` (ObjectId) du chef sélectionné
- `npm run build` → 0 erreurs TS

---

## BUG 3 — Désactiver le bouton "Planifier" si rien n'est sélectionné

### Symptôme
Le bouton "Créer et planifier la tournée" est cliquable même quand aucune ressource n'est sélectionnée. L'API retourne une erreur 400, mais le retour d'erreur n'est pas idéal pour l'UX.

### Localisation
- **Fichier** : `frontend/src/features/tours/TourPlannerPage.tsx`
- **Zone problématique** : l'attribut `disabled` du `<button>` de soumission

### État actuel du code
```tsx
<button
  onClick={() => planMutation.mutate()}
  disabled={planMutation.isPending}
  className="w-full sm:w-auto px-5 h-10 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold transition-colors disabled:opacity-60"
>
  {planMutation.isPending ? 'Planification…' : 'Créer et planifier la tournée'}
</button>
```

### Modification à apporter

Remplacer uniquement la valeur de `disabled` par cette expression complète :

```tsx
disabled={
  planMutation.isPending ||
  selectedRequests.length === 0 ||
  selectedVehicles.length === 0 ||
  selectedWorkers.length === 0 ||
  selectedBins.length === 0 ||
  !teamLeaderId.trim()
}
```

#### Optionnel — Indicateur visuel (recommandé mais non obligatoire)
Ajouter juste au-dessus du bouton un message d'aide conditionnel :
```tsx
{(selectedRequests.length === 0 || selectedVehicles.length === 0 || selectedWorkers.length === 0 || selectedBins.length === 0 || !teamLeaderId.trim()) && !planMutation.isPending && (
  <p className="text-xs text-olive-700/70">
    Sélectionnez au moins une demande, un véhicule, un ouvrier, une benne et un chef d'équipe pour planifier.
  </p>
)}
```

### Ce qu'il NE FAUT PAS modifier
- ❌ La fonction `planMutation.mutationFn` — la logique de l'appel API est correcte
- ❌ Le `onClick={() => planMutation.mutate()}` — ne pas changer l'événement
- ❌ Les `className` du bouton — le style est intentionnel

### Vérification attendue
- Le bouton est grisé dès que l'une des listes est vide ou que `teamLeaderId` est vide
- Il redevient actif dès qu'au moins un élément est sélectionné dans chaque catégorie
- `npm run build` → 0 erreurs TS

---

## BUG 4 — Ajouter les actions "Annuler" sur les tournées planifiées

### Symptôme
La liste des tournées planifiées (panneau droit de `TourPlannerPage.tsx`) affiche seulement la date et le statut. Aucun bouton d'action n'est disponible.

### Localisation
- **Fichier** : `frontend/src/features/tours/TourPlannerPage.tsx`
- **Zone problématique** : le `.map((t) => ...)` qui rend chaque carte de tournée (chercher `Tournée du {t.tourDate}`)

### Analyse backend — Ce qui existe

| Action | Endpoint | Rôle requis | Disponible ? |
|--------|----------|-------------|-------------|
| Annuler une tournée | `POST /tours/{id}/cancel` | `COLLECTION_MANAGER` | ✅ Oui |
| Modifier une tournée | `PUT /tours/{id}` | — | ❌ N'existe pas |
| Supprimer une tournée | `DELETE /tours/{id}` | — | ❌ N'existe pas |

> **Décision d'analyse** : Implémenter uniquement le bouton "Annuler" (qui appelle `POST /tours/{id}/cancel`).  
> Le bouton "Éditer" n'est pas implémentable sans nouvel endpoint backend et sort du scope de ce correctif.

### Statuts où l'annulation est pertinente
D'après `TourResponse.status` (type `TourStatus` dans `contract.ts`), l'annulation ne doit être proposée que pour les statuts :
- `DRAFT`
- `PLANNED`

Pour les statuts `IN_PROGRESS`, `COMPLETED`, `CANCELLED` → ne pas afficher le bouton.

### Instructions d'implémentation frontend

#### 4-1. Ajouter un état de confirmation (optionnel mais recommandé)
```tsx
const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
```
Cet état permettra d'afficher un mini-dialogue "Êtes-vous sûr ?" avant d'appeler l'API.

#### 4-2. Créer le `cancelMutation`
Ajouter ce `useMutation` à côté de `planMutation` :
```tsx
const cancelMutation = useMutation({
  mutationFn: (tourId: string) =>
    apiFetch<TourResponse>(`/tours/${tourId}/cancel`, { method: 'POST' }),
  onSuccess: () => {
    setCancelConfirmId(null);
    qc.invalidateQueries({ queryKey: ['tours'] });
  },
});
```

#### 4-3. Modifier le rendu de chaque carte de tournée
Dans le `.map((t) => ...)`, ajouter un bouton "Annuler" conditionnel après le `<StatusBadge>` :

Remplacer le bloc actuel :
```tsx
<GlassCard key={t.id} variant="subtle" hover className="p-3.5">
  <div className="flex items-center justify-between gap-2">
    <span className="font-semibold text-sm text-olive-900 tabnum">Tournée du {t.tourDate}</span>
    <StatusBadge style={tourStatusStyles[t.status]} size="sm" />
  </div>
  <p className="text-xs text-olive-700/80 mt-1 tabnum">
    {t.stops.length} arrêt(s) · {t.vehicleIds.length} véhicule(s) · {t.workerIds.length} ouvrier(s) · {t.binIds.length} benne(s)
  </p>
</GlassCard>
```

Par ce nouveau bloc :
```tsx
<GlassCard key={t.id} variant="subtle" hover className="p-3.5">
  <div className="flex items-center justify-between gap-2">
    <span className="font-semibold text-sm text-olive-900 tabnum">Tournée du {t.tourDate}</span>
    <div className="flex items-center gap-2">
      <StatusBadge style={tourStatusStyles[t.status]} size="sm" />
      {(t.status === 'DRAFT' || t.status === 'PLANNED') && (
        cancelConfirmId === t.id ? (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-[#b33a3a]">Confirmer ?</span>
            <button
              onClick={() => cancelMutation.mutate(t.id)}
              disabled={cancelMutation.isPending}
              className="px-2 py-0.5 rounded text-xs font-semibold bg-[#b33a3a] text-white disabled:opacity-60"
            >
              Oui
            </button>
            <button
              onClick={() => setCancelConfirmId(null)}
              className="px-2 py-0.5 rounded text-xs font-semibold bg-white/60 text-olive-800"
            >
              Non
            </button>
          </div>
        ) : (
          <button
            onClick={() => setCancelConfirmId(t.id)}
            className="px-2 py-0.5 rounded text-xs font-medium text-[#b33a3a] hover:bg-[#fee2e2] transition-colors"
          >
            Annuler
          </button>
        )
      )}
    </div>
  </div>
  <p className="text-xs text-olive-700/80 mt-1 tabnum">
    {t.stops.length} arrêt(s) · {t.vehicleIds.length} véhicule(s) · {t.workerIds.length} ouvrier(s) · {t.binIds.length} benne(s)
  </p>
</GlassCard>
```

#### 4-4. Ajouter les imports nécessaires
Vérifier que `useMutation` est déjà importé (il l'est dans le code actuel).  
Vérifier que `TourResponse` est déjà importé (il l'est).  
Aucun import supplémentaire de librairie externe nécessaire.

### Ce qu'il NE FAUT PAS modifier
- ❌ `TeamLeaderToursPage.tsx` — ce fichier ne concerne pas ce bug
- ❌ La logique `toursQuery` — ne pas changer la requête `GET /tours`
- ❌ `tourStatusStyles` dans `statusStyles.ts` — le mappage des couleurs de statut est correct
- ❌ Ne pas implémenter de bouton "Éditer" sans endpoint backend `PUT /tours/{id}` — ce serait du code mort

### Vérification attendue
- Les tournées en statut `DRAFT` ou `PLANNED` affichent un bouton "Annuler"
- Un clic demande confirmation (Oui / Non)
- Confirmer appelle `POST /tours/{id}/cancel` et rafraîchit la liste
- Les tournées `IN_PROGRESS`, `COMPLETED`, `CANCELLED` n'ont pas de bouton
- `npm run build` → 0 erreurs TS

---

## ✅ Checklist de validation finale

Après avoir corrigé les 4 bugs, vérifier l'ensemble :

- [ ] `npm run build` depuis `OliveConnect/frontend/` → **0 erreur TypeScript, 0 warning bloquant**
- [ ] La carte affiche des clusters qui s'ouvrent au zoom
- [ ] Le champ chef d'équipe est une liste déroulante avec les noms
- [ ] Le bouton "Planifier" est désactivé si une liste de ressources est vide
- [ ] Les tournées DRAFT/PLANNED ont un bouton "Annuler" fonctionnel
- [ ] Aucune modification dans `frontend/src/types/contract.ts`
- [ ] Aucune modification dans `TeamLeaderToursPage.tsx`
- [ ] Aucune modification dans les fichiers d'auth (`AuthContext`, `ProtectedRoute`, `http.ts`)

---

## 📂 Fichiers touchés par ces corrections

```
OliveConnect/
├── backend/src/main/java/tn/oliveconnect/
│   ├── user/repository/UserRepository.java          ← Bug 2 : ajouter findByRoleAndActiveTrue()
│   └── user/controller/UserController.java          ← Bug 2 : ajouter GET /users/team-leaders
└── frontend/
    ├── package.json                                  ← Bug 1 : après npm install react-leaflet-cluster
    └── src/features/
        ├── map/OrchardsMapPage.tsx                   ← Bug 1 : clustering
        └── tours/TourPlannerPage.tsx                 ← Bugs 2, 3, 4
```

**Fichiers à ne PAS modifier** :
```
frontend/src/types/contract.ts           ← GELÉ
frontend/src/features/leader/            ← Hors scope
frontend/src/api/http.ts                 ← Hors scope
frontend/src/app/AuthContext.tsx         ← Hors scope
frontend/src/app/ProtectedRoute.tsx      ← Hors scope
backend/ (sauf les 2 fichiers ci-dessus) ← Hors scope
```

---

*Document rédigé par l'analyste — Version 1.0 — Ne pas modifier ce fichier*
