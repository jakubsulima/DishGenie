# Ujednolicenie karty szczegółów przepisu

Data: 9 grudnia 2026 r.
Ostatnia aktualizacja: 10 grudnia 2026 r.
Status: decyzje D1–D13 wdrożone i sprawdzone lokalnie; bez publikacji produkcyjnej.

## Cel i wcześniejsze ustalenia

Ujednolicić szczegóły przepisu we wszystkich miejscach aplikacji, zachowując minimalne różnice funkcjonalne wynikające z kontekstu.

Obowiązują definicje Recipe, Library Recipe i Meal Plan Recipe z `../CONTEXT.md` oraz D11 z `PLAN_JAKOSCI_PRZEPISOW_I_WYGODNYCH_ZAKUPOW.md`: wspólna treść nie oznacza automatycznej synchronizacji zmian między biblioteką i jadłospisem. Zapisana lista zakupów nie zmienia się automatycznie po zmianie przepisu lub porcji.

## Potwierdzone decyzje

### D1 — Pełna wspólna karta również w podglądach

- Użytkownik wybrał wariant A: pełna wspólna karta obejmuje właściwe szczegóły przepisu, podgląd podczas wyboru z biblioteki i podgląd przed zatwierdzeniem zmian.
- Po wybraniu przepisu układ treści, ilości składników, instrukcje i dostępność ostrzeżeń pozostają spójne między miejscami użycia.
- Akcje zależą od kontekstu, np. „Użyj przepisu” przy wyborze z biblioteki.
- Podgląd zmiany dodatkowo pokazuje skutki proponowanej zmiany i pozwala ją zatwierdzić.
- Akceptowany koszt: pełna treść wydłuża podgląd zatwierdzanej zmiany.
- Sposób otwierania określa D3, widoczność sekcji D4, a tryb i zakres edycji D6–D7.

### D2 — Przeliczenie porcji z jawnym zapisem w jadłospisie

- Użytkownik wybrał wariant A: zmiana liczby porcji na karcie przepisu od razu przelicza podgląd składników i rozpoznanych ilości w instrukcji.
- Posiłek w jadłospisie zmienia się dopiero po akcji „Zapisz zmianę porcji”. Samo przeliczenie nie zapisuje zmiany.
- Zamknięcie karty z niezapisaną zmianą wymaga rozstrzygnięcia jej zapisu albo odrzucenia; nie wolno po cichu zgubić zmiany ani jej zapisać.
- W bibliotece przeliczenie pozostaje podglądem i nie nadpisuje zapisanego przepisu. Przy dodawaniu do jadłospisu wybraną liczbę porcji zatwierdza „Użyj przepisu”.
- Zapis zmiany porcji nie przelicza automatycznie istniejącej listy zakupów.
- Obsługę ugotowanych posiłków i archiwalnych planów określa D13. Konflikt zapisu zachowuje szkic; wspólna karta nie rozszerza uprawnień do zmiany danych.

### D3 — Karta nad bieżącym widokiem, strona dla bezpośredniego linku

- Użytkownik wybrał wariant A: otwarcie przepisu z bieżącego widoku aplikacji pokazuje kartę nad tym widokiem — na telefonie na pełnym ekranie, na komputerze w dużym oknie.
- Zamknięcie przywraca poprzedni kontekst, w tym wybrany dzień, wyszukiwanie i pozycję przewijania.
- Bezpośrednie wejście przez link do przepisu otwiera samodzielną stronę z tą samą kartą.
- Przycisk Wstecz zamyka otwartą nad widokiem kartę; niezapisane zmiany porcji podlegają ochronie z D2 także przy takim powrocie.
- Rozmieszczenie treści określają D4 i D11.

### D4 — Pierwszeństwo składników i przygotowania

- Użytkownik wybrał wariant A: początek karty zawiera nazwę, krótki opis, czas i porcje, następnie składniki i numerowane kroki przygotowania.
- Długi opis jest rozwijany. Wartości odżywcze, jeśli są dostępne, znajdują się w domyślnie zwiniętej sekcji.
- Ostrzeżenia dotyczące przepisu pozostają widoczne bez rozwijania dodatkowych sekcji.
- Ten sam porządek i zasady widoczności obowiązują również przy wyborze z biblioteki i podglądzie zmian.
- Układ kolumn określa D11, a rozmieszczenie akcji D5 i D9.

### D5 — Stała belka z jedną główną akcją

- Użytkownik wybrał wariant A: podczas przewijania karty pozostaje widoczna niska dolna belka z akcją zależną od kontekstu. D9 doprecyzowuje, że wyróżniony przycisk nie jest wymagany przy samym czytaniu.
- Przykładowe akcje: „Użyj przepisu” przy wyborze z biblioteki, „Zatwierdź zmianę” w podglądzie oraz „Zapisz zmianę porcji” przy niezapisanej zmianie w jadłospisie.
- Pozostałe akcje są dostępne pod „Więcej”. Usunięcie i publikacja własnego przepisu wymagają osobnego potwierdzenia.
- Akceptowany koszt: belka zajmuje część ekranu przeznaczonego na treść.
- Decyzja nie dodaje operacji do kontekstów, w których nie są dostępne; D9 określa brak wymuszonej głównej akcji podczas czytania.

### D6 — Osobny tryb edycji w tej samej karcie

- Użytkownik wybrał wariant A: akcja „Więcej → Edytuj przepis” przełącza tę samą kartę z czytania do formularza edycji.
- Dolna belka udostępnia zapis lub podgląd zmian odpowiednio do danego przepływu. Po zatwierdzeniu użytkownik wraca do czytania przepisu.
- Wyjście z edycji chroni niezapisane zmiany. Nazwa, składniki i instrukcje nie stają się polami edytowalnymi podczas zwykłego czytania.
- Formularz uwzględnia walidację, dodawanie składników i opcjonalne zmiany AI tam, gdzie te operacje są dostępne.
- Zakres edycji własnego przepisu bibliotecznego określa D7. Pozostałe konteksty zachowują swoje uprawnienia i dostępne operacje.

### D7 — Ręczna edycja własnego przepisu w bibliotece

- Użytkownik wybrał wariant A: wspólna karta udostępnia „Więcej → Edytuj przepis” również dla własnego przepisu w bibliotece.
- Jawny zapis aktualizuje przepis biblioteczny. Istniejące kopie w jadłospisach zachowują swoją treść.
- Zakres prac obejmuje formularz i sprawdzenie zapisu w bibliotece. Istniejąca operacja backendu z kontrolą właściciela nie jest sama w sobie dowodem gotowego przepływu użytkownika.
- Decyzja dotyczy ręcznej edycji własnych przepisów; nie przyznaje prawa do edytowania cudzych przepisów ani nie rozszerza automatycznie dostępności zmian AI.

### D8 — Jeden szkic dla zmiany porcji i treści w jadłospisie

- Użytkownik wybrał wariant A: wejście do edytora z niezapisaną zmianą porcji przejmuje przepis przeliczony na wybraną liczbę porcji.
- Zmiana liczby porcji i zmiany treści tworzą jeden szkic, zatwierdzany razem. Nie wymagamy uprzedniego zapisu samych porcji.
- Podgląd przed zapisem jasno pokazuje obie zmiany. Przeniesienie szkicu do edytora nie skaluje składników drugi raz.
- Anulowanie całej zmiany przywraca zapisaną liczbę porcji i treść. Samo przejście między trybami nie zapisuje zmian.
- Decyzja dotyczy jadłospisu; analogiczne wejście do edycji własnego przepisu bibliotecznego określa D10.

### D9 — Maksymalnie jedna główna akcja, bez wymogu jej obecności

- Użytkownik wybrał wariant A: podczas samego czytania, bez operacji wymagającej zatwierdzenia, belka może zawierać tylko „Więcej” z dostępnymi operacjami.
- Główny przycisk pojawia się, gdy wynika z sytuacji, np. przy wyborze przepisu, zapisie zmian albo istniejącej akcji gotowania.
- Nie wyróżniamy edycji ani zapisu do biblioteki tylko po to, aby wypełnić belkę.
- Zasada z D5 oznacza maksymalnie jeden główny przycisk, a nie obowiązek jego obecności w każdym stanie.

