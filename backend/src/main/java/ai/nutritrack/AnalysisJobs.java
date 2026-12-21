package ai.nutritrack;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.Principal;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/analyses")
class AnalysisJobs {
    private final JdbcClient db;
    private final AnalysisController analysis;
    private final InferenceClient inference;
    private final ObjectMapper json;
    private final JobMedia media;

    AnalysisJobs(JdbcClient db, AnalysisController analysis, InferenceClient inference, ObjectMapper json, JobMedia media) {
        this.db = db;
        this.analysis = analysis;
        this.inference = inference;
        this.json = json;
        this.media = media;
    }

    @PostMapping(params="async=true", consumes="multipart/form-data")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Transactional
    Job submit(Principal principal, @RequestParam UUID id, @RequestParam(defaultValue="") String description,
               @RequestParam(required=false) MultipartFile photo) throws java.io.IOException {
        String text = description.strip();
        byte[] bytes = photo == null ? new byte[0] : photo.getBytes();
        if (text.length() > 500 || (text.isEmpty() && bytes.length == 0))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String owner = principal.getName();
        String digest = AccountController.hash(text + "\n" + java.util.Base64.getEncoder().encodeToString(bytes));
        int added = db.sql("""
            INSERT INTO analysis_jobs(owner,id,description,photo,digest)
            VALUES (:owner,:id,:text,:photo,:digest) ON CONFLICT DO NOTHING
            """).param("owner",owner).param("id",id).param("text",text).param("photo",bytes).param("digest",digest).update();
        if (added == 1) analysis.reserveAttempt(owner);
        else if (!db.sql("SELECT digest FROM analysis_jobs WHERE owner=:owner AND id=:id")
                .param("owner",owner).param("id",id).query(String.class).single().equals(digest))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        return status(principal,id);
    }

