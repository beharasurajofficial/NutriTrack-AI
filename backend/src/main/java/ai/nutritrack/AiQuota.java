package ai.nutritrack;

import java.time.LocalDate;
import java.time.ZoneOffset;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class AiQuota {
    private final JdbcClient db;
    private final int dailyLimit;
    private final int globalLimit;

    AiQuota(JdbcClient db, @Value("${pilot.analysis-daily-limit}") int dailyLimit,
            @Value("${PILOT_AI_GLOBAL_DAILY_LIMIT:40}") int globalLimit) {
        this.db = db;
        this.dailyLimit = Math.max(0, dailyLimit);
        this.globalLimit = Math.max(0, globalLimit);
    }

    @Transactional
    public void reserve(String owner) {
        LocalDate day = LocalDate.now(ZoneOffset.UTC);
        if (dailyLimit == 0 || globalLimit == 0) throw exhausted();
        int ownerReservation = db.sql("""
            INSERT INTO analysis_usage(owner, utc_day, attempts) VALUES (:owner, :day, 1)
            ON CONFLICT(owner, utc_day) DO UPDATE SET attempts=analysis_usage.attempts+1
            WHERE analysis_usage.attempts<:limit
            """).param("owner", owner).param("day", day).param("limit", dailyLimit).update();
        if (ownerReservation == 0) throw exhausted();
        int globalReservation = db.sql("""
            INSERT INTO global_analysis_usage(utc_day, attempts) VALUES (:day, 1)
            ON CONFLICT(utc_day) DO UPDATE SET attempts=global_analysis_usage.attempts+1
            WHERE global_analysis_usage.attempts<:limit
            """).param("day", day).param("limit", globalLimit).update();
        if (globalReservation == 0) throw exhausted();
    }

    private ResponseStatusException exhausted() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Daily AI quota reached");
    }
}
