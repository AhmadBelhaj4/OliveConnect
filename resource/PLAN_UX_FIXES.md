# Plan UX — 6 Corrections OliveConnect
> **Règles absolues pour l'agent exécutant ce plan :**
> - ❌ NE JAMAIS modifier `frontend/src/types/contract.ts`
> - ❌ NE JAMAIS changer `server.port` dans `application.yml`
> - ❌ NE JAMAIS ajouter `@Transactional` sur un service MongoDB
> - ❌ NE JAMAIS relâcher `@PreAuthorize("hasRole('PRESS_MANAGER')")` dans `PressController.java`
> - ✅ Après chaque modification frontend : `cd frontend && npm run build` → 0 erreurs TS
> - ✅ Aucune modification backend requise pour ces 6 features

---

## Feature 1 — Visiteur : Demander inscription

**Fichier ciblé :** `frontend/src/features/auth/LoginPage.tsx`

**Ce qui existe :**
- Page login seule, avec email/password + demo selector.
- Backend `POST /api/v1/auth/register` existe déjà et attend `{ fullName, email, password, phone }` → retourne `UserResponse`.

**Ce qui manque :**
- Aucune UI d'inscription pour les visiteurs.

**Modifications à faire :**

### 1.1 — Ajouter un état `tab` dans `LoginPage.tsx`
```ts
const [tab, setTab] = useState<'login' | 'register'>('login');
```

### 1.2 — Ajouter les champs register
```ts
const [fullName, setFullName] = useState('');
const [phone, setPhone] = useState('');
```

### 1.3 — Ajouter le toggle tab (juste sous le header OliveConnect)
Deux boutons : **"Se connecter"** et **"S'inscrire"**.  
Style actif : `bg-olive-600 text-cream-50`, inactif : `text-olive-700 hover:bg-olive-900/5`.

### 1.4 — Affichage conditionnel
- Si `tab === 'login'` → afficher le formulaire login existant COMPLET (sans changer une ligne de sa logique).
- Si `tab === 'register'` → afficher le formulaire d'inscription (voir 1.5).
- Le sélecteur de compte demo ne s'affiche QUE dans l'onglet login.

### 1.5 — Formulaire d'inscription (tab register)
Champs : `fullName` (text, required), `email` (email, required), `password` (password, required), `phone` (tel, required).

Bouton submit : **"S'inscrire"** avec icône `UserPlus` de lucide-react.

Logique `handleRegister` :
```ts
const handleRegister = async (e: React.FormEvent) => {
  e.preventDefault();
  setError(null);
  setSubmitting(true);
  try {
    // 1. Appel register
    await apiFetch<UserResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ fullName, email, password, phone }),
    });
    // 2. Auto-login avec les mêmes credentials
    const user = await login({ email, password });
    navigate('/farmer/orchards');
  } catch (err) {
    setError(err instanceof ApiClientError ? err.apiError.message : 'Erreur lors de l\'inscription');
  } finally {
    setSubmitting(false);
  }
};
```

**Imports à ajouter dans LoginPage.tsx :**
```ts
import { apiFetch } from '../../api/http';
import type { UserResponse } from '../../types/contract';
import { UserPlus } from 'lucide-react';
```

### 1.6 — MSW mock à ajouter dans `frontend/src/mocks/handlers.ts`
Insérer AVANT la fermeture du tableau `handlers` :
```ts
http.post('/api/v1/auth/register', async ({ request }) => {
  const body = (await request.json()) as { fullName: string; email: string; password: string; phone: string };
  const newUser: UserResponse = {
    id: `user-${Date.now()}`,
    fullName: body.fullName,
    email: body.email,
    phone: body.phone,
    role: 'FARMER',
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  // Enregistrer pour que /users/me et login fonctionnent après
  DEMO_USERS[body.email] = { ...newUser, password: body.password };
  return HttpResponse.json(newUser, { status: 201 });
}),
```
> ⚠️ Vérifier la forme exacte de `UserResponse` dans `contract.ts` avant de rédiger le mock — tous les champs obligatoires doivent être présents.