### D10 — Edycja biblioteki od widocznej liczby porcji

- Użytkownik wybrał wariant A: po przeliczeniu podglądu własnego przepisu bibliotecznego edytor przejmuje treść dla widocznej liczby porcji.
- Jawne zatwierdzenie wskazuje docelową liczbę porcji, np. „Zapisz przepis na 4 porcje”. Zapis aktualizuje bazową liczbę porcji i treść przepisu bibliotecznego.
- Samo przeliczenie podglądu ani wejście do edytora nie zapisuje zmian. Nie wracamy automatycznie do bazowej liczby porcji przy wejściu do edytora.
- Ilości i bazowa liczba porcji zapisywanej treści muszą sobie odpowiadać; przejście między trybami nie skaluje składników drugi raz.
- Kopie w istniejących jadłospisach pozostają niezależne, zgodnie z D7.

### D11 — Dwie kolumny przy odpowiedniej szerokości karty

- Użytkownik wybrał wariant A: na szerokiej karcie składniki są po lewej, a szersza kolumna przygotowania po prawej.
- Treść ma wspólne przewijanie; nagłówek i dolna belka pozostają widoczne.
- Na telefonie i w wąskim oknie składniki i przygotowanie układają się w jednej kolumnie, zgodnie z kolejnością z D4.
- Przejście na dwie kolumny zależy od miejsca dostępnego w samej karcie, a nie wyłącznie od szerokości ekranu.

### D12 — Bez rozszerzania uproszczonego planera o cykl gotowania

- Użytkownik wybrał wariant A: zachowujemy różnicę funkcjonalną między starszym a uproszczonym planerem w zakresie gotowania, jedzenia i zarządzania przygotowanymi porcjami.
- Wspólna karta pokazuje operacje dostępne w danym kontekście. Ujednolicenie nie przenosi całego cyklu gotowania do uproszczonego planera.
- Zakres obejmuje wspólne czytanie, edycję i przeliczanie porcji oraz uzgodnioną w D7 ręczną edycję własnej biblioteki.
- Istniejące operacje gotowania zachowują swoje reguły dotyczące lodówki, pozostałych posiłków i historii.

### D13 — Historyczne porcje z kalkulatorem podglądu

- Użytkownik wybrał wariant A: ugotowany posiłek i przepis w archiwalnym jadłospisie pozwalają przeliczyć składniki i instrukcje wyłącznie w podglądzie.
- Karta wyraźnie oznacza docelową liczbę jako podgląd. Przeliczenie nie zmienia historycznego posiłku ani ilości już ugotowanego jedzenia.
- Istniejące zarządzanie gotowymi porcjami pozostaje osobną operacją.
- Użytkownik polecił rozpoczęcie wdrożenia ustalonego zakresu.

## Zasady wdrożenia

- Konflikt zapisu nie nadpisuje nowszej wersji ani nie usuwa szkicu użytkownika. Odświeżenie danych i ponowne zatwierdzenie wymagają świadomej decyzji.

## Dowody z kodu

- `frontend/recipeai/src/pages/RecipePage.tsx`: szczegóły zapisanych i generowanych przepisów oraz wariant osadzany w starszym planerze.
- `frontend/recipeai/src/components/SimplePlanMeals.tsx`: osobne szczegóły przepisu uproszczonego jadłospisu.
- `frontend/recipeai/src/components/SavedRecipePicker.tsx`: skrócony podgląd wyboru z biblioteki.
- `frontend/recipeai/src/components/MealChangeSummary.tsx` i `MealPlanRevision.tsx`: podglądy zmienianych przepisów.
- `frontend/recipeai/src/pages/FeaturedRecipePage.tsx`: osobna prezentacja przepisów pokazowych.
- `frontend/recipeai/src/lib/recipe.ts`: wspólny model treści przepisu.

