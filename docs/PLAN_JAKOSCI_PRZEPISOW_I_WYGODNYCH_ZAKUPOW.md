# Jakość przepisów i wygodniejsze zakupy — ustalenia projektowe

Data rozpoczęcia: 9 grudnia 2026 r.
Status: uzgodniony zakres wdrożony lokalnie 9 grudnia 2026 r.; bez publikacji produkcyjnej. Decyzje D1–D11 zachowano poniżej, a rzeczywiste zachowanie i wyniki weryfikacji opisano w sekcji wdrożenia.

## Cel i wybrany zakres

Użytkownik wybrał do dopracowania pierwszych pięć usprawnień z przeglądu produktu:

1. Sprawdzanie spójności przepisu.
2. Sensowne przeliczanie porcji.
3. Rozróżnienie ilości potrzebnej do dań i ilości kupowanej w opakowaniach.
4. Krótkie sprawdzenie niepewnych ilości przed utworzeniem listy.
5. Powiązanie pozycji zakupów z daniami oraz pomoc przy braku produktu w sklepie.
6. Dodawanie zapisanych przepisów do jadłospisu, także na początku jego układania, oraz zapisywanie przepisów z jadłospisu w bibliotece, ze wspólnym formatem treści przepisu.

Celem jest łatwiejsze układanie posiłków i kupowanie produktów oraz mniej problemów podczas przygotowywania dań. Wybór zakresu oznacza rozpoczęcie projektowania; nie rozstrzyga zachowania poszczególnych funkcji.

## Obowiązujące wcześniejsze ustalenia

Źródła: [słownik domenowy](../CONTEXT.md) i [aktualny plan listy zakupów](PLAN_UPROSZCZENIA_LISTY_ZAKUPOW.md), zwłaszcza D9–D12.

- Lista jest prostą checklistą jednego aktywnego jadłospisu z własnymi dodatkami.
- Użytkownik jawnie tworzy listę po ustaleniu posiłków.
- Po utworzeniu listy późniejsze zmiany posiłków, porcji i zapasów nie zmieniają jej zawartości, ilości ani odhaczeń automatycznie.
- Ręczna korekta zapisanej listy pozostaje dostępna i nie zmienia jadłospisu.
- Odhaczenie produktu nie zmienia zapasów i nie rozpoczyna sesji zakupów.
- Niepewna ilość zapasu nie jest potwierdzoną dostępną ilością.
- Edycja przepisu w jadłospisie nie zmienia przepisu w bibliotece.

Nowe propozycje należy porównywać z tymi zasadami. Ewentualna zmiana zasady wymaga wyraźnego rozstrzygnięcia w rozmowie.

## Punkt wyjścia sprawdzony w kodzie

- `GeneratedRecipeValidator` sprawdza m.in. porcje, obsługiwane jednostki, część ograniczeń dietetycznych, nielubiane składniki i zadany limit czasu. Nie zawiera pełnej kontroli zgodności składników z instrukcjami.
- `MealPlanGenerationService` ponawia odrzuconą odpowiedź w pętli do trzech prób. Nie jest to dowód wdrożenia naprawy konkretnego błędu spójności instrukcji.
- `GeminiService` ma dodatkowe ponowienia żądań przy problemach z połączeniem, odpowiedziach 429 i 5xx oraz możliwość użycia modelu zapasowego. Obecne pętle nie ustanawiają jednego wspólnego budżetu żądań generowania i naprawy dania.
- `RecipeGenerationQuotaService` rozlicza logiczną operację generowania, a nie każde wywołanie dostawcy. Limit przepisów użytkownika i liczba żądań do dostawcy AI są odrębnymi ograniczeniami.
- `scalePlanRecipe` proporcjonalnie skaluje ilości składników; nie dostosowuje instrukcji ani nie rozstrzyga wykonalności ułamkowych sztuk.
- `ShoppingChecklistView` pokazuje ilość i oznaczenie potrzeby sprawdzenia, ale nie prezentuje rozpisania na dania ani rekomendowanych opakowań.
- Pozycje listy mają `slotIds`, a starszy przepływ rewizji obsługuje podmianę składnika. Dostępność tych danych i operacji nie potwierdza gotowego przepływu zamienników w uproszczonym jadłospisie.
- Backend używa `RecipeDto` także w posiłkach jadłospisu. Frontend ma osobne typy `RecipeData` w `RecipePage.tsx` i `PlanRecipe` w `mealPlans.ts`: różnią się m.in. wymaganiem liczby porcji, typem ilości składnika i obecnością wartości odżywczych. Wspólny backendowy DTO nie oznacza jeszcze jednego formatu używanego w całym przepływie.
- Biblioteka ma operację zapisu `addRecipe`; zapis jest prywatny i odrzuca istniejącą nazwę przepisu danego użytkownika w tym samym języku. Uproszczony jadłospis ma edycję i zamianę dania, ale nie ma gotowego wyboru z biblioteki ani zapisu do biblioteki w `SimplePlanMeals`.

