package ai.nutritrack;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.sesv2.SesV2Client;

@Configuration
class SentinelScheduling {
    @Bean
    ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("app-scheduled-");
        return scheduler;
    }

    @Bean
    ThreadPoolTaskScheduler sentinelScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("sentinel-");
        return scheduler;
    }
}

@Service
class Sentinel {
    private static final Logger log = LoggerFactory.getLogger(Sentinel.class);
    private final JdbcClient db;
    private final JavaMailSender mail;
    private final SesV2Client ses;
    private final RestClient ai;
    private final boolean enabled;
    private final boolean diagnose;
    private final String recipient;
    private final String sender;
    private volatile Instant lastSuccess;
    private final AtomicLong assistantWriteFailures = new AtomicLong();

    Sentinel(JdbcClient db, JavaMailSender mail, RestClient.Builder builder,
            @Value("${pilot.ai.base-url}") String aiUrl,
            @Value("${PILOT_SENTINEL_ENABLED:false}") boolean enabled,
            @Value("${PILOT_SENTINEL_DIAGNOSIS_ENABLED:false}") boolean diagnose,
            @Value("${PILOT_SENTINEL_EMAIL:}") String recipient,
            @Value("${AUTH_FROM}") String sender,
            @Value("${PILOT_SECURE_COOKIE:true}") boolean secure) {
        this.db=db; this.mail=mail; this.enabled=enabled; this.diagnose=diagnose;
        this.recipient=recipient; this.sender=sender;
        if(enabled && recipient.isBlank()) throw new IllegalStateException("Sentinel alert recipient is required");
        this.ses=enabled && secure ? SesV2Client.builder().region(Region.AP_SOUTH_1)
            .overrideConfiguration(c->c.apiCallTimeout(Duration.ofSeconds(8))).build() : null;
        var factory = new org.springframework.http.client.JdkClientHttpRequestFactory(
            java.net.http.HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build());
        factory.setReadTimeout(Duration.ofSeconds(20));
        ai=builder.baseUrl(aiUrl).requestFactory(factory).build();
    }

    @jakarta.annotation.PreDestroy
    void close() { if(ses!=null) ses.close(); }

    void assistantWriteFailed() { assistantWriteFailures.incrementAndGet(); }

    @Scheduled(initialDelay=1000, fixedDelayString="${PILOT_SENTINEL_INTERVAL_MS:60000}", scheduler="sentinelScheduler")
    synchronized void scan() {
        if(!enabled) return;
        try {
            check("MEAL_TOTAL_MISMATCH", count("""
                SELECT count(*) FROM meals m JOIN (
                    SELECT owner,meal_id,sum(kcal) kcal,
                      CASE WHEN count(protein_g)=count(*) THEN sum(protein_g) END protein,
                      CASE WHEN count(carbs_g)=count(*) THEN sum(carbs_g) END carbs,
                      CASE WHEN count(fat_g)=count(*) THEN sum(fat_g) END fat
                    FROM meal_items GROUP BY owner,meal_id
                ) i ON i.owner=m.owner AND i.meal_id=m.id
                WHERE m.kcal IS DISTINCT FROM i.kcal OR m.protein_g IS DISTINCT FROM i.protein
                  OR m.carbs_g IS DISTINCT FROM i.carbs OR m.fat_g IS DISTINCT FROM i.fat
                """));
            check("INVALID_FITNESS_LOG", count("""
                SELECT (SELECT count(*) FROM workouts WHERE minutes NOT BETWEEN 1 AND 1440)
                     + (SELECT count(*) FROM weight_logs WHERE kg<=0 OR kg>999)
                """));
            check("AI_JOB_STALLED",count("""
                SELECT count(*) FROM analysis_jobs WHERE expires_at>now() AND
                  ((state='QUEUED' AND created_at<now()-interval '3 minutes')
                   OR (state='RUNNING' AND started_at<now()-interval '2 minutes'))
                """));
            check("AI_JOB_FAILURE",count("""
                SELECT count(*) FROM analysis_jobs WHERE state='FAILED' AND error IN ('UNAVAILABLE','INTERRUPTED')
                  AND COALESCE(started_at,created_at)>now()-interval '15 minutes'
                """));
            long failures=assistantWriteFailures.get();
            check("ASSISTANT_HISTORY_WRITE_FAILED",failures);
            assistantWriteFailures.addAndGet(-failures);
            check("AI_SERVICE_UNREACHABLE", aiHealthy()?0:1);
            lastSuccess=Instant.now();
            log.info("SENTINEL_HEARTBEAT");
            deliverPending();
            db.sql("DELETE FROM sentinel_incidents WHERE resolved_at<now()-interval '90 days'").update();
        } catch(RuntimeException failure) {
            log.error("SENTINEL_SCAN_FAILED type={}",failure.getClass().getSimpleName());
        }
    }

