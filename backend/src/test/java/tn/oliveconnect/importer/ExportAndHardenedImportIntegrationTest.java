package tn.oliveconnect.importer;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import tn.oliveconnect.AbstractIntegrationTest;
import tn.oliveconnect.common.enums.Role;

class ExportAndHardenedImportIntegrationTest extends AbstractIntegrationTest {

    @Test
    void csvWithBomSemicolonAndQuotes_importsCleanly_andExportRoundTrips() throws Exception {
        String admin = bearer(Role.ADMIN, "exp-admin@example.test");
        String farmer = bearer(Role.FARMER, "exp-farmer@example.test");

        String csv = "\uFEFFexternalId;fullName;phone;skills\r\n"
                + "EXT-W10;\"Ali Ben, Salah\";+216 98 333 111;PICKING|PRUNING\r\n";
        MockMultipartFile file = new MockMultipartFile(
                "file", "workers.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));

        mvc.perform(multipart("/api/v1/admin/imports").file(file)
                        .param("type", "WORKERS")
                        .header("Authorization", admin))
           .andExpect(status().isCreated())
           .andExpect(jsonPath("$.status").value("COMPLETED"))
           .andExpect(jsonPath("$.insertedCount").value(1));

        // Export CSV puis ré-import -> insertedCount = 0, updatedCount = 1
        byte[] exported = mvc.perform(get("/api/v1/admin/exports/WORKERS?format=csv").header("Authorization", admin))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.containsString("WORKERS_")))
                .andReturn().getResponse().getContentAsByteArray();

        MockMultipartFile reimport = new MockMultipartFile("file", "WORKERS_export.csv", "text/csv", exported);
        mvc.perform(multipart("/api/v1/admin/imports").file(reimport)
                        .param("type", "WORKERS")
                        .header("Authorization", admin))
           .andExpect(status().isCreated())
           .andExpect(jsonPath("$.insertedCount").value(0))
           .andExpect(jsonPath("$.updatedCount").value(1));

        // Non-admin -> 403 ; format invalide -> 400
        mvc.perform(get("/api/v1/admin/exports/WORKERS?format=csv").header("Authorization", farmer))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/admin/exports/WORKERS?format=xml").header("Authorization", admin))
           .andExpect(status().isBadRequest());
    }
}