## Rejestr nowych decyzji

### D1 — Automatyczna naprawa jednoznacznego błędu nowego przepisu AI

- Użytkownik wybrał wariant A: wykryty jednoznaczny błąd spójności nowego przepisu AI uruchamia automatyczną próbę naprawy przed pokazaniem przepisu.
- Naprawiona odpowiedź podlega ponownej kontroli. Samo otrzymanie odpowiedzi z poprawką nie oznacza poprawności przepisu.
- Przykład objęty decyzją: instrukcja wymaga kurczaka, którego nie ma na liście składników.
- Granice naprawy określa D2, wspólny budżet wywołań D3, obsługę niepewnych podejrzeń D4, a ręczną edycję D5. Obsługa wcześniej zapisanych przepisów poza edycją oraz pozostałe kwestie wymienione w D3 pozostają otwarte.

### D2 — Naprawa zachowuje danie i główne składniki

- Użytkownik wybrał wariant A: naprawa zachowuje tożsamość dania i jego główne składniki; może poprawić błędne kroki, brakujące szczegóły lub ilości.
- Jeżeli nie da się naprawić przepisu w tych granicach, naprawa kończy się niepowodzeniem. Zastąpienie dania pozostaje odrębną akcją „Zamień”.
- Dieta i jawne wymagania użytkownika nadal obowiązują; ta decyzja nie zezwala na ich rozluźnianie.

### D3 — Ograniczony koszt ponowień

- Użytkownik wskazał, że ponowień nie może być dużo, ponieważ zużywają limity.
- Użytkownik potwierdził wspólny limit maksymalnie dwóch wywołań dostawcy AI na jedną operację wygenerowania dania: pierwsze generowanie oraz najwyżej jedna naprawa albo ponowienie po błędzie technicznym.
- Wywołanie modelu zapasowego korzysta z tego samego budżetu. Nie ma osobnej puli prób na generowanie, naprawę, ponowienie techniczne lub model zapasowy.
- Jeżeli drugie wywołanie nie daje poprawnego przepisu, automat się zatrzymuje.
- Nowa kontrola nie może dokładać niezależnej pętli napraw do obecnych pętli generowania i ponawiania żądań.
- Osobno pozostają do ustalenia sposób prezentacji niepowodzenia, ewentualny limit całego jadłospisu, rozliczanie limitu przepisów użytkownika oraz zasady jawnego ponowienia przez użytkownika.

### D4 — Ostrzeżenie przy niepewnym podejrzeniu błędu

- Użytkownik wybrał wariant A: niepewne podejrzenie błędu powoduje pokazanie przepisu z konkretnym ostrzeżeniem, np. „Sprawdź ilość chili”.
- Samo takie podejrzenie nie uruchamia automatycznej zmiany przepisu ani dodatkowego wywołania AI.
- Jednoznaczne błędy nowych przepisów AI nadal podlegają automatycznej naprawie zgodnie z D1–D3.
- Reguły odróżniania jednoznacznego błędu od niepewnego podejrzenia wymagają dalszego dopracowania. Sama nietypowa ilość składnika nie jest dowodem błędu.

