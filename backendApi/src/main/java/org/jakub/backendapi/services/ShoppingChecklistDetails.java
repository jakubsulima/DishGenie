package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.dto.StoreOfferDto.Offer;
import org.springframework.stereotype.Service;
import java.time.*;
import java.util.*;

/** Captures the ingredient-to-meal breakdown and known package evidence when the list is established. */
@Service
public class ShoppingChecklistDetails {
    private final IngredientNormalizationService names;
    private final UnitConversionService units;
    private final ServingScalingService scaling;
    private final StoreOfferService offers;
    public ShoppingChecklistDetails(IngredientNormalizationService names,UnitConversionService units,
            ServingScalingService scaling,StoreOfferService offers) { this.names=names; this.units=units; this.scaling=scaling; this.offers=offers; }
    private String identity(String name,String locale,Map<String,String> cache) {
        return cache.computeIfAbsent(locale+":"+name,key->IngredientEquivalents.identity(name,names.resolve(name,locale),names.canonicalName(name)));
    }
    public List<ShoppingItem> capture(String email,Document d,List<ShoppingItem> items) {
        Map<String,String> identities=new HashMap<>();
        var date=d.settings().shopping().shoppingDate();
        if(date==null) date=LocalDate.now(ZoneId.of("Europe/Warsaw"));
        List<Offer> available=offers.eligibleForUser(email,d.settings().stores(),date,Instant.now());
        return items.stream().map(item->{
            if(item.manual()) return item;
            List<MealUse> meals=new ArrayList<>();
            var rowUnit=units.normalize(item.unit()).orElse(null);
            for(var slot:d.slots()) if(item.slotIds().contains(slot.id())&&slot.recipe()!=null&&!slot.skipped()) {
                String locale=slot.recipe().getLocale().name();
                var matching=scaling.scale(slot.recipe().getIngredients(),slot.recipe().getServings(),slot.servings()).stream()
                    .filter(i->identity(i.getName(),locale,identities).equals(identity(item.name(),d.settings().locale(),identities)))
                    .filter(i->units.areCompatible(rowUnit,units.normalize(i.getUnit()).orElse(null))).toList();
                Double amount=matching.isEmpty()?null:matching.stream().mapToDouble(i->units.toBaseAmount(i.getAmount(),units.normalize(i.getUnit()).orElseThrow())/rowUnit.factorToBase()).sum();
                meals.add(new MealUse(slot.id(),slot.date(),slot.mealType(),slot.recipe().getName(),amount,item.unit(),matching.stream().map(i->i.getName()).toList()));
            }
            return new ShoppingItem(item.key(),item.name(),item.amount(),item.unit(),item.usedFromFridge(),item.slotIds(),item.needsReview(),item.manual(),meals,hint(d,item,available));
        }).toList();
    }
    private PackageHint hint(Document d,ShoppingItem item,List<Offer> available) {
        if(item.needsReview()||item.amount()==null||item.amount()<=0) return null;
        var requiredUnit=units.normalize(item.unit()).orElse(null);
        if(requiredUnit==null) return null;
        var resolved=names.resolve(item.name(),d.settings().locale());
        return available.stream().filter(o->{var detail=o.details();
                return detail.fixedPackage()&&!detail.weighted()&&detail.conditionsVerified()&&detail.packageAmount()!=null
                    &&detail.packageAmount().signum()>0
                    &&(o.ingredientKey()!=null&&o.ingredientKey().equals(PriceIngredientKeys.recipeKey(item.name()))
                        ||resolved.isResolved()&&resolved.ingredient().getId().equals(detail.ingredientId()));
            }).sorted(Comparator.comparing((Offer offer)->!d.settings().shopping().selectedOffers().contains(offer.id())).thenComparing(Offer::id))
            .map(o->{var detail=o.details();var unit=units.normalize(detail.unit()).orElse(null);
                if(!units.areCompatible(requiredUnit,unit))return null;
                double packageAmount=units.toBaseAmount(detail.packageAmount().doubleValue(),unit)/requiredUnit.factorToBase();
                int count=(int)Math.ceil(item.amount()/packageAmount-1e-10);
                if(count<1||detail.maximumPackages()!=null&&count>detail.maximumPackages()) return null;
                return new PackageHint(detail.productName(),detail.store(),packageAmount,item.unit(),count,
                    Math.max(0,count*packageAmount-item.amount()),detail.conditions(),detail.validTo(),detail.sourceUrl());
            }).filter(Objects::nonNull).findFirst().orElse(null);
    }
}
