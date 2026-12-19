package ai.nutritrack;

import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import jakarta.servlet.http.*;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.util.WebUtils;

@Service
class AuthTokens {
    private final JdbcClient db;
    private final boolean secure;
    private final byte[] key;
    private final SecureRandom random = new SecureRandom();

    AuthTokens(JdbcClient db, @Value("${PILOT_SECURE_COOKIE:true}") boolean secure,
               @Value("${JWT_SECRET:}") String secret) {
        this.db = db;
        this.secure = secure;
        key = Base64.getDecoder().decode(secret.isBlank() && !secure ? randomTokenBase64() : secret);
        if (key.length < 32) throw new IllegalStateException("JWT_SECRET requires 32 random bytes in Base64");
    }

    private String randomTokenBase64() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getEncoder().encodeToString(bytes);
    }

    String token() {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(Base64.getDecoder().decode(randomTokenBase64()));
    }

    private String name(String type) {
        return (secure ? "__Host-" : "") + "nt_" + type;
    }

    private String read(HttpServletRequest request, String type) {
        Cookie cookie = WebUtils.getCookie(request, name(type));
        return cookie == null ? "" : cookie.getValue();
    }

    private void cookie(HttpServletResponse response, String type, String value, long seconds) {
        response.addHeader("Set-Cookie", ResponseCookie.from(name(type), value)
            .httpOnly(true).secure(secure).sameSite("Strict").path("/").maxAge(seconds).build().toString());
    }

    boolean hasRefresh(HttpServletRequest request) {
        return !read(request, "refresh").isEmpty();
    }

    String identity(HttpServletRequest request) {
        String raw = read(request, "access");
        if (raw.isEmpty()) return null;
        try {
            SignedJWT jwt = SignedJWT.parse(raw);
            if (!JWSAlgorithm.HS256.equals(jwt.getHeader().getAlgorithm()) || !jwt.verify(new MACVerifier(key))) return null;
            JWTClaimsSet claims = jwt.getJWTClaimsSet();
            if (!"nutritrack".equals(claims.getIssuer()) || !List.of("pilot").equals(claims.getAudience())
                    || claims.getExpirationTime() == null || !claims.getExpirationTime().after(new Date())) return null;
            UUID id = UUID.fromString(claims.getSubject());
            return db.sql("SELECT owner FROM auth_sessions WHERE id=:id AND expires_at > now()")
                .param("id", id).query(String.class).optional().orElse(null);
        } catch (java.text.ParseException | JOSEException | IllegalArgumentException invalid) {
            return null;
        }
    }

    void start(String owner, HttpServletRequest request, HttpServletResponse response) {
        logout(request, response);
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO auth_sessions(id,owner,expires_at) VALUES (:id,:owner,now()+interval '14 days')")
            .param("id", id).param("owner", owner).update();
        issue(id, response);
    }

    private void issue(UUID id, HttpServletResponse response) {
        String value = token();
        db.sql("INSERT INTO refresh_tokens(digest, session_id) VALUES (:digest,:id)")
            .param("digest", AccountController.hash(value)).param("id", id).update();
        Instant now = Instant.now();
        SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256),
            new JWTClaimsSet.Builder().issuer("nutritrack").audience("pilot").subject(id.toString())
                .issueTime(Date.from(now)).expirationTime(Date.from(now.plusSeconds(600)))
                .jwtID(UUID.randomUUID().toString()).build());
        try {
            jwt.sign(new MACSigner(key));
        } catch (JOSEException failure) {
            throw new IllegalStateException(failure);
        }
        cookie(response, "access", jwt.serialize(), 600);
        cookie(response, "refresh", value, 14 * 86400);
    }

    @Transactional
    boolean rotate(HttpServletRequest request, HttpServletResponse response) {
        String digest = AccountController.hash(read(request, "refresh"));
        UUID id = db.sql("""
            SELECT s.id FROM auth_sessions s JOIN refresh_tokens t ON s.id=t.session_id
            WHERE t.digest=:digest AND s.expires_at>now() FOR UPDATE OF s
            """).param("digest", digest).query(UUID.class).optional().orElse(null);
        if (id == null) return false;
        if (db.sql("UPDATE refresh_tokens SET spent=true WHERE digest=:digest AND NOT spent")
                .param("digest", digest).update() != 1) {
            db.sql("DELETE FROM auth_sessions WHERE id=:id").param("id", id).update();
            clear(response);
            return false;
        }
        issue(id, response);
        return true;
    }

    void logout(HttpServletRequest request, HttpServletResponse response) {
        db.sql("DELETE FROM auth_sessions WHERE id IN (SELECT session_id FROM refresh_tokens WHERE digest=:hash)")
            .param("hash", AccountController.hash(read(request, "refresh"))).update();
        clear(response);
    }

    void clear(HttpServletResponse response) {
        cookie(response, "access", "", 0);
        cookie(response, "refresh", "", 0);
    }
}
