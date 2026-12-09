package org.jakub.backendapi.dto;

public record RecipeIssueDto(String severity, String code, String ingredient, String message) {}
