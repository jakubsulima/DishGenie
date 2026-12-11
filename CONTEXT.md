# Recipe AI

Recipe AI helps a person track the food they have available and use it to plan or generate recipes.

## Language

**Fridge Item**:
A food item the user has available at home, whether it is a raw ingredient, packaged product, or receipt-scanned grocery item.
_Avoid_: Product, fridge product

**Fridge Ingredient**:
The existing implementation term for a **Fridge Item**.
_Avoid_: Using this as user-facing product language

**Selected Promotion**:
A store offer chosen as input to meal planning.
_Avoid_: Treating selection as a commitment to purchase

**Shopping Requirement**:
An ingredient need derived from planned meals and available home stock.

**Shopping List**:
A checklist of ingredient needs established from agreed meals and home stock at creation, with independent manual extras.

**Manual Shopping Extra**:
A shopping item intentionally added independently of planned meals.

**Recipe**:
A dish's ingredients, quantities, preparation instructions and base serving count, independent of where the dish is saved or planned.

**Library Recipe**:
A **Recipe** saved in a user's recipe collection for later reuse.

**Meal Plan Recipe**:
A copy of a **Recipe** assigned to a meal in a **Meal Plan**.

**Meal Plan**:
A user's set of meals planned for specific dates.

**Active Meal Plan**:
The single **Meal Plan** designated for a user's current planning and shopping.

**Archived Meal Plan**:
A previous **Meal Plan** retained in the user's history.

**Shopping Trip**:
A recorded shopping visit retained for historical purchase facts.

## Relationships

- A **Fridge Item** belongs to exactly one user.
- A **Fridge Item** may have an amount, unit, and expiration date.
- Two **Fridge Items** with the same name, unit, and expiration date are treated as the same item and should be merged.
- Changing a **Fridge Item** unit does not convert its amount.
- A **Fridge Item** name is required; its amount, unit, and expiration date are optional.
- A **Fridge Item** amount cannot be negative.
- Setting a **Fridge Item** amount to zero removes the item.
- Editing a **Fridge Item** is a lightweight correction workflow that should work well for repeated mobile use.
- A **Selected Promotion** does not create a **Shopping Requirement** by itself.
- Before a **Shopping List** is established, removing the last planned meal needing an ingredient removes its **Shopping Requirement**; recorded purchases remain historical facts.
- A **Manual Shopping Extra** remains independent of meal changes.
- A **Library Recipe** may be used for multiple meals as independent **Meal Plan Recipes**.
- A **Meal Plan Recipe** may be saved as a **Library Recipe** while preserving its recipe content.
- Editing a **Meal Plan Recipe** does not change its source **Library Recipe**; editing or removing a **Library Recipe** does not change existing **Meal Plan Recipes**.
- Confirming sufficient home stock while preparing a **Shopping List** resolves that list's shopping need without changing the amount of any **Fridge Item**.
- Outstanding **Manual Shopping Extras** carry over when the **Active Meal Plan** changes, without creating duplicate purchase intents; purchased extras remain historical facts.
- A user has at most one **Active Meal Plan**.
- Successfully replacing an **Active Meal Plan** preserves the previous plan as an **Archived Meal Plan**; an unsuccessful replacement leaves the current plan active.
- A replacement **Meal Plan** becomes active only when all intended meals have recipes; a partially prepared replacement leaves the current **Active Meal Plan** in use.
- Archiving a **Meal Plan** preserves its recorded purchases and cooked meals.
- A meal-plan shopping list derives its **Shopping Requirements** from one **Meal Plan**, with independent **Manual Shopping Extras**.
- Once a **Shopping List** is established, later meal, portion or home-stock changes do not automatically change its items, quantities or checklist marks.
- A user explicitly establishes a **Shopping List** from the agreed **Meal Plan**; returning to that list preserves its contents and marks.
- A shopping list is a checklist: checking and unchecking items does not start a **Shopping Trip** or change available home stock.
- Checklist marks do not delay replacement of the **Active Meal Plan**.
- Adding purchased items as **Fridge Items** remains an explicit choice independent of checklist marks.

## Example dialogue

