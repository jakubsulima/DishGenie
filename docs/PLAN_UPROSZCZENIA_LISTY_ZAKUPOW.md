# Plan uproszczenia listy zakupów

Data: 8 grudnia 2026 r.
Status: ustalony zakres wdrożony lokalnie; bez publikacji produkcyjnej. Weryfikacja opisana na końcu.

## Potwierdzony kierunek

- Głównym problemem użytkownika jest nadmiar sekcji i przycisków.
- Główny widok powinien skupiać się na produktach i odhaczaniu zakupów.
- Wybieranie promocji należy przede wszystkim do tworzenia jadłospisu. Jadłospis ma być podstawą listy zakupów.
- Lista zakupów obejmuje jeden wybrany jadłospis z własnymi dodatkami.
- Użytkownik chce jednego aktywnego jadłospisu, aby uniknąć mnożenia równoległych planów. Pomyślne utworzenie nowego przenosi poprzedni do historii; nieudane pozostawia obecny aktywny.
- Niezrealizowane własne dodatki przechodzą na listę nowego aktywnego jadłospisu, bez duplikatów. Kupione produkty pozostają w historii.
- Lista jest zwykłą checklistą: użytkownik odhacza i odznacza produkty bez sesji zakupów.
- Usuwamy z docelowego przepływu rozpoczynanie, kończenie i anulowanie zakupów oraz stan „w koszyku” jako etap wymagający późniejszego potwierdzenia.
- Odhaczenia nie blokują aktywacji gotowego nowego jadłospisu. Samo odhaczenie nie zmienia zapasów; dodanie do lodówki pozostaje osobną, jawną czynnością.
- Lista powstaje po ustaleniu jadłospisu i jest od tego momentu stałą checklistą. Późniejsze zmiany posiłków, porcji lub zapasów nie zmieniają jej automatycznie.
- Użytkownik tworzy listę przyciskiem „Utwórz listę zakupów” w jadłospisie. Później ten sam przycisk otwiera istniejącą listę zamiast tworzyć ją ponownie.
- Użytkownik może ręcznie zmienić nazwę, ilość i jednostkę produktu albo go usunąć, bez zmieniania jadłospisu.

## Punkt wyjścia przed wdrożeniem

- `ShoppingVisitDock.tsx` wybiera różne ekrany dla nowych checklist, starszych planów, wizyt i listy ręcznej.
- `SimplePlanShopping.tsx` pokazuje osobne grupy potrzeb, niepewnych zapasów, odhaczonych produktów i zapasów w domu. Własne dodatki są dostępne przez przejście do listy ręcznej.
- `PlanIngredientAggregationService.java` wylicza wymagania z posiłków i bieżących zapasów. Wybranie promocji nie jest samo w sobie osobną pozycją w tej agregacji.
- `CONTEXT.md` i historyczny `PLAN_UPROSZCZENIA_JADLOSPISU.md` przypisują część obsługi promocji do zakupów. Nowy kierunek wymaga doprecyzowania odpowiedzialności ekranów przed wdrożeniem.
- Obecne nowe checklisty działają bez tworzenia wizyty i bez zmiany zapasów przy odhaczaniu. To odpowiada uproszczeniu z D9. Starsze wizyty i lista ręczna mają nadal osobny przepływ zakończenia zakupów; ich zachowanie wymaga dostosowania interfejsu bez usuwania historii.
- `MealPlanner.tsx` i `preferredMealPlan` wybierają plan z wielu zapisanych. Model rozróżnia `DRAFT` i `ACCEPTED`, ale nie ustanawia jednego aktywnego jadłospisu na użytkownika. Jednego aktywnego planu nie zapewni samo ukrycie wyboru w interfejsie.
- Obecne `shoppingPreview` i `MealPlanService.checkShopping` dla nowych planów ponownie agregują potrzeby z jadłospisu i zapasów. D10 wymaga utrwalonej listy, której odczyt i odhaczanie nie przeliczają produktów ani ilości.

## Mapa decyzji i otwarte pytania

Rozstrzygnięte punkty odsyłają do rejestru decyzji; pozostałe są pytaniami projektowymi, a nie zatwierdzonymi wymaganiami:

