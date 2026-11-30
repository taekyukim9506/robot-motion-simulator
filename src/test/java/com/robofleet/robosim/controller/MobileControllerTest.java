package com.robofleet.robosim.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.robofleet.robosim.model.UserAccount;
import com.robofleet.robosim.repository.MobileMovementRepository;
import com.robofleet.robosim.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.lang.NonNull;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.Objects;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Run the mobile endpoints with Spring and a separate H2 test database.
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:mobile_controller_tests",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.mail.username=sender@example.com",
        "spring.mail.password=test-only-password",
        "app.base-url=http://localhost:8080"
})
@AutoConfigureMockMvc
@Transactional
class MobileControllerTest {

    private static final String PASSWORD = "RobotTest123!";
    private static final String MOVE = "/api/mobile/move";
    private static final String HISTORY = "/api/mobile/history";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private MobileMovementRepository movementRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    // Keep the test independent of a real email account.
    @MockBean
    private JavaMailSender mailSender;

    // Keep the login session and its request token together during a test.
    private record Login(@NonNull MockHttpSession session, String token) {
    }

    // Create a verified user, log in and read the same token used by app.js.
    private Login loginAs(String username) throws Exception {
        UserAccount account = new UserAccount(
                username,
                username + "@example.com",
                passwordEncoder.encode(PASSWORD)
        );
        account.setEnabled(true);
        userRepository.saveAndFlush(account);

        String loginBody = objectMapper.writeValueAsString(Map.of(
                "identifier", username,
                "password", PASSWORD
        ));

        var loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType("application/json")
                        .content(Objects.requireNonNull(loginBody)))
                .andExpect(status().isOk())
                .andReturn();

        MockHttpSession session = (MockHttpSession) Objects.requireNonNull(
                loginResult.getRequest().getSession(false)
        );

        var sessionResult = mockMvc.perform(get("/api/auth/session")
                        .session(Objects.requireNonNull(session)))
                .andExpect(status().isOk())
                .andReturn();

        String token = objectMapper.readTree(
                sessionResult.getResponse().getContentAsString()
        ).path("csrfToken").asText();

        assertFalse(token.isBlank());
        return new Login(Objects.requireNonNull(session), token);
    }

    // Submit movement data in the same format as the browser.
    private org.springframework.test.web.servlet.ResultActions sendMovement(
            Login login, String body) throws Exception {

        return mockMvc.perform(post(MOVE)
                .session(login.session())
                .header("X-CSRF-Token", login.token())
                .contentType("application/json")
                .content(Objects.requireNonNull(body)));
    }

    // A valid command must reach Spring, be saved and appear in the user's history.
    @Test
    void savesMovementAndReturnsTheFieldsUsedByTheCar() throws Exception {
        Login login = loginAs("mobileuser");

        sendMovement(login, """
                {"x":5.5,"y":-2.5,"speed":2}
                """)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNumber())
                .andExpect(jsonPath("$.x").value(5.5))
                .andExpect(jsonPath("$.y").value(-2.5))
                .andExpect(jsonPath("$.speed").value(2.0))
                .andExpect(jsonPath("$.user").doesNotExist());

        mockMvc.perform(get(HISTORY).session(login.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].x").value(5.5))
                .andExpect(jsonPath("$[0].y").value(-2.5))
                .andExpect(jsonPath("$[0].speed").value(2.0));
    }

    // A visitor must log in before saving, reading or clearing movements.
    @Test
    void rejectsRequestsWithoutLogin() throws Exception {
        mockMvc.perform(post(MOVE)
                        .contentType("application/json")
                        .content("{\"x\":5,\"y\":5,\"speed\":2}"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get(HISTORY))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(delete(HISTORY))
                .andExpect(status().isUnauthorized());
    }

    // Missing and incorrect request tokens must both protect saved data.
    @ParameterizedTest
    @ValueSource(strings = {"", "incorrect-token"})
    void rejectsChangesWithoutAValidToken(String token) throws Exception {
        Login login = loginAs("mobileuser");
        String body = "{\"x\":5,\"y\":5,\"speed\":2}";

        sendMovement(login, body).andExpect(status().isCreated());

        var saveRequest = post(MOVE)
                .session(login.session())
                .contentType("application/json")
                .content(body);

        var clearRequest = delete(HISTORY).session(login.session());

        if (!token.isEmpty()) {
            saveRequest.header("X-CSRF-Token", token);
            clearRequest.header("X-CSRF-Token", token);
        }

        mockMvc.perform(saveRequest).andExpect(status().isForbidden());
        mockMvc.perform(clearRequest).andExpect(status().isForbidden());

        assertEquals(1L, movementRepository.count());
    }

    // Invalid speed and missing or null fields must leave the history empty.
    @ParameterizedTest
    @ValueSource(strings = {
            "{\"x\":5,\"y\":5,\"speed\":0}",
            "{\"x\":5,\"y\":5,\"speed\":-2}",
            "{\"y\":5,\"speed\":2}",
            "{\"x\":5,\"speed\":2}",
            "{\"x\":5,\"y\":5}",
            "{\"x\":null,\"y\":5,\"speed\":2}",
            "{\"x\":5,\"y\":null,\"speed\":2}",
            "{\"x\":5,\"y\":5,\"speed\":null}"
    })
    void rejectsInvalidCommands(String body) throws Exception {
        Login login = loginAs("mobileuser");

        sendMovement(login, body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").isNotEmpty());

        assertEquals(0L, movementRepository.count());
    }

    // Reading or clearing one's own history must leave the other user's data alone.
    @Test
    void keepsHistorySeparateForEachUser() throws Exception {
        Login first = loginAs("mobileuser");
        Login second = loginAs("otheruser");

        sendMovement(first, "{\"x\":1,\"y\":1,\"speed\":2}")
                .andExpect(status().isCreated());
        sendMovement(second, "{\"x\":9,\"y\":9,\"speed\":2}")
                .andExpect(status().isCreated());

        mockMvc.perform(get(HISTORY).session(first.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].x").value(1.0));

        mockMvc.perform(delete(HISTORY)
                        .session(first.session())
                        .header("X-CSRF-Token", first.token()))
                .andExpect(status().isNoContent());

        mockMvc.perform(get(HISTORY).session(first.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        mockMvc.perform(get(HISTORY).session(second.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].x").value(9.0));
    }

    // Command 51 should remove command 1 while keeping another user's movement.
    @Test
    void keepsOnlyTheLatestFiftyMovementsPerUser() throws Exception {
        Login first = loginAs("mobileuser");
        Login second = loginAs("otheruser");

        sendMovement(second, "{\"x\":-1,\"y\":0,\"speed\":2}")
                .andExpect(status().isCreated());

        for (int x = 1; x <= 51; x++) {
            String body = objectMapper.writeValueAsString(Map.of(
                    "x", x,
                    "y", 0,
                    "speed", 2
            ));

            sendMovement(first, body).andExpect(status().isCreated());
        }

        mockMvc.perform(get(HISTORY).session(first.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(50))
                .andExpect(jsonPath("$[0].x").value(2.0))
                .andExpect(jsonPath("$[49].x").value(51.0));

        mockMvc.perform(get(HISTORY).session(second.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].x").value(-1.0));

        assertEquals(51L, movementRepository.count());
    }
}