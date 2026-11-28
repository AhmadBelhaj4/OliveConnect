package tn.oliveconnect.resource.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Pattern;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;
import tn.oliveconnect.common.enums.ResourceStatus;
import tn.oliveconnect.common.error.ApiException;
import tn.oliveconnect.common.error.ErrorCode;
import tn.oliveconnect.common.web.PageResponse;
import tn.oliveconnect.resource.document.*;
import tn.oliveconnect.resource.dto.ResourceDtos.*;
import tn.oliveconnect.resource.repository.*;
import tn.oliveconnect.resource.validation.ResourceValidator;

@Service
public class ResourceService {

    private final WorkerRepository workers;
    private final VehicleRepository vehicles;
    private final BinRepository bins;
    private final EquipmentRepository equipment;
    private final tn.oliveconnect.tour.repository.TourRepository tourRepository;
    private final MongoTemplate mongo;
    private final ObjectMapper mapper;
    private final Validator validator;

    public ResourceService(WorkerRepository workers, VehicleRepository vehicles,
                           BinRepository bins, EquipmentRepository equipment,
                           tn.oliveconnect.tour.repository.TourRepository tourRepository,
                           MongoTemplate mongo, ObjectMapper mapper, Validator validator) {
        this.workers = workers;
        this.vehicles = vehicles;
        this.bins = bins;
        this.equipment = equipment;
        this.tourRepository = tourRepository;
        this.mongo = mongo;
        this.mapper = mapper;
        this.validator = validator;
    }

    public PageResponse<?> list(String kind, ResourceStatus status, String q, Pageable pageable) {
        String search = q != null && !q.isBlank() ? q.trim() : null;
        return switch (kind) {
            case "workers" -> search != null
                    ? searchKind(WorkerDocument.class, status, List.of("fullName", "phone"), search, pageable, WorkerResponse::from)
                    : PageResponse.from(status == null ? workers.findAll(pageable) : workers.findByStatus(status, pageable), WorkerResponse::from);
            case "vehicles" -> search != null
                    ? searchKind(VehicleDocument.class, status, List.of("registration"), search, pageable, VehicleResponse::from)
                    : PageResponse.from(status == null ? vehicles.findAll(pageable) : vehicles.findByStatus(status, pageable), VehicleResponse::from);
            case "bins" -> search != null
                    ? searchKind(BinDocument.class, status, List.of("code"), search, pageable, BinResponse::from)
                    : PageResponse.from(status == null ? bins.findAll(pageable) : bins.findByStatus(status, pageable), BinResponse::from);
            case "equipment" -> search != null
                    ? searchKind(EquipmentDocument.class, status, List.of("label"), search, pageable, EquipmentResponse::from)
                    : PageResponse.from(status == null ? equipment.findAll(pageable) : equipment.findByStatus(status, pageable), EquipmentResponse::from);
            default -> throw ApiException.validation("kind", "Doit valoir workers, vehicles, bins ou equipment");
        };
    }

    private <D, R> PageResponse<R> searchKind(Class<D> docClass, ResourceStatus status, List<String> fields,
                                              String q, Pageable pageable, Function<D, R> mapperFn) {
        Query query = new Query();
        if (status != null) {
            query.addCriteria(Criteria.where("status").is(status));
        }
        String escaped = Pattern.quote(q);
        Criteria[] or = fields.stream()
                .map(f -> Criteria.where(f).regex(escaped, "i"))
                .toArray(Criteria[]::new);
        query.addCriteria(new Criteria().orOperator(or));
        long total = mongo.count(query, docClass);
        List<D> content = mongo.find(Query.of(query).with(pageable), docClass);
        return PageResponse.from(new PageImpl<>(content, pageable, total), mapperFn);
    }