### D5 — Ręczna korekta jednoznacznego błędu przy edycji

- Użytkownik wybrał wariant A: jednoznaczny błąd spójności wykryty podczas ręcznej edycji przepisu w jadłospisie jest wskazywany konkretnym komunikatem i wymaga poprawki przed zapisaniem.
- Użytkownik poprawia przepis ręcznie; wykrycie problemu nie uruchamia automatycznego wywołania AI.
- Niepewne podejrzenia pozostają ostrzeżeniami zgodnie z D4.

### D6 — Proporcjonalne skalowanie i zwykłe ilości na zakupach

- Użytkownik wybrał wariant A: podczas zmiany porcji zachowujemy proporcje przepisu zamiast automatycznie dostosowywać danie do pełnych sztuk składników.
- W przepisie ułamki mogą być pokazywane czytelnie, np. „1½ jajka”.
- Użytkownik doprecyzował: „a zakupy niech normalnie ilości pokazują”. Lista ma nadal przedstawiać zwykłe ilości produktów.
- W kolejnym pytaniu użytkownik potwierdził zachowanie zwykłej ilości na głównej liście i opcjonalną informację o opakowaniach w szczegółach (D7). Liczba opakowań nie zastępuje ilości zapotrzebowania.

### D7 — Opakowania jako podpowiedź w szczegółach pozycji

- Użytkownik wybrał wariant A: główna lista pokazuje zwykłą potrzebną ilość, np. „Jogurt — 650 g”.
- Po otwarciu szczegółów pozycji można dodatkowo pokazać podpowiedź, np. „2 opakowania po 400 g”, jeśli wielkość opakowania jest znana.
- Podpowiedź nie zmienia zapisanej ilości produktu, przepisu ani odhaczeń.
- Źródło wielkości opakowania oraz obsługę braku tej informacji określa D8.

### D8 — Podpowiedź opakowań wyłącznie przy potwierdzonych danych

- Użytkownik wybrał wariant A: wielkość opakowania pochodzi z potwierdzonych danych konkretnego produktu lub oferty.
- Gdy danych brakuje, pokazujemy wyłącznie potrzebną ilość, bez podpowiedzi liczby opakowań.
- W tym zakresie nie dodajemy formularza ręcznego podawania wielkości opakowania ani nie zgadujemy jej przez AI.

### D9 — Opcjonalny przegląd niepewnych zapasów

- Użytkownik wybrał wariant A: przegląd niepewnych ilości przed utworzeniem listy można pominąć.
- Lista może powstać bez rozstrzygnięcia wszystkich niepewnych pozycji; zachowują one oznaczenie „Sprawdź ilość”.
- Pominięcie przeglądu nie jest potwierdzeniem dostępności zapasu.
- Dokładny zapis ilości nierozstrzygniętej pozycji pozostaje otwarty. Wpływ odpowiedzi na zapasy określa D10.

### D10 — Potwierdzenie zapasu dotyczy tylko przygotowywanej listy

- Użytkownik wybrał wariant A: odpowiedź „Mam wystarczająco” rozstrzyga potrzebę zakupu tylko dla przygotowywanej listy.
- Nie wymagamy ważenia całego zapasu i nie dopisujemy domniemanej dokładnej ilości do lodówki.
- Potwierdzenie nie zmienia ilości w lodówce. Przy kolejnym planie niepewny zapas może ponownie wymagać sprawdzenia.

### D11 — Biblioteka i jadłospis korzystają z jednego formatu przepisu

- Użytkownik dodał możliwość wyboru zapisanych przepisów na początku układania jadłospisu oraz zapisywania przepisów z jadłospisu w bibliotece.
- Treść przepisu ma mieć jeden wspólny format, niezależnie od pochodzenia i miejsca użycia. Przenoszenie pomiędzy biblioteką a jadłospisem ma zachowywać dane przepisu.
- Wspólny format nie znosi wcześniejszej zasady niezależnej edycji: zmiana przepisu w jadłospisie nie zmienia automatycznie przepisu w bibliotece.
- Wybór już zapisanego przepisu i zapis przepisu z jadłospisu nie wymagają generowania przez AI.