    private long count(String sql) { return db.sql(sql).query(Long.class).single(); }
    private boolean aiHealthy() {
        try { ai.get().uri("/health").retrieve().toBodilessEntity(); return true; }
        catch(RuntimeException failure) { return false; }
    }

    private void check(String code,long affected) {
        if(affected>0) {
            db.sql("""
                INSERT INTO sentinel_incidents(code,affected_count) VALUES (:code,:count)
                ON CONFLICT(code) WHERE resolved_at IS NULL DO UPDATE SET
                  last_seen_at=now(),affected_count=excluded.affected_count
                """).param("code",code).param("count",affected).update();
        } else {
            db.sql("UPDATE sentinel_incidents SET resolved_at=now() WHERE code=:code AND resolved_at IS NULL AND alert_sent_at IS NOT NULL")
              .param("code",code).update();
        }
    }

    private void deliverPending() {
        var incidents=db.sql("""
            SELECT id,code,affected_count,attempts FROM sentinel_incidents
            WHERE resolved_at IS NULL AND alert_sent_at IS NULL AND next_alert_at<=now()
            ORDER BY opened_at LIMIT 4
            """).query(Incident.class).list();
        for(var incident:incidents) {
            int claimed=db.sql("""
                UPDATE sentinel_incidents SET attempts=attempts+1,next_alert_at=now()+interval '5 minutes'
                WHERE id=:id AND alert_sent_at IS NULL AND next_alert_at<=now()
                """).param("id",incident.id()).update();
            if(claimed!=1) continue;
            String advice=diagnostic(incident);
            try {
                send(incident,advice);
                db.sql("UPDATE sentinel_incidents SET alert_sent_at=now() WHERE id=:id")
                    .param("id",incident.id()).update();
                log.info("SENTINEL_ALERT_SENT code={} incident={}",incident.code(),incident.id());
            } catch(RuntimeException failure) {
                log.warn("SENTINEL_ALERT_RETRY code={} incident={}",incident.code(),incident.id());
            }
        }
    }

    private String diagnostic(Incident incident) {
        String fallback="Review the incident code, service health and aggregate CloudWatch logs. No automatic data changes were made.";
        if(!diagnose || incident.attempts()!=0 || !aiHealthy()) return fallback;
        int claim=db.sql("""
            UPDATE sentinel_incidents SET diagnosis_attempted_at=now()
            WHERE id=:id AND diagnosis_attempted_at IS NULL AND (
              SELECT count(*) FROM sentinel_incidents WHERE diagnosis_attempted_at>=date_trunc('day',now())
            )<2
            """).param("id",incident.id()).update();
        if(claim!=1) return fallback;
        try {
            var answer=ai.post().uri("/v1/sentinel/diagnose")
                .body(new DiagnosticRequest(incident.code(),incident.affectedCount())).retrieve().body(DiagnosticReply.class);
            if(answer==null || answer.advice()==null || answer.advice().isBlank() || answer.advice().length()>1000) return fallback;
            db.sql("UPDATE sentinel_incidents SET diagnosis=:diagnosis WHERE id=:id")
              .param("id",incident.id()).param("diagnosis",answer.advice()).update();
            return answer.advice();
        } catch(RuntimeException failure) { return fallback; }
    }

    private void send(Incident incident,String advice) {
        String subject="NutriTrack Sentinel - "+incident.code();
        String body="Incident: "+incident.id()+"\nAffected records or signals: "+incident.affectedCount()
            +"\n"+advice+"\nCheck owner-authorized operational logs. No user health records are included.";
        if(ses!=null) {
            var content = software.amazon.awssdk.services.sesv2.model.EmailContent.builder()
                .simple(s -> s.subject(t -> t.data(subject)).body(b -> b.text(t -> t.data(body))))
                .build();
            ses.sendEmail(r -> r.fromEmailAddress(sender).destination(d -> d.toAddresses(recipient))
                .content(content));
        } else {
            var message=new SimpleMailMessage();message.setFrom(sender);message.setTo(recipient);
            message.setSubject(subject);message.setText(body);mail.send(message);
        }
    }

    boolean healthy() { return !enabled || lastSuccess!=null && lastSuccess.isAfter(Instant.now().minusSeconds(180)); }
    record Incident(UUID id,String code,long affectedCount,int attempts) {}
    record DiagnosticRequest(String code,long affectedCount) {}
    record DiagnosticReply(String advice) {}
}
