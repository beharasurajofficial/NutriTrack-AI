package ai.nutritrack;

import jakarta.servlet.http.*;
import software.amazon.awssdk.services.sesv2.SesV2Client;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.core.exception.SdkException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.*;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.*;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@EnableScheduling
@Transactional
class AuthenticationController {
    private final JdbcClient db;
    private final AuthTokens tokens;
    private final PasswordEncoder passwords;
    private final JavaMailSender mail;
    private final String operator;
    private final String operatorHash;
    private final String origin;
    private final String from;
    private final SesV2Client ses;
    private final JobMedia media;

    @jakarta.annotation.PreDestroy
    void close() {
        if (ses != null) ses.close();
    }

    AuthenticationController(JdbcClient db, AuthTokens tokens, PasswordEncoder passwords, JavaMailSender mail, JobMedia media,
            @Value("${PILOT_USERNAME}") String operator, @Value("${PILOT_PASSWORD_HASH}") String operatorHash,
            @Value("${AUTH_ORIGIN}") String origin, @Value("${AUTH_FROM}") String from,
            @Value("${PILOT_SECURE_COOKIE:true}") boolean secure, @Value("${SMTP_SECURE:true}") boolean tls) {
        this.db = db;
        this.tokens = tokens;
        this.passwords = passwords;
        this.mail = mail;
        this.media = media;
        this.operator = operator;
        this.operatorHash = operatorHash;
        if (secure && (from.isBlank() || !origin.startsWith("https://") || !tls)) throw new IllegalStateException("HTTPS and SMTP TLS required");
        this.origin = origin;
        this.from = from;
        this.ses = secure ? SesV2Client.builder().region(Region.AP_SOUTH_1)
            .overrideConfiguration(config -> config.apiCallTimeout(java.time.Duration.ofSeconds(8)))
            .build() : null;
    }

    @Scheduled(fixedDelay = 3600000)
    public void cleanup() {
        db.sql("DELETE FROM auth_sessions WHERE expires_at<=now()").update();
        db.sql("DELETE FROM auth_links WHERE expires_at<=now()").update();
        db.sql("DELETE FROM pilot_owners WHERE owner IN (SELECT email FROM pilot_accounts WHERE NOT verified AND registered_at<=now()-interval '24 hours' FOR UPDATE SKIP LOCKED)").update();
        db.sql("DELETE FROM auth_limits WHERE until_at<=now()").update();
        db.sql("DELETE FROM auth_events WHERE occurred_at<now()-interval '30 days'").update();
    }

    private void event(String email, String action) {
        db.sql("INSERT INTO auth_events(account_id,event) VALUES ((SELECT account_id FROM pilot_accounts WHERE email=:email),:action)")
            .param("email", email).param("action", action).update();
    }

    private static String email(String value) {
        return value.strip().toLowerCase(Locale.ROOT);
    }

