package tn.oliveconnect.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;
import tn.oliveconnect.audit.service.AuditService;
import tn.oliveconnect.common.enums.ImportType;
import tn.oliveconnect.common.error.ApiException;
import tn.oliveconnect.security.AuthUser;

@Service
public class ExportService {

    private static final Logger log = LoggerFactory.getLogger(ExportService.class);
    private static final int MAX_EXPORT_ROWS = 50_000;

    private final MongoTemplate mongo;
    private final ObjectMapper mapper;
    private final AuditService audit;

    public ExportService(MongoTemplate mongo, ObjectMapper mapper, AuditService audit) {
        this.mongo = mongo;
        this.mapper = mapper;
        this.audit = audit;
    }

    public record ExportPayload(byte[] bytes, int skippedCount) {}

    public ExportPayload export(AuthUser actor, ImportType type, String format) {
        String fmt = format == null ? "csv" : format.trim().toLowerCase(Locale.ROOT);
        if (!"csv".equals(fmt) && !"json".equals(fmt)) {
            throw ApiException.validation("format", "Format attendu : csv ou json");
        }

        List<String> columns = columnsFor(type);
        List<Map<String, Object>> rows = new ArrayList<>();
        int skipped = buildRows(actor, type, rows);

        audit.record(actor, "EXPORT", type.name(), null, "format=" + fmt + ",rows=" + rows.size() + ",skipped=" + skipped);

        byte[] bytes;
        if ("json".equals(fmt)) {
            try {
                bytes = mapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(rows);
            } catch (Exception e) {
                throw new RuntimeException("Erreur sérialisation JSON", e);
            }
        } else {
            StringBuilder sb = new StringBuilder();
            sb.append(String.join(",", columns)).append('\n');
            for (Map<String, Object> row : rows) {
                for (int i = 0; i < columns.size(); i++) {
                    if (i > 0) sb.append(',');
                    Object val = row.get(columns.get(i));
                    sb.append(escapeCsv(val == null ? "" : String.valueOf(val)));
                }
                sb.append('\n');
            }
            bytes = sb.toString().getBytes(StandardCharsets.UTF_8);
        }
        return new ExportPayload(bytes, skipped);
    }

    private int buildRows(AuthUser actor, ImportType type, List<Map<String, Object>> out) {
        String collection = collectionFor(type);
        long total = mongo.count(new Query(), collection);
        if (total > MAX_EXPORT_ROWS) {
            throw ApiException.validation("type", "Export limité à " + MAX_EXPORT_ROWS + " lignes");
        }

        backfillExternalIds(actor, collection, type.name());
        if (type == ImportType.MATURITY_READINGS) {
            backfillExternalIds(actor, "orchards", "ORCHARDS");
        } else if (type == ImportType.PRESS_CAPACITY) {
            backfillExternalIds(actor, "presses", "PRESSES");
        }

        List<Document> docs = mongo.findAll(Document.class, collection);
        int skipped = 0;

        switch (type) {
            case ORCHARDS -> {
                Map<String, String> farmerEmails = loadFarmerEmails();
                for (Document d : docs) {
                    String fid = toIdString(d.get("farmerId"));
                    String email = fid != null ? farmerEmails.get(fid) : null;
                    if (email == null) {
                        skipped++;
                        continue;
                    }
                    double[] lonLat = extractLonLat(d);
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("farmerEmail", email);
                    r.put("name", d.getString("name"));
                    r.put("areaHectares", d.get("areaHectares"));
                    r.put("oliveVariety", d.getString("oliveVariety"));
                    r.put("longitude", lonLat[0]);
                    r.put("latitude", lonLat[1]);
                    r.put("publicVisibility", d.getBoolean("publicVisibility", true));
                    out.add(r);
                }
            }
            case WORKERS -> {
                for (Document d : docs) {
                    List<?> skillsRaw = d.get("skills", List.class);
                    String skills = skillsRaw == null ? "" : String.join("|", skillsRaw.stream().map(String::valueOf).toList());
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("fullName", d.getString("fullName"));
                    r.put("phone", d.getString("phone"));
                    r.put("skills", skills);
                    out.add(r);
                }
            }
            case VEHICLES -> {
                for (Document d : docs) {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("type", d.getString("type"));
                    r.put("registration", d.getString("registration"));
                    r.put("capacityKg", d.get("capacityKg"));
                    out.add(r);
                }
            }
            case PRESSES -> {
                for (Document d : docs) {
                    double[] lonLat = extractLonLat(d);
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("name", d.getString("name"));
                    r.put("longitude", lonLat[0]);
                    r.put("latitude", lonLat[1]);
                    r.put("dailyCapacityKg", d.get("dailyCapacityKg"));
                    r.put("availableCapacityKg", d.get("availableCapacityKg"));
                    out.add(r);
                }
            }
            case MATURITY_READINGS -> {
                Map<String, String> orchardExtById = loadExternalIdMap("orchards");
                for (Document d : docs) {
                    String oid = toIdString(d.get("orchardId"));
                    String orchardExt = oid != null ? orchardExtById.get(oid) : null;
                    if (orchardExt == null) {
                        skipped++;
                        continue;
                    }
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("orchardExternalId", orchardExt);
                    r.put("maturityStatus", d.getString("maturityStatus"));
                    r.put("observedAt", formatInstant(d.get("observedAt")));
                    out.add(r);
                }
            }
            case WEATHER_OBSERVATIONS -> {
                for (Document d : docs) {
                    double[] lonLat = extractLonLat(d);
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("longitude", lonLat[0]);
                    r.put("latitude", lonLat[1]);
                    r.put("temperatureC", d.get("temperatureC"));
                    r.put("rainfallMm", d.get("rainfallMm"));
                    r.put("observedAt", formatInstant(d.get("observedAt")));
                    out.add(r);
                }
            }
            case PRESS_CAPACITY -> {
                for (Document d : docs) {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("externalId", d.getString("externalId"));
                    r.put("pressExternalId", d.getString("externalId"));
                    r.put("availableCapacityKg", d.get("availableCapacityKg"));
                    out.add(r);
                }
            }
        }
        return skipped;
    }

