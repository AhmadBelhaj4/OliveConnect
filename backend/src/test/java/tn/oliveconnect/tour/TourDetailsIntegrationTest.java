package tn.oliveconnect.tour;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import tn.oliveconnect.AbstractIntegrationTest;
import tn.oliveconnect.common.enums.Role;

class TourDetailsIntegrationTest extends AbstractIntegrationTest {

    private String createResource(String logistics, String kind, String json) throws Exception {
        String res = mvc.perform(post("/api/v1/resources/" + kind).header("Authorization", logistics)
                        .contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(res, "$.id");
    }

    @Test
    void details_filters_andLeadersAvailability_enforceContractsAndRoles() throws Exception {
        String farmer = bearer(Role.FARMER, "td-f@example.test");
        String manager = bearer(Role.COLLECTION_MANAGER, "td-cm@example.test");
        String logistics = bearer(Role.LOGISTICS_MANAGER, "td-lm@example.test");
        String press = bearer(Role.PRESS_MANAGER, "td-pm@example.test");
        String leader1 = bearer(Role.TEAM_LEADER, "td-tl1@example.test");
        String leader2 = bearer(Role.TEAM_LEADER, "td-tl2@example.test");

        String orchardId = createOrchard(farmer);
        String reqId = createRequest(farmer, orchardId);
        approve(manager, reqId);

        String w1 = createResource(logistics, "workers", "{\"fullName\":\"Ali Ben\",\"phone\":\"+216 98 222 001\",\"skills\":[\"PICKING\"]}");
        String v1 = createResource(logistics, "vehicles", "{\"type\":\"TRACTOR\",\"registration\":\"200 TUN 1001\",\"capacityKg\":3000}");
        String b1 = createResource(logistics, "bins", "{\"code\":\"BIN-201\",\"capacityKg\":500}");

        String tJson = mvc.perform(post("/api/v1/tours").header("Authorization", manager)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"tourDate\":\"2026-12-10\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String tourId = JsonPath.read(tJson, "$.id");

        String plan = """
            {"teamLeaderId":"%s","vehicleIds":["%s"],"workerIds":["%s"],"binIds":["%s"],
             "stops":[{"harvestRequestId":"%s","sequence":1}]}"""
            .formatted(userId(leader1), v1, w1, b1, reqId);
        mvc.perform(post("/api/v1/tours/" + tourId + "/plan").header("Authorization", manager)
                        .contentType(MediaType.APPLICATION_JSON).content(plan))
                .andExpect(status().isOk());

        // Détails nominal (manager & leader assigné)
        String detailsJson = mvc.perform(get("/api/v1/tours/" + tourId + "/details").header("Authorization", manager))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.teamLeader.id").value(userId(leader1)))
                .andExpect(jsonPath("$.vehicles[0].registration").value("200 TUN 1001"))
                .andExpect(jsonPath("$.workers[0].fullName").value("Ali Ben"))
                .andExpect(jsonPath("$.bins[0].code").value("BIN-201"))
                .andExpect(jsonPath("$.stops[0].orchardName").value("Verger Test"))
                .andExpect(jsonPath("$.totals.vehicleCapacityKg").value(3000))
                .andReturn().getResponse().getContentAsString();
        assertExactKeys(detailsJson, "id", "tourDate", "status", "startedAt", "completedAt",
                "teamLeader", "vehicles", "workers", "bins", "stops", "totals");

        mvc.perform(get("/api/v1/tours/" + tourId + "/details").header("Authorization", leader1))
           .andExpect(status().isOk());

        // Autre chef -> 404 ; Farmer & Press -> 403 ; Anonyme -> 401 ; Inconnu -> 404
        mvc.perform(get("/api/v1/tours/" + tourId + "/details").header("Authorization", leader2))
           .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/tours/" + tourId + "/details").header("Authorization", farmer))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/tours/" + tourId + "/details").header("Authorization", press))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/tours/" + tourId + "/details"))
           .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/tours/000000000000000000000000/details").header("Authorization", manager))
           .andExpect(status().isNotFound());

        // Filtres date & teamLeaderId
        mvc.perform(get("/api/v1/tours?date=2026-12-10&teamLeaderId=" + userId(leader1)).header("Authorization", logistics))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.totalElements").value(1));

        // Disponibilité des chefs
        mvc.perform(get("/api/v1/tours/leaders-availability?date=2026-12-10").header("Authorization", manager))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$[?(@.leaderId=='" + userId(leader1) + "')].busy").value(true))
           .andExpect(jsonPath("$[?(@.leaderId=='" + userId(leader2) + "')].busy").value(false));

        mvc.perform(get("/api/v1/tours/leaders-availability").header("Authorization", manager))
           .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/tours/leaders-availability?date=2026-12-10").header("Authorization", farmer))
           .andExpect(status().isForbidden());
    }
}
