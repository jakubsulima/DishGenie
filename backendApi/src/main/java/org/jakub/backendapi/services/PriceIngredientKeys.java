package org.jakub.backendapi.services;

import java.text.Normalizer;
import java.util.*;

/** Explicit meal-ingredient identities. Ready-made sweets, snacks and soft drinks are not collected. */
public final class PriceIngredientKeys {
    private PriceIngredientKeys() {}
    private static final Map<String, String> NAMES = new HashMap<>();
    private static final Map<String, Product> LEAFLET_NAMES = new HashMap<>();
    static {
        add("apple", "jabłko", "jabłka", "apple", "apples");
        add("plum", "śliwka", "śliwki", "plum", "plums");
        add("banana", "banan", "banany", "banana", "bananas");
        add("mango", "mango"); add("mandarin", "mandarynka", "mandarynki", "mandarin", "mandarins");
        add("pomegranate", "granat", "pomegranate"); add("kiwi-gold", "kiwi gold");
        add("butter", "masło", "butter"); add("milk", "mleko", "milk", "whole milk");
        add("edam", "ser edam", "edam", "edam cheese");
        add("quark-cheesecake", "twaróg sernikowy", "twarog sernikowy");
        add("turkey-breast", "filet z indyka", "pierś z indyka", "turkey breast", "turkey breast fillet");
        add("pork-ham-raw", "szynka wieprzowa surowa", "raw pork ham");
        add("duck-whole", "kaczka tuszka", "whole duck"); add("mayonnaise", "majonez", "mayonnaise");
        add("tomato", "pomidor", "pomidory", "tomato", "tomatoes");
        add("onion", "cebula", "onion", "onions"); add("garlic", "czosnek", "garlic", "garlic cloves");
        add("carrot", "marchew", "marchewka", "carrot", "carrots");
        add("potato", "ziemniak", "ziemniaki", "potato", "potatoes");
        add("rice", "ryż", "rice"); add("olive-oil", "oliwa z oliwek", "olive oil");
        add("kaki", "kaki", "persimmon"); add("grape-dark", "winogrona ciemne", "dark grapes");
        add("pomelo", "pomelo", "pomelo żółte"); add("orange", "pomarańcza", "pomarańcze", "orange", "oranges");
        add("melon-yellow", "melon żółty", "yellow melon");
        add("zucchini", "cukinia", "zucchini", "courgette");
        add("butternut-squash", "dynia piżmowa", "butternut squash");
        add("avocado", "awokado", "avocado"); add("gouda", "ser gouda", "gouda", "gouda cheese");
        add("pork-mince", "mięso mielone wieprzowe", "mięso mielone z łopatki wieprzowej", "minced pork", "ground pork");
        add("smoked-pork-loin", "schab wędzony", "schab wędzony wiśnią", "smoked pork loin");
        add("krakowska-sausage", "kiełbasa krakowska z szynki", "krakowska sausage");
        add("silesian-sausage", "kiełbasa śląska", "silesian sausage");
        add("cucumber", "ogórek", "ogórek zielony", "ogórek długi zielony", "cucumber", "green cucumber");
        add("hokkaido-squash", "dynia hokkaido", "hokkaido pumpkin", "hokkaido squash");
        add("pointed-cabbage", "kapusta stożkowa", "pointed cabbage");
        add("nectarine", "nektarynka", "nektarynki", "nectarine", "nectarines");
        add("pear", "gruszka", "gruszki", "pear", "pears");
        add("grapefruit", "grejpfrut czerwony", "red grapefruit");
        add("blueberry", "borówka amerykańska", "borówki amerykańskie", "blueberries");
        add("mushroom", "pieczarka", "pieczarki", "button mushrooms");
        add("cranberry", "żurawina", "żurawina świeża", "cranberries");
        add("pork-loin", "schab bez kości", "boneless pork loin");
        add("pork-neck", "karkówka wieprzowa", "karkówka", "pork neck");
        add("wheat-flour", "mąka pszenna", "wheat flour");
        add("camembert", "camembert", "ser camembert");
        add("broccoli", "brokuł", "brokuły", "broccoli");
        add("cooked-beetroot", "buraki gotowane", "gotowane buraki", "cooked beetroot");
        add("kiwi", "kiwi", "kiwifruit");
        add("ginger", "imbir", "świeży imbir", "ginger", "fresh ginger");
        add("mascarpone", "mascarpone", "ser mascarpone");
        add("vanilla-homogenized-cheese", "serek homogenizowany waniliowy", "waniliowy serek homogenizowany");
        add("drinking-skyr", "skyr pitny", "drinking skyr");
        add("lemon", "cytryna", "cytryny", "lemon", "lemons");
        add("salami", "salami");
        add("batavia-lettuce", "sałata batawska", "Batavia lettuce");
        add("frozen-raspberries", "maliny mrożone", "mrożone maliny", "frozen raspberries");
        add("parma-ham", "szynka parmeńska", "Parma ham");
        add("walnut", "orzech włoski", "orzechy włoskie", "walnut", "walnuts");
        add("mustard-roll", "bułka z musztardą francuską", "French mustard roll");
        add("mustard-bread", "chleb z musztardą francuską", "French mustard bread");
        add("mountain-bread", "chleb górski", "mountain bread");
        add("lumberjack-bread", "chleb drwala", "lumberjack bread");
        add("sourdough-roll", "bułka na zakwasie", "sourdough roll");
        add("poznan-roll", "bułka poznańska", "Poznan roll");
        add("olive-oil-roll", "bułka z oliwą z oliwek", "olive oil roll");
        add("skyr-roll", "bułka ze skyrem", "skyr roll");
        add("milk-roll", "bułka mleczna", "milk roll");
        add("provita-roll", "bułka pełnoziarnista Provita", "Provita wholegrain roll");
        add("rye-fibre-roll", "bułka wysokobłonnikowa z mąką żytnią", "high fibre rye roll");
        add("pork-neck-mince", "mięso mielone z karkówki", "minced pork neck", "ground pork neck");
        add("veal-burger", "burger cielęcy", "burgery cielęce", "veal burger", "veal burgers");
        add("chicken-mince", "mięso mielone z kurczaka", "mielone mięso z kurczaka", "minced chicken", "ground chicken");
        add("turkey-parsley-roll", "rolada indycza z pietruszką", "turkey roll with parsley");
        add("dry-krakowska", "kiełbasa krakowska sucha staropolska", "dry Krakowska sausage");
        add("mysliwska-sausage", "kiełbasa myśliwska staropolska", "hunter's sausage");
        add("kabanos", "kabanosy staropolskie", "traditional kabanos");
        add("ham-frankfurter", "frankfurterki z szynki", "parówki z szynki", "ham frankfurters");
        add("pork-shoulder-belly-mince", "mięso mielone z łopatki i boczku", "ground pork shoulder and belly");
        add("black-forest-ham", "szynka szwarcwaldzka", "black forest ham");
        add("parma-ham", "szynka parmeńska", "parma ham", "prosciutto di parma");
        add("cooked-whole-shrimp", "krewetki całe gotowane z głową", "cooked whole head-on shrimp");
        add("krolewiecki-cheese", "ser Królewiecki Szwajcar", "Królewiecki Szwajcar cheese");
        add("vanilla-homogenized-cheese", "serek homogenizowany waniliowy", "vanilla homogenized cheese");
        add("fruit-skyr", "skyr owocowy", "fruit skyr");
        add("protein-cream-cheese", "serek proteinowy", "protein cream cheese");
        add("freeze-dried-strawberry", "truskawka liofilizowana", "truskawki liofilizowane", "freeze dried strawberry", "freeze dried strawberries");
        add("split-peas", "groch łuskany", "split peas", "dried split peas");
        add("airfryer-vegetables", "mieszanka warzyw do airfryera", "airfryer vegetable mix");
        add("fruit-puree", "mus owocowy", "fruit puree");
        leaflet("VEGETABLES", "beetroot", "burak", "buraki", "beetroot", "polskie buraki czerwone, luzem");
        leaflet("VEGETABLES", "mixed-sweet-peppers", "mieszanka kolorowych papryk", "mixed sweet peppers", "papryka słodka, mix 3 kolorów");
        leaflet("VEGETABLES", "iceberg-lettuce", "sałata lodowa", "iceberg lettuce");
        leaflet("VEGETABLES", "onion", "cebula", "polska cebula żółta");
        leaflet("FRUIT", "banana", "banan", "bio banany, luzem");
        leaflet("FRUIT", "apple", "jabłko", "polskie jabłka szampion, luzem");
        leaflet("FRUIT", "asian-pear", "gruszka nashi", "asian pear");
        leaflet("DAIRY", "clarified-butter", "masło klarowane", "clarified butter", "ghee", "mlekovita masło klarowane");
        leaflet("DAIRY", "milk", "mleko", "pilos mleko prosto od rolnika");
        leaflet("DAIRY", "mascarpone", "mascarpone", "łaciate mascarpone");
        leaflet("DAIRY", "plain-drinking-skyr", "skyr pitny naturalny", "plain drinking skyr", "pilos skyr pitny naturalny");
        leaflet("DAIRY", "brie", "ser brie", "brie", "pilos ser brie");
        leaflet("DAIRY", "lactose-free-cream-30", "śmietanka 30% bez laktozy", "łowicz śmietanka uht 30% bez laktozy");
        leaflet("DAIRY", "minisalami-cheese", "ser minisalami", "serenada ser minisalami w kawałku");
        leaflet("MEAT_FISH", "raw-pork-belly", "surowy boczek wieprzowy", "raw pork belly", "rzeźnik boczek, xxl");
        leaflet("MEAT_FISH", "mountain-bacon", "boczek góralski", "kabanos boczek góralski");
        leaflet("MEAT_FISH", "classic-cooked-ham", "szynka klasyczna gotowana", "pikok szynka klasyczna");
        leaflet("MEAT_FISH", "silesian-sausage", "kiełbasa śląska", "pikok kiełbasa śląska, xxl");
        leaflet("MEAT_FISH", "zywiec-sausage", "kiełbasa żywiecka", "pikok kiełbasa żywiecka, xxl");
        leaflet("MEAT_FISH", "white-sausage-raw", "biała kiełbasa surowa", "rzeźnik kiełbasa biała, surowa");
        leaflet("MEAT_FISH", "chicken-breast", "filet z piersi kurczaka", "pierś z kurczaka", "chicken breast",
                "nasze fermy polski kurczak z chowu bez antybiotyków – filety z piersi");
        leaflet("MEAT_FISH", "chicken-leg-cuts", "uda lub podudzia kurczaka",
                "nasze fermy polski kurczak z chowu bez antybiotyków – uda lub podudzia");
        leaflet("MEAT_FISH", "chicken-wing", "skrzydła kurczaka", "skrzydełka kurczaka", "chicken wings",
                "rzeźnik polski kurczak – skrzydła, xxl");
        leaflet("MEAT_FISH", "chicken-mince", "mięso mielone z kurczaka",
                "rzeźnik polski kurczak – mięso mielone z fileta z piersi",
                "rzeźnik polski kurczak biesiadny, z chowu bez antybiotyków – mięso mielone");
        leaflet("MEAT_FISH", "beef-round", "udziec wołowy", "rzeźnik wołowina – udziec");
        leaflet("MEAT_FISH", "beef-eye-round", "ligawa wołowa", "rzeźnik wołowina – ligawa");
        leaflet("MEAT_FISH", "beef-cygan-cut", "polędwica cygańska wołowa", "rzeźnik wołowina – polędwica cygańska");
        leaflet("MEAT_FISH", "pork-belly-mince", "mięso mielone z łopatki i boczku", "rzeźnik mięso mielone z łopatki i boczku");
        leaflet("MEAT_FISH", "rabbit-with-offal", "tuszka królika z podrobami", "rzeźnik polski królik – tuszka z podrobami");
        leaflet("MEAT_FISH", "guinea-fowl-whole", "tuszka perliczki", "deluxe perliczka – tuszka");
        leaflet("MEAT_FISH", "turkey-parsley-roll", "rolada indycza z pietruszką", "rzeźnik rolada indycza z pietruszką");
        leaflet("MEAT_FISH", "turkey-drumstick", "podudzie indyka", "podudzia indyka", "rzeźnik indyk – podudzia");
        leaflet("MEAT_FISH", "turkey-shank", "golonka z indyka", "rzeźnik indyk – golonka");
        leaflet("MEAT_FISH", "duck-breast-skin", "pierś kaczki ze skórą", "rzeźnik kaczka – filet z piersi ze skórą");
        leaflet("MEAT_FISH", "duck-leg", "noga kaczki", "nogi kaczki", "rzeźnik kaczka – nogi");
        leaflet("MEAT_FISH", "carp-skin", "płat karpia ze skórą", "polski świeży karp, płat ze skórą");
        leaflet("MEAT_FISH", "trout-gutted", "pstrąg tęczowy patroszony", "targ rybny lidla pstrąg tęczowy patroszony");
        leaflet("MEAT_FISH", "salmon-skin", "filet z łososia ze skórą", "łosoś, filet ze skórą, xxl");
        leaflet("MEAT_FISH", "pollock-skinless", "filet z mintaja bez skóry", "mintaj, filet bez skóry, xxl");
        leaflet("MEAT_FISH", "ham-frankfurter", "frankfurterki z szynki", "tarczyński parówki z szynki, duża paczka",
                "pikok frankfurterki z szynki, xxl", "pikok pure parówki z szynki");
        leaflet("MEAT_FISH", "turkey-frankfurter", "parówki z filetem z indyka", "pikok pure parówki z filetem z indyka");
        leaflet("MEAT_FISH", "sopocka-loin", "polędwica sopocka", "pikok polędwica sopocka");
        leaflet("MEAT_FISH", "black-forest-ham", "szynka szwarcwaldzka", "dulano selection szynka szwarcwaldzka, xxl");
        leaflet("MEAT_FISH", "szwagra-ham", "szynka od szwagra", "krakus szynka od szwagra");
        leaflet("MEAT_FISH", "krotoszyn-smoked-pork", "wędzonka krotoszyńska", "krakus wędzonka krotoszyńska");
        leaflet("MEAT_FISH", "tied-pork", "mięso wieprzowe sznurowane do pieczenia", "rzeźnik mięso sznurowane do pieczenia lub wędzenia");
        leaflet("MEAT_FISH", "stuffed-guinea-fowl", "perliczka faszerowana żurawiną i grzybami", "drosed perliczka faszerowana");
        leaflet("MEAT_FISH", "plum-stuffed-pork-loin", "schab nadziewany śliwką", "skiba schab nadziewany śliwką");
        leaflet("MEAT_FISH", "prepared-pork-neck", "karkówka po myśliwsku", "skiba karkówka po myśliwsku");
        leaflet("MEAT_FISH", "prepared-pork-belly", "boczek do pieczenia", "krakus boczek do pieczenia");
        leaflet("MEAT_FISH", "prepared-pork-ham", "szynka do pieczenia", "krakus szynka do pieczenia");
        leaflet("MEAT_FISH", "poultry-deli", "wędlina z fileta indyka", "pikok pure filet z piersi indyka");
        leaflet("MEAT_FISH", "poultry-ham", "szynka z fileta z piersi kurczaka", "pikok szynka z fileta z piersi kurczaka");
        leaflet("MEAT_FISH", "mixed-ham-sausages", "kiełbaski białe lub śląskie z szynki", "pikok kiełbaski białe lub śląskie z szynki");
        leaflet("VEGETABLES", "celery-stalk", "seler naciowy");
        leaflet("VEGETABLES", "carrot", "marchew", "polska marchew, luzem");
        leaflet("VEGETABLES", "shallot", "cebula szalotka", "polska cebula szalotka, luzem");
        leaflet("VEGETABLES", "brussels-sprouts", "brukselka", "polska brukselka, luzem");
        leaflet("VEGETABLES", "potato", "ziemniak", "polskie ziemniaki jadalne myte, luzem");
        leaflet("FRUIT", "mandarin", "mandarynka", "bio mandarynki");
        leaflet("FRUIT", "orange", "pomarańcza", "bio pomarańcze", "pomarańcze, xxl, luzem");
        leaflet("FRUIT", "lemon", "cytryna", "bio cytryny");
        leaflet("FRUIT", "pistachio", "pistacje", "pistacje prażone, solone, luzem");
        leaflet("DRY", "almond", "migdały", "alesto migdały łuskane");
        leaflet("DRY", "ground-poppy-seed", "mak mielony", "belbake mak mielony");
        leaflet("OTHER", "plum-preserve", "powidła śliwkowe", "łowicz powidła śliwkowe, xxl");
        leaflet("OTHER", "gingerbread-spice", "przyprawa do piernika", "gellwe przyprawa do piernika");
        leaflet("OTHER", "beetroot-soup-concentrate", "koncentrat barszczu czerwonego", "krakus barszcz czerwony, koncentrat");
        leaflet("VEGETABLES", "mushroom-filling", "farsz pieczarkowy", "urbanek farsz pieczarkowy");
        leaflet("OTHER", "baguette", "bagietka", "bagietka duża");
        leaflet("OTHER", "high-protein-roll", "bułka wysokobiałkowa");
        leaflet("OTHER", "italian-bread", "chleb typu włoskiego");
        leaflet("OTHER", "mushroom-pastry", "pasztecik z pieczarkami");
        leaflet("OTHER", "spelt-roll", "bułka orkiszowa");
        leaflet("OTHER", "paris-roll", "bułka paryska");
        leaflet("OTHER", "fitness-roll", "bułka fitness");
        leaflet("DAIRY", "butter", "masło", "mlekpol masło łaciate 83%");
        leaflet("DAIRY", "milk", "mleko", "pilos mleko dla renifera uht 1,5%");
        leaflet("DAIRY", "gouda-edam-mix", "ser gouda i edam", "pilos ser gouda i edam w plastrach, xxl");
        leaflet("DAIRY", "cheddar", "ser cheddar", "pilos ser cheddar w plastrach");
        leaflet("DAIRY", "grated-gouda", "tarty ser gouda", "pilos holenderska gouda tarta, xxl");
        leaflet("DAIRY", "radamer", "ser radamer", "serenada ser radamer w plastrach");
        leaflet("DAIRY", "emmentaler", "ser emmentaler", "łowicz ser emmentaler w plastrach");
        leaflet("DAIRY", "light-cream-cheese", "lekki serek kremowy", "łaciaty protein+ serek kremowy lekki");
        leaflet("DAIRY", "burrata", "burrata", "pilos burrata");
        leaflet("DAIRY", "sheep-cheese-truffle", "ser owczy z truflami", "deluxe ser owczy dojrzewający z truflami");
        leaflet("DAIRY", "quark-cheesecake-24", "twaróg sernikowy 24%", "deluxe twaróg sernikowy 24%");
        leaflet("MEAT_FISH", "chicken-breast", "filet z piersi kurczaka", "rzeźnik polski kurczak – filety z piersi, xxl");
        leaflet("MEAT_FISH", "pork-ham-raw", "szynka wieprzowa surowa", "rzeźnik szynka wieprzowa, xxl");
        leaflet("MEAT_FISH", "duck-whole", "kaczka tuszka", "rzeźnik kaczka – tuszka");
        leaflet("MEAT_FISH", "turkey-whole", "tuszka indyka", "rzeźnik indyk – tuszka");
        leaflet("MEAT_FISH", "turkey-leg", "noga indyka", "świeży indyk z polski indyk – noga");
        leaflet("MEAT_FISH", "stuffed-pork-loin-plum", "schab nadziewany śliwkami", "skiba schab nadziewany śliwkami");
        leaflet("MEAT_FISH", "prepared-pork-belly-ham-mix", "boczek lub szynka do pieczenia", "krakus boczek lub szynka do pieczenia");
        leaflet("MEAT_FISH", "pork-neck", "karkówka wieprzowa", "rzeźnik karkówka, 5 plastrów");
        leaflet("MEAT_FISH", "pork-ribs", "żeberka wieprzowe", "rzeźnik żeberka wieprzowe, paski");
        leaflet("MEAT_FISH", "stewing-beef", "wołowina na gulasz", "rzeźnik wołowina – mięso na gulasz");
        leaflet("MEAT_FISH", "pork-tenderloin", "polędwica wieprzowa", "rzeźnik polędwica wieprzowa, xxl");
        leaflet("MEAT_FISH", "beef-tartare", "tatar wołowy", "sokołów tatar wołowy ekstra");
        leaflet("MEAT_FISH", "beef-burger", "burger wołowy", "rzeźnik duży burger wołowy");
        leaflet("MEAT_FISH", "veal-burger", "burger cielęcy", "deluxe burgery cielęce");
        leaflet("MEAT_FISH", "salmon-skin", "filet z łososia ze skórą", "łosoś atlantycki, filet ze skórą, xxl");
        leaflet("MEAT_FISH", "halibut-skinless", "filet z halibuta bez skóry", "targ rybny lidla halibut, filet bez skóry");
        leaflet("MEAT_FISH", "cooked-shrimp", "krewetki gotowane bez ogonków", "superfish krewetki gotowane, bez ogonków");
        leaflet("MEAT_FISH", "roasted-sausage", "kiełbasa pieczona", "pikok kiełbasa z karczmy, pieczona");
        leaflet("MEAT_FISH", "smoked-bacon", "boczek wędzony", "morliny boczek carski");
        leaflet("MEAT_FISH", "smoked-pork-loin", "schab wędzony wiśnią", "pikok schab wędzony wiśnią, xxl");
        leaflet("MEAT_FISH", "smoked-bacon-slices", "boczek wędzony w plastrach", "pikok boczek wędzony w plastrach, xxl");
        leaflet("MEAT_FISH", "lamb-kabanos", "kabanosy z baraniną", "pikok od krajana kabanoski z baraniną");
        leaflet("MEAT_FISH", "kindziuk", "kindziuk", "pikok kindziuk, xxl");
        leaflet("DAIRY", "quark-cheesecake-18", "twaróg sernikowy 18%", "piątnica twaróg sernikowy, 18%");
        leaflet("DAIRY", "greek-style-yogurt-dessert", "jogurt w stylu greckim z dodatkami", "danone fantasia w stylu greckim");
        leaflet("VEGETABLES", "beetroot-horseradish", "ćwikła z chrzanem", "krakus ćwikła z chrzanem");
        leaflet("VEGETABLES", "grated-horseradish", "chrzan tarty", "krakus chrzan tarty");
        leaflet("DRY", "dried-mushrooms", "grzyby suszone", "runopol grzyby suszone");
        leaflet("OTHER", "red-beetroot-soup", "barszcz czerwony", "krakus barszcz czerwony familijny");
    }
    private static final Set<String> MEAL_INGREDIENTS = Set.copyOf(NAMES.values());
    public static boolean isMealIngredient(String key) { return MEAL_INGREDIENTS.contains(key == null ? "" : key); }
    private static void add(String key, String... aliases) { for (String alias : aliases) NAMES.put(normalize(alias), key); }
    private static void leaflet(String category, String key, String name, String... aliases) {
        var product = new Product(key, name, category, false);
        add(key, name);
        for (String alias : aliases) {
            add(key, alias);
            LEAFLET_NAMES.put(normalize(alias), product);
        }
        LEAFLET_NAMES.put(normalize(name), product);
    }
    public static String normalize(String name) {
        return Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replace('ł', 'l').replaceAll("[\\s\\p{Z}]+", " ").trim();
    }
    public static String recipeKey(String name) {
        String value = normalize(name);
        // Only remove preparation suffixes which do not change the food's identity or cooked/raw state.
        value = value.replaceFirst(",\\s*(?:(?:finely |roughly )?(?:chopped|diced|minced|sliced|grated)|posiekany|posiekana|pokrojony|pokrojona)(?: and (?:chopped|diced|minced|sliced|grated))?$", "");
        return NAMES.get(value);
    }
    public record Product(String key, String ingredientName, String category, boolean weighted) {}
    static Product leafletProduct(String title) {
        var named = LEAFLET_NAMES.get(normalize(title));
        if (named != null) return named;
        String value = normalize(title).replaceFirst("^(?:pilos|rzeznik)\\s+", "");
        if (value.matches("(?:polskie )?ziemniaki jadalne,? luzem"))
            return new Product("potato", "ziemniak", "VEGETABLES", false);
        if (value.equals("schab wieprzowy bez kosci")) return new Product("pork-loin", "schab bez kości", "MEAT_FISH", false);
        if (value.matches("karkowka wieprzowa(?: bez kosci)?(?:, xxl)?"))
            return new Product("pork-neck", "karkówka wieprzowa", "MEAT_FISH", false);
        if (value.matches("(?:filet z indyka|indyk [–-] filet(?: z piersi)?)(?:, xxl)?"))
            return new Product("turkey-breast", "filet z indyka", "MEAT_FISH", false);
        if (value.equals("mleko dla mikolaja uht 3,2%")) return new Product("milk", "mleko", "DAIRY", false);
        return product(title);
    }
    public static Product product(String title) {
        String value = normalize(title);
        // A brand prefix does not change the ingredient; variants and preparation still do.
        value = value.replaceFirst("^(?:mlekovita|pilos)\\s+", "");
        // Match food names plus explicit merchandising/variety suffixes, never arbitrary substring matches.
        if (value.matches("pomidory(?: truskawk?owe| malinowe| koktajlowe(?: kisciowe)?| karbowane| fioletowe| trimix)?(?:, luzem)?"))
            return new Product("tomato", "pomidor", "VEGETABLES", value.endsWith(", luzem"));
        if (value.matches("brokuly?")) return new Product("broccoli", "brokuł", "VEGETABLES", false);
        if (value.equals("borowki amerykanskie")) return new Product("blueberry", "borówki amerykańskie", "FRUIT", false);
        if (value.equals("polskie pieczarki")) return new Product("mushroom", "pieczarki", "VEGETABLES", false);
        if (value.equals("polska zurawina, luzem")) return new Product("cranberry", "żurawina", "FRUIT", true);
        if (value.equals("polskie ogorki zielone")) return new Product("cucumber", "ogórek", "VEGETABLES", false);
        if (value.equals("mleko uht 3,2% twoj kubek") || value.equals("mleko swieze od rolnika"))
            return new Product("milk", "mleko", "DAIRY", false);
        if (value.equals("ser gouda kuchmistrza w plastrach, xxl"))
            return new Product("gouda", "ser gouda", "DAIRY", false);
        if (value.equals("rzeznik schab bez kosci w plastrach, xxl"))
            return new Product("pork-loin", "schab bez kości", "MEAT_FISH", false);
        if (value.matches("belbake maka pszenna (?:tortowa, typ 450|luksusowa, typ 550)"))
            return new Product("wheat-flour", "mąka pszenna", "DRY", false);
        if (value.matches("camembert(?: \\*+)?")) return new Product("camembert", "camembert", "DAIRY", false);
        if (value.equals("alesto truskawka liofilizowana"))
            return new Product("freeze-dried-strawberry", "truskawka liofilizowana", "FRUIT", false);
        if (value.equals("kaki")) return new Product("kaki", "kaki", "FRUIT", false);
        if (value.equals("winogrona ciemne, luzem")) return new Product("grape-dark", "winogrona ciemne", "FRUIT", true);
        if (value.matches("pomelo (?:zolte|czerwone), luzem")) return new Product("pomelo", "pomelo", "FRUIT", true);
        if (value.matches("pomarancze(?: deserowe)?, luzem")) return new Product("orange", "pomarańcza", "FRUIT", true);
        if (value.equals("melon zolty, luzem")) return new Product("melon-yellow", "melon żółty", "FRUIT", true);
        if (value.equals("cukinia, luzem")) return new Product("zucchini", "cukinia", "VEGETABLES", true);
        if (value.equals("dynia pizmowa, luzem")) return new Product("butternut-squash", "dynia piżmowa", "VEGETABLES", true);
        if (value.matches("awokado(?: zielone| hass)?")) return new Product("avocado", "awokado", "FRUIT", false);
        if (value.matches("ser gouda(?: holenderska)? (?:w kawalku|w plastrach)(?:, xxl)?")) return new Product("gouda", "ser gouda", "DAIRY", false);
        if (value.equals("serenada ser dojrzewajacy krolewiecki szwajcar"))
            return new Product("krolewiecki-cheese", "ser Królewiecki Szwajcar", "DAIRY", false);
        if (value.equals("rolmlecz serek homogenizowany waniliowy"))
            return new Product("vanilla-homogenized-cheese", "serek homogenizowany waniliowy", "DAIRY", false);
        if (value.equals("mieso mielone z lopatki wieprzowej, xxl")) return new Product("pork-mince", "mięso mielone wieprzowe", "MEAT_FISH", false);
        if (value.matches("(?:polskie )?jablka (?:czerwone|pola), luzem")) return new Product("apple", "jabłko", "FRUIT", true);
        if (value.matches("sliwki okragle, luzem")) return new Product("plum", "śliwka", "FRUIT", true);
        if (value.matches("banany? ?, luzem")) return new Product("banana", "banan", "FRUIT", true);
        if (value.equals("mango, luzem")) return new Product("mango", "mango", "FRUIT", true);
        if (value.equals("mandarynki, luzem")) return new Product("mandarin", "mandarynka", "FRUIT", true);
        if (value.equals("granat, luzem")) return new Product("pomegranate", "granat", "FRUIT", true);
        if (value.equals("kiwi gold")) return new Product("kiwi-gold", "kiwi gold", "FRUIT", false);
        if (value.equals("kiwi")) return new Product("kiwi", "kiwi", "FRUIT", false);
        if (value.equals("buraki gotowane")) return new Product("cooked-beetroot", "buraki gotowane", "VEGETABLES", false);
        if (value.equals("imbir, luzem")) return new Product("ginger", "imbir", "VEGETABLES", true);
        if (value.equals("cytryny, luzem")) return new Product("lemon", "cytryna", "FRUIT", true);
        if (value.equals("freshona maliny mrozone")) return new Product("frozen-raspberries", "maliny mrożone", "FRUIT", false);
        if (value.equals("polska salata batawska z korzeniem"))
            return new Product("batavia-lettuce", "sałata batawska", "VEGETABLES", false);
        if (value.equals("pikok salami")) return new Product("salami", "salami", "MEAT_FISH", false);
        if (value.equals("deluxe szynka parmenska")) return new Product("parma-ham", "szynka parmeńska", "MEAT_FISH", false);
        if (value.equals("alesto orzechy wloskie")) return new Product("walnut", "orzechy włoskie", "DRY", false);
        if (value.equals("mascarpone")) return new Product("mascarpone", "mascarpone", "DAIRY", false);
        if (value.equals("serenada ser dojrzewajacy krolewiecki szwajcar"))
            return new Product("krolewiecki-cheese", "ser Królewiecki Szwajcar", "DAIRY", false);
        if (value.equals("rolmlecz serek homogenizowany waniliowy"))
            return new Product("vanilla-homogenized-cheese", "serek homogenizowany waniliowy", "DAIRY", false);
        if (value.equals("piatnica skyr pitny")) return new Product("drinking-skyr", "skyr pitny", "DAIRY", false);
        if (value.equals("pikok parowki z szynki, xxl"))
            return new Product("ham-frankfurter", "frankfurterki z szynki", "MEAT_FISH", false);
        if (value.matches("bulka pelnoziarnista provita(?: z niskim indeksem glikemicznym)?"))
            return new Product("provita-roll", "bułka pełnoziarnista Provita", "OTHER", false);
        if (value.equals("deluxe bulka na zakwasie z wydluzonej fermentacji"))
            return new Product("sourdough-roll", "bułka na zakwasie", "OTHER", false);
        if (value.matches("bulka poznanska(?:, xxl)?")) return new Product("poznan-roll", "bułka poznańska", "OTHER", false);
        if (value.equals("bulka ze skyrem")) return new Product("skyr-roll", "bułka ze skyrem", "OTHER", false);
        if (value.equals("bulka mleczna")) return new Product("milk-roll", "bułka mleczna", "OTHER", false);
        if (value.equals("bulka z oliwa z oliwek, z wydluzonej fermentacji"))
            return new Product("olive-oil-roll", "bułka z oliwą z oliwek", "OTHER", false);
        if (value.equals("deluxe chleb z musztarda francuska"))
            return new Product("mustard-bread", "chleb z musztardą francuską", "OTHER", false);
        if (value.equals("deluxe bulka z musztarda francuska"))
            return new Product("mustard-roll", "bułka z musztardą francuską", "OTHER", false);
        if (value.matches("(?:deluxe )?chleb gorski")) return new Product("mountain-bread", "chleb górski", "OTHER", false);
        if (value.matches("maslo(?: ekstra|, mleczna krowa,)? (?:82|83)%(?: mleczna krowa)?"))
            return new Product("butter", "masło", "DAIRY", false);
        if (value.equals("ogorek dlugi zielony") || value.equals("ogorki zielone dlugie"))
            return new Product("cucumber", "ogórek", "VEGETABLES", false);
        if (value.equals("dynia hokkaido, luzem")) return new Product("hokkaido-squash", "dynia hokkaido", "VEGETABLES", true);
        if (value.equals("kapusta stozkowa, luzem")) return new Product("pointed-cabbage", "kapusta stożkowa", "VEGETABLES", true);
        if (value.equals("nektarynki, luzem")) return new Product("nectarine", "nektarynka", "FRUIT", true);
        if (value.equals("mleko uht 3,2% z polskiej mleczarni")) return new Product("milk", "mleko", "DAIRY", false);
        if (value.equals("ser edam w plastrach, xxl")) return new Product("edam", "ser edam", "DAIRY", false);
        if (value.equals("polski twarog sernikowy 6%") || value.equals("twarog sernikowy"))
            return new Product("quark-cheesecake", "twaróg sernikowy", "DAIRY", false);
        if (value.equals("schab wedzony wisnia, xxl")) return new Product("smoked-pork-loin", "schab wędzony wiśnią", "MEAT_FISH", false);
        if (value.equals("pikok premium kielbasa krakowska z szynki, xxl")) return new Product("krakowska-sausage", "kiełbasa krakowska z szynki", "MEAT_FISH", false);
        if (value.equals("kielbasa slaska, xxl")) return new Product("silesian-sausage", "kiełbasa śląska", "MEAT_FISH", false);
        // Meat advertised per kg can still require a whole variable-weight pack or carcass; its minimum is unknown.
        if (value.equals("majonez klasyczny z zoltkami jaj od kur z wolnego wybiegu")) return new Product("mayonnaise", "majonez", "OTHER", false);
        return switch (value) {
            case "bulka pelnoziarnista provita", "bulka pelnoziarnista provita z niskim indeksem glikemicznym" ->
                    new Product("provita-roll", "bułka pełnoziarnista Provita", "DRY", false);
            case "bulka na zakwasie z wydluzonej fermentacji", "deluxe bulka na zakwasie z wydluzonej fermentacji" ->
                    new Product("sourdough-roll", "bułka na zakwasie", "DRY", false);
            case "bulka poznanska", "bulka poznanska, xxl" -> new Product("poznan-roll", "bułka poznańska", "DRY", false);
            case "bulka ze skyrem" -> new Product("skyr-roll", "bułka ze skyrem", "DRY", false);
            case "bulka z oliwa z oliwek", "bulka z oliwa z oliwek, z wydluzonej fermentacji" ->
                    new Product("olive-oil-roll", "bułka z oliwą z oliwek", "DRY", false);
            case "bulka mleczna" -> new Product("milk-roll", "bułka mleczna", "DRY", false);
            case "chleb z musztarda francuska", "deluxe chleb z musztarda francuska" ->
                    new Product("mustard-bread", "chleb z musztardą francuską", "DRY", false);
            case "rzeznik mieso mielone z lopatki i boczku" ->
                    new Product("pork-shoulder-belly-mince", "mięso mielone z łopatki i boczku", "MEAT_FISH", false);
            case "dulano selection szynka szwarcwaldzka, xxl" ->
                    new Product("black-forest-ham", "szynka szwarcwaldzka", "MEAT_FISH", false);
            case "pikok parowki z szynki, xxl" -> new Product("ham-frankfurter", "parówki z szynki", "MEAT_FISH", false);
            case "deluxe szynka parmenska" -> new Product("parma-ham", "szynka parmeńska", "MEAT_FISH", false);
            default -> null;
        };
    }
}
