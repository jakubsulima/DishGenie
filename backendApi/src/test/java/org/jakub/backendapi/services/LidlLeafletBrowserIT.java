package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.RecipeDto;
import org.jakub.backendapi.dto.RecipeGenerationRequestDto;
import org.jakub.backendapi.dto.RecipeIngredientDto;
import org.jakub.backendapi.entities.Enums.ContentLocale;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.concurrent.TimeUnit;

import tools.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.when;

@EnabledIfEnvironmentVariable(named = "RUN_LIDL_LEAFLET_BROWSER", matches = "1")
@org.springframework.context.annotation.Import(org.jakub.backendapi.OffersEnabledTestConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.servlet.context-path=/api", "allowed.origins=http://127.0.0.1:5187",
        "spring.datasource.url=jdbc:h2:mem:lidl-browser",
        "security.jwt.token.secret-key=lidl-browser-test-only-key-at-least-32-characters",
        "app.offers.lidl-price-import-enabled=true", "app.offers.lidl-leaflet-mode=PUBLISH",
        "app.offers.initial-delay-ms=86400000", "spring.jpa.show-sql=false", "posthog.enabled=false"})
class LidlLeafletBrowserIT {
    @LocalServerPort int port;
    @Autowired ObjectMapper json;
    @MockitoBean LidlLeafletImportService source;
    @MockitoBean GeminiService gemini;

    @Test
    void plannerPricesTheSameWeightedOfferAfterTheCouponIsConfirmed() throws Exception {
        var fixture = LidlAutomaticLeafletTest.decemberEdition("current");
        LocalDate today = LocalDate.now(ZoneId.of("Europe/Warsaw"));
        long offset = ChronoUnit.DAYS.between(LocalDate.of(2026, 12, 7), today);
        ((ObjectNode) fixture.path("source")).put("offerStartDate", today.toString());
        for (var row : fixture.path("offers")) {
            var validity = (ObjectNode) row.path("validity");
            for (String field : List.of("from", "to")) {
                validity.put(field, LocalDate.parse(validity.path(field).asText()).plusDays(offset).toString());
            }
        }
        when(source.enabled()).thenReturn(true);
        when(source.fetch(anyBoolean(), anyBoolean())).thenAnswer(call -> {
            TimeUnit.SECONDS.sleep(1);
            return new LidlAutomaticLeaflet().parse(fixture, Instant.now());
        });
        var recipe = new RecipeDto(null, "Schab z pomidorami", List.of(new RecipeIngredientDto("schab bez kości", 600, "g"),
                new RecipeIngredientDto("pomidory", 1000, "g")), List.of("Upiecz mięso z pomidorami."), "Obiad", "30 min", 2);
        recipe.setLocale(ContentLocale.pl);
        when(gemini.generateRecipes(any(RecipeGenerationRequestDto.class), any())).thenReturn(json.writeValueAsString(recipe));

        var frontend = Path.of(System.getProperty("user.dir")).resolve("../frontend/recipeai").normalize();
        var command = new ProcessBuilder("node", "node_modules/@playwright/test/cli.js", "test",
                "e2e/lidl-leaflet-backend.spec.ts", "--grep", "December", "--workers=1", "--reporter=line");
        command.directory(frontend.toFile()).inheritIO();
        command.environment().put("RECIPEAI_LEAFLET_DECEMBER", "1");
        command.environment().put("RECIPEAI_DEV_API_PROXY", "http://127.0.0.1:" + port);
        command.environment().put("PLAYWRIGHT_PORT", "5187");
        command.environment().remove("PLAYWRIGHT_BASE_URL");
        var browser = command.start();
        try {
            assertThat(browser.waitFor(90, TimeUnit.SECONDS)).isTrue();
            assertThat(browser.exitValue()).isZero();
        } finally {
            if (browser.isAlive()) {
                browser.descendants().forEach(ProcessHandle::destroyForcibly);
                browser.destroyForcibly();
            }
        }
    }
}