    public Object create(String kind, JsonNode body) {
        return switch (kind) {
            case "workers" -> {
                WorkerRequest req = parseAndValidate(body, WorkerRequest.class);
                String fullName = ResourceValidator.validateWorkerName(req.fullName());
                String phone = ResourceValidator.normalizePhone(req.phone());
                List<String> skills = ResourceValidator.normalizeSkills(req.skills());
                workers.findByPhone(phone).ifPresent(existing -> {
                    throw duplicate("phone", "Un ouvrier avec ce téléphone existe déjà");
                });
                WorkerDocument d = new WorkerDocument();
                d.setFullName(fullName);
                d.setPhone(phone);
                d.setSkills(skills);
                d.setStatus(ResourceStatus.AVAILABLE);
                yield WorkerResponse.from(workers.save(d));
            }
            case "vehicles" -> {
                VehicleRequest req = parseAndValidate(body, VehicleRequest.class);
                String reg = ResourceValidator.normalizeRegistration(req.registration());
                vehicles.findByRegistration(reg).ifPresent(existing -> {
                    throw duplicate("registration", "Un véhicule avec cette immatriculation existe déjà");
                });
                VehicleDocument d = new VehicleDocument();
                d.setType(req.type());
                d.setRegistration(reg);
                d.setCapacityKg(req.capacityKg());
                d.setStatus(ResourceStatus.AVAILABLE);
                yield VehicleResponse.from(vehicles.save(d));
            }
            case "bins" -> {
                BinRequest req = parseAndValidate(body, BinRequest.class);
                String code = ResourceValidator.normalizeBinCode(req.code());
                bins.findByCode(code).ifPresent(existing -> {
                    throw duplicate("code", "Une benne avec ce code existe déjà");
                });
                BinDocument d = new BinDocument();
                d.setCode(code);
                d.setCapacityKg(req.capacityKg());
                d.setStatus(ResourceStatus.AVAILABLE);
                yield BinResponse.from(bins.save(d));
            }
            case "equipment" -> {
                EquipmentRequest req = parseAndValidate(body, EquipmentRequest.class);
                EquipmentDocument d = new EquipmentDocument();
                d.setType(req.type());
                d.setLabel(req.label().trim());
                d.setQuantity(req.quantity());
                d.setStatus(ResourceStatus.AVAILABLE);
                yield EquipmentResponse.from(equipment.save(d));
            }
            default -> throw ApiException.validation("kind", "Doit valoir workers, vehicles, bins ou equipment");
        };
    }

    public Object patch(String kind, String id, JsonNode body) {
        return switch (kind) {
            case "workers" -> {
                WorkerPatch req = parseAndValidate(body, WorkerPatch.class);
                rejectInUsePatch(req.status());
                WorkerDocument d = workers.findById(id).orElseThrow(() -> ApiException.notFound("Ouvrier introuvable."));
                if (req.fullName() != null) d.setFullName(ResourceValidator.validateWorkerName(req.fullName()));
                if (req.phone() != null) {
                    String phone = ResourceValidator.normalizePhone(req.phone());
                    workers.findByPhone(phone).filter(ex -> !ex.getId().equals(id)).ifPresent(ex -> {
                        throw duplicate("phone", "Un ouvrier avec ce téléphone existe déjà");
                    });
                    d.setPhone(phone);
                }
                if (req.skills() != null) d.setSkills(ResourceValidator.normalizeSkills(req.skills()));
                if (req.status() != null) d.setStatus(req.status());
                yield WorkerResponse.from(workers.save(d));
            }
            case "vehicles" -> {
                VehiclePatch req = parseAndValidate(body, VehiclePatch.class);
                rejectInUsePatch(req.status());
                VehicleDocument d = vehicles.findById(id).orElseThrow(() -> ApiException.notFound("Véhicule introuvable."));
                if (req.type() != null) d.setType(req.type());
                if (req.registration() != null) {
                    String reg = ResourceValidator.normalizeRegistration(req.registration());
                    vehicles.findByRegistration(reg).filter(ex -> !ex.getId().equals(id)).ifPresent(ex -> {
                        throw duplicate("registration", "Un véhicule avec cette immatriculation existe déjà");
                    });
                    d.setRegistration(reg);
                }
                if (req.capacityKg() != null) d.setCapacityKg(req.capacityKg());
                if (req.status() != null) d.setStatus(req.status());
                yield VehicleResponse.from(vehicles.save(d));
            }
            case "bins" -> {
                BinPatch req = parseAndValidate(body, BinPatch.class);
                rejectInUsePatch(req.status());
                BinDocument d = bins.findById(id).orElseThrow(() -> ApiException.notFound("Benne introuvable."));
                if (req.code() != null) {
                    String code = ResourceValidator.normalizeBinCode(req.code());
                    bins.findByCode(code).filter(ex -> !ex.getId().equals(id)).ifPresent(ex -> {
                        throw duplicate("code", "Une benne avec ce code existe déjà");
                    });
                    d.setCode(code);
                }
                if (req.capacityKg() != null) d.setCapacityKg(req.capacityKg());
                if (req.status() != null) d.setStatus(req.status());
                yield BinResponse.from(bins.save(d));
            }
            case "equipment" -> {
                EquipmentPatch req = parseAndValidate(body, EquipmentPatch.class);
                rejectInUsePatch(req.status());
                EquipmentDocument d = equipment.findById(id).orElseThrow(() -> ApiException.notFound("Matériel introuvable."));
                if (req.type() != null) d.setType(req.type());
                if (req.label() != null) d.setLabel(req.label().trim());
                if (req.quantity() != null) d.setQuantity(req.quantity());
                if (req.status() != null) d.setStatus(req.status());
                yield EquipmentResponse.from(equipment.save(d));
            }
            default -> throw ApiException.validation("kind", "Doit valoir workers, vehicles, bins ou equipment");
        };
    }

