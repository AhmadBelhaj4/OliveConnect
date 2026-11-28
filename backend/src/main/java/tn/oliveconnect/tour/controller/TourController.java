package tn.oliveconnect.tour.controller;

import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tn.oliveconnect.common.enums.TourStatus;
import tn.oliveconnect.common.web.PageResponse;
import tn.oliveconnect.security.AuthUser;
import tn.oliveconnect.tour.dto.TourDtos.*;
import tn.oliveconnect.tour.service.TourService;

@RestController
@RequestMapping("/api/v1/tours")
public class TourController {

    private final TourService service;
    public TourController(TourService service) { this.service = service; }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN')")
    public TourResponse create(@Valid @RequestBody TourCreateRequest req) { return service.create(req); }

    @GetMapping
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','LOGISTICS_MANAGER','ADMIN','TEAM_LEADER','PRESS_MANAGER')")
    public PageResponse<TourResponse> list(@AuthenticationPrincipal AuthUser me,
            @RequestParam(required = false) TourStatus status,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) String teamLeaderId,
            @PageableDefault(size = 20, sort = "tourDate", direction = Sort.Direction.DESC) Pageable pageable) {
        return service.list(me, status, date, teamLeaderId, pageable);
    }

    @GetMapping("/leaders-availability")
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','LOGISTICS_MANAGER','ADMIN')")
    public List<LeaderAvailabilityResponse> leadersAvailability(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.leadersAvailability(date);
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','LOGISTICS_MANAGER','ADMIN','TEAM_LEADER','PRESS_MANAGER')")
    public TourResponse get(@AuthenticationPrincipal AuthUser me, @PathVariable String id) {
        return service.get(me, id);
    }

    @GetMapping("/{id}/details")
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN','LOGISTICS_MANAGER','TEAM_LEADER')")
    public TourDetailsResponse details(@AuthenticationPrincipal AuthUser me, @PathVariable String id) {
        return service.details(me, id);
    }

    @PostMapping("/{id}/plan")
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN')")
    public TourResponse plan(@PathVariable String id, @Valid @RequestBody TourPlanRequest req) {
        return service.plan(id, req);
    }

    @PostMapping("/{id}/start")
    @PreAuthorize("hasAnyRole('TEAM_LEADER','COLLECTION_MANAGER','ADMIN')")
    public TourResponse start(@AuthenticationPrincipal AuthUser me, @PathVariable String id) {
        return service.start(me, id);
    }

    @PostMapping("/{id}/stops/{stopId}/complete")
    @PreAuthorize("hasRole('TEAM_LEADER')")
    public TourResponse completeStop(@AuthenticationPrincipal AuthUser me, @PathVariable String id,
                                     @PathVariable String stopId, @Valid @RequestBody StopCompleteRequest req) {
        return service.completeStop(me, id, stopId, req);
    }

    @PostMapping("/{id}/complete")
    @PreAuthorize("hasAnyRole('TEAM_LEADER','COLLECTION_MANAGER','ADMIN')")
    public TourResponse complete(@AuthenticationPrincipal AuthUser me, @PathVariable String id) {
        return service.complete(me, id);
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN')")
    public TourResponse cancel(@PathVariable String id) { return service.cancel(id); }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN')")
    public void delete(@PathVariable String id) {
        service.delete(id);
    }
}