## Wdrożenie lokalne — 10 grudnia 2026 r.

- `RecipeDetails` odpowiada za wspólną treść: składniki, numerowane kroki, porcje, ostrzeżenia, rozwijany opis i wartości odżywcze. Układ kolumn reaguje na szerokość karty.
- `RecipeReader` obsługuje podgląd porcji, szkic edycji, jawny zapis, konflikty i kontekstowe akcje. Oba planery, biblioteka, generator i przepisy pokazowe korzystają z tej prezentacji; podglądy zmian używają tej samej treści.
- Skalowanie składników i rozpoznanych ilości w instrukcji ma jedną implementację we frontendzie. Czas i temperatura nie są skalowane, a nieznane ilości pozostają nieznane.
- Nawigacja wewnątrz aplikacji otwiera przepis nad poprzednim widokiem. Bezpośrednie linki pozostają samodzielnymi stronami. Lokalne okna planera obsługują Wstecz, ochronę szkicu oraz powrót fokusu.
- Ręczna edycja własnej biblioteki wykorzystuje sprawdzane na serwerze uprawnienia. Znacznik ostatniej aktualizacji chroni nowy interfejs przed nadpisaniem nowszej wersji; konflikt zachowuje szkic i pozwala jawnie wczytać oraz przejrzeć aktualny zapis. Zajęta nazwa innego własnego przepisu nie jest nadpisywana.
- Zapis biblioteki zachowuje zarządzaną kolekcję składników w transakcji. Poprawiono błąd aktualizacji kolekcji z usuwaniem osieroconych rekordów, ujawniony przez test rzeczywistego zapisu.
- Łączna zmiana treści i porcji działa również w starszych jadłospisach. Podgląd rewizji przechowuje liczbę porcji przed i po zmianie, aby cofanie przywracało oba elementy. Dodatkowe opcjonalne pola zachowują zgodny odczyt dawnych żądań i rewizji; nie dodano migracji bazy.
- Zmiana przepisu wspólnego gotowania zachowuje porcje przydzielone do innych posiłków oraz dodatkowe zachowane porcje. Ugotowane i archiwalne przepisy mają kalkulator podglądu bez zapisu historycznej liczby porcji.
- Edycja biblioteki nie zmienia kopii w jadłospisach ani utrwalonej checklisty. Nie dodano cyklu gotowania do uproszczonego planera.

## Weryfikacja

- Wszystkie 266 testów frontendu przeszły, w tym nowe przypadki wspólnego szkicu, bibliotecznego kalkulatora, braku podwójnego skalowania, ochrony zamknięcia i konfliktów.
- 104 testy backendu w zestawach `RecipeServiceTest`, `RecipeConsistencyTest`, `WeekCycleIntegrationTest` i `WeeklyPlannerIntegrationTest` przeszły. Nowe scenariusze obejmują konflikt wersji i nazwy, niezależność kopii, wspólne gotowanie, zachowane dodatkowe porcje oraz łączny zapis i cofanie dla starszych planów.
- Testy przeglądarkowe wspólnej karty obejmują 320, 390 i 1440 px, edycję i powrót do wyszukiwania, oba planery, kalkulator archiwalny, Wstecz oraz powrót z edytora do czytania. Przeszły także dotychczasowe scenariusze przepisów i nawigacji ze strony głównej.
- Cztery scenariusze `ShoppingChecklistBrowserIT` / `shopping-checklist-backend.spec.ts` przeszły przez rzeczywiste lokalne API i izolowaną bazę H2. Obejmują zapis z jadłospisu do biblioteki, ponowne użycie, edycję własnej biblioteki z inną liczbą porcji oraz zachowanie kopii w planie i zapisanej listy. Dostawca AI jest zastąpiony kontrolowaną odpowiedzią testową.
- Obejrzano zrzuty wspólnej karty na telefonie i komputerze. Kontrola typów i build produkcyjny przeszły. ESLint nie zgłasza błędów; pozostaje istniejące ostrzeżenie Fast Refresh w `visual-check.tsx`.
- Nie publikowano zmian na produkcję.