---

## Feature 2 — Système de notifications + suivi avancement demandes

**Fichier ciblé :** `frontend/src/features/tracking/FarmerTrackingPage.tsx`

**Ce qui existe :**
- Section notifications (`GET /api/v1/notifications`) avec liste + bouton "Marquer lu". ✅
- Section alertes terrain avec formulaire de création. ✅
- Aucune visualisation du cycle de vie d'une demande de récolte. ❌

**Ce qui manque :**
- Un stepper visuel montrant l'avancement de chaque `HarvestRequestResponse`.

**Modifications à faire :**

### 2.1 — Ajouter une query pour les demandes du farmer
```ts
const harvestQuery = useQuery({
  queryKey: ['harvest-requests', 'mine'],
  queryFn: () => apiFetch<PageResponse<HarvestRequestResponse>>('/harvest-requests/mine'),
  refetchInterval: 30_000,
});
```
> ⚠️ Vérifier que l'endpoint `/harvest-requests/mine` existe dans le backend. Si non, utiliser `/harvest-requests` (le backend filtre par farmerId via JWT).

**Import à ajouter :**
```ts
import type { HarvestRequestResponse } from '../../types/contract';
```

### 2.2 — Ajouter une 3ème colonne (ou card en bas) : "Suivi de mes demandes"

Le stepper pour chaque demande affiche **5 étapes** dans l'ordre :

| Étape | Libellé | Champ date source |
|-------|---------|-------------------|
| 1 | Soumise | `requestedAt` |
| 2 | Examinée (Approuvée / Rejetée) | `updatedAt` si status ≠ SUBMITTED |
| 3 | Planifiée | `scheduledAt` |
| 4 | En cours | aucune date dispo, déduire du status |
| 5 | Terminée | `completedAt` |

**Logique de couleur d'une étape :**
- Étape passée (réalisée) → `bg-olive-600` (vert olive) + icône `Check`
- Étape courante → `bg-ochre-500` (jaune/orange) + icône `Clock`
- Étape future → `bg-olive-200` (gris clair) + icône `Circle`

**Mapping status → étape courante :**
```ts
const STEP_INDEX: Record<HarvestStatus, number> = {
  SUBMITTED: 0,
  APPROVED: 1,
  REJECTED: 1,
  SCHEDULED: 2,
  IN_PROGRESS: 3,
  COMPLETED: 4,
};
```

**Rendu par demande :**
```
[Nom verger] — [estimatedQuantityKg] kg — badge status
◉──●──○──○──○
Soumise  Examinée  Planifiée  En cours  Terminée
```

### 2.3 — Amélioration du panneau notifications existant
- Ajouter `refetchInterval: 30_000` sur la query `['notifications']` (auto-refresh).
- Afficher l'icône correspondant au `type` de notification (ex. `HARVEST_REQUEST_APPROVED` → icône `Check` verte, `HARVEST_REQUEST_REJECTED` → icône `X` rouge, autres → `Bell`).

---

## Feature 3 — Badge URGENT dans TourPlannerPage + invalidation query

**Fichiers ciblés :**
- `frontend/src/features/collection/CollectionRequestsPage.tsx`
- `frontend/src/features/tours/TourPlannerPage.tsx`

### 3.1 — Fix invalidation dans CollectionRequestsPage.tsx

**Localiser** le bloc `onSuccess` de `reviewMutation` (actuellement ~ligne 44) :
```ts
onSuccess: () => {
  setErrorMsg(null);
  setRejectId(null);
  setRejectReason('');
  qc.invalidateQueries({ queryKey: ['collection-requests'] });
},
```

