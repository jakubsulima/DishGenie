package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.RecipeGenerationRequestDto;
import org.jakub.backendapi.exceptions.AppException;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import tools.jackson.databind.ObjectMapper;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.client.ExpectedCount.twice;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class AiRequestBudgetTest {
    private GeminiService service() {
        var service=new GeminiService(new ObjectMapper());
        ReflectionTestUtils.setField(service,"geminiApiKey","synthetic-test-key");
        ReflectionTestUtils.setField(service,"geminiModel","primary");return service;
    }
    private Runnable counter(AtomicInteger attempts) {return ()->{
        if(attempts.get()>=2)throw new AppException("Budget exhausted",HttpStatus.BAD_GATEWAY);attempts.incrementAndGet();
    };}
    private RecipeGenerationRequestDto request() {var r=new RecipeGenerationRequestDto();r.setLocale("en");r.setCount(1);r.setServings(2);r.setRequestText("Rice");return r;}
    @Test void transportRetriesCannotSendMoreThanTwoRequests() {
        var service=service();var client=(RestTemplate)ReflectionTestUtils.getField(service,"restTemplate");
        var server=MockRestServiceServer.bindTo(client).build();
        server.expect(twice(),anything()).andRespond(withServerError());var attempts=new AtomicInteger();
        try(var scope=AiRequestBudget.open(counter(attempts))) {
            assertThatThrownBy(()->service.generateRecipes(request(),null)).hasMessageContaining("Budget exhausted");
            assertThatThrownBy(()->service.generateRecipes(request(),null)).hasMessageContaining("Budget exhausted");
        }
        assertThat(attempts.get()).isEqualTo(2);server.verify();assertThat(AiRequestBudget.active()).isFalse();
    }
    @Test void fallbackUsesTheSameBudgetAndIsTriedAfterTheFirstFailure() {
        var service=service();ReflectionTestUtils.setField(service,"geminiFallbackModel","fallback");
        var server=MockRestServiceServer.bindTo((RestTemplate)ReflectionTestUtils.getField(service,"restTemplate")).build();
        server.expect(requestTo("https://generativelanguage.googleapis.com/v1beta/models/primary:generateContent")).andRespond(withServerError());
        server.expect(requestTo("https://generativelanguage.googleapis.com/v1beta/models/fallback:generateContent")).andRespond(withSuccess("{}",MediaType.APPLICATION_JSON));
        var attempts=new AtomicInteger();
        try(var scope=AiRequestBudget.open(counter(attempts))) {assertThatThrownBy(()->service.generateRecipes(request(),null)).isInstanceOf(AppException.class);}
        assertThat(attempts.get()).isEqualTo(2);server.verify();
    }
}
