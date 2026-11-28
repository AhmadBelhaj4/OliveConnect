package tn.oliveconnect.tour.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;
import tn.oliveconnect.common.enums.*;
import tn.oliveconnect.common.error.ApiException;
import tn.oliveconnect.common.error.ErrorCode;
import tn.oliveconnect.common.facade.*;
import tn.oliveconnect.common.web.GeoPointDto;
import tn.oliveconnect.common.web.PageResponse;
import tn.oliveconnect.resource.document.*;
import tn.oliveconnect.resource.repository.*;
import tn.oliveconnect.security.AuthUser;
import tn.oliveconnect.tour.document.TourDocument;
import tn.oliveconnect.tour.dto.TourDtos.*;
import tn.oliveconnect.tour.repository.TourRepository;
import tn.oliveconnect.tour.repository.TourSearchRepository;

@Service
public class TourService {

    private final TourRepository tours;
    private final TourSearchRepository searchRepo;
    private final WorkerRepository workers;
    private final VehicleRepository vehicles;
    private final BinRepository bins;
    private final MongoTemplate mongo;
    private final HarvestRequestFacade harvestRequests;   // façade de A (A7)
    private final NotificationFacade notifications;       // façade de A (A7)
    private final CacheInvalidator cache;
    private final Object planLock = new Object();

    public TourService(TourRepository tours, TourSearchRepository searchRepo, WorkerRepository workers,
                       VehicleRepository vehicles, BinRepository bins, MongoTemplate mongo,
                       HarvestRequestFacade harvestRequests, NotificationFacade notifications,
                       CacheInvalidator cache) {
        this.tours = tours; this.searchRepo = searchRepo; this.workers = workers;
        this.vehicles = vehicles; this.bins = bins; this.mongo = mongo;
        this.harvestRequests = harvestRequests; this.notifications = notifications; this.cache = cache;
    }

    // --- B8 : créer DRAFT -------------------------------------------------------
    public TourResponse create(TourCreateRequest req) {
        TourDocument t = new TourDocument();
        t.setTourDate(req.tourDate());
        t.setStatus(TourStatus.DRAFT);
        return TourResponse.from(tours.save(t));
    }