## Roboczy projekt przepływu biblioteki i jadłospisu

Poniższe szczegóły są rekomendacjami wdrożeniowymi po zakończeniu pytań, a nie dodatkowymi odpowiedziami użytkownika.

### Dodawanie z biblioteki

- Na początku planowania dostępna akcja „Dodaj zapisany przepis”: wyszukanie przepisu, podgląd, wybór dnia, rodzaju posiłku i liczby porcji.
- Wybrane dania zajmują wskazane miejsca przed uruchomieniem generowania. AI uzupełnia tylko pozostałe miejsca; nie zastępuje ręcznie wybranych przepisów.
- Możliwość wyboru z biblioteki pozostaje dostępna również podczas późniejszej edycji jadłospisu. Zastąpienie zajętego miejsca wymaga świadomego wyboru.
- Do jadłospisu trafia kopia treści przepisu. Aktualizacja lub usunięcie wersji bibliotecznej nie zmienia już zaplanowanych dań.
- Sprawdzamy zgodność z obowiązującymi ograniczeniami i poprawność danych; nie uruchamiamy automatycznej generacji AI tylko dlatego, że przepis pochodzi z biblioteki.
- Dodanie dania po utworzeniu listy nie przelicza zapisanej checklisty, zgodnie z jej dotychczasowymi zasadami.

### Zapisywanie z jadłospisu

- W szczegółach dania dostępna akcja „Zapisz w moich przepisach”. Zapis dotyczy bieżącej zapisanej wersji dania, z uwzględnieniem ręcznych zmian.
- Domyślnie zapisujemy wersję dla liczby porcji widocznej w danym posiłku: ilości i bazowa liczba porcji muszą sobie odpowiadać. Nie skalujemy składników drugi raz podczas późniejszego otwierania.
- Zapis jest prywatny, zgodnie z obecnym zachowaniem biblioteki. Nie nadpisuje po cichu przepisu, z którego pochodziło danie.
- Ponowienie tego samego zapisu nie tworzy duplikatu. Istniejący przepis o tej samej nazwie wymaga obsługi konfliktu, a nie zgubienia zmian lub automatycznego nadpisania.

### Wspólna treść i dane właściwe dla miejsca użycia

| Część | Zalecany zakres |
|---|---|
| Wspólna treść przepisu | Nazwa, opis, język, czas przygotowania, bazowa liczba porcji, składniki z liczbowymi ilościami i jednostkami, instrukcje, opcjonalne wartości odżywcze |
| Dane biblioteki | Identyfikator zapisanego przepisu, właściciel, widoczność i uprawnienia |
| Dane jadłospisu | Dzień, rodzaj posiłku, planowana liczba porcji, stan dania i ewentualne pochodzenie z biblioteki |

- Jeden kontrakt treści i zgodne reguły walidacji mają być używane przez generator, bibliotekę, jadłospis, edytor, podgląd oraz agregowanie zakupów. Reguły zależne od operacji, np. limit czasu wybranego posiłku, pozostają kontekstowe.
- Pola formularza mogą chwilowo zawierać tekst, ale zapisany przepis ma jednoznaczne typy. Nie utrwalamy równoległych wariantów tej samej treści, np. `title` i `name` jako osobnych nazw dania.
- Wartości odżywcze, jeśli istnieją, nie mogą znikać przy przejściu między biblioteką i jadłospisem. Przy skalowaniu lub zmianie składników trzeba zachować jednoznaczne znaczenie tych wartości; nie przedstawiać nieaktualnych danych jako przeliczonych.
- Starsze zapisane przepisy i jadłospisy wymagają zgodnego odczytu. Brakującej lub nieznanej wartości nie zastępujemy po cichu wymyśloną liczbą.

## Zalecana kolejność wdrożenia