1. Rozstrzygnięte w D1: wybrana promocja nie tworzy samodzielnego zamiaru zakupu.
2. Rozstrzygnięte w D2 i D3: jeden jadłospis z dodatkami oraz jeden aktywny jadłospis. Nowy zastępuje poprzedni dopiero po wygenerowaniu wszystkich zaplanowanych posiłków; poprzedni trafia wtedy do historii.
3. Rozstrzygnięte w D10–D12: lista tworzona jawnie w jadłospisie nie aktualizuje się automatycznie wraz z posiłkami lub zapasami. Ręczna korekta nazwy, ilości, jednostki i usuwanie są dostępne po dotknięciu produktu.
4. Jak rozstrzygać nieznane ilości i zapasy w jednym widoku produktów?
5. Rozstrzygnięte w D9: zwykła checklista bez sesji i zakończenia zakupów. Samo odhaczenie nie zmienia lodówki; ewentualna osobna akcja dodania do lodówki wymaga dopracowania.
6. Jak pokazywać opakowania, warunki i wygaśnięcie promocji bez odtwarzania rozbudowanych paneli?
7. Które działania i informacje pozostają widoczne, a które są dostępne w szczegółach lub menu?
8. D9 zastępuje D5–D8: nie ma rozpoczynania ani anulowania sesji i nie potrzeba reguły zamykania jej po odznaczeniu ostatniego produktu.

## Rejestr decyzji

Definicje pojęć domenowych trafiają do części słownikowej `CONTEXT.md`; decyzje dotyczące ekranów i przepływu pozostają w tym planie.

### D1 — Wybrana promocja jest kontekstem planowania

- Potwierdzone przez użytkownika: produkt wybrany w promocjach nie pozostaje na liście tylko z powodu tego wyboru, jeżeli usunięto jedyny posiłek, który go potrzebował.
- Podczas ustalania jadłospisu potrzeby zakupowe wynikają z pozostałych posiłków i dostępnych zapasów. Własne dodatki są niezależnymi zamiarami zakupu.
- Usunięcie potrzeby nie usuwa zapisanych zakupów z historii.
- D10 doprecyzowuje zakres: po utworzeniu listy późniejsze zmiany posiłków nie usuwają ani nie przeliczają jej pozycji. D1 nie oznacza bieżącej synchronizacji gotowej checklisty.

### D2 — Jedna lista dotyczy jednego jadłospisu

- Użytkownik wybrał jeden jadłospis z własnymi dodatkami.
- Nie łączymy automatycznie wymagań kilku jadłospisów w jedną listę.

### D3 — Jeden aktywny jadłospis

- Użytkownik zaproponował ograniczenie do jednego aktywnego jadłospisu, aby uniknąć wielu równoległych planów.
- Aktywny jadłospis jest pojęciem domenowym odrębnym od istniejącego stanu akceptacji planu i od samego otwarcia dokumentu.
- Użytkownik potwierdził: po pomyślnym utworzeniu nowego jadłospisu poprzedni trafia do historii. Na co dzień widoczny jest aktywny plan, a historia jest schowana w menu.
- Zapisane zakupy i ugotowane posiłki pozostają zachowane. Nieudane tworzenie nowego pozostawia obecny plan aktywny.
- Użytkownik potwierdził: sukces oznacza ukończenie generowania wszystkich zaplanowanych posiłków. Samo zapisanie nowego dokumentu lub częściowe wygenerowanie nie zmienia aktywnego planu.
- Podczas generowania nadal dostępny jest poprzedni aktywny jadłospis i jego lista zakupów. Przerwane generowanie można wznowić bez utraty obecnego planu.
- Przenoszenie nieodhaczonych własnych dodatków rozstrzygnięto w D4. Zgodnie z D9 odhaczenia nie wstrzymują aktywacji nowego planu.

### D4 — Niezrealizowane własne dodatki przechodzą na nową listę