    // --- B8 : planifier DRAFT -> PLANNED (conflit vérifié dans MongoDB !) -------
    public TourResponse plan(String tourId, TourPlanRequest req) {
        TourDocument tour = tours.findById(tourId).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (tour.getStatus() != TourStatus.DRAFT) {
            throw ApiException.invalidTransition("Seule une tournée DRAFT peut être planifiée.");
        }

        // 1. Vérifier que le chef d'équipe existe et a le rôle TEAM_LEADER
        verifyTeamLeader(req.teamLeaderId());

        // 2. Vérifier que toutes les demandes existent et sont APPROVED (via façade de A)
        List<String> reqIds = req.stops().stream().map(PlanStopRequest::harvestRequestId).toList();
        if (new HashSet<>(reqIds).size() != reqIds.size()) {
            throw ApiException.validation("stops", "Demande en double dans les arrêts");
        }
        List<HarvestRequestView> approved = harvestRequests.findApproved(reqIds);
        if (approved.size() != reqIds.size()) {
            throw ApiException.invalidTransition("Toutes les demandes doivent exister et être au statut APPROVED.");
        }
        Map<String, HarvestRequestView> byId = approved.stream()
                .collect(Collectors.toMap(HarvestRequestView::id, v -> v));

        // 3 & 4 & 5. Vérifier disponibilité + conflits le même jour et persister de manière atomique (JVM)
        TourDocument savedTour;
        synchronized (planLock) {
            TourDocument current = tours.findById(tourId).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
            if (current.getStatus() != TourStatus.DRAFT) {
                throw ApiException.invalidTransition("Seule une tournée DRAFT peut être planifiée.");
            }
            checkResourcesAvailable(req);
            checkSameDayConflicts(current, req);

            List<TourDocument.TourStop> stops = req.stops().stream()
                    .sorted(Comparator.comparingInt(PlanStopRequest::sequence))
                    .map(s -> {
                        HarvestRequestView v = byId.get(s.harvestRequestId());
                        TourDocument.TourStop stop = new TourDocument.TourStop();
                        stop.setStopId(new ObjectId().toHexString());
                        stop.setSequence(s.sequence());
                        stop.setHarvestRequestId(v.id());
                        stop.setFarmerId(v.farmerId());
                        stop.setOrchardId(v.orchardId());
                        stop.setOrchardName(v.orchardName());
                        stop.setPlannedQuantityKg(v.estimatedQuantityKg());
                        stop.setStatus(StopStatus.PLANNED);
                        return stop;
                    }).toList();

            current.setTeamLeaderId(req.teamLeaderId());
            current.setVehicleIds(new ArrayList<>(req.vehicleIds()));
            current.setWorkerIds(new ArrayList<>(req.workerIds()));
            current.setBinIds(new ArrayList<>(req.binIds()));
            current.setStops(new ArrayList<>(stops));
            current.setStatus(TourStatus.PLANNED);
            savedTour = tours.save(current);
        }

        // 6. Faire passer les demandes en SCHEDULED (façade A) avec compensation si échec + notifier
        try {
            harvestRequests.markScheduled(reqIds, savedTour.getId());
        } catch (RuntimeException ex) {
            savedTour.setStatus(TourStatus.DRAFT);
            savedTour.setStops(new ArrayList<>());
            savedTour.setVehicleIds(new ArrayList<>());
            savedTour.setWorkerIds(new ArrayList<>());
            savedTour.setBinIds(new ArrayList<>());
            savedTour.setTeamLeaderId(null);
            tours.save(savedTour);
            throw ex;
        }
        for (HarvestRequestView v : approved) {
            notifications.notify(v.farmerId(), NotificationType.TOUR_SCHEDULED,
                    "Votre récolte (%s) est planifiée sur la tournée du %s.".formatted(v.orchardName(), savedTour.getTourDate()),
                    new EntityRef(EntityType.TOUR, savedTour.getId()));
        }
        cache.dashboardChanged();
        cache.mapChanged();
        return TourResponse.from(savedTour);
    }

    // --- B9 : lectures ----------------------------------------------------------
    public PageResponse<TourResponse> list(AuthUser me, Pageable pageable) {
        return list(me, null, null, null, pageable);
    }

    public PageResponse<TourResponse> list(AuthUser me, TourStatus status, Pageable pageable) {
        return list(me, status, null, null, pageable);
    }

    public PageResponse<TourResponse> list(AuthUser me, TourStatus status, LocalDate date,
                                           String teamLeaderId, Pageable pageable) {
        Page<TourDocument> page = searchRepo.search(me, status, date, teamLeaderId, pageable);
        return PageResponse.from(page, TourResponse::from);
    }

    public TourResponse get(AuthUser me, String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (me.hasRole(Role.TEAM_LEADER) && !me.id().equals(t.getTeamLeaderId())) {
            throw ApiException.notFound("Tournée introuvable.");   // §3.4 propriété -> 404
        }
        return TourResponse.from(t);
    }