1. Ujednolicić kontrakt treści przepisu i odczyt starszych danych, zachowując niezależne kopie w jadłospisach.
2. Udostępnić przepływ biblioteka → jadłospis i jadłospis → biblioteka, z poprawną obsługą porcji oraz ponowień zapisu.
3. Rozszerzyć kontrolę spójności i ustanowić wspólny budżet dwóch wywołań AI zgodnie z D1–D5.
4. Dopracować skalowanie i opcjonalny przegląd zapasów zgodnie z D6, D9 i D10.
5. Dodać szczegóły produktu: znane opakowania, powiązane dania i pomoc przy braku składnika, bez automatycznych zmian gotowej listy.

## Kryteria sprawdzenia nowego zakresu

- Wybrany zapisany przepis pozostaje w swoim miejscu po uzupełnieniu pozostałych dań przez AI; sam wybór nie zużywa wywołania generowania.
- Zapis dania z jadłospisu i ponowne dodanie go z biblioteki zachowują składniki, instrukcje, język, bazowe porcje oraz istniejące wartości odżywcze bez podwójnego skalowania.
- Edycja kopii w jadłospisie nie zmienia biblioteki; edycja lub usunięcie wersji bibliotecznej nie zmienia istniejącego jadłospisu.
- Ponowienie zapisu po utracie odpowiedzi nie tworzy kolejnego przepisu; konflikt nazwy nie nadpisuje istniejącej treści.
- Przenoszenie przepisów nie zmienia utrwalonej listy zakupów ani odhaczeń. Starsze zapisane dane pozostają czytelne.

## Szczegóły pozostawione po sesji projektowej

Użytkownik zakończył pytania; poniższe punkty nie stanowią oczekujących pytań ani zatwierdzonych dodatkowych wymagań.

- Zakres i pewność kontroli spójności; zachowanie po nieudanej naprawie.
- Wpływ większej lub mniejszej liczby porcji na instrukcje i sposób przygotowania.
- Wybór konkretnego produktu, gdy dostępne są różne potwierdzone opakowania, oraz sposób prezentacji warunków promocji.
- Dokładna ilość pokazywana przy nierozstrzygniętym zapasie oraz obsługa odpowiedzi „Mam część” lub „Nie mam”.
- Ilości przypisane do dań oraz zachowanie tych powiązań po zmianie jadłospisu.
- Zakres zamiennika, podgląd zmienionej instrukcji i zgodność ze stałą listą zakupów.
- Szczegóły obsługi istniejących nazw i różnych wersji przepisu przy zapisie do biblioteki.


## Wdrożenie lokalne — 9 grudnia 2026

### Wspólny przepis i biblioteka

