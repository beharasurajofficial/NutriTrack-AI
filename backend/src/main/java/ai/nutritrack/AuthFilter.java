package ai.nutritrack;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

final class AuthFilter extends OncePerRequestFilter {
    private final AuthTokens tokens;
    private final JdbcClient db;
    private final String trustedProxy;

    AuthFilter(AuthTokens tokens, JdbcClient db, String trustedProxy) {
        this.tokens = tokens;
        this.db = db;
        this.trustedProxy=trustedProxy;
    }

    static boolean allow(JdbcClient db, String key, int limit) {
        return db.sql("""
            INSERT INTO auth_limits VALUES (:key,1,now()+interval '10 minutes')
            ON CONFLICT (digest) DO UPDATE SET
                hits=CASE WHEN auth_limits.until_at<=now() THEN 1 ELSE auth_limits.hits+1 END,
                until_at=CASE WHEN auth_limits.until_at<=now() THEN excluded.until_at ELSE auth_limits.until_at END
            WHERE auth_limits.until_at<=now() OR auth_limits.hits<:limit
            """).param("key", AccountController.hash(key)).param("limit", limit).update() == 1;
    }

    String clientAddress(HttpServletRequest request) {
        String peer=request.getRemoteAddr();
        if (!peer.equals(trustedProxy) && !peer.equals("::ffff:"+trustedProxy)) return peer;
        String forwarded=request.getHeader("X-Forwarded-For");
        if (forwarded==null || forwarded.length()>256) return peer;
        String address=forwarded.substring(forwarded.lastIndexOf(',')+1).strip();
        if (!(address.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}") || address.contains(":") && address.matches("[0-9a-fA-F:.]{1,45}"))) return peer;
        try {
            return java.net.InetAddress.getByName(address).getHostAddress();
        } catch (java.net.UnknownHostException invalid) {
            return peer;
        }
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getServletPath();
        if ("POST".equals(request.getMethod()) && (path.equals("/login") || path.startsWith("/api/v1/auth/")
                || path.equals("/api/v1/capture-sessions") || path.startsWith("/api/v1/capture/") || path.startsWith("/api/v1/account")
                || path.equals("/api/v1/analyses") || path.equals("/api/v1/profile/avatar"))) {
            boolean allowed = allow(db, path + "|" + clientAddress(request), (path.equals("/api/v1/auth/register") || path.equals("/api/v1/profile/avatar")) ? 20 : 120);
            if (allowed && path.equals("/login")) {
                String user = Objects.toString(request.getParameter("username"), "").strip().toLowerCase(Locale.ROOT);
                allowed = allow(db, "login|" + user, 12);
            }
            if (!allowed) {
                response.setHeader("Retry-After", "600");
                response.setStatus(429);
                return;
            }
        }
        if (!path.startsWith("/assets/")) {
            String owner = tokens.identity(request);
            if (owner == null && path.equals("/api/v1/session") && tokens.hasRefresh(request)) {
                response.setHeader("X-Refresh", "available");
            }
            if (owner != null && "POST".equals(request.getMethod()) && path.equals("/api/v1/capture-sessions")
                    && !allow(db,"capture-start|" + owner,20)) {
                response.setHeader("Retry-After","600");
                response.setStatus(429);
                return;
            }
            if (owner != null) {
                SecurityContextHolder.getContext().setAuthentication(
                    UsernamePasswordAuthenticationToken.authenticated(owner, null, List.of()));
            }
        }
        chain.doFilter(request, response);
    }
}