    public TourDetailsResponse details(AuthUser me, String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (me.hasRole(Role.TEAM_LEADER) && !me.id().equals(t.getTeamLeaderId())) {
            throw ApiException.notFound("Tournée introuvable.");
        }

        // Chef d'équipe
        TourLeaderSummary leader = null;
        if (t.getTeamLeaderId() != null) {
            Document u = findDocById("users", t.getTeamLeaderId());
            leader = u != null
                    ? new TourLeaderSummary(t.getTeamLeaderId(), u.getString("fullName"), u.getString("phone"))
                    : new TourLeaderSummary(t.getTeamLeaderId(), "(supprimé)", null);
        }

        // Véhicules
        Map<String, VehicleDocument> vehicleMap = vehicles.findAllById(t.getVehicleIds()).stream()
                .collect(Collectors.toMap(VehicleDocument::getId, v -> v));
        List<TourVehicleSummary> vehicleList = t.getVehicleIds().stream().map(vid -> {
            VehicleDocument v = vehicleMap.get(vid);
            return v != null
                    ? new TourVehicleSummary(v.getId(), v.getType(), v.getRegistration(), v.getCapacityKg(), v.getStatus())
                    : new TourVehicleSummary(vid, null, "(supprimé)", 0, null);
        }).toList();

        // Ouvriers
        Map<String, WorkerDocument> workerMap = workers.findAllById(t.getWorkerIds()).stream()
                .collect(Collectors.toMap(WorkerDocument::getId, w -> w));
        List<TourWorkerSummary> workerList = t.getWorkerIds().stream().map(wid -> {
            WorkerDocument w = workerMap.get(wid);
            return w != null
                    ? new TourWorkerSummary(w.getId(), w.getFullName(), w.getPhone(),
                            w.getSkills() != null ? w.getSkills() : List.of(), w.getStatus())
                    : new TourWorkerSummary(wid, "(supprimé)", null, List.of(), null);
        }).toList();

        // Bennes
        Map<String, BinDocument> binMap = bins.findAllById(t.getBinIds()).stream()
                .collect(Collectors.toMap(BinDocument::getId, b -> b));
        List<TourBinSummary> binList = t.getBinIds().stream().map(bid -> {
            BinDocument b = binMap.get(bid);
            return b != null
                    ? new TourBinSummary(b.getId(), b.getCode(), b.getCapacityKg(), b.getStatus())
                    : new TourBinSummary(bid, "(supprimé)", 0, null);
        }).toList();

        // Arrêts (avec agriculteur + localisation verger)
        Set<String> farmerIds = t.getStops().stream()
                .map(TourDocument.TourStop::getFarmerId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<String, Document> farmerDocs = findDocsByIds("users", farmerIds);

        Set<String> orchardIds = t.getStops().stream()
                .map(TourDocument.TourStop::getOrchardId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<String, Document> orchardDocs = findDocsByIds("orchards", orchardIds);

        List<TourStopDetailsResponse> stopDetails = t.getStops().stream()
                .sorted(Comparator.comparingInt(TourDocument.TourStop::getSequence))
                .map(s -> {
                    Document farmer = s.getFarmerId() != null ? farmerDocs.get(s.getFarmerId()) : null;
                    String farmerName = farmer != null ? farmer.getString("fullName") : "(supprimé)";
                    String farmerPhone = farmer != null ? farmer.getString("phone") : null;
                    Document orchard = s.getOrchardId() != null ? orchardDocs.get(s.getOrchardId()) : null;
                    GeoPointDto loc = extractGeoPoint(orchard);
                    return new TourStopDetailsResponse(
                            s.getStopId(), s.getSequence(), s.getHarvestRequestId(),
                            s.getOrchardId(), s.getOrchardName(), s.getFarmerId(),
                            farmerName, farmerPhone, loc, s.getPlannedQuantityKg(),
                            s.getActualQuantityKg(), s.getStatus(), s.getNote());
                }).toList();

        BigDecimal plannedKg = t.getStops().stream()
                .map(TourDocument.TourStop::getPlannedQuantityKg)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal actualKg = t.getStops().stream()
                .map(TourDocument.TourStop::getActualQuantityKg)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        int vehicleCapKg = vehicleList.stream()
                .mapToInt(v -> v.capacityKg() != null ? v.capacityKg() : 0)
                .sum();
        int binCapKg = binList.stream()
                .mapToInt(b -> b.capacityKg() != null ? b.capacityKg() : 0)
                .sum();

        return new TourDetailsResponse(
                t.getId(), t.getTourDate(), t.getStatus(), t.getStartedAt(), t.getCompletedAt(),
                leader, vehicleList, workerList, binList, stopDetails,
                new TourTotalsResponse(plannedKg, actualKg, vehicleCapKg, binCapKg));
    }

    public List<LeaderAvailabilityResponse> leadersAvailability(LocalDate date) {
        List<Document> leaderDocs = mongo.find(
                new Query(Criteria.where("role").is("TEAM_LEADER").and("active").is(true))
                        .with(Sort.by(Sort.Direction.ASC, "fullName")),
                Document.class, "users");
        Map<String, TourDocument> assignedByLeader = tours.findByTourDateAndStatusNot(date, TourStatus.CANCELLED)
                .stream()
                .filter(t -> t.getTeamLeaderId() != null)
                .collect(Collectors.toMap(TourDocument::getTeamLeaderId, t -> t, (a, b) -> a));

        return leaderDocs.stream().map(u -> {
            Object idObj = u.get("_id");
            String id = idObj != null ? idObj.toString() : "";
            TourDocument assigned = assignedByLeader.get(id);
            return new LeaderAvailabilityResponse(
                    id,
                    u.getString("fullName"),
                    u.getString("phone"),
                    assigned != null,
                    assigned != null ? assigned.getId() : null,
                    assigned != null ? assigned.getStatus() : null);
        }).toList();
    }

    private Document findDocById(String collection, String id) {
        if (id == null || !ObjectId.isValid(id)) return null;
        return mongo.findOne(new Query(Criteria.where("_id").is(new ObjectId(id))), Document.class, collection);
    }

    private Map<String, Document> findDocsByIds(String collection, Collection<String> ids) {
        List<ObjectId> objectIds = ids.stream()
                .filter(ObjectId::isValid)
                .map(ObjectId::new)
                .toList();
        if (objectIds.isEmpty()) return Map.of();
        List<Document> docs = mongo.find(new Query(Criteria.where("_id").in(objectIds)), Document.class, collection);
        Map<String, Document> map = new HashMap<>();
        for (Document d : docs) {
            Object idObj = d.get("_id");
            if (idObj != null) map.put(idObj.toString(), d);
        }
        return map;
    }

    @SuppressWarnings("unchecked")
    private GeoPointDto extractGeoPoint(Document orchard) {
        if (orchard == null) return null;
        Object locObj = orchard.get("location");
        if (!(locObj instanceof Document locDoc)) return null;
        Object coordsObj = locDoc.get("coordinates");
        if (!(coordsObj instanceof List<?> coords) || coords.size() < 2) return null;
        if (!(coords.get(0) instanceof Number lon) || !(coords.get(1) instanceof Number lat)) return null;
        return new GeoPointDto("Point", List.of(lon.doubleValue(), lat.doubleValue()));
    }

    // --- B9 : démarrer PLANNED -> IN_PROGRESS -----------------------------------
    public TourResponse start(AuthUser me, String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        assertAssignedLeaderOrManager(me, t);   // 403 si autre chef d'équipe (§4)
        if (t.getStatus() != TourStatus.PLANNED) {
            throw ApiException.invalidTransition("Seule une tournée PLANNED peut démarrer.");
        }
        t.setStatus(TourStatus.IN_PROGRESS);
        t.setStartedAt(Instant.now());
        t = tours.save(t);

        List<String> reqIds = t.getStops().stream().map(TourDocument.TourStop::getHarvestRequestId).toList();
        if (!reqIds.isEmpty()) harvestRequests.markInProgress(reqIds);
        for (var s : t.getStops()) {
            notifications.notify(s.getFarmerId(), NotificationType.COLLECTION_STARTED,
                    "La collecte de votre verger %s a démarré.".formatted(s.getOrchardName()),
                    new EntityRef(EntityType.TOUR, t.getId()));
        }
        cache.dashboardChanged();
        cache.mapChanged();
        return TourResponse.from(t);
    }

    // --- B9 : terminer un arrêt -------------------------------------------------
    public TourResponse completeStop(AuthUser me, String tourId, String stopId, StopCompleteRequest req) {
        TourDocument t = tours.findById(tourId).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (!me.id().equals(t.getTeamLeaderId())) {
            throw ApiException.accessDenied("Seul le chef d'équipe assigné peut saisir les quantités.");
        }
        if (t.getStatus() != TourStatus.IN_PROGRESS) {
            throw ApiException.invalidTransition("La tournée doit être IN_PROGRESS pour terminer un arrêt.");
        }
        TourDocument.TourStop stop = t.getStops().stream().filter(s -> stopId.equals(s.getStopId())).findFirst()
                .orElseThrow(() -> ApiException.notFound("Arrêt introuvable."));
        if (stop.getStatus() == StopStatus.COMPLETED) {
            throw ApiException.invalidTransition("Cet arrêt est déjà terminé.");
        }
        stop.setActualQuantityKg(req.actualQuantityKg());
        stop.setNote(req.note());
        stop.setStatus(StopStatus.COMPLETED);
        t = tours.save(t);

        harvestRequests.markCompleted(stop.getHarvestRequestId(), req.actualQuantityKg());
        notifications.notify(stop.getFarmerId(), NotificationType.COLLECTION_COMPLETED,
                "Collecte terminée sur %s : %s kg récoltés.".formatted(stop.getOrchardName(), req.actualQuantityKg()),
                new EntityRef(EntityType.HARVEST_REQUEST, stop.getHarvestRequestId()));
        return TourResponse.from(t);
    }

    // --- B9 : terminer la tournée IN_PROGRESS -> COMPLETED ----------------------
    public TourResponse complete(AuthUser me, String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        assertAssignedLeaderOrManager(me, t);
        if (t.getStatus() != TourStatus.IN_PROGRESS) {
            throw ApiException.invalidTransition("Seule une tournée IN_PROGRESS peut être terminée.");
        }
        boolean anyUnfinished = t.getStops().stream().anyMatch(s -> s.getStatus() != StopStatus.COMPLETED);
        if (anyUnfinished) {
            throw ApiException.invalidTransition("Tous les arrêts doivent être terminés avant de clôturer la tournée.");
        }
        t.setStatus(TourStatus.COMPLETED);
        t.setCompletedAt(Instant.now());
        t = tours.save(t);
        cache.dashboardChanged();
        return TourResponse.from(t);
    }

    // --- B9 : annuler DRAFT|PLANNED -> CANCELLED --------------------------------
    public TourResponse cancel(String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (t.getStatus() != TourStatus.DRAFT && t.getStatus() != TourStatus.PLANNED) {
            throw ApiException.invalidTransition("Seule une tournée DRAFT ou PLANNED peut être annulée.");
        }
        boolean wasPlanned = t.getStatus() == TourStatus.PLANNED;
        t.setStatus(TourStatus.CANCELLED);
        t = tours.save(t);

        if (wasPlanned && !t.getStops().isEmpty()) {
            List<String> reqIds = t.getStops().stream().map(TourDocument.TourStop::getHarvestRequestId).toList();
            harvestRequests.revertToApproved(reqIds);
            for (var s : t.getStops()) {
                notifications.notify(s.getFarmerId(), NotificationType.TOUR_CHANGED,
                        "La tournée du %s a été annulée ; votre demande revient en APPROVED.".formatted(t.getTourDate()),
                        new EntityRef(EntityType.TOUR, t.getId()));
            }
        }
        cache.dashboardChanged();
        cache.mapChanged();
        return TourResponse.from(t);
    }

    // --- Suppression d'une tournée DRAFT ou CANCELLED ---------------------------
    public void delete(String id) {
        TourDocument t = tours.findById(id).orElseThrow(() -> ApiException.notFound("Tournée introuvable."));
        if (t.getStatus() != TourStatus.DRAFT && t.getStatus() != TourStatus.CANCELLED) {
            throw ApiException.invalidTransition("Seule une tournée DRAFT ou CANCELLED peut être supprimée. Annulez-la d'abord.");
        }
        tours.deleteById(id);
        cache.dashboardChanged();
    }

    // --- helpers privés ---------------------------------------------------------
    private void assertAssignedLeaderOrManager(AuthUser me, TourDocument t) {
        if (me.hasRole(Role.COLLECTION_MANAGER) || me.hasRole(Role.ADMIN)) return;
        if (me.hasRole(Role.TEAM_LEADER) && me.id().equals(t.getTeamLeaderId())) return;
        throw ApiException.accessDenied("Vous n'êtes pas le chef d'équipe assigné à cette tournée.");
    }

    private void verifyTeamLeader(String leaderId) {
        if (!ObjectId.isValid(leaderId)) throw ApiException.validation("teamLeaderId", "Identifiant invalide");
        Document u = mongo.findOne(new Query(Criteria.where("_id").is(new ObjectId(leaderId))
                .and("role").is("TEAM_LEADER").and("active").is(true)), Document.class, "users");
        if (u == null) throw ApiException.validation("teamLeaderId", "Chef d'équipe introuvable ou inactif");
    }

    private void checkResourcesAvailable(TourPlanRequest req) {
        List<WorkerDocument> ws = workers.findAllById(req.workerIds());
        if (ws.size() != new HashSet<>(req.workerIds()).size()
                || ws.stream().anyMatch(w -> w.getStatus() != ResourceStatus.AVAILABLE)) {
            throw ApiException.validation("workerIds", "Un ou plusieurs ouvriers sont indisponibles");
        }
        List<VehicleDocument> vs = vehicles.findAllById(req.vehicleIds());
        if (vs.size() != new HashSet<>(req.vehicleIds()).size()
                || vs.stream().anyMatch(v -> v.getStatus() != ResourceStatus.AVAILABLE)) {
            throw ApiException.validation("vehicleIds", "Un ou plusieurs véhicules sont indisponibles");
        }
        List<BinDocument> bs = bins.findAllById(req.binIds());
        if (bs.size() != new HashSet<>(req.binIds()).size()
                || bs.stream().anyMatch(b -> b.getStatus() != ResourceStatus.AVAILABLE)) {
            throw ApiException.validation("binIds", "Une ou plusieurs bennes sont indisponibles");
        }
    }

    private void checkSameDayConflicts(TourDocument current, TourPlanRequest req) {
        List<TourDocument> sameDay = tours.findByTourDateAndStatusNot(current.getTourDate(), TourStatus.CANCELLED)
                .stream().filter(t -> !t.getId().equals(current.getId())).toList();
        Map<String, String> conflicts = new LinkedHashMap<>();
        for (TourDocument other : sameDay) {
            if (req.teamLeaderId().equals(other.getTeamLeaderId())) {
                conflicts.put("teamLeaderId", "Chef d'équipe déjà affecté à la tournée " + other.getId());
            }
            req.vehicleIds().stream().filter(other.getVehicleIds()::contains).findFirst()
                    .ifPresent(v -> conflicts.put("vehicleIds", "Véhicule " + v + " déjà affecté ce jour-là"));
            req.workerIds().stream().filter(other.getWorkerIds()::contains).findFirst()
                    .ifPresent(w -> conflicts.put("workerIds", "Ouvrier " + w + " déjà affecté ce jour-là"));
            req.binIds().stream().filter(other.getBinIds()::contains).findFirst()
                    .ifPresent(b -> conflicts.put("binIds", "Benne " + b + " déjà affectée ce jour-là"));
        }
        if (!conflicts.isEmpty()) {
            throw new ApiException(ErrorCode.RESOURCE_CONFLICT,
                    ErrorCode.RESOURCE_CONFLICT.defaultMessage(), conflicts);
        }
    }
}