- `RecipeContent` w `frontend/recipeai/src/lib/recipe.ts` jest wspólną strukturą treści używaną przez jadłospis i czytnik biblioteki. Elastyczne wartości dawnych przepisów pozostają obsługiwane na granicy starego czytnika; nowe operacje używają liczbowych ilości. Backend nadal używa jednego `RecipeDto`.
- Na początku układania tygodnia można wyszukać własne zapisane przepisy i przypisać je do dnia, rodzaju posiłku i liczby porcji. Serwer sprawdza poprawność wyborów i zapisuje je przed uruchomieniem generowania. Wybrane dania są chronione przed automatycznym zastąpieniem; AI uzupełnia pozostałe miejsca.
- Wybór przed utworzeniem planu obsługuje zaznaczanie kilku przepisów i wspólne dodanie. Limit odpowiada liczbie jeszcze wolnych posiłków w wybranym zakresie dni i rodzajów posiłków. Po osiągnięciu limitu można odznaczyć wybrane przepisy; kolejne są zablokowane. Dodana grupa trafia kolejno do różnych wolnych miejsc, a datę, rodzaj posiłku i porcje nadal można zmienić przed rozpoczęciem planowania.
- Kliknięcie nazwy otwiera podgląd ze składnikami, ilościami i instrukcjami bez dodatkowego pobierania lub generowania treści. Powrót z podglądu, wyszukiwanie i zmiana strony zachowują zaznaczenia. Przepisy trafiają do formularza dopiero po kliknięciu wspólnego przycisku dodawania.
- Rozszerzony wybór sprawdzono przy 320, 390 i 1440 px, łącznie z limitem, wolnymi miejscami po wcześniejszym dodaniu, podglądem, Escape, wyszukiwaniem i stronicowaniem. Po tej zmianie przeszło 266 testów frontendu, 59 standardowych scenariuszy przeglądarkowych (23 warunkowo pominięto) oraz cztery scenariusze z rzeczywistym API. Typy, lint zmienionych plików i kompilacja produkcyjna przechodzą; obejrzano mobilny widok listy i podglądu.
- Przy posiłku działa także „Z moich przepisów”. Zastąpienie istniejącego dania wymaga potwierdzenia. Przepis staje się niezależną kopią w jadłospisie.
- W szczegółach dania działa „Zapisz w moich przepisach”, z możliwością zmiany nazwy. Zapis jest prywatny, zachowuje treść i istniejące wartości odżywcze oraz odpowiada widocznej liczbie porcji. Konflikt nazwy nie nadpisuje istniejącego przepisu.
- Wyszukiwanie biblioteki jest stronicowane i ograniczone do przepisów bieżącego użytkownika. Import oraz eksport mają wersjonowanie i tożsamość żądania; ponowienie zapisu nie tworzy duplikatu. Te działania nie wywołują AI.

### Spójność i budżet AI

- `RecipeConsistency` wykonuje lokalne kontrole znanych nazw składników w instrukcjach i na liście składników. Jednoznacznie wykryty brak składnika odrzuca odpowiedź AI, a podczas ręcznej edycji wymaga poprawki. Niepewne ilości wybranych przypraw i brak temperatury w rozpoznanej instrukcji pieczenia powodują ostrzeżenia.
- Naprawa błędu treści zachowuje nazwę i wymienione składniki dania; dostaje konkretny komunikat o błędzie i poprzednią odpowiedź. Kandydat niespełniający wymagań planowania, np. pomijający wybraną promocję, może zostać odrzucony i wygenerowany ponownie z zachowaniem wymagań użytkownika. Oba przypadki korzystają z jednego budżetu.
- `AiRequestBudget` obejmuje faktyczne żądania HTTP: generowanie, naprawę, ponowienie techniczne oraz model zapasowy. W jadłospisie licznik jest zapisywany przed żądaniem w rezerwacji generowania; migracja V37 dodaje `provider_attempts`. Zwolnienie rezerwacji ani wznowienie tej samej operacji nie zeruje licznika. Limit wynosi dwa wywołania.
- Bezpośrednie generowanie przepisów korzysta również z limitu dwóch wywołań w ramach żądania. Licznik limitu przepisów użytkownika pozostaje odrębny od liczby wywołań dostawcy.
- Kontrole są konserwatywnymi regułami dla rozpoznawanych przypadków, nie pełnym semantycznym sprawdzeniem każdego dania. Ostrzeżenia nie uruchamiają dodatkowej oceny AI.

### Porcje

- Skalowanie zachowuje proporcje, także dla składników liczonych na sztuki; nie zaokrągla ich do całych produktów. Przepis pokazuje czytelne ułamki, a zakupy zwykły zapis liczbowy.
- Rozpoznane liczbowe odniesienia do ilości składników w instrukcjach są skalowane razem ze składnikami, także w zapisach takich jak „3 jajka”. Czas gotowania i temperatura nie są mnożone. Przy innej liczbie porcji widoczna jest wskazówka dotycząca przygotowania partiami.
- Proporcjonalne przenoszenie zachowuje istniejące wartości odżywcze; nie generuje nowych szacunków. Ręczna zmiana składu usuwa odziedziczone niezmienione szacunki, gdy przestały odpowiadać składnikom.

### Sprawdzanie zapasów i szczegóły zakupów