**Remplacer par** (ajouter UNE ligne) :
```ts
onSuccess: () => {
  setErrorMsg(null);
  setRejectId(null);
  setRejectReason('');
  qc.invalidateQueries({ queryKey: ['collection-requests'] });
  qc.invalidateQueries({ queryKey: ['approved-requests'] }); // ← AJOUTER
},
```

### 3.2 — Badge URGENT dans TourPlannerPage.tsx

**Localiser** la section rendu des demandes APPROVED (section "Demandes APPROVED" ~lignes 193-210).  
Chercher le JSX qui affiche `r.orchardName` dans la liste `approvedQuery.data?.content.map(...)`.

**Ajouter le badge** juste après `r.orchardName` :
```tsx
<span className="font-semibold text-sm text-olive-900">{r.orchardName}</span>
{r.type === 'URGENT' && (
  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 uppercase tracking-wide">
    URGENT
  </span>
)}
<span className="text-xs text-olive-700/80 tabnum ml-auto">{r.estimatedQuantityKg} kg</span>
```

> ⚠️ Ne pas créer un 2e badge si le fichier en affiche déjà un dans CollectionRequestsPage — ici c'est TourPlannerPage seulement.

---

## Feature 4 — Supprimer `/logistics/resources` pour `COLLECTION_MANAGER`

**Fichiers ciblés :**
- `frontend/src/app/App.tsx`
- `frontend/src/app/Layout.tsx`

### 4.1 — App.tsx
**Localiser** la route `/logistics/resources` :
```tsx
<ProtectedRoute roles={['LOGISTICS_MANAGER', 'COLLECTION_MANAGER', 'ADMIN']}>
  <ResourcesPage />
</ProtectedRoute>
```
**Remplacer par** (retirer `'COLLECTION_MANAGER'`) :
```tsx
<ProtectedRoute roles={['LOGISTICS_MANAGER', 'ADMIN']}>
  <ResourcesPage />
</ProtectedRoute>
```

### 4.2 — Layout.tsx
**Localiser** dans `MENU_ITEMS` l'entrée Ressources :
```ts
{ to: '/logistics/resources', label: 'Ressources', roles: ['LOGISTICS_MANAGER', 'COLLECTION_MANAGER', 'ADMIN'], icon: Boxes },
```
**Remplacer par** :
```ts
{ to: '/logistics/resources', label: 'Ressources', roles: ['LOGISTICS_MANAGER', 'ADMIN'], icon: Boxes },
```

---

## Feature 5 — Supprimer `/press/receptions` pour `COLLECTION_MANAGER`

**Fichiers ciblés :**
- `frontend/src/app/App.tsx`
- `frontend/src/app/Layout.tsx`

### 5.1 — App.tsx
**Localiser** la route `/press/receptions` :
```tsx
<ProtectedRoute roles={['PRESS_MANAGER', 'COLLECTION_MANAGER', 'ADMIN']}>
  <PressPage />
</ProtectedRoute>
```
**Remplacer par** :
```tsx
<ProtectedRoute roles={['PRESS_MANAGER', 'ADMIN']}>
  <PressPage />
</ProtectedRoute>
```

### 5.2 — Layout.tsx
**Localiser** dans `MENU_ITEMS` l'entrée Pressoir :
```ts
{ to: '/press/receptions', label: 'Pressoir', roles: ['PRESS_MANAGER', 'COLLECTION_MANAGER', 'ADMIN'], icon: Factory },
```
**Remplacer par** :
```ts
{ to: '/press/receptions', label: 'Pressoir', roles: ['PRESS_MANAGER', 'ADMIN'], icon: Factory },
```

> ✅ La logique `readOnly` existante dans `PressPage.tsx` pour les non-`PRESS_MANAGER` peut rester telle quelle — elle protège aussi l'`ADMIN`.

---

## Feature 6 — Page Ressources enrichie pour `LOGISTICS_MANAGER`

**Fichier ciblé :** `frontend/src/features/logistics/ResourcesPage.tsx`

