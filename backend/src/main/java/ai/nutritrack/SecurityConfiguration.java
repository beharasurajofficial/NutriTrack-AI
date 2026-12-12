package ai.nutritrack;

import jakarta.servlet.DispatcherType;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
class SecurityConfiguration {
    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    UserDetailsService pilotAccounts(JdbcClient database, @Value("${PILOT_USERNAME}") String operator,
                                     @Value("${PILOT_PASSWORD_HASH}") String operatorHash) {
        return username -> {
            String submitted = username.strip();
            if (submitted.equals(operator)) {
                return User.withUsername(operator).password(operatorHash).roles("OPERATOR").build();
            }
            String email = submitted.toLowerCase(Locale.ROOT);
            return database.sql("SELECT password_hash FROM pilot_accounts WHERE email = :email")
                .param("email", email).query(String.class).optional()
                .map(hash -> User.withUsername(email).password(hash).roles("USER").build())
                .orElseThrow(() -> new UsernameNotFoundException("Account unavailable"));
        };
    }

    @Bean
    SecurityFilterChain pilotSecurity(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(requests -> requests
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers("/", "/index.html", "/assets/**", "/manifest.webmanifest", "/sw.js",
                    "/offline.html", "/icon.svg", "/icon-192.png", "/icon-512.png",
                    "/api/v1/csrf", "/api/v1/session", "/api/v1/auth/register",
                    "/api/v1/capture/redeem", "/api/v1/capture/upload", "/login").permitAll()
                .anyRequest().authenticated())
            .formLogin(login -> login
                .loginPage("/")
                .loginProcessingUrl("/login")
                .successHandler((request, response, authentication) -> response.setStatus(204))
                .failureHandler((request, response, exception) -> response.setStatus(401)))
            .logout(logout -> logout
                .logoutSuccessHandler((request, response, authentication) -> response.setStatus(204)))
            .exceptionHandling(errors -> errors.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
            .headers(headers -> headers.contentSecurityPolicy(policy -> policy.policyDirectives(
                "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'")));
        return http.build();
    }
}