- Przed utworzeniem listy serwer przygotowuje podgląd aktualnych potrzeb i niepewnych ilości. Przegląd można pominąć; pominięte pozycje zachowują oznaczenie do sprawdzenia i nie są uznawane za dostępny zapas.
- „Mam wystarczająco” usuwa potrzebę zakupu tylko dla przygotowywanej listy. „Muszę dokupić” pozwala podać dodatnią ilość w zgodnej jednostce. Żadna odpowiedź nie zmienia lodówki. Przy stosowaniu odpowiedzi serwer sprawdza wersję planu i odcisk zapasów, żeby nie zatwierdzić nieaktualnego przeglądu.
- Główna lista nadal pokazuje potrzebną ilość. Szczegóły pozycji zawierają utrwalone nazwy dań, daty i ilości wymagane przez dania z chwili utworzenia listy oraz znaną ilość pokrytą zapasami. Link prowadzi do odpowiedniego dnia i posiłku.
- Podpowiedź opakowania pochodzi wyłącznie z potwierdzonej oferty zgodnego produktu i jednostki. Pokazuje rozmiar, liczbę opakowań, nadwyżkę i dane źródłowe. Nie zmienia ilości na liście i nie obiecuje ceny promocyjnej. Brak danych, niepewna ilość albo produkt na wagę nie powodują zgadywania opakowania. Wygasła oferta jest oznaczana.
- Ręczna korekta ilości może przeliczyć podpowiedź z zachowanej wielkości tego samego opakowania; nie pobiera przy tym nowych ofert ani nie zmienia innych pozycji. Zmiana produktu lub niezgodna jednostka usuwa niepasującą podpowiedź.
- „Brak produktu w sklepie?” pozwala wybrać jeden nadal powiązany planowany posiłek i przygotować podgląd zamiany składnika, ilości i instrukcji. Zastosowanie wymaga osobnego kliknięcia. Zapisana lista pozostaje stała i wymaga ewentualnej ręcznej korekty. Ugotowane dania oraz posiłki, które przestały używać danego składnika, nie są oferowane do tej zamiany.
- Starsze listy pozostają czytelne. Jeśli nie mają historycznego rozpisania ilości na dania, interfejs nie wymyśla tych wartości. Nowe opcjonalne pola nie są dopisywane do pustych treści żądań, aby zachować zgodność dotychczasowych tożsamości ponowień.

## Weryfikacja wdrożenia

- Pełny zestaw backendu: 314 testów przeszło, 8 testów warunkowych pominięto, bez błędów. Wykonano cztery testy migracji na rzeczywistym PostgreSQL, również z nową migracją V37.
- Frontend: 264 testy w 40 plikach przeszło. Obejmują wybór przepisu przed generowaniem, zapis z jadłospisu, skalowanie, przegląd i pominięcie zapasów, szczegóły opakowań oraz dotychczasową kolejkę checklisty.
- Testy HTTP dostawcy AI potwierdzają, że ponowienia i model zapasowy nie przekraczają dwóch rzeczywistych żądań. Test trwałej rezerwacji potwierdza, że zwolnienie i wznowienie nie zerują licznika.
- Test przeglądarkowy z rzeczywistym API i izolowaną bazą sprawdza checklistę przy 320, 390 i 1440 px, utratę odpowiedzi, odtworzenie odhaczeń i stałość listy po edycji dania. Dodatkowy scenariusz przechodzi przez zmianę porcji, zapis do biblioteki, wybór zapisanego przepisu w nowym planie oraz potwierdzenie niepewnego zapasu. Potwierdza zachowanie wartości odżywczych, brak podwójnego skalowania, brak zmiany lodówki i brak dodatkowych wywołań AI. Obejrzano mobilne zrzuty ekranu formularza i przeglądu zapasów.
- Typecheck, kompilacja produkcyjna i sprawdzenie nieużywanego kodu frontendu przeszły. Lint pozostawia istniejące ostrzeżenie Fast Refresh w `visual-check.tsx`, bez błędów.
- Testy backendu uruchomiono w izolowanym katalogu wynikowym `/private/tmp/recipeai-push-verification-build`, ponieważ w standardowym katalogu kompilacji odtwarzały się zduplikowane pliki z dopiskiem „2.class”. Nie zmieniano z tego powodu źródłowej konfiguracji projektu.
- Nie wykonywano publikacji produkcyjnej ani płatnego generowania podczas testów; odpowiedzi dostawcy AI były kontrolowane w testach.

