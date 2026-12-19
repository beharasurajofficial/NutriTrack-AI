package ai.nutritrack;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.*;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.*;

class AuthTokensTest {
    private final JdbcClient database = mock(JdbcClient.class);
    private final byte[] key = new byte[32];
    private final AuthTokens tokens = new AuthTokens(database, true, Base64.getEncoder().encodeToString(key));

    @Test
    void secureDeploymentRequiresKey() {
        assertThrows(IllegalStateException.class, () -> new AuthTokens(database, true, ""));
    }

    @Test
    void cookiesAreHostBoundAndClearedTogether() {
        var response = new MockHttpServletResponse();
        tokens.clear(response);
        var cookies = response.getHeaders("Set-Cookie");
        assertEquals(2, cookies.size());
        for (String header : cookies) {
            assertTrue(header.startsWith("__Host-nt_"));
            for (String attribute : List.of("Path=/", "Max-Age=0", "Secure", "HttpOnly", "SameSite=Strict")) {
                assertTrue(header.contains(attribute));
            }
        }
    }

    @Test
    void rejectsExpiredWrongAudienceOrCorruptAccessBeforeDatabaseLookup() throws Exception {
        for (String audience : List.of("pilot", "other")) {
            var claims = new JWTClaimsSet.Builder().issuer("nutritrack").audience(audience)
                .subject(UUID.randomUUID().toString())
                .expirationTime(Date.from(Instant.now().plusSeconds(audience.equals("pilot") ? -60 : 600))).build();
            var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
            jwt.sign(new MACSigner(key));
            for (String value : List.of(jwt.serialize(), "corrupt")) {
                var request = new MockHttpServletRequest();
                request.setCookies(new Cookie("__Host-nt_access", value));
                assertNull(tokens.identity(request));
            }
        }
        verifyNoInteractions(database);
    }
}
