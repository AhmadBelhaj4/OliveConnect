package tn.oliveconnect.user.controller;

import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tn.oliveconnect.common.enums.Role;
import tn.oliveconnect.security.AuthUser;
import tn.oliveconnect.user.dto.UserResponse;
import tn.oliveconnect.user.repository.UserRepository;
import tn.oliveconnect.user.service.AuthService;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {
    private final AuthService auth;
    private final UserRepository users;

    public UserController(AuthService auth, UserRepository users) {
        this.auth = auth;
        this.users = users;
    }

    @GetMapping("/me")
    public UserResponse me(@AuthenticationPrincipal AuthUser me) { return auth.me(me); }

    @GetMapping("/team-leaders")
    @PreAuthorize("hasAnyRole('COLLECTION_MANAGER','ADMIN')")
    public List<UserResponse> listTeamLeaders() {
        return users.findByRoleAndActiveTrue(Role.TEAM_LEADER)
                .stream()
                .map(UserResponse::from)
                .toList();
    }
}