## Przygotowanie publikacji zmian

Zmiany połączono z aktualnym `origin/develop` opartym na `e45b558`, zachowując nowszą weryfikację aktualności promocji, wybór ofert i konfigurację ich dostępności. Na połączonej wersji powtórzono pełny backend, testy frontendu, kontrolę typów, build, lint oraz cztery scenariusze przeglądarkowe. Lokalnego katalogu z wcześniejszymi niezacommitowanymi zmianami nie resetowano.

## Korekta po sprawdzeniu CI na PR #107

Pierwsza weryfikacja lokalna nie obejmowała backendowego `unusedJava` ani pełnego zestawu Playwright z atrapami API. CI uruchomione zdarzeniem `pull_request` na commicie `610c249` wykryło nieużywany import oraz pięć błędów scenariuszy przeglądarkowych. PR scalono o 11:01:00 UTC, przed zakończeniem tego przebiegu o 11:01:28 UTC. Przyczyny ustawień pozwalających na taki merge nie ustalono, ponieważ integracja nie udostępnia odczytu ochrony gałęzi.

Usunięto import `HttpStatus`, dodano do atrap odpowiedź podglądu zapasów i uwzględniono opcjonalny przegląd w scenariuszu promocji. Test sprawdza, że podgląd nie tworzy listy, a pominięcie przeglądu tworzy ją dokładnie raz. Po poprawce `unusedJava` przechodzi, pełny `npm run test:e2e` daje 50 zaliczonych testów i 23 warunkowo pominięte, a lint zmienionych scenariuszy nie zgłasza błędów. Workflow uruchamia się także po pushu na `develop`; publikacja nadal wymaga pushu do domyślnej gałęzi.

## Niestabilne potwierdzenie nawigacji po PR #108

Przebieg PR `48293611848` zakończył się sukcesem, a przebieg po merge `48295055329` wykrył inny błąd: scenariusz `compact planner, drafts and keyboard at 1440px` czekał na przycisk edycji. Frontend i workflow były identyczne w obu wersjach. Wszystkie pięć wcześniej poprawionych scenariuszy przeszło również po merge.

Scenariusz rejestrował asynchroniczne `dialog.dismiss()`, ale nie czekał na zakończenie odpowiedzi na natywne potwierdzenie. Sprawdzenie adresu nie synchronizowało operacji, bo adres jadłospisu pozostawał taki sam przez cały czas blokady nawigacji. Kolejny klik menu mógł rozpocząć się przed zamknięciem potwierdzenia i nie otworzyć menu.

W zwykłych warunkach 20 powtórzeń wadliwego scenariusza przeszło. Przy sześciokrotnym spowolnieniu CPU i opóźnieniu odpowiedzi na potwierdzenie o 250 ms błąd wystąpił w 2 z 5 prób, w tym samym miejscu co w CI. Po dodaniu wspólnego oczekiwania na klik oraz zakończenie `dismiss()` lub `accept()` wszystkie 20 prób w tych samych warunkach przeszło. Tymczasowy scenariusz i logi diagnostyczne usunięto. CI zachowuje teraz ślad pierwszej porażki, zrzuty i raport Playwright przez siedem dni; wcześniej ślad był ustawiony tylko dla ponowienia, a ponowienia nie były skonfigurowane.

Na wersji opartej na aktualnym `main` (`7db742b`) pełny zestaw Playwright po poprawce daje 50 zaliczonych testów i 23 warunkowo pominięte. Kontrola typów, lint zmienionych plików oraz parsowanie YAML workflow przechodzą.
