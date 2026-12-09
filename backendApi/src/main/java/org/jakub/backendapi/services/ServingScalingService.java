package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.RecipeIngredientDto;
import org.jakub.backendapi.dto.RecipeDto;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class ServingScalingService {
    private static final java.util.regex.Pattern MEASURED_AMOUNT = java.util.regex.Pattern.compile("(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s*(kg|ml|pcs|szt\\.?|g|l)(?!\\p{L})");
    private static final java.util.regex.Pattern COUNTED_AMOUNT = java.util.regex.Pattern.compile("(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s+(\\p{L}+)");
    private static String word(String value) {
        return java.text.Normalizer.normalize(value.toLowerCase(java.util.Locale.ROOT).replace('ł','l'),java.text.Normalizer.Form.NFD).replaceAll("\\p{M}","");
    }
    private static String number(double value,String original) {
        String number=java.math.BigDecimal.valueOf(value).round(new java.math.MathContext(12)).stripTrailingZeros().toPlainString();
        return original.contains(",")?number.replace('.',','):number;
    }
    public RecipeDto scaleRecipe(RecipeDto recipe, int servings) {
        var json = new tools.jackson.databind.ObjectMapper();
        var copy = json.readValue(json.writeValueAsString(recipe), RecipeDto.class);
        if (copy.getServings() == servings) return copy;
        double ratio=(double)servings/copy.getServings();
        copy.setInstructions(scaleInstructions(copy.getInstructions(),copy.getIngredients(),ratio));
        copy.setIngredients(scale(copy.getIngredients(),copy.getServings(),servings));
        copy.setServings(servings);
        return copy;
    }
    private List<String> scaleInstructions(List<String> steps,List<RecipeIngredientDto> ingredients,double ratio) {
        var units=new UnitConversionService();
        return steps.stream().map(step->{
            var matcher=MEASURED_AMOUNT.matcher(step); var result=new StringBuilder();
            while(matcher.find()) {
                double amount=Double.parseDouble(matcher.group(1).replace(',','.'));
                var unit=units.normalize(matcher.group(2)).orElseThrow();
                boolean known=ingredients.stream().anyMatch(i->{var source=units.normalize(i.getUnit()).orElse(null);
                    return units.areCompatible(unit,source)&&Math.abs(units.toBaseAmount(amount,unit)-units.toBaseAmount(i.getAmount(),source))<1e-8;});
                String replacement=matcher.group();
                if(known) {
                    replacement=number(amount*ratio,matcher.group(1))+" "+matcher.group(2);
                }
                matcher.appendReplacement(result,java.util.regex.Matcher.quoteReplacement(replacement));
            }
            matcher.appendTail(result);
            var counted=COUNTED_AMOUNT.matcher(result.toString());var counts=new StringBuilder();
            while(counted.find()) {
                double amount=Double.parseDouble(counted.group(1).replace(',','.'));
                String named=word(counted.group(2));
                boolean known=ingredients.stream().filter(i->units.normalize(i.getUnit()).map(u->u.dimension()==UnitConversionService.Dimension.COUNT).orElse(false))
                    .filter(i->Math.abs(i.getAmount()-amount)<1e-8)
                    .anyMatch(i->java.util.Arrays.stream(word(i.getName()).split("[^\\p{L}]+"))
                        .filter(token->token.length()>=3).anyMatch(token->named.startsWith(token.substring(0,Math.max(3,token.length()-2)))));
                counted.appendReplacement(counts,java.util.regex.Matcher.quoteReplacement(known?number(amount*ratio,counted.group(1))+" "+counted.group(2):counted.group()));
            }
            counted.appendTail(counts);return counts.toString();
        }).toList();
    }
    public List<RecipeIngredientDto> scale(List<RecipeIngredientDto> ingredients, int baseServings, int targetServings) {
        if (baseServings < 1 || targetServings < 1) {
            throw new IllegalArgumentException("Servings must be positive");
        }
        double multiplier = (double) targetServings / baseServings;
        return ingredients == null ? List.of() : ingredients.stream()
                .map(ingredient -> new RecipeIngredientDto(
                        ingredient.getName(),
                        ingredient.getAmount() * multiplier,
                        ingredient.getUnit()))
                .toList();
    }
}