- Użytkownik potwierdził: nieodhaczone własne dodatki automatycznie przechodzą na listę nowego aktywnego jadłospisu.
- Nie kopiujemy kupionych produktów i nie tworzymy duplikatów przy ponowieniu lub ponownym otwarciu listy.
- Zmiana jadłospisu nie stanowi ponownego złożenia tego samego zamiaru zakupu.
- D9 usuwa etap koszyka i osobne potwierdzenie zakupu. Na nową listę przenosimy nieodhaczone dodatki; odhaczone pozostają przy poprzednim planie. Zasady łączenia niezależnie wpisanych podobnych produktów pozostają otwarte.

### D5–D8 — Zastąpione przez D9

Wcześniejsze ustalenia wprowadzały koszyk, potwierdzanie zakupów, wstrzymywanie aktywacji nowego planu oraz rozpoczynanie i anulowanie sesji. Użytkownik odrzucił ten model jako zbędną komplikację. Nie obowiązują i nie należy ich wdrażać.

### D9 — Zwykła checklista bez sesji zakupów

- Użytkownik zdecydował, że sesja zakupów jest zbędną komplikacją; użytkownik ma po prostu odhaczać produkty.
- Lista zapisuje odhaczenia i pozwala je cofać. Nie wymaga rozpoczynania, kończenia ani anulowania zakupów.
- Nie tworzymy sesji przy pierwszym odhaczeniu i nie blokujemy nowego jadłospisu z powodu zaznaczonych produktów.
- Obowiązują D1–D4: promocje jako kontekst planowania, lista jednego planu z dodatkami, jeden aktywny jadłospis i przenoszenie nieodhaczonych dodatków.
- Samo odhaczenie nadal nie zmienia lodówki. Sposób udostępnienia osobnej czynności dodania do lodówki pozostaje do ustalenia.
- Istniejące historyczne zakupy i ugotowane posiłki pozostają zachowane; odhaczeń nie przekształcamy automatycznie w historyczne fakty zakupowe.

### D10 — Lista po ustaleniu jadłospisu pozostaje stała

- Użytkownik zdecydował: lista ma powstać po ustaleniu jadłospisu; późniejsze zmiany nie powinny wprowadzać zamieszania na liście.
- Tworzymy checklistę według posiłków, porcji i zapasów z momentu jej utworzenia.
- Późniejsze zmiany jadłospisu, porcji i zapasów nie dodają ani nie usuwają produktów, nie zmieniają ilości i nie resetują odhaczeń.
- Zachowane pozostają odhaczanie i odznaczanie oraz własne dodatki. Ręczną korektę rozstrzygnięto w D12.
- D10 zastępuje propozycję automatycznej aktualizacji oraz cofania odhaczenia po zmianie ilości; użytkownik nie zaakceptował tej propozycji.
- D10 doprecyzowuje D1: zależność od aktualnych posiłków obowiązuje przy tworzeniu listy, a nie jako automatyczna synchronizacja późniejszych zmian.
- Moment utworzenia listy rozstrzygnięto w D11. Nie zatwierdzono ponownego tworzenia ani przeliczania istniejącej listy.

### D11 — Jawne utworzenie listy w jadłospisie

- Użytkownik potwierdził przycisk „Utwórz listę zakupów” w jadłospisie: najpierw ustala posiłki, potem świadomie tworzy listę.
- Po utworzeniu ten sam przycisk prowadzi do istniejącej listy; nie tworzy kolejnej i nie przelicza zapisanej.
- Ponowne otwarcie lub ponowienie tej samej czynności zachowuje jedną listę oraz jej produkty, ilości i odhaczenia.
- Aktywacja gotowego jadłospisu i jawne utworzenie jego listy to odrębne czynności. Nie tworzymy listy automatycznie tylko dlatego, że zakończyło się generowanie posiłków.

### D12 — Ręczna korekta gotowej listy

- Użytkownik potwierdził możliwość ręcznej poprawy ilości i usuwania produktów; po tym ustaleniu zlecił wdrożenie.
- Dotknięcie produktu otwiera prosty formularz nazwy, ilości i jednostki oraz akcję usunięcia.
- Ręczna zmiana dotyczy tylko listy; nie modyfikuje jadłospisu ani pozostałych pozycji. Edycja zachowuje stan odhaczenia.