> **Dev:** "When editing a **Fridge Item**, should the user be able to change only the amount?"
> **Domain expert:** "No - a **Fridge Item** can represent a broader grocery item, so the user should be able to correct its name, amount, unit, and expiration date."
> **Dev:** "If editing a **Fridge Item** makes it match another item, should both stay separate?"
> **Domain expert:** "No - matching **Fridge Items** should merge into one item."
> **Dev:** "If the user changes milk from liters to milliliters, do we convert the amount?"
> **Domain expert:** "No - unit changes are literal corrections and should not change the amount."
> **Dev:** "Can the user remove an expiration date after adding it?"
> **Domain expert:** "Yes - only the **Fridge Item** name is required."
> **Dev:** "Can a **Fridge Item** be saved with a negative amount?"
> **Domain expert:** "No - invalid edits should be corrected before saving."
> **Dev:** "Does zero mean the user has none left?"
> **Domain expert:** "Yes - setting a **Fridge Item** amount to zero removes it."
> **Dev:** "Should correcting several receipt-scanned **Fridge Items** require opening a separate screen?"
> **Domain expert:** "No - editing should stay lightweight and easy to repeat on mobile."

> **Dev:** "If someone adds a **Library Recipe** to a **Meal Plan** and changes its ingredients there, does the saved recipe change too?"
> **Domain expert:** "No - the meal has its own **Meal Plan Recipe**. They can explicitly save that version in their collection."

## Flagged ambiguities

- "product" was used to mean **Fridge Item**; resolved: use **Fridge Item** for the broader user-facing concept.
- Selecting a promotion was ambiguous between planning input and purchase intent; resolved: a **Selected Promotion** is planning input. Independent purchase intent is a **Manual Shopping Extra**.
- A simple shopping checklist was being conflated with a **Shopping Trip**; resolved: checklist marks have no shopping-session lifecycle. Existing **Shopping Trips** retain historical purchase facts.
- A shared recipe format was being conflated with one automatically synchronized recipe; resolved: **Library Recipes** and **Meal Plan Recipes** share recipe content concepts while retaining independent changes.

## Weekly meal planning

Users choose promotions when preparing meals and explicitly create a Shopping List once the Meal Plan is agreed. The established list retains its products, quantities and checklist marks when meals, portions or home stock later change. Users can correct the list manually. Reading or checking it does not start a shopping visit or change fridge stock.

Each user has one Active Meal Plan and may prepare one replacement. A complete replacement becomes active; an incomplete one leaves the current plan in use. Previous plans and recorded purchases remain in history. Current shopping behavior and verification are documented in `docs/PLAN_UPROSZCZENIA_LISTY_ZAKUPOW.md`. The visit-based shopping descriptions below refer to retained legacy data and services, not the current checklist interface.

- The planner shows meals only. Shopping lives exclusively at `/ShoppingList`, with a plan-specific Go to shopping action and a return link. Historical planner `view=shopping` links redirect there, preserving plan and visit IDs. Meal actions live in the card menu or recipe details; do not restore a separate Today or Shopping view in the planner or expose all advanced actions on the cards.
- Day navigation and Today stay within the week without losing recipe drafts. Leaving the planner for shopping uses the existing unsaved-change guard. Stock-review warnings belong to Shopping.
- The standalone shopping page opens an active visit first, otherwise the preferred saved plan, with an explicit source selector for other weeks or manual extras. Reading the page never prepares or recalculates a visit. Plan requirements, current-list recalculation, stock review, prices, promotions and visit history are managed here, including legacy plan checklists.
- Mobile shopping keeps a compact title/date, with source selection and meal-plan metadata in list options. Checked active-visit and legacy checklist rows move to an initially collapsed In basket section; Check at home and At home are also initially collapsed. Actual completed purchases stay in their historical sections. Add and Finish shopping stay in a bottom bar respecting safe areas and the virtual keyboard; adding opens a sheet. Moving a row preserves the reading position and offers Undo.
- Active-visit line edits are applied immediately and saved serially with a durable account/visit queue. Lost responses retry the exact command ID and version; conflicts refresh saved facts and preserve choices for explicit retry. Completion, recalculation and source changes wait for pending edits. Previously opened visits retain a local cache for interrupted connections; loading the app shell still requires network access.
- Stock decisions belong to one open shopping visit, never to fridge inventory: Have it removes a plan requirement from purchasing without inventing a known home quantity; Need to buy requires an explicit positive amount and known original unit (or an explicit unit when previously unknown). Recheck restores uncertainty. Recalculation may replace these decisions with fresh fridge coverage. Manual extras remain intentional purchases. Readable quantity formatting never changes stored values or crosses dimensions.