**Ce qui existe :**
- Affichage véhicules (liste + ajout tracteur) + KPIs disponibilité par date.

**Ce qui manque :**
- Ouvriers saisonniers, bennes, matériel (filets/vibrateurs), calendrier des tournées.

**Types disponibles dans `contract.ts` (ne pas modifier) :**
```ts
WorkerResponse   { id, fullName, phone, skills: string[], status }
BinResponse      { id, code, capacityKg, status }
EquipmentResponse { id, type: EquipmentType, label, quantity, status }
VehicleResponse  { id, type, registration, capacityKg, status }
ResourceAvailabilityResponse { date, workers, vehicles, bins, equipment }
```

### 6.1 — Remplacer la structure de ResourcesPage.tsx par 4 onglets

Ajouter un état :
```ts
const [activeTab, setActiveTab] = useState<'ouvriers' | 'vehicules' | 'bennes' | 'materiel' | 'calendrier'>('ouvriers');
```

Rendre une barre d'onglets horizontale avec 5 boutons (style pill, même pattern que les filtres dans CollectionRequestsPage) :
- **Ouvriers** | **Véhicules** | **Bennes** | **Matériel** | **Calendrier tournées**

### 6.2 — Onglet Ouvriers

**Query :**
```ts
const workersQuery = useQuery({
  queryKey: ['resources', 'workers'],
  queryFn: () => apiFetch<PageResponse<WorkerResponse>>('/resources/workers'),
});
```

**Formulaire ajout :**  
Champs : `fullName` (text), `phone` (tel), `skills` (text, valeur séparée par virgule → split en tableau avant envoi).  
Mutation : `POST /api/v1/resources/workers` avec `{ fullName, phone, skills: string[] }`.  
`onSuccess` → `qc.invalidateQueries({ queryKey: ['resources', 'workers'] })`.

**Liste :** Afficher `fullName`, `phone`, `skills.join(', ')`, badge `status`.

### 6.3 — Onglet Véhicules

Conserver **exactement** le code existant (liste + formulaire "Ajouter tracteur"), juste le déplacer sous cet onglet.

### 6.4 — Onglet Bennes

**Query :**
```ts
const binsQuery = useQuery({
  queryKey: ['resources', 'bins'],
  queryFn: () => apiFetch<PageResponse<BinResponse>>('/resources/bins'),
});
```

**Formulaire ajout :**  
Champs : `code` (text), `capacityKg` (number).  
Mutation : `POST /api/v1/resources/bins` avec `{ code, capacityKg: Number(capacityKg) }`.  
`onSuccess` → `qc.invalidateQueries({ queryKey: ['resources', 'bins'] })`.

**Liste :** Afficher `code`, `capacityKg` kg, badge `status`.

### 6.5 — Onglet Matériel

**Query :**
```ts
const equipmentQuery = useQuery({
  queryKey: ['resources', 'equipment'],
  queryFn: () => apiFetch<PageResponse<EquipmentResponse>>('/resources/equipment'),
});
```

**Pas de formulaire ajout** pour l'instant (read-only) — afficher seulement la liste.

**Liste :** Afficher `type` (NET → "Filet", VIBRATOR → "Vibrateur", OTHER → "Autre"), `label`, `quantity`, badge `status`.

### 6.6 — Onglet Calendrier tournées

Conserver le composant "Disponibilité par date" existant (`availQuery`) et y ajouter en dessous une liste des tournées PLANNED/IN_PROGRESS à cette date :

```ts
const calendarToursQuery = useQuery({
  queryKey: ['tours', 'calendar', date],
  queryFn: () => apiFetch<PageResponse<TourResponse>>(`/tours?status=PLANNED&size=50`),
  enabled: activeTab === 'calendrier',
});
```

Afficher la liste des tournées du jour avec `tourDate`, `status`, nombre de `stops`, nombre de workers/véhicules.