    private void backfillExternalIds(AuthUser actor, String collection, String entityLabel) {
        Query missing = new Query(new Criteria().orOperator(
                Criteria.where("externalId").exists(false),
                Criteria.where("externalId").is(null),
                Criteria.where("externalId").is("")
        ));
        List<Document> docs = mongo.find(missing, Document.class, collection);
        if (docs.isEmpty()) return;
        for (Document d : docs) {
            Object idObj = d.get("_id");
            if (idObj == null) continue;
            String ext = "OC-" + idObj.toString();
            mongo.updateFirst(Query.query(Criteria.where("_id").is(idObj)), Update.update("externalId", ext), collection);
        }
        log.info("Export backfill externalId: {} document(s) dans {}", docs.size(), collection);
        audit.record(actor, "EXPORT_BACKFILL", entityLabel, null, "collection=" + collection + ",count=" + docs.size());
    }

    private Map<String, String> loadFarmerEmails() {
        Map<String, String> map = new HashMap<>();
        for (Document u : mongo.findAll(Document.class, "users")) {
            String id = toIdString(u.get("_id"));
            String email = u.getString("email");
            if (id != null && email != null) map.put(id, email);
        }
        return map;
    }

    private Map<String, String> loadExternalIdMap(String collection) {
        Map<String, String> map = new HashMap<>();
        for (Document d : mongo.findAll(Document.class, collection)) {
            String id = toIdString(d.get("_id"));
            String ext = d.getString("externalId");
            if (id != null && ext != null) map.put(id, ext);
        }
        return map;
    }

    private String toIdString(Object idObj) {
        if (idObj instanceof ObjectId oid) return oid.toHexString();
        return idObj != null ? idObj.toString() : null;
    }

    private double[] extractLonLat(Document doc) {
        Object locObj = doc.get("location");
        if (locObj instanceof Document locDoc) {
            Object coordsObj = locDoc.get("coordinates");
            if (coordsObj instanceof List<?> coords && coords.size() >= 2
                    && coords.get(0) instanceof Number lon && coords.get(1) instanceof Number lat) {
                return new double[]{lon.doubleValue(), lat.doubleValue()};
            }
        }
        return new double[]{0.0, 0.0};
    }

    private String formatInstant(Object val) {
        if (val instanceof Date date) return date.toInstant().toString();
        return val != null ? val.toString() : "";
    }

    public static String escapeCsv(String value) {
        if (value == null) return "";
        boolean needsQuotes = value.indexOf(',') >= 0 || value.indexOf('"') >= 0
                || value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0;
        if (!needsQuotes) return value;
        return '"' + value.replace("\"", "\"\"") + '"';
    }

    private static String collectionFor(ImportType type) {
        return switch (type) {
            case ORCHARDS -> "orchards";
            case WORKERS -> "workers";
            case VEHICLES -> "vehicles";
            case PRESSES, PRESS_CAPACITY -> "presses";
            case MATURITY_READINGS -> "maturity_readings";
            case WEATHER_OBSERVATIONS -> "weather_observations";
        };
    }

    private static List<String> columnsFor(ImportType type) {
        return switch (type) {
            case ORCHARDS -> List.of("externalId", "farmerEmail", "name", "areaHectares", "oliveVariety", "longitude", "latitude", "publicVisibility");
            case WORKERS -> List.of("externalId", "fullName", "phone", "skills");
            case VEHICLES -> List.of("externalId", "type", "registration", "capacityKg");
            case PRESSES -> List.of("externalId", "name", "longitude", "latitude", "dailyCapacityKg", "availableCapacityKg");
            case MATURITY_READINGS -> List.of("externalId", "orchardExternalId", "maturityStatus", "observedAt");
            case WEATHER_OBSERVATIONS -> List.of("externalId", "longitude", "latitude", "temperatureC", "rainfallMm", "observedAt");
            case PRESS_CAPACITY -> List.of("externalId", "pressExternalId", "availableCapacityKg");
        };
    }
}
