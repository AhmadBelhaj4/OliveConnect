package tn.oliveconnect.notification;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import tn.oliveconnect.AbstractIntegrationTest;
import tn.oliveconnect.common.enums.Role;

class NotificationIntegrationTest extends AbstractIntegrationTest {

    @Test
    void approveRequest_createsOneNotification_andMarkReadEnforcesOwner404() throws Exception {
        String farmer = bearer(Role.FARMER, "a@example.test");
        String other = bearer(Role.FARMER, "b@example.test");
        String manager = bearer(Role.COLLECTION_MANAGER, "m@example.test");

        String reqId = createRequest(farmer, createOrchard(farmer));
        approve(manager, reqId);

        String listJson = mvc.perform(get("/api/v1/notifications?unreadOnly=true").header("Authorization", farmer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].type").value("REQUEST_APPROVED"))
                .andExpect(jsonPath("$.content[0].entityType").value("HARVEST_REQUEST"))
                .andExpect(jsonPath("$.content[0].entityId").value(reqId))
                .andReturn().getResponse().getContentAsString();

        String notifId = JsonPath.read(listJson, "$.content[0].id");

        // Un autre utilisateur ne peut pas marquer la notif comme lue -> 404
        mvc.perform(post("/api/v1/notifications/" + notifId + "/read").header("Authorization", other))
           .andExpect(status().isNotFound());

        // Le destinataire la marque lue -> readAt rempli ; unreadOnly=true devient vide
        String readJson = mvc.perform(post("/api/v1/notifications/" + notifId + "/read").header("Authorization", farmer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.readAt").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        assertExactKeys(readJson, "id", "type", "message", "entityType", "entityId", "readAt", "createdAt");

        mvc.perform(get("/api/v1/notifications?unreadOnly=true").header("Authorization", farmer))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test
    void deleteNotification_enforcesOwner404_andScopeReadOrAll() throws Exception {
        String farmer = bearer(Role.FARMER, "del-a@example.test");
        String other = bearer(Role.FARMER, "del-b@example.test");
        String manager = bearer(Role.COLLECTION_MANAGER, "del-m@example.test");

        String orchardA = createOrchard(farmer);
        String req1 = createRequest(farmer, orchardA);
        String req2 = createRequest(farmer, orchardA);
        String req3 = createRequest(farmer, orchardA);
        approve(manager, req1);
        approve(manager, req2);
        approve(manager, req3);

        String reqOther = createRequest(other, createOrchard(other));
        approve(manager, reqOther);

        String listJson = mvc.perform(get("/api/v1/notifications").header("Authorization", farmer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andReturn().getResponse().getContentAsString();
        String id1 = JsonPath.read(listJson, "$.content[0].id");
        String id2 = JsonPath.read(listJson, "$.content[1].id");

        // Autre utilisateur -> 404
        mvc.perform(delete("/api/v1/notifications/" + id1).header("Authorization", other))
           .andExpect(status().isNotFound());

        // Propriétaire supprime id1 -> 204
        mvc.perform(delete("/api/v1/notifications/" + id1).header("Authorization", farmer))
           .andExpect(status().isNoContent());

        // Marquer id2 comme lue, puis scope=read -> garde id3 non lue
        mvc.perform(post("/api/v1/notifications/" + id2 + "/read").header("Authorization", farmer))
           .andExpect(status().isOk());
        mvc.perform(delete("/api/v1/notifications?scope=read").header("Authorization", farmer))
           .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/notifications").header("Authorization", farmer))
           .andExpect(jsonPath("$.totalElements").value(1));

        // scope invalide -> 400
        mvc.perform(delete("/api/v1/notifications?scope=invalid").header("Authorization", farmer))
           .andExpect(status().isBadRequest());

        // scope=all -> vide uniquement pour farmer, other garde sa notif
        mvc.perform(delete("/api/v1/notifications?scope=all").header("Authorization", farmer))
           .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/notifications").header("Authorization", farmer))
           .andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(get("/api/v1/notifications").header("Authorization", other))
           .andExpect(jsonPath("$.totalElements").value(1));
    }
}