    @GetMapping("/{id}")
    Job status(Principal principal, @PathVariable UUID id) {
        return db.sql("SELECT state,draft,error,media_key,octet_length(photo)>0 AS local_preview FROM analysis_jobs WHERE owner=:owner AND id=:id AND expires_at>now()")
            .param("owner",principal.getName()).param("id",id).query((row,index) -> {
                String value = row.getString("draft");
                try {
                    return new Job(id,row.getString("state"),value == null ? null : json.readTree(value),row.getString("error"), "READY".equals(row.getString("state")) && (row.getBoolean("local_preview") || row.getString("media_key") != null && media.enabled()));
                } catch (java.io.IOException invalid) {
                    throw new IllegalStateException("Invalid stored draft");
                }
            }).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @GetMapping("/photos")
    java.util.List<PhotoEntry> gallery(Principal principal) {
        if(!media.enabled()) return java.util.List.of();
        return db.sql("""
            SELECT j.id,j.created_at AS uploaded_at,j.expires_at,m.id AS meal_id,m.name AS meal_name
            FROM analysis_jobs j LEFT JOIN meal_photo_links p ON p.owner=j.owner AND p.job_id=j.id
            LEFT JOIN meals m ON m.owner=p.owner AND m.id=p.meal_id
            WHERE j.owner=:owner AND j.media_key IS NOT NULL AND j.expires_at>now()
            ORDER BY j.created_at DESC LIMIT 100
            """).param("owner",principal.getName()).query(PhotoEntry.class).list();
    }

    record PhotoEntry(UUID id,java.time.OffsetDateTime uploadedAt,java.time.OffsetDateTime expiresAt,UUID mealId,String mealName) {}

    @GetMapping(value="/{id}/image",produces="image/jpeg")
    org.springframework.http.ResponseEntity<byte[]> image(Principal principal,@PathVariable UUID id) {
        var preview=db.sql("SELECT media_key,photo FROM analysis_jobs WHERE owner=:owner AND id=:id AND expires_at>now() AND state='READY'")
            .param("owner",principal.getName()).param("id",id)
            .query((row,index)->new Preview(row.getString("media_key"),row.getBytes("photo"))).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));
        try {
            byte[] image=preview.bytes();
            if(preview.key()!=null && media.enabled()) image=media.read(preview.key());
            if(image==null || image.length==0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            return org.springframework.http.ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .contentType(org.springframework.http.MediaType.IMAGE_JPEG).body(image);
        } catch(software.amazon.awssdk.services.s3.model.NoSuchKeyException expired) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    record Preview(String key,byte[] bytes) {}

    @GetMapping("/{id}/photo")
    java.util.Map<String,String> photo(Principal principal, @PathVariable UUID id) {
        if (!media.enabled()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        String key = db.sql("SELECT media_key FROM analysis_jobs WHERE owner=:owner AND id=:id AND expires_at>now() AND media_key IS NOT NULL")
            .param("owner",principal.getName()).param("id",id).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return java.util.Map.of("url", media.link(key));
    }

    @Scheduled(fixedDelay=60000)
    public void cleanupExpired() {
        if (media.enabled()) {
            for (String key : db.sql("SELECT media_key FROM analysis_jobs WHERE expires_at<=now() AND media_key IS NOT NULL").query(String.class).list()) {
                try {
                    media.delete(key);
                    db.sql("DELETE FROM analysis_jobs WHERE expires_at<=now() AND media_key=:key").param("key",key).update();
                } catch (software.amazon.awssdk.core.exception.SdkException failure) {
                    org.slf4j.LoggerFactory.getLogger(AnalysisJobs.class).warn("Expired media cleanup will retry");
                }
            }
        }
        db.sql("DELETE FROM analysis_jobs WHERE expires_at<=now() AND media_key IS NULL").update();
    }

    @Scheduled(fixedDelay=750)
    public void process() {
        // Ambiguous in-flight requests may already have incurred a model charge.
        db.sql("""
            UPDATE analysis_jobs SET state='FAILED',error='INTERRUPTED',description=NULL,photo=NULL
            WHERE state='RUNNING' AND started_at < now()-interval '2 minutes'
            """).update();
        syncCaptures();
        var next = db.sql("""
            UPDATE analysis_jobs SET state='RUNNING',started_at=now()
            WHERE (owner,id) IN (SELECT owner,id FROM analysis_jobs WHERE state='QUEUED' AND expires_at>now()
                ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
            RETURNING owner,id,description,photo
            """).query(Work.class).optional();
        if (next.isEmpty()) return;
        Work work = next.get();
        try {
            byte[] photo = work.photo();
            byte[] localPreview=null;
            if (photo != null && photo.length > 0) {
                photo = inference.normalize(photo);
                localPreview=photo;
                String key = null;
                try {
                    if(media.enabled()) key = media.store(photo);
                } catch (software.amazon.awssdk.core.exception.SdkException unavailable) {
                    org.slf4j.LoggerFactory.getLogger(AnalysisJobs.class).warn("Private media unavailable; using transient analysis");
                }
                if (key != null) {
                    localPreview=null;
                    int changed = db.sql("UPDATE analysis_jobs SET media_key=:key,photo=NULL WHERE owner=:owner AND id=:id AND state='RUNNING'")
                        .param("key",key).param("owner",work.owner()).param("id",work.id()).update();
                    if (changed != 1) {
                        media.delete(key);
                        return;
                    }
                }
            }
            var draft = inference.analyzeBytes(work.description(),photo);
            db.sql("""
                UPDATE analysis_jobs SET state='READY',draft=cast(:draft AS jsonb),description=NULL,photo=:preview
                WHERE owner=:owner AND id=:id AND state='RUNNING'
                """).param("draft",json.writeValueAsString(draft)).param("preview",localPreview,java.sql.Types.BINARY).param("owner",work.owner()).param("id",work.id()).update();
        } catch (Exception failure) {
            String code = failure instanceof ResponseStatusException e && e.getStatusCode().value()==400
                ? "INVALID_PHOTO" : "UNAVAILABLE";
            db.sql("""
                UPDATE analysis_jobs SET state='FAILED',error=:code,description=NULL,photo=NULL
                WHERE owner=:owner AND id=:id AND state='RUNNING'
                """).param("owner",work.owner()).param("id",work.id()).param("code",code).update();
        }
    }

    private void syncCaptures() {
        db.sql("""
            UPDATE capture_sessions c SET state=j.state, draft_details=j.draft,
                expires_at=now()+interval '10 minutes'
            FROM analysis_jobs j
            WHERE c.owner=j.owner AND c.analysis_job_id=j.id AND c.state='ANALYZING'
                AND c.expires_at>now() AND j.state IN ('READY','FAILED')
            """).update();
    }

    record Work(String owner, UUID id, String description, byte[] photo) {}
    record Job(UUID id, String state, JsonNode draft, String error, boolean photoAvailable) {}
}
