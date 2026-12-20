package ai.nutritrack;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletRequest;

class AuthFilterTest {
    private final AuthFilter filter = new AuthFilter(mock(AuthTokens.class),mock(JdbcClient.class),"172.21.0.1");

    @Test
    void acceptsOnlyAddressesFromConfiguredReverseProxy() {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("198.51.100.7");
        request.addHeader("X-Forwarded-For","203.0.113.9");
        assertEquals("198.51.100.7",filter.clientAddress(request));
        request.setRemoteAddr("172.21.0.1");
        assertEquals("203.0.113.9",filter.clientAddress(request));
    }

    @Test
    void rejectsMalformedForwardingHeaderWithoutDnsLookup() {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("172.21.0.1");
        request.addHeader("X-Forwarded-For","deadbeef");
        assertEquals("172.21.0.1",filter.clientAddress(request));
    }
}