    public void delete(String kind, String id) {
        switch (kind) {
            case "workers" -> {
                if (!workers.existsById(id)) throw ApiException.notFound("Ouvrier introuvable.");
                if (tourRepository.existsByWorkerIdsContaining(id)) {
                    throw ApiException.invalidTransition("Cet ouvrier est utilisé par une tournée : passez-le en Maintenance au lieu de le supprimer.");
                }
                workers.deleteById(id);
            }
            case "vehicles" -> {
                if (!vehicles.existsById(id)) throw ApiException.notFound("Véhicule introuvable.");
                if (tourRepository.existsByVehicleIdsContaining(id)) {
                    throw ApiException.invalidTransition("Ce véhicule est utilisé par une tournée : passez-le en Maintenance au lieu de le supprimer.");
                }
                vehicles.deleteById(id);
            }
            case "bins" -> {
                if (!bins.existsById(id)) throw ApiException.notFound("Benne introuvable.");
                boolean inTour = tourRepository.existsByBinIdsContaining(id);
                boolean inReception = mongo.exists(new Query(Criteria.where("binId").is(id)), "press_receptions");
                if (inTour || inReception) {
                    throw ApiException.invalidTransition("Cette benne est utilisée par une tournée ou une réception : passez-la en Maintenance au lieu de la supprimer.");
                }
                bins.deleteById(id);
            }
            case "equipment" -> {
                if (!equipment.existsById(id)) throw ApiException.notFound("Matériel introuvable.");
                equipment.deleteById(id);
            }
            default -> throw ApiException.validation("kind", "Doit valoir workers, vehicles, bins ou equipment");
        }
    }

    private void rejectInUsePatch(ResourceStatus status) {
        if (status == ResourceStatus.IN_USE) {
            throw ApiException.validation("status", "Le statut IN_USE est géré par les tournées.");
        }
    }

    private ApiException duplicate(String field, String message) {
        return new ApiException(ErrorCode.DUPLICATE_RESOURCE, message, Map.of(field, message));
    }

    private <T> T parseAndValidate(JsonNode body, Class<T> type) {
        final T dto;
        try {
            dto = mapper.treeToValue(body, type);
        } catch (Exception e) {
            throw new ApiException(ErrorCode.VALIDATION_ERROR, "JSON mal formé ou valeur invalide.", null);
        }
        Set<ConstraintViolation<T>> violations = validator.validate(dto);
        if (!violations.isEmpty()) {
            Map<String, String> errors = new LinkedHashMap<>();
            violations.forEach(v -> errors.putIfAbsent(v.getPropertyPath().toString(), v.getMessage()));
            throw new ApiException(ErrorCode.VALIDATION_ERROR, null, errors);
        }
        return dto;
    }

    public ResourceAvailabilityResponse availability(java.time.LocalDate date) {
        List<tn.oliveconnect.tour.document.TourDocument> dayTours =
                tourRepository.findByTourDateAndStatusNot(date, tn.oliveconnect.common.enums.TourStatus.CANCELLED);
        Set<String> busyWorkers = dayTours.stream().flatMap(t -> t.getWorkerIds().stream()).collect(java.util.stream.Collectors.toSet());
        Set<String> busyVehicles = dayTours.stream().flatMap(t -> t.getVehicleIds().stream()).collect(java.util.stream.Collectors.toSet());
        Set<String> busyBins = dayTours.stream().flatMap(t -> t.getBinIds().stream()).collect(java.util.stream.Collectors.toSet());

        return new ResourceAvailabilityResponse(
                date,
                workers.findByStatus(ResourceStatus.AVAILABLE, Pageable.unpaged()).stream()
                        .filter(w -> !busyWorkers.contains(w.getId())).map(WorkerResponse::from).toList(),
                vehicles.findByStatus(ResourceStatus.AVAILABLE, Pageable.unpaged()).stream()
                        .filter(v -> !busyVehicles.contains(v.getId())).map(VehicleResponse::from).toList(),
                bins.findByStatus(ResourceStatus.AVAILABLE, Pageable.unpaged()).stream()
                        .filter(b -> !busyBins.contains(b.getId())).map(BinResponse::from).toList(),
                equipment.findByStatus(ResourceStatus.AVAILABLE, Pageable.unpaged()).stream()
                        .map(EquipmentResponse::from).toList());
    }
}