**Import supplémentaire :**
```ts
import type { WorkerResponse, BinResponse, EquipmentResponse, TourResponse } from '../../types/contract';
```

### 6.7 — MSW mocks à ajouter dans `handlers.ts`

Ajouter ces handlers (vérifier d'abord s'ils n'existent pas déjà — `resources/bins` existe à la ligne ~610) :

```ts
// Workers
http.get('/api/v1/resources/workers', () =>
  HttpResponse.json({
    content: [
      { id: 'w1', fullName: 'Ali Ben Salah', phone: '+21698000001', skills: ['conduite tracteur', 'filets'], status: 'AVAILABLE' },
      { id: 'w2', fullName: 'Hamed Trabelsi', phone: '+21698000002', skills: ['vibrateur'], status: 'AVAILABLE' },
    ],
    page: 0, size: 20, totalElements: 2, totalPages: 1,
  })
),

http.post('/api/v1/resources/workers', async ({ request }) => {
  const body = (await request.json()) as { fullName: string; phone: string; skills: string[] };
  return HttpResponse.json(
    { id: `w-${Date.now()}`, ...body, status: 'AVAILABLE' },
    { status: 201 },
  );
}),

// Bins (si pas déjà présent — vérifier ligne ~610)
http.get('/api/v1/resources/bins', () =>
  HttpResponse.json({
    content: [
      { id: 'b1', code: 'BEN-001', capacityKg: 500, status: 'AVAILABLE' },
      { id: 'b2', code: 'BEN-002', capacityKg: 500, status: 'IN_USE' },
    ],
    page: 0, size: 20, totalElements: 2, totalPages: 1,
  })
),

http.post('/api/v1/resources/bins', async ({ request }) => {
  const body = (await request.json()) as { code: string; capacityKg: number };
  return HttpResponse.json(
    { id: `b-${Date.now()}`, ...body, status: 'AVAILABLE' },
    { status: 201 },
  );
}),

// Equipment
http.get('/api/v1/resources/equipment', () =>
  HttpResponse.json({
    content: [
      { id: 'e1', type: 'NET', label: 'Filets de récolte', quantity: 20, status: 'AVAILABLE' },
      { id: 'e2', type: 'VIBRATOR', label: 'Vibrateur hydraulique', quantity: 3, status: 'AVAILABLE' },
    ],
    page: 0, size: 20, totalElements: 2, totalPages: 1,
  })
),
```

> ⚠️ **Avant d'ajouter** : vérifier que `resources/bins` n'existe pas déjà (~ligne 610). Si oui, ne pas dupliquer.

---

## Vérification finale (obligatoire)

Après **toutes** les modifications, dans l'ordre :

```bash
# 1. Build TypeScript (zéro erreur obligatoire)
cd frontend
npm run build

# 2. Si build OK — commit + push
git add -A
git commit -m "feat: inscription visiteur, notifications stepper, URGENT badge, suppression accès CM ressources/pressoir, ResourcesPage LM enrichie"
git push origin main
```

> Si `npm run build` échoue : corriger toutes les erreurs TS **avant** de commiter. Ne pas commiter avec des erreurs.

---

## Résumé des fichiers modifiés

| Fichier | Features |
|---------|----------|
| `frontend/src/features/auth/LoginPage.tsx` | F1 |
| `frontend/src/features/tracking/FarmerTrackingPage.tsx` | F2 |
| `frontend/src/features/collection/CollectionRequestsPage.tsx` | F3 (invalidation) |
| `frontend/src/features/tours/TourPlannerPage.tsx` | F3 (badge URGENT) |
| `frontend/src/app/App.tsx` | F4, F5 |
| `frontend/src/app/Layout.tsx` | F4, F5 |
| `frontend/src/features/logistics/ResourcesPage.tsx` | F6 |
| `frontend/src/mocks/handlers.ts` | F1, F6 |