- Planner recipe details use the full mobile viewport, with a fixed header/close control, independently scrolling ingredients and instructions, and a persistent cooking/eating action footer. Desktop uses a bounded dialog. Closing restores focus without moving the week; recipe edits keep their drafts.
- Shopping puts the list and its main action first. Promotions, Prices and Shopping history are separate, initially collapsed sections. Prices opens the comparison directly; closing sections or switching views preserves unfinished price and recipe forms. Future-requirement recalculation belongs to current-list options, not history.
- Shopping requirements, active visits and legacy checklists use To buy, Check at home and initially collapsed At home sections. Any uncertain coverage or unknown amount belongs to Check at home, even when the provisional remainder is zero. Manual extras remain intentional purchases. Completed visits retain their actual purchase facts and never show a line twice.
- Reviewed bilingual ingredient equivalents share aggregation and cooking identities, including when legacy catalog entries have different IDs. Never infer equivalence from a substring or convert between mass, volume and count; oil/olive oil, fresh/dried, raw/cooked and counted garlic/cloves remain distinct. Unknown recipe amounts make the combined same-unit requirement uncertain. Unchanged single-item checklist/price keys remain stable; changed combined requirements reset checks. Recalculate list explicitly rebuilds an active visit, preserving manual extras and completed history; merely viewing the list does not rewrite saved data.
- New-plan essentials are start date, days, people and meals, with a store/date summary and an explicit planning style. The planning action precedes Customize. Customize contains independently collapsed Cooking, Exceptions this week, Fridge supplies and Shopping sections, preserving drafts when closed. Native validation reveals only the ancestors of an invalid field. Promotion selection stays visible in promotional mode. Comparing stores and permitting split shopping are separate advanced choices; at least one store is required.
- Meal options use a bounded, independently scrolling dialog with a fixed close control. Recipe editing and cooking/eating actions appear first; serving changes, retention, sharing and moving live under Servings and planning. Selecting an action closes the menu before the next preview/dialog; expanding the group keeps the menu open. Cooked meals retain eating and Manage portions at the top level.
- Prioritized Fridge Items use `priorityFridgeIds`; the planner never edits their quantities or removes them. Correct supplies through the fridge link, respecting the form's unsaved-change guard. Unknown quantities remain unknown.
- Loading or viewing offers never chooses a planning mode or dates, including when obsolete `recipeai-offers-ready` storage exists. Edited-plan settings and durable requests take precedence over account preferences. Only a mode consciously saved with `cyclePreferences` opts into promotion-first; otherwise the default is PRACTICAL. An explicit next-week `start` remains effective. Manual offer choices appear only in promotional planning and survive disclosure toggles. Promotion selection is a primary part of that form, ahead of Customize.
- Recommended promotions use the existing verified reduction ranking and dietary eligibility. Show twelve product groups first, with access to the remaining catalog; never invent a discount without a reference price. Product choices and card/coupon eligibility pass to a new plan only through the explicit New plan from selected promotions action, scoped to that account and navigation entry. In v4 the selected offers are distributed across remaining cookings and combined with current fridge food; unselected offers are not used as the promotion planning context.
- Promotion selection hides separate regular-price variants. Show a known regular price struck through beside the promotion on the same quantity basis (including bundles). Keep cards compact, with dates, limits, full conditions and source links behind a compact information icon at the right of the product name (accessible name: Promotion details). Coupon offers show a small Coupon badge; selecting the product records its coupon eligibility for planning without a separate confirmation checkbox. Deselecting or replacing the variant removes that eligibility.
- Copies of a promotion from different sources share one visible choice when the product, price, quantity, dates and purchase conditions match. Source page notes do not create another choice. Keep the already selected offer id and its coupon consent; different quantities or purchase conditions remain separate variants.
- Promotion recommendations alternate available food categories, preserving discount ranking within each category. Category filters show product counts and search covers the full eligible catalog, rather than just the twelve recommendations. Filtering never clears product choices or coupon consent; empty results explain the shopping-date and profile-diet constraints.
- My week returns to the current plan, or to the preferred saved plan outside a plan. Creating another plan is the explicit New plan action.
- A meal has one Edit recipe entry: manual changes by default and optional AI changes, sharing the snapshot editor and versioned preview/apply/undo workflow appropriate to the schema. Plan edits never change library recipes. Cooked meals keep Mark portions eaten accessible; storage, freezing, discarding, release and undo cooking belong to Manage portions.
- Consumer offers retain product counts, store, dates, package prices, card/coupon requirements, limits, source links and refresh/error states. Import counts, rejection reasons, timing and API costs belong to the existing administrator import panel.
- A Meal Plan belongs to one user and contains versioned meal snapshots. Editing a snapshot never changes the library recipe.
- Budget is an optional soft preference, separate from known shopping cost. Unknown prices are not zero.
- Shopping uses one store by default. Selecting two chains compares single-store alternatives; splitting requires an explicit choice.
- A loyalty card alone does not select coupon offers. Coupon eligibility is recorded only when the user selects that specific offer; losing the required loyalty card clears both its selection and coupon eligibility.
- One Shopping Trip is the shared shopping view for a visit. Plan requirements and selected manual extras retain their source IDs; changing meals never deletes manual extras or purchase history. Legacy plan checklists remain readable.
- A Cooking Batch is one cooking with a recipe snapshot and prepared portions. Meal slots allocate portions. Raw ingredients are counted and consumed once per batch; eating portions does not consume them again.
- Generation uses one shared status panel for queued, running and paused jobs. Running jobs expose Stop after this meal; resuming fills only missing meals. Completed weeks do not retain a progress banner. Recipe-limit errors suggest trying later without permanently blocking resume based on a historical job failure.
- Cooking confirmation shows prepared portions, their meal allocations and an explicit fridge-update choice. Editing the count does not send requests; an explicit preview refresh is required before saving changed portions. Ingredient deductions are a read-only disclosure. Saving uses the reviewed plan version and inventory fingerprint, with the existing durable retry identity.
- Manage portions shows the cooked total and the uneaten allocation for the selected meal. Storage changes apply to the whole batch and require preview/confirmation. Release and undo cooking are initially collapsed; undo requires a separate confirmation and is unavailable after eating. Discarded batches offer neither eating nor release actions. Eating records only remaining portions without deducting raw ingredients again.
- Cooked meals retain recipe reading, eating and portion management; obsolete swap, recipe editing, serving and skip controls are hidden. Eaten meals have no empty options menu. Keep when replanning continues to protect planned meals, but does not block explicitly confirmed storage/release of cooked portions. Single-meal generation locks conflicting v4 changes just like a week job. Generation request errors share the job-status panel rather than producing a second banner.
- Moving offers only empty unlocked meals; sharing excludes meals before the cooking date, existing allocations and protected cooked/linked targets. Occupied standalone planned meals require the explicit replacement choice. Meal links from unavailable shopping products focus the linked meal and select its day after the week mounts.
- Completed shopping visits use Purchased and Not purchased sections with actual recorded amounts and units, never current-stock classifications. Retrying a fridge import preserves the purchased amount/unit, price and explicit import choice; an unknown purchase quantity stays unknown. Purchase confirmation derives quantity knowledge from the entered amount, matching the existing API contract.
- Current Fridge Items determine availability. Imported purchases are historical evidence, never an additional stock balance. Unknown quantities require review.
- The v4 week starts with one durable intent. PRACTICAL planning works without prices; promotion-first planning is an explicit mode. Dated exceptions and coupon confirmations do not carry to the next week.
- A completed Shopping Trip and a cooked batch preserve their facts. Revisions verify plan, inventory and dependent versions before applying. Free prepared portions may move to another week with a server-side allocation ledger.
- The current implementation and its fresh verification are documented in docs/WDROZENIE_CYKLU_JADLOSPISU_I_ZAKUPOW.md.
- Store promotion validity is not a food expiration date. Current automatic source acceptance and API details are recorded in docs/WDROZENIE_TYGODNIA_Z_OKAZJI.md.
- Automatic promotion collection targets ingredients for preparing meals: produce, dairy, protein foods, dry staples and cooking fats/seasonings. Ready-made sweet pastries, sweets and snack products are excluded, including previously cached imports. User recipes and private prices remain editable independently.

- In schema 4, catalog prices guide meal choices but missing prices do not block generation. Legacy schema 2/3 strict promotion coverage remains unchanged. Profile preference DTOs must be mapped inside a read transaction so the background worker can read disliked ingredients without an HTTP persistence session.
