package tn.oliveconnect.importer.controller;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tn.oliveconnect.common.enums.ImportType;
import tn.oliveconnect.importer.service.ExportService;
import tn.oliveconnect.security.AuthUser;

@RestController
@RequestMapping("/api/v1/admin/exports")
@PreAuthorize("hasRole('ADMIN')")
public class ExportController {

    private final ExportService service;

    public ExportController(ExportService service) {
        this.service = service;
    }

    @GetMapping("/{type}")
    public ResponseEntity<byte[]> export(@AuthenticationPrincipal AuthUser me,
                                         @PathVariable ImportType type,
                                         @RequestParam(defaultValue = "csv") String format) {
        String ext = "json".equalsIgnoreCase(format) ? "json" : "csv";
        ExportService.ExportPayload payload = service.export(me, type, format);
        String filename = type.name() + "_" + LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE) + "." + ext;

        HttpHeaders headers = new HttpHeaders();
        headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
        headers.setContentType("json".equals(ext)
                ? MediaType.parseMediaType("application/json; charset=UTF-8")
                : MediaType.parseMediaType("text/csv; charset=UTF-8"));
        if (payload.skippedCount() > 0) {
            headers.add("X-Export-Skipped", String.valueOf(payload.skippedCount()));
        }
        return ResponseEntity.ok().headers(headers).body(payload.bytes());
    }
}
