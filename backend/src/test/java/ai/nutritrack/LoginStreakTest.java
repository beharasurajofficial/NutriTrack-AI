package ai.nutritrack;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;

class LoginStreakTest {
    @Test
    void currentAndBestStreaksRespectGaps() {
        LocalDate today = LocalDate.of(2026, 12, 19);
        var result = LoginStreak.summarize(List.of(today, today.minusDays(1),
            today.minusDays(4), today.minusDays(5), today.minusDays(6)), today);
        assertEquals(2, result.currentDays());
        assertEquals(3, result.bestDays());
        assertEquals(5, result.totalDays());
    }

    @Test
    void emptyHistoryHasNoStreak() {
        var result = LoginStreak.summarize(List.of(), LocalDate.of(2026, 12, 19));
        assertEquals(0, result.currentDays());
        assertEquals(0, result.bestDays());
    }
}
