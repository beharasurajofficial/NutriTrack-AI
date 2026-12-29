package ai.nutritrack;

import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
class SecurityConfiguration {
    private static void problem(jakarta.servlet.http.HttpServletResponse response, int status, String title)
            throws java.io.IOException {
        response.setStatus(status);
        response.setContentType("application/problem+json");
        response.getWriter().write("{\"type\":\"about:blank\",\"title\":\"" + title + "\",\"status\":" + status + "}");
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    SecurityFilterChain pilotSecurity(HttpSecurity http, AuthTokens tokens, JdbcClient db,
        @org.springframework.beans.factory.annotation.Value("${PILOT_OPENAPI_ENABLED:false}") boolean openApi,
        @org.springframework.beans.factory.annotation.Value("${PILOT_TRUSTED_PROXY_IP:}") String trustedProxy) throws Exception {
        http.securityContext(context -> context.securityContextRepository(
                new org.springframework.security.web.context.NullSecurityContextRepository()))
            .sessionManagement(session -> session.disable())
            .csrf(csrf -> csrf.csrfTokenRepository(new org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository()))
            .requestCache(cache -> cache.disable())
            .logout(logout -> logout.disable())
            .addFilterBefore(new AuthFilter(tokens, db, trustedProxy),
                org.springframework.security.web.authentication.AnonymousAuthenticationFilter.class)
            .authorizeHttpRequests(requests -> {
                if (openApi) requests.requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").permitAll();
                requests
                .dispatcherTypeMatchers(DispatcherType.ERROR, DispatcherType.ASYNC).permitAll()
                .requestMatchers("/", "/index.html", "/assets/**", "/manifest.webmanifest", "/sw.js",
                    "/offline.html", "/icon.svg", "/icon-192.png", "/icon-512.png", "/pcm-recorder.js",
                    "/api/v1/health", "/api/v1/csrf", "/api/v1/session", "/api/v1/auth/register", "/api/v1/auth/verify", "/api/v1/auth/forgot",
                    "/api/v1/auth/resend", "/api/v1/auth/reset", "/api/v1/auth/refresh", "/logout",
                    "/api/v1/capture/redeem", "/api/v1/capture/upload", "/login").permitAll()
                .anyRequest().authenticated(); })
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((request,response,failure) -> problem(response,401,"Authentication required"))
                .accessDeniedHandler((request,response,failure) -> problem(response,403,"Access denied")))
            .headers(headers -> headers.contentSecurityPolicy(policy -> policy.policyDirectives(
                "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'")));
        return http.build();
    }
}
