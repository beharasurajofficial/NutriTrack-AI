package ai.nutritrack;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.security.Principal;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class CaptureController {
    private static final String TOKEN_PATTERN = "[A-Za-z0-9_-]{43}";
    private final JdbcClient database;
    private final AnalysisJobs jobs;
    private final ObjectMapper json;
    private final SecureRandom random = new SecureRandom();
    private final java.util.concurrent.ExecutorService streams =
        new java.util.concurrent.ThreadPoolExecutor(0, 12, 30, java.util.concurrent.TimeUnit.SECONDS,
            new java.util.concurrent.SynchronousQueue<>());

    @jakarta.annotation.PreDestroy
    void closeStreams() {
        streams.shutdownNow();
    }

    CaptureController(JdbcClient database, AnalysisJobs jobs, ObjectMapper json) {
        this.database = database;
        this.jobs = jobs;
        this.json = json;
    }

    @PostMapping("/capture-sessions")
    @Transactional
    CaptureSession start(Principal principal) {
        String owner = principal.getName();
        database.sql("SELECT pg_advisory_xact_lock(hashtextextended(:owner, 0))")
            .param("owner", owner).query().singleRow();
        database.sql("""
            UPDATE capture_sessions SET state = 'CANCELLED', token_hash = NULL, grant_hash = NULL
            WHERE owner = :owner AND state IN ('CREATED', 'REDEEMED', 'ANALYZING') AND expires_at > now()
            """).param("owner", owner).update();
        database.sql("""
            UPDATE analysis_jobs j SET state='FAILED',error='CANCELLED',photo=NULL,description=NULL
            FROM capture_sessions c WHERE c.owner=:owner AND c.owner=j.owner AND c.analysis_job_id=j.id
                AND c.state='CANCELLED' AND j.state='QUEUED'
            """).param("owner",owner).update();
        UUID id = UUID.randomUUID();
        String token = newToken();
        database.sql("""
            INSERT INTO capture_sessions (id, owner, token_hash, expires_at, state)
            VALUES (:id, :owner, :hash, now() + interval '5 minutes', 'CREATED')
            """).param("id", id).param("owner", owner).param("hash", AccountController.hash(token)).update();
        return new CaptureSession(id, token);
    }

    @Scheduled(fixedDelay = 60000, initialDelay = 60000)
    void clearExpired() {
        database.sql("DELETE FROM capture_sessions WHERE expires_at <= now()").update();
    }

    @GetMapping("/capture-sessions/{id}")
    CaptureStatus status(Principal principal, @PathVariable UUID id) {
        return database.sql("""
            SELECT CASE WHEN expires_at <= now() THEN 'EXPIRED' ELSE state END AS state,
                draft_name, draft_kcal, draft_notes, draft_source, draft_details, analysis_job_id,
                EXISTS(SELECT 1 FROM analysis_jobs j WHERE j.owner=capture_sessions.owner AND j.id=capture_sessions.analysis_job_id AND (j.media_key IS NOT NULL OR octet_length(j.photo)>0) AND j.state='READY' AND j.expires_at>now()) AS photo_available
            FROM capture_sessions WHERE id = :id AND owner = :owner
            """).param("id", id).param("owner", principal.getName()).query((row, index) -> {
                String state = row.getString("state");
                if (!state.equals("READY")) return new CaptureStatus(state, null, null, false);
                String details = row.getString("draft_details");
                if (details != null) {
                    try {
                        return new CaptureStatus(state, json.readValue(details, AnalysisController.Draft.class), row.getObject("analysis_job_id",UUID.class), row.getBoolean("photo_available"));
                    } catch (JsonProcessingException exception) {
                        throw new java.sql.SQLException("Invalid stored draft", exception);
                    }
                }
                BigDecimal kcal = row.getBigDecimal("draft_kcal");
                return new CaptureStatus(state, new AnalysisController.Draft(row.getString("draft_name"),
                    kcal, row.getString("draft_notes"), row.getString("draft_source")), null,false);
            }).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @GetMapping(value="/capture-sessions/{id}/events", produces="text/event-stream")
    org.springframework.web.servlet.mvc.method.annotation.SseEmitter events(Principal principal, @PathVariable UUID id) {
        CaptureStatus initial = status(principal, id);
        String owner = principal.getName();
        var emitter = new org.springframework.web.servlet.mvc.method.annotation.SseEmitter(25_000L);
        var closed = new java.util.concurrent.atomic.AtomicBoolean(false);
        emitter.onCompletion(() -> closed.set(true));
        emitter.onTimeout(() -> closed.set(true));
        emitter.onError(error -> closed.set(true));
        try {
            streams.execute(() -> {
                try {
                    CaptureStatus current = initial;
                    for (int i = 0; i < 20 && !closed.get(); i++) {
                        emitter.send(org.springframework.web.servlet.mvc.method.annotation.SseEmitter.event()
                            .name("capture").data(current).reconnectTime(2000));
                        if (!java.util.Set.of("CREATED", "REDEEMED", "ANALYZING").contains(current.state())) break;
                        Thread.sleep(1000);
                        current = status(() -> owner, id);
                    }
                    emitter.complete();
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    emitter.complete();
                } catch (Exception failure) {
                    emitter.complete();
                }
            });
        } catch (java.util.concurrent.RejectedExecutionException busy) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        return emitter;
    }

    @DeleteMapping("/capture-sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void cancel(Principal principal, @PathVariable UUID id) {
        int changed = database.sql("""
            UPDATE capture_sessions SET state = 'CANCELLED', token_hash = NULL, grant_hash = NULL,
                draft_name = NULL, draft_kcal = NULL, draft_notes = NULL, draft_source = NULL, draft_details = NULL
            WHERE id = :id AND owner = :owner
            """).param("id", id).param("owner", principal.getName()).update();
        if (changed == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        database.sql("UPDATE analysis_jobs SET state=\'FAILED\',error=\'CANCELLED\',photo=NULL,description=NULL WHERE owner=:owner AND id=:id AND state=\'QUEUED\'")
            .param("owner",principal.getName()).param("id",id).update();
    }

    @PostMapping("/capture/redeem")
    UploadGrant redeem(@RequestBody Redeem input) {
        if (input.token() == null || !input.token().matches(TOKEN_PATTERN)) throw expired();
        String grant = newToken();
        int used = database.sql("""
            UPDATE capture_sessions SET state = 'REDEEMED', token_hash = NULL, grant_hash = :grant
            WHERE token_hash = :token AND state = 'CREATED' AND expires_at > now()
            """).param("grant", AccountController.hash(grant)).param("token", AccountController.hash(input.token())).update();
        if (used == 0) throw expired();
        return new UploadGrant(grant);
    }

    @PostMapping(value = "/capture/upload", consumes = "multipart/form-data")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional(rollbackFor=java.io.IOException.class)
    void upload(@RequestParam String grant, @RequestParam MultipartFile photo) throws java.io.IOException {
        if (!grant.matches(TOKEN_PATTERN)) throw expired();
        if (photo.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        ClaimedCapture claimed = database.sql("""
            UPDATE capture_sessions SET state = 'ANALYZING', grant_hash = NULL,
                expires_at = now() + interval '5 minutes', analysis_job_id=id
            WHERE grant_hash = :hash AND state = 'REDEEMED' AND expires_at > now()
            RETURNING id, owner
            """).param("hash", AccountController.hash(grant)).query(ClaimedCapture.class).optional()
            .orElseThrow(CaptureController::expired);
        jobs.submit(claimed::owner, claimed.id(), "", photo);
    }

    private String newToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static ResponseStatusException expired() {
        return new ResponseStatusException(HttpStatus.GONE, "Capture code expired or already used");
    }

    record CaptureSession(UUID id, String token) {}
    record CaptureStatus(String state, AnalysisController.Draft draft, UUID analysisJobId, boolean photoAvailable) {}
    record Redeem(String token) {}
    record UploadGrant(String grant) {}
    record ClaimedCapture(UUID id, String owner) {}
}