    private static void validatePassword(String value) {
        if (value.getBytes(StandardCharsets.UTF_8).length > 72) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private String lock(String user) {
        return db.sql("SELECT password_hash FROM pilot_accounts WHERE email=:user FOR UPDATE")
            .param("user", user).query(String.class).optional().orElse(null);
    }

    @PostMapping(value="/login", consumes=MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    void login(HttpServletRequest request, HttpServletResponse response) {
        String name = Objects.toString(request.getParameter("username"), "").strip();
        String password = Objects.toString(request.getParameter("password"), "");
        validatePassword(password);
        boolean admin = name.equals(operator);
        String owner = admin ? operator : name.contains("@") ? email(name) :
            db.sql("SELECT email FROM pilot_accounts WHERE username=:username").param("username",email(name))
                .query(String.class).optional().orElse(email(name));
        if (!admin && !AuthFilter.allow(db,"login-account|"+owner,12)) {
            response.setHeader("Retry-After","600");
            response.setStatus(429);
            return;
        }
        String hash = admin ? operatorHash : lock(owner);
        boolean valid = passwords.matches(password, hash == null ? operatorHash : hash);
        if (hash == null || !valid || (!admin && !db.sql("SELECT verified FROM pilot_accounts WHERE email=:email")
                .param("email", owner).query(Boolean.class).single())) {
            response.setStatus(401);
            event(owner, "login_failed");
            return;
        }
        if (admin) db.sql("INSERT INTO pilot_owners VALUES (:owner,gen_random_uuid()) ON CONFLICT DO NOTHING")
            .param("owner",owner).update();
        // Rotate the session used exclusively for CSRF.
        if (request.getSession(false) != null) request.changeSessionId();
        tokens.start(owner, request, response);
        event(owner, "login");
        LoginStreak.record(db, owner);
        response.setStatus(204);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(HttpServletRequest request, HttpServletResponse response) {
        tokens.logout(request, response);
        if (request.getSession(false) != null) request.getSession(false).invalidate();
    }

    @PostMapping("/api/v1/auth/refresh")
    ResponseEntity<Void> refresh(HttpServletRequest request, HttpServletResponse response) {
        return ResponseEntity.status(tokens.rotate(request, response) ? 204 : 401).build();
    }

    @PostMapping("/api/v1/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    void register(@Valid @RequestBody AccountController.Registration input) {
        String owner = email(input.email());
        validatePassword(input.password());
        String username=email(input.username());
        if (owner.equalsIgnoreCase(operator) || username.equalsIgnoreCase(operator)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (db.sql("INSERT INTO pilot_accounts(email,password_hash,username) VALUES (:email,:hash,:username) ON CONFLICT DO NOTHING")
                .param("email", owner).param("hash", passwords.encode(input.password())).param("username",username).update() == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        if (db.sql("INSERT INTO pilot_owners SELECT email,account_id FROM pilot_accounts WHERE email=:owner ON CONFLICT DO NOTHING")
                .param("owner",owner).update() != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Existing identity unavailable");
        send(owner, "verify");
        event(owner, "registered");
    }

    private void send(String owner, String purpose) {
        String token = tokens.token();
        db.sql("""
            INSERT INTO auth_links VALUES (:hash,:email,:purpose,now()+interval '30 minutes')
            ON CONFLICT (email,purpose) DO UPDATE SET digest=excluded.digest, expires_at=excluded.expires_at
            """).param("hash", AccountController.hash(token)).param("email", owner).param("purpose", purpose).update();
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(owner);
        message.setSubject(purpose.equals("verify") ? "Verify your NutriTrack email" : "Reset your NutriTrack password");
        message.setText("Open this one-time link within 30 minutes.\n" + origin + "/#" + purpose + "=" + token
            + "\nIgnore this message if you did not request it.");
        try {
            if (ses == null) {
                mail.send(message);
            } else {
                ses.sendEmail(req -> req.fromEmailAddress(from).destination(dest -> dest.toAddresses(owner))
                    .content(content -> content.simple(simple -> simple
                        .subject(subject -> subject.data(message.getSubject()))
                        .body(body -> body.text(text -> text.data(message.getText()))))));
            }
        } catch (MailException | SdkException failure) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Mail unavailable");
        }
    }

    @PostMapping({"/api/v1/auth/forgot","/api/v1/auth/resend"})
    @ResponseStatus(HttpStatus.ACCEPTED)
    void requestLink(@Valid @RequestBody Mailbox input, HttpServletRequest request) {
        String owner = email(input.email());
        if (!AuthFilter.allow(db, "mail|" + owner, 3)) return;
        boolean reset = request.getServletPath().endsWith("/forgot");
        if (lock(owner) != null && db.sql("SELECT verified FROM pilot_accounts WHERE email=:email")
                .param("email", owner).query(Boolean.class).single() == reset) {
            send(owner, reset ? "reset" : "verify");
        }
    }

    private String consume(String token, String purpose) {
        String digest = AccountController.hash(token);
        String owner = db.sql("SELECT email FROM auth_links WHERE digest=:digest AND purpose=:purpose")
            .param("digest", digest).param("purpose", purpose).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST));
        if (lock(owner) == null || db.sql("DELETE FROM auth_links WHERE digest=:digest AND expires_at>clock_timestamp()")
                .param("digest", digest).update() != 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return owner;
    }

    @PostMapping("/api/v1/auth/verify")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void verify(@Valid @RequestBody Link input) {
        String owner = consume(input.token(), "verify");
        db.sql("UPDATE pilot_accounts SET verified=true WHERE email=:owner").param("owner", owner).update();
        event(owner, "verified");
    }

    @PostMapping("/api/v1/auth/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody Reset input) {
        validatePassword(input.password());
        replacePassword(consume(input.token(), "reset"), input.password());
    }

    private void check(Principal principal, String password) {
        String owner = principal.getName();
        if (owner.equals(operator)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        validatePassword(password);
        String hash = lock(owner);
        if (hash == null || !passwords.matches(password, hash)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private void replacePassword(String owner, String password) {
        db.sql("UPDATE pilot_accounts SET password_hash=:hash WHERE email=:owner")
            .param("hash", passwords.encode(password)).param("owner", owner).update();
        db.sql("DELETE FROM auth_links WHERE email=:owner").param("owner", owner).update();
        db.sql("DELETE FROM auth_sessions WHERE owner=:owner").param("owner", owner).update();
        event(owner, "password_changed");
    }

    @PostMapping("/api/v1/account/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void change(Principal principal, @Valid @RequestBody AccountController.PasswordChange input, HttpServletResponse response) {
        check(principal, input.currentPassword());
        validatePassword(input.newPassword());
        replacePassword(principal.getName(), input.newPassword());
        tokens.clear(response);
    }

    @PostMapping("/api/v1/account/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(Principal principal, @Valid @RequestBody Removal input, HttpServletResponse response) {
        check(principal, input.currentPassword());
        String owner = principal.getName();
        event(owner, "deleted");
        if (media.enabled()) {
            for (String key : db.sql("SELECT media_key FROM analysis_jobs WHERE owner=:owner AND media_key IS NOT NULL")
                    .param("owner",owner).query(String.class).list()) media.delete(key);
        }
        for (String table : List.of("analysis_jobs", "auth_sessions", "capture_sessions", "analysis_usage", "activity_logs",
                "calorie_target_history", "nutrition_goal_history", "nutrition_goals", "meals", "weight_logs", "workouts", "pilot_profiles")) {
            db.sql("DELETE FROM " + table + " WHERE owner=:owner").param("owner", owner).update();
        }
        db.sql("DELETE FROM pilot_owners WHERE owner=:owner").param("owner", owner).update();
        tokens.clear(response);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    org.springframework.http.ProblemDetail invalidInput() {
        return org.springframework.http.ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Check the supplied fields.");
    }

    record Removal(@NotBlank @Size(max=72) String currentPassword, @NotNull @Pattern(regexp="DELETE") String confirmation) {}
    record Mailbox(@NotBlank @Email @Size(max=254) String email) {}
    record Link(@NotBlank @Size(max=64) String token) {}
    record Reset(@NotBlank @Size(max=64) String token, @NotBlank @Size(min=12,max=72) String password) {}
}
