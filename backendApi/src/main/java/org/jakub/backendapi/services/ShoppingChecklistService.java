package org.jakub.backendapi.services;

import jakarta.validation.constraints.*;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.repositories.ShoppingListItemRepository;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;
import static org.jakub.backendapi.services.WeekCycleSupport.*;

/** A saved checklist, deliberately independent of subsequent meal/inventory changes. */
@Service
public class ShoppingChecklistService {
    public record Command(@Min(0) long version, @NotNull UUID requestId,
            @NotNull @Pattern(regexp="ADD|EDIT|REMOVE|CHECK") String action,
            @Size(max=64) String key, @Size(max=100) String name,
            @DecimalMin("0.001") Double amount, @Size(max=50) String unit, Boolean checked) {}
    public record Extra(@NotBlank @Size(max=100) String name, @DecimalMin("0.001") Double amount, @Size(max=50) String unit) {}
    public record Extras(@Min(0) long version, @NotNull UUID requestId, @NotNull @Size(max=100) List<@NotNull @jakarta.validation.Valid Extra> items) {}
    public record StockChoice(@NotBlank @Size(max=64) String key, @NotNull @Pattern(regexp="HOME|BUY") String decision,
            @DecimalMin("0.001") Double amount, @Size(max=50) String unit) {}
    public record CreateChecklist(@Min(0) long version, @NotNull UUID requestId,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_EMPTY)
            @Size(max=200) List<@NotNull @jakarta.validation.Valid StockChoice> stockChoices,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
            @Size(max=128) String inventoryFingerprint) {
        public CreateChecklist { stockChoices=stockChoices==null?List.of():List.copyOf(stockChoices); }
    }
    public record Preview(long version, String inventoryFingerprint, List<ShoppingItem> items) {}
    private final ShoppingChecklistDetails details;
    private final UnitConversionService units;
    private final WeekCycleSupport s;
    private final MealPlanWorkspaceService workspace;
    private final ShoppingListItemRepository manual;

    public ShoppingChecklistService(WeekCycleSupport s, MealPlanWorkspaceService workspace, ShoppingListItemRepository manual,ShoppingChecklistDetails details,UnitConversionService units) {
        this.details=details; this.units=units; this.s=s; this.workspace=workspace; this.manual=manual;
    }

    @Transactional
    public Preview preview(String email,UUID id) {
        var owner=s.owner(email); var plan=s.owned(email,id); var d=s.read(plan);
        return new Preview(plan.getVersion(),s.fingerprint(owner.getId()),s.shopping(plan,d).items().stream()
                .filter(item->item.needsReview()||item.amount()==null||item.amount()>0).toList());
    }
    @Transactional
    public View create(String email, UUID id, Generate input) {
        return create(email,id,new CreateChecklist(input.version(),input.requestId(),List.of(),null));
    }
    @Transactional
    public View create(String email, UUID id, CreateChecklist input) {
        var owner=s.owner(email);
        return s.once(owner,input.requestId(),"checklist-create:"+id,input,View.class,()->{
            var plan=s.owned(email,id); var d=s.read(plan);
            if(d.shopping()!=null && d.shopping().frozen()) return s.view(plan);
            s.version(plan.getVersion(),input.version()); s.idle(d);
            var current=workspace.current(email);
            if(!id.equals(current.activePlanId())) throw conflict("Create the shopping list from your active meal plan.");
            if(d.slots().stream().anyMatch(slot->!slot.skipped()&&slot.recipe()==null)) throw conflict("Finish planning your meals before creating the list.");
            if (!input.stockChoices().isEmpty() && (input.inventoryFingerprint()==null || !input.inventoryFingerprint().equals(s.fingerprint(owner.getId()))))
                throw conflict("Home stock changed. Review the current quantities before creating the list.");
            var calculated=s.shopping(plan,d);
            var rows=new ArrayList<>(calculated.items().stream().filter(item->item.needsReview()||item.amount()==null||item.amount()>0).toList());
            Set<String> reviewed=new HashSet<>();
            for(var choice:input.stockChoices()) {
                var target=rows.stream().filter(item->item.key().equals(choice.key())).findFirst().orElseThrow(()->conflict("Shopping requirements changed. Review the list again."));
                if(!target.needsReview()||!reviewed.add(choice.key())) throw conflict("Review only uncertain quantities once.");
                if(choice.decision().equals("HOME")) rows.remove(target);
                else {
                    var selectedUnit=units.normalize(choice.unit()).orElseThrow(()->error("Choose a known unit for the quantity to buy.",HttpStatus.BAD_REQUEST));
                    var originalUnit=units.normalize(target.unit()).orElse(null);
                    if(choice.amount()==null||!Double.isFinite(choice.amount())||choice.amount()<=0
                            || originalUnit!=null&&!units.areCompatible(originalUnit,selectedUnit))
                        throw error("Enter a positive quantity in a compatible unit.",HttpStatus.BAD_REQUEST);
                    double amount=originalUnit==null?choice.amount():units.toBaseAmount(choice.amount(),selectedUnit)/originalUnit.factorToBase();
                    String unit=originalUnit==null?selectedUnit.canonical():target.unit();
                    rows.set(rows.indexOf(target),new ShoppingItem(target.key(),target.name(),amount,unit,target.usedFromFridge(),target.slotIds(),false,target.manual()));
                }
            }
            // Carry the latest checklist's outstanding extras once, preserving their identities.
            var previous=s.repository.findByUserEmailOrderByCreatedAtDescIdDesc(email,Pageable.unpaged()).stream()
                    .filter(other->!other.getId().equals(id)).map(s::read).map(Document::shopping)
                    .filter(Objects::nonNull).filter(Shopping::frozen).findFirst();
            previous.ifPresent(list->list.items().stream().filter(item->item.manual()&&!list.checkedKeys().contains(item.key())).forEach(rows::add));
            // Bring the existing standalone extras into the first checklist, without inventing purchases.
            if(previous.isEmpty()) manual.findByUserOrderByCreatedAtAsc(owner).stream().filter(item->!item.isChecked()).forEach(item->
                    rows.add(new ShoppingItem("manual-"+item.getId(),item.getName(),item.getAmount(),item.getUnit(),0,List.of(),false,true)));
            var checks=new HashSet<>(calculated.checkedKeys());
            checks.retainAll(rows.stream().map(ShoppingItem::key).toList());
            var shopping=new Shopping(Instant.now(),details.capture(email,d,rows),checks,null,null,input.requestId(),true);
            return s.save(plan,d.withSlots(d.slots(),d.status(),shopping));
        });
    }

    @Transactional
    public View change(String email,UUID id,Command input) {
        var owner=s.owner(email);
        return s.once(owner,input.requestId(),"checklist-command:"+id,input,View.class,()->{
            var plan=s.owned(email,id); var d=s.read(plan); s.version(plan.getVersion(),input.version());
            if(!id.equals(workspace.current(email).activePlanId())) throw conflict("This meal plan is archived. Open your active shopping list.");
            var shopping=d.shopping();
            if(shopping==null||!shopping.frozen()) throw conflict("Create the shopping list from your meal plan first.");
            var rows=new ArrayList<>(shopping.items()); var checks=new HashSet<>(shopping.checkedKeys());
            var target=rows.stream().filter(item->item.key().equals(input.key())).findFirst().orElse(null);
            if(!input.action().equals("ADD")&&target==null) throw error("Shopping item unavailable",HttpStatus.NOT_FOUND);
            switch(input.action()) {
                case "CHECK" -> { if(input.checked()==null) throw error("Choose the checklist state",HttpStatus.BAD_REQUEST);
                    if(input.checked()) checks.add(input.key()); else checks.remove(input.key()); }
                case "REMOVE" -> { rows.remove(target); checks.remove(input.key()); }
                case "ADD","EDIT" -> {
                    if(input.name()==null||input.name().isBlank()||input.amount()!=null&&(!Double.isFinite(input.amount())||input.amount()<=0))
                        throw error("Enter a name and a valid quantity",HttpStatus.BAD_REQUEST);
                    if(input.action().equals("ADD")&&rows.size()>=200) throw conflict("The shopping list contains 200 items.");
                    var item=new ShoppingItem(target==null?input.requestId().toString():target.key(), input.name().trim(),input.amount(),
                            input.unit()==null||input.unit().isBlank()?null:input.unit().trim(), target==null?0:target.usedFromFridge(),
                            target==null?List.of():target.slotIds(),target!=null&&!target.manual()&&input.amount()==null,target==null||target.manual(),
                            target==null?List.of():target.meals(),updatedHint(target,input));
                    if(target==null) rows.add(item); else rows.set(rows.indexOf(target),item);
                }
                default -> throw error("Invalid checklist action",HttpStatus.BAD_REQUEST);
            }
            var saved=new Shopping(shopping.calculatedAt(),List.copyOf(rows),checks,shopping.basketOption(),shopping.quote(),shopping.syncRequestId(),true);
            return s.save(plan,d.withSlots(d.slots(),d.status(),saved));
        });
    }

    private PackageHint updatedHint(ShoppingItem item, Command input) {
        if(item==null||item.packageHint()==null||input.amount()==null||!item.name().equalsIgnoreCase(input.name().trim()))return null;
        var hint=item.packageHint();var oldUnit=units.normalize(hint.unit()).orElse(null);var nextUnit=units.normalize(input.unit()).orElse(null);
        if(!units.areCompatible(oldUnit,nextUnit))return null;
        double packageAmount=units.toBaseAmount(hint.packageAmount(),oldUnit)/nextUnit.factorToBase();
        int count=(int)Math.ceil(input.amount()/packageAmount-1e-10);
        if(count<1)return null;
        return new PackageHint(hint.productName(),hint.store(),packageAmount,input.unit(),count,Math.max(0,count*packageAmount-input.amount()),hint.conditions(),hint.validTo(),hint.sourceUrl());
    }

    @Transactional
    public View addExtras(String email, UUID id, Extras input) {
        var owner=s.owner(email);
        return s.once(owner,input.requestId(),"checklist-extras:"+id,input,View.class,()->{
            var plan=s.owned(email,id);var d=s.read(plan);s.version(plan.getVersion(),input.version());
            if(!id.equals(workspace.current(email).activePlanId())) throw conflict("Open your active shopping list.");
            var list=d.shopping();
            if(list==null||!list.frozen()) throw conflict("Create the shopping list from your meal plan first.");
            if(list.items().size()+input.items().size()>200) throw conflict("The shopping list contains 200 items.");
            var rows=new ArrayList<>(list.items());
            for(int i=0;i<input.items().size();i++) {
                var extra=input.items().get(i);
                if(extra.amount()!=null&&(!Double.isFinite(extra.amount())||extra.amount()<=0)) throw error("Enter a valid quantity",HttpStatus.BAD_REQUEST);
                var key=UUID.nameUUIDFromBytes((input.requestId()+":"+i).getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
                rows.add(new ShoppingItem(key,extra.name().trim(),extra.amount(),extra.unit(),0,List.of(),false,true));
            }
            return s.save(plan,d.withSlots(d.slots(),d.status(),new Shopping(list.calculatedAt(),List.copyOf(rows),list.checkedKeys(),list.basketOption(),list.quote(),list.syncRequestId(),true)));
        });
    }
}
