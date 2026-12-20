package ai.nutritrack;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;

final class LoginStreak {
    private LoginStreak() {}

    static Result record(JdbcClient database, String owner) {
        String zone = database.sql("SELECT time_zone FROM pilot_profiles WHERE owner=:owner")
            .param("owner", owner).query(String.class).optional().orElse("UTC");
        LocalDate today = LocalDate.now(ZoneId.of(zone));
        database.sql("INSERT INTO login_days(owner,login_date) VALUES (:owner,:day) ON CONFLICT DO NOTHING")
            .param("owner", owner).param("day", today).update();
        List<LocalDate> days = database.sql("""
            SELECT login_date FROM login_days WHERE owner=:owner AND login_date<=:day ORDER BY login_date DESC
            """).param("owner", owner).param("day", today).query(LocalDate.class).list();
        return summarize(days, today);
    }

    static Result summarize(List<LocalDate> days, LocalDate today) {
        int current = 0;
        int longest = 0;
        int consecutive = 0;
        LocalDate previous = null;
        for (LocalDate day : days) {
            consecutive = previous != null && day.equals(previous.minusDays(1)) ? consecutive + 1 : 1;
            if (day.equals(today.minusDays(current))) current++;
            longest = Math.max(longest, consecutive);
            previous = day;
        }
        return new Result(current, longest, days.size(), today);
    }

    record Result(int currentDays, int bestDays, int totalDays, LocalDate today) {}
}