## Wdrożenie lokalne — 8 grudnia 2026

- Główna trasa `/ShoppingList` korzysta ze wspólnej checklisty. Ekran zawiera nagłówek, datę, licznik, produkty, zwijane odhaczone pozycje i jedną akcję dodawania. Przycisk dodawania oraz komunikat cofnięcia znajdują się w zwykłym układzie strony pod listą; nie przykrywają treści ani stopki. Historia i powrót do jadłospisu są w menu. Nie ma paneli promocji, cen ani sesji zakupów.
- Przycisk w jadłospisie jawnie tworzy zapisaną listę. Znacznik `shopping.frozen` zachowuje produkty, ilości, własne dodatki i odhaczenia przy późniejszych zmianach przepisów, porcji i zapasów. Istniejące zapisane checklisty zachowują swoje odhaczenia przy utrwaleniu.
- Osobne polecenia checklisty obsługują dodawanie, edycję, usuwanie i odhaczanie. Serwer sprawdza właściciela, wersję i tożsamość żądania. Klient zapisuje oczekujące polecenia dla konta i planu, wysyła je kolejno i zachowuje wybory przy konflikcie lub utracie odpowiedzi.
- Migracja V36 tworzy `meal_plan_workspace`: jeden wskaźnik aktywnego planu i jeden przygotowywanego planu na użytkownika. Niepełny nowy plan nie zastępuje aktywnego. Ukończenie generowania przełącza aktywny plan; poprzednie dokumenty pozostają w historii. Kolejne rozpoczęcie prowadzi do istniejącego przygotowywanego planu zamiast mnożyć nieukończone plany.
- Nowa lista przejmuje nieodhaczone własne dodatki z poprzedniej zapisanej checklisty. Przenoszone pozycje zachowują tożsamość. Pierwsza lista może przejąć dotychczasowe ręczne dodatki.
- Świadome dodanie składników z biblioteki przepisu zapisuje je jako własne dodatki na aktywnej utrwalonej liście. Bez takiej listy pozostaje dostępna prosta lista ręczna.
- Historyczne zakupy pozostają dostępne do odczytu. Odhaczenia nie zmieniają lodówki i nie stają się zapisami zakupów. Osobny nowy przepływ dodawania odhaczonych produktów do lodówki pozostaje poza ustalonym zakresem.

## Weryfikacja wdrożenia

- 258 testów jednostkowych frontendu przeszło, w tym ręczna edycja, cofnięcie odhaczenia, serializacja zapisów, odtworzenie żądania po utracie odpowiedzi i jawne ponowienie konfliktu.
- 79 testów backendu z `WeekCycleIntegrationTest`, `MealPlanIntegrationTest`, `WeeklyPlannerIntegrationTest` i `DatabaseMigrationIT` przeszło. Obejmują stałą zawartość listy po edycji posiłku i zapasów, jednego aktywnego planu, niepełną generację, przenoszenie dodatków, odtwarzanie żądań, zapis przez HTTP i migracje rzeczywistego PostgreSQL.
- Standardowy zestaw przeglądarkowy: 50 testów przeszło; 22 scenariusze wymagające osobnego środowiska lub trybu nagrywania były pominięte zgodnie z konfiguracją. Scenariusze listy i jadłospisu odzwierciedlają tworzenie checklisty, zwykłe odhaczanie i brak paneli cen oraz sesji.
- Trzy testy przeglądarkowe z rzeczywistym API i izolowaną bazą przeszły przy szerokościach 320, 390 i 1440 px. Sprawdzono tworzenie, edycję, dodawanie, odhaczanie, utratę odpowiedzi po zapisaniu na serwerze, przeładowanie, brak sesji zakupów, niezmienność po edycji przepisu i usunięcie produktu. Sprawdzono brak poziomego przewijania i obejrzano mobilny zrzut ekranu.
- Typecheck, kompilacja produkcyjna i sprawdzenie nieużywanego kodu przeszły. Lint nie zgłasza błędów; pozostaje istniejące ostrzeżenie Fast Refresh w `visual-check.tsx`.
