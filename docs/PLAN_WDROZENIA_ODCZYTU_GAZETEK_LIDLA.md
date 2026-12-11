# Plan wdrożenia odczytu gazetek Lidla

Plan dotyczy ogólnopolskich ofert spożywczych Lidla wykorzystywanych przez planer i wycenę zakupów. Pierwsze wydanie łączy natywny odczyt PDF-u z lokalnym OCR, odzyskuje poprawnie odczytane oferty wagowe i pozwala administratorowi sprawdzić przypadki niejednoznaczne. Przetwarzanie odbywa się w tle, a aplikacja odczytuje zapisany katalog. Koszt wywołań płatnego API dla tej wersji wynosi 0 zł. Osobno mierzymy czas obliczeń i przeglądu ręcznego.

## Punkt odniesienia

| Etap | Gazetka 3–6.12.2026 | Gazetka 7–9.12.2026 |
|---|---:|---:|
| Strony | 102 | 96 |
| Wykryte ceny | 334 | 336 |
| Rekordy z przypisaną nazwą | 332 | 334 |
| Rekordy zatrzymane przez flagi odczytu | 266 | 270 |
| Rekordy zatrzymane na etapie walidacji | 26 | 48 |
| Pozycje przyjęte do katalogu po usunięciu powtórzeń | 36 | 13 |

Odczytane ceny obejmują powtórzenia, ceny regularne i oferty niespożywcze. Do oceny pokrycia potrzebny jest odrębny spis ofert z obrazów stron. Bieżące punkty wejścia to skrypt Python, importer Javy, harmonogram, panel administracyjny i istniejące API ofert. [Gazetka 3–6.12](https://www.lidl.pl/l/pl/gazetki/gazetka-03-12-czw-kw49/ar/0) · [Gazetka 7–9.12](https://www.lidl.pl/l/pl/gazetki/gazetka-07-12-pon-kw50/ar/0) · [Instrukcja importera](../scripts/offers/README.md)

## 1. Dane referencyjne i testy regresji

1. Zachować dla obu grudniowych wydań identyfikator publikacji, SHA-256 PDF-u, numer i wymiary strony, pozycje pól oraz oczekiwane wyniki ręcznie sprawdzonych kart. W testach jednostkowych użyć małych fragmentów i zapisanych danych wejściowych. Pełne publiczne PDF-y pobierać do cache testowego do prób całego procesu.
2. Odtworzyć obecne wyniki z tabeli, dobierając zegar testowy do okresu wydania. Zapisać osobno ceny wykryte przez parser, dopuszczone po walidacji, powtórzenia i ceny zapisane w katalogu.
3. Dodać poniższe przypadki do testów Python i Java. Każdy test powinien wskazywać, na którym etapie pozycja została przyjęta albo zatrzymana. Wartości referencyjne pochodzą z widocznych kart w wydaniu 7–9.12.

| Przypadek | Oczekiwany wynik |
|---|---|
| Mleko dla Mikołaja, s. 4 | 1 l, 1,99 zł za opakowanie przy zakupie 6 lub wielokrotności 6, maks. 12 opakowań na kupon, daty 7–13.12. Dwa nakładające się nagłówki tekstowe nie nadpisują dat widocznych na stronie. |
| Schab wieprzowy bez kości i filet z indyka, s. 6 | Odpowiednio 9,99 zł i 19,99 zł za 1000 g, daty 7–9.12, osobny kupon i limit 3 kg dla każdej oferty. Szacunek za 600 g schabu po potwierdzeniu kuponu wynosi 5,99 zł. |
| Ziemniaki jadalne luzem, s. 37 | 0,99 zł za 1000 g, daty 7–9.12, powiązanie ze składnikiem w planerze. |
| Pomidory truskawkowe 1+1, s. 37 | Opakowanie 500 g, zestaw 2 opakowań za 15,99 zł, daty 7–9.12 i limit jednej darmowej sztuki na kupon. Wycena kompletu wykorzystuje dokładną kwotę zestawu. |
| Dodatkowe przypadki brzegowe | Cena za 100 g produktu ważonego i stałe opakowanie 100 g, dwie sekcje z różnymi datami na stronie, cena obok nazwy, cena przekreślona, dwa różne warianty tego samego składnika oraz promocja na drugi tańszy produkt. |

Punkty rozszerzenia to [testy importera Python](../scripts/offers/test_import_lidl_leaflet.py), [LidlAutomaticLeafletTest](../backendApi/src/test/java/org/jakub/backendapi/services/LidlAutomaticLeafletTest.java) i [LeafletCatalogIntegrationTest](../backendApi/src/test/java/org/jakub/backendapi/services/LeafletCatalogIntegrationTest.java).

## 2. Ceny wagowe i dopasowanie składników

1. W modelu importu rozdzielić tożsamość składnika od sposobu sprzedaży danej oferty. Cena wagowa ma podstawę w gramach, kwotę za tę podstawę i opcjonalny limit w gramach. Cena opakowania ma stałą zawartość i warunki liczone w opakowaniach. Ten sam składnik może wystąpić w obu formach.
2. Dopuszczać cenę wagową po potwierdzeniu podstawy przez kartę produktu, na przykład przez zapis ceny za 1 kg lub 100 g. Zachować nieznaną masę konkretnej paczki jako brak danych. Przy sprzecznych oznaczeniach i niepotwierdzonej jednostce kierować kartę do sprawdzenia.
3. Dodać ograniczone aliasy zaobserwowanych nazw, między innymi ziemniaków jadalnych luzem, schabu bez kości, karkówki, filetu z indyka i mleka UHT z nazwą sezonową. Przetestować również podobne, odmienne produkty. Zachować rozróżnienia między mięsem surowym, wędliną i gotowym daniem oraz między wariantami wymaganymi przez przepisy.
4. Przekazywać dane do istniejącej wyceny wagowej. Oznaczyć koszt jako szacunkowy z uwagi na rzeczywistą masę zakupu. Przekroczenie limitu może użyć jawnej ceny regularnej dla nadwyżki. Przy braku ceny regularnej planer pomija dany wariant wyceny. Aktywacja konkretnego kuponu pozostaje osobnym warunkiem uwzględnienia obniżki.
5. Zachować zgodność dotychczasowych zapisanych ofert i adaptera kart produktów. Zmiana mapowania lub sposobu sprzedaży musi przejść istniejącą walidację publikacji oraz testy wyceny koszyka.

[Parser PDF](../backendApi/src/main/resources/offers/import_lidl_leaflet.py) · [LidlAutomaticLeaflet](../backendApi/src/main/java/org/jakub/backendapi/services/LidlAutomaticLeaflet.java) · [PriceIngredientKeys](../backendApi/src/main/java/org/jakub/backendapi/services/PriceIngredientKeys.java) · [MealPlanPricingService](../backendApi/src/main/java/org/jakub/backendapi/services/MealPlanPricingService.java)

## 3. Lokalny OCR i uzgadnianie wyników

1. Dodać Tesseract z polskimi danymi językowymi do obrazów backendu. Użyć istniejącego renderowania PDF-u. W obrazie testowym sprawdzić odczyt przykładowego nagłówka i karty przez użytkownika, który uruchamia aplikację.
2. Uruchamiać OCR na stronach z niepełną lub sprzeczną datą, brakującą jednostką albo odciętymi warunkami promocji. Objąć próbą także strony spożywcze bez wykrytych cen lub bez dopasowania ceny do nazwy. Zacząć od nagłówka i pełnego obszaru karty z drobnym drukiem. W razie niepewnych granic odczytać całą stronę i powiązać tekst współrzędnymi. Hierarchia dowodu daty to karta, jednoznaczna sekcja, a potem nagłówek strony obejmujący tę kartę. Daty z metadanych wydania służą do kontroli zakresu.
3. Uzgadniać dane pole po polu. Gdy OCR uzupełni brak i fragment strony pozwala przypisać go do właściwego produktu, ponownie przepuścić kartę przez walidator. Przy dwóch wiarygodnych sprzecznych cenach, datach albo warunkach skierować kartę do administratora. Zachować dowód dla każdego uzupełnienia, w tym zdjęcie lub współrzędne fragmentu.
4. Dla 1+1 rozróżniać cenę regularną, reklamowaną cenę efektywną i dokładną kwotę pełnego zestawu. Pierwszy zakres obejmuje proste wielosztuki, obsługiwane limity, Lidl Plus i kupony z jednoznacznymi zasadami. Oferty regionalne oraz mechanizmy zależne od innego produktu, progu paragonu lub indywidualnego kuponu kierować do sprawdzenia.
5. Ograniczyć czas, liczbę renderowanych stron i równoległość OCR w jednym przebiegu. Ustalić liczby po pomiarze kontenera, z uwzględnieniem obecnego limitu 90 sekund dla procesu importu. Po przekroczeniu budżetu oznaczyć stan jako częściowy i zapisać powód. Cache rozdzielać według SHA-256 PDF-u, strony lub fragmentu oraz wersji parsera i OCR. Zmiana pliku lub konfiguracji unieważnia odpowiednie wyniki.

[Parser i renderowanie](../backendApi/src/main/resources/offers/import_lidl_leaflet.py) · [LidlLeafletImportService](../backendApi/src/main/java/org/jakub/backendapi/services/LidlLeafletImportService.java) · [Dockerfile](../backendApi/Dockerfile) · [Dockerfile.dev](../backendApi/Dockerfile.dev)

## 4. Przegląd administratora i liczniki

1. Wykorzystać istniejący panel publikacji ręcznej. Dla pozycji do sprawdzenia pokazać wydanie, numer strony, fragment karty i nagłówka, pola z PDF-u oraz OCR, pole wymagające decyzji i powód. Administrator zatwierdza lub poprawia pola i publikuje przez istniejącą walidację albo odrzuca z powodem. Zakres dostępu do podglądu jest taki sam jak dla panelu administratora.
2. Oznaczać partie według wydania i wersji pliku. Zatwierdzenia wiązać z konkretną kartą i dowodem źródłowym. Po zmianie ceny, daty, jednostki lub warunków karta ponownie podlega walidacji. Jeżeli ten sam produkt zatwierdzono ręcznie, późniejszy import powinien uzgodnić oba wpisy przed publikacją, żeby planer nie otrzymał konkurencyjnych wersji tej samej oferty.
3. Zliczać stany na rekord, a przyczyny oddzielnie. Podsumowanie pokazuje surowe wykrycia cen, kandydatów, pozycje przyjęte, do sprawdzenia, odrzucone oraz powtórzenia. Warianty cenowe pozostają oddzielnym licznikiem. Dane o uruchomieniu obejmują strony objęte OCR, czas PDF i OCR, użycie cache i wynik publikacji. Uzupełniać nowe pola w sposób zgodny ze starszymi zapisami podsumowań.

[OfferImportService](../backendApi/src/main/java/org/jakub/backendapi/services/OfferImportService.java) · [OfferImportAdmin](../frontend/recipeai/src/components/OfferImportAdmin.tsx) · [StoreOfferDto](../backendApi/src/main/java/org/jakub/backendapi/dto/StoreOfferDto.java)

## 5. Odświeżanie i publikacja katalogu

1. Użyć `LiveOfferSchedule` do okresowego sprawdzania oficjalnego źródła. Ciężki odczyt uruchamiać raz dla danej wersji pliku i konfiguracji, z możliwością ponowienia po błędzie. Współbieżne żądania dla tego samego wydania mają współdzielić przebieg. Przy wdrożeniu wieloinstancyjnym zapewnić wspólną blokadę na etap przetwarzania i publikacji.
2. Rozdzielić sprawdzenie aktualności, odczyt i zapis. Skuteczne potwierdzenie tego samego pliku może odświeżyć czas weryfikacji ofert z cache bez ponownego OCR. Ważność każdej oferty pochodzi z jej źródła i jest sprawdzana dla daty zakupów. Zachować obowiązujący limit świeżości 48 godzin. Przy błędzie źródła pozostawić zapisane ceny w granicach ich ważności i świeżości.
3. Publikować zatwierdzone pozycje transakcyjnie. Rozróżniać brak nowych pozycji, częściowy przebieg z technicznym błędem oraz kompletny i poprawny odczyt. Wersja zastępująca ten sam plik może wycofywać zastąpione pozycje po udanej walidacji. Pobranie kolejnego wydania zachowuje wciąż ważne oferty z poprzedniego, np. mleko ważne do 13.12 po zmianie gazetki 9.12. Ponowna weryfikacja starszej oferty wymaga potwierdzenia jej własnego źródła. Ceny wpisane ręcznie pozostają poza zakresem automatycznej publikacji.
4. Zachować obsługiwane wywołania API. „Pobierz promocje” korzysta z ostatniego katalogu i w razie potrzeby zgłasza odświeżenie w tle. Katalog, planer i wycena czytają ten sam wynik dla daty zakupów. Przy pierwszym odczycie lub odświeżaniu UI pokazuje odpowiedni stan i sprawdza aktualny wynik po zakończeniu zadania.

[LiveOfferSchedule](../backendApi/src/main/java/org/jakub/backendapi/config/LiveOfferSchedule.java) · [LidlPriceCatalogService](../backendApi/src/main/java/org/jakub/backendapi/services/LidlPriceCatalogService.java) · [LidlCatalogStore](../backendApi/src/main/java/org/jakub/backendapi/services/LidlCatalogStore.java) · [OfferCatalogController](../backendApi/src/main/java/org/jakub/backendapi/controllers/OfferCatalogController.java)

## 6. Pilotaż, warunki włączenia i wycofanie

1. Najpierw uruchomić nowe przetwarzanie w trybie porównawczym. Zapisuje ono wyniki przeglądu i pomiary. Użytkownicy otrzymują w tym czasie ceny z dotychczasowego importu. Porównać osobno wpływ mapowania i cen wagowych oraz wpływ OCR.
2. Wybrać strony z dwóch kolejnych wydań przed sprawdzeniem wyniku importera. Spisać wszystkie oferty na tych stronach z obszaru warzyw, owoców, mięsa, ryb i nabiału. Cel próbki to co najmniej 30 ofert, które planer potrafi wycenić, na wydanie. Jeśli jest ich mniej, rozszerzyć wybór stron. W próbie uwzględnić prostą cenę, wariant wagowy, kupon, wielosztukę i różne daty na jednej stronie. Osobno sprawdzić przypadki celowo wyłączone z automatycznej wyceny.
3. Porównać każdą opublikowaną przez próbny importer ofertę z kartą źródłową. Pokrycie liczyć jako liczbę poprawnie przyjętych unikalnych ofert podzieloną przez ręcznie spisane oferty, które planer potrafi wycenić. Kandydat skierowany do przeglądu nie zwiększa wyniku automatycznego pokrycia. Obliczyć pokrycie osobno dla każdego wydania i pokazać wyniki według kategorii.

| Warunek włączenia | Jak go sprawdzamy |
|---|---|
| Co najmniej 80% pokrycia w każdym z dwóch wydań | Porównanie z ręcznie opisanymi stronami i z dotychczasowym wynikiem na tej samej próbce. |
| Zero krytycznych pomyłek w sprawdzonej próbce | Porównanie produktu, ceny, podstawy i jednostki, dat, limitu, minimum, wielokrotności i kuponu z obrazem karty. Wyłączyć z publikacji typ oferty, dla którego test wykrył pomyłkę, i powtórzyć odbiór po poprawce. |
| 0 zł opłaty za API modeli | Log uruchomienia wskazuje zero płatnych wywołań. Osobno zmierzyć czas pełnego i powtórnego odczytu, liczbę kart do przeglądu i minuty pracy administratora. |
| Katalog zachowuje spójność | Testy powtórnego i współbieżnego importu, zmienionego PDF-u pod tym samym adresem, częściowego wyniku OCR, awarii źródła, wygasania ofert i kolejnego wydania z nakładającymi się datami. |
| Planer i wycena wykorzystują te same oferty | Test przeglądarkowy łączy pobranie promocji, wybór daty, wycenę pozycji wagowej i zmianę kosztu po potwierdzeniu kuponu. |

Włączenie podzielić na dostęp administratorów i publikację dla użytkowników. Zachować przełącznik pozwalający wyłączyć nowe publikacje i uruchomić dotychczasową ścieżkę. Wyniki porównawcze oraz informacje o źródle już zapisanych ofert zachować do audytu. Jeśli błąd dotyczy opublikowanej pozycji, wycofać jej wersję w katalogu i poprawić ją przed ponowną publikacją.

### Polecenia do sprawdzenia implementacji

Z katalogu głównego repozytorium:

```bash
python3 -m unittest discover -s scripts/offers -p 'test_*.py'
```

Z `backendApi`:

```bash
./gradlew test --tests '*LidlAutomaticLeafletTest' \
  --tests '*LidlLeafletImportServiceTest' \
  --tests '*LeafletCatalogIntegrationTest' \
  --tests '*PriceCatalogIntegrationTest'
```

Z `frontend/recipeai` po uruchomieniu izolowanego backendu:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 RECIPEAI_LEAFLET_BACKEND=1 \
  npx playwright test e2e/lidl-leaflet-backend.spec.ts --workers=1
```

## 7. Uzupełnienie źródłami po pierwszym wydaniu

- **Karty produktów Lidla** służą do potwierdzenia lub uzupełnienia danych po porównaniu identyfikatora produktu albo zgodności marki, wariantu, opakowania i warunków. Ostatnie porównanie dało trzy dodatkowe produkty. Odbiór integracji powinien zmierzyć przyrost pokrycia i wykryć sprzeczne ceny lub okresy między źródłami.
- **Płatny model odczytujący obraz** można ocenić na kartach, które po lokalnym OCR trafiły do przeglądu. Porównać liczbę poprawnie odzyskanych kart i rzeczywisty koszt na wydanie. Model przekazuje odczyt z lokalizacją dowodu do tego samego walidatora. Włączanie płatnych wywołań zależy od wyniku pilotażu i ustalonego limitu kosztu.

## Wyniki pilotażu technicznego

Oba zapisane PDF-y przeszły odczyt i walidację Javy z zegarem ustawionym na dzień
rozpoczęcia wydania. Pomiar oddziela mapowanie i ceny wagowe od uzupełnień OCR.

| Unikalne pozycje dopuszczone przez walidator | 3–6.12 | 7–9.12 |
|---|---:|---:|
| Dotychczasowy importer | 36 | 13 |
| Nowe mapowanie i odczyt PDF | 38 | 16 |
| Nowe mapowanie, PDF i OCR | 38 | 18 |

W wydaniu 7–9.12 regresje sprawdziły mleko ważne do 13.12, oba kupony wagowe,
ziemniaki i pomidory 1+1. Test w Chromium sprawdził wybór daty i wycenę 600 g
schabu. Po potwierdzeniu kuponu kwota zmieniła się z 9,57 zł na 5,99 zł.
Odczyt obu gazetek wykonał zero płatnych wywołań.

Na dwóch lokalnych replikach współdzielących PostgreSQL przy jednoczesnym starcie
powstał jeden przebieg publikacji, jeden wynik porównawczy i jedna partia do
przeglądu. Porównanie wskazało 29 wariantów cenowych, a katalog udostępniał
20 wariantów z dotychczasowego importu. Test migracji potwierdził czystą instalację
oraz aktualizację PostgreSQL z migracją V34 z gałęzi `develop` i nową V35.

Liczby w tabeli opisują pierwotny pilotaż. Przy wyniku 18 automatycznie
dopuszczonych ofert wydanie 7–9.12 mogło pokryć najwyżej 60% próby 30 ofert.
[Uruchomienie i pomiary](../scripts/offers/README.md#pilotaż-pdf-i-ocr)

### Odbiór po poprawkach

Z obrazów wybranych stron spisano unikalne oferty warzyw, owoców, mięsa, ryb
i nabiału. Powtórzone karty o tych samych warunkach liczą się raz. Oddzielnie
sprawdzono karty z otwartą lub sprzeczną datą, sprzeczną gramaturą, słodycze
i promocje na drugi tańszy produkt.

| Kategoria | 3–6.12 | 7–9.12 |
|---|---:|---:|
| Warzywa | 8/9 | 6/6 |
| Owoce | 9/9 | 10/10 |
| Mięso i ryby | 22/24 | 28/31 |
| Nabiał | 4/4 | 12/12 |
| **Pokrycie** | **43/46 (93,5%)** | **56/59 (94,9%)** |
| Błędnie dopuszczone na badanych stronach | 0 | 0 |
| Płatne wywołania | 0 | 0 |

Test porównuje produkt, daty, podstawę i jednostkę sprzedaży, cenę promocyjną,
cenę poza promocją, dokładną kwotę zestawu, minimum, wielokrotność, limit,
kartę Lidl Plus i kupon. Po trzy pozycje w każdym wydaniu trafiły poza wynik
automatyczny. Dotyczy to między innymi kart 1+1 z niepełnym odczytem cen
oraz kart z niejednoznacznym przypisaniem gramatury.
[Karty 3–6.12](../backendApi/src/test/resources/offers/lidl-december-audit-03.txt) · [Karty 7–9.12](../backendApi/src/test/resources/offers/lidl-december-audit-07.txt)

Potwierdzenie kuponu obowiązuje także wtedy, gdy znalazł go OCR. Korekta
administratora blokuje pierwotną cenę dla tej samej wersji karty również
po upływie świeżości korekty. Po przełączeniu na `LEGACY` aplikacja
od razu może użyć ważnych i świeżych ofert dotychczasowego importu.

### Uruchomienie lokalnego Dockera — 10.12.2026

Lokalny `docker-compose.dev.yml` uruchamia importer w trybie `PUBLISH`.
Przebudowano obraz backendu z Pythonem, pdfplumber i lokalnym Tesseractem
z językiem polskim. Baza danych i zapisane plany pozostały zachowane.

Odczyt aktualnej gazetki obejmującej 106 stron dał 24 produkty i 45 wariantów
cenowych. Wcześniejszy przebieg `LEGACY` dawał 11 produktów i 20 wariantów.
Na 10.12 ważne były 21 różne klucze produktów nowego importu, przed dalszym
filtrowaniem katalogu. Liczba widoczna w aplikacji zależy także od dnia zakupów
i warunków promocji. Nie należy dodawać do niej wyników starego importu dla
tego samego wydania.

Przebieg wykonał 32 lokalne wywołania OCR (około 10,7 s; odczyt PDF około
6,1 s), bez płatnych wywołań. 200 kandydatów nadal wymagało przeglądu;
nie oznacza to 200 poprawnych ofert gotowych do publikacji. Walidacja ceny,
ilości i terminu nadal obowiązuje.

Sekcja „Aktualne promocje” ma przycisk „Odśwież promocje”, liczbę dostępnych
produktów i czas sprawdzenia cen. Przycisk uruchamia istniejące odświeżenie
serwera i czeka na wynik w tle. Zachowuje zaznaczenia dostępnych produktów,
potwierdzenia kuponów i rozwinięcie listy. Błąd sieci lub limit żądań pozwala
ponowić próbę, pozostawiając dotychczasowy wybór. Zmiana sklepu albo daty
przerywa oczekiwanie na poprzedni katalog.

Weryfikacja: 269 testów frontendu, kompilacja TypeScript i build; trzy testy
w Chromium przy szerokościach 320, 390 i 1440 px. Sprawdzono postęp
odświeżania, zachowanie wyboru i kuponów, limit żądań oraz zmianę daty
w trakcie żądania. Działający kontener opublikował wynik w bazie lokalnej.

### Poprawa dat i pokrycia — wersja źródła 14

Parser łączy teraz dwie części terminu rozdzielone granicą karty: początek
w lokalnym banerze i koniec pod nazwą produktu. Zachowuje tekst banera jako
dowód, także gdy jest on niepełny. Odczyt banera uwzględnia niewielkie wcięcie
ceny względem jego lewej krawędzi. Daty z nagłówka strony lub innej kolumny
nie zastępują odrębnego terminu karty. Nie dopisujemy daty końca na podstawie
samego okresu wydania; karty rzeczywiście zawierające tylko „od 10.12” nadal
trafiają do sprawdzenia.

Dalszy wzrost publikacji wymagał uzupełnienia jawnych nazw składników, rozpoznania
twarogu sernikowego jako nabiału i rozdzielenia karty produktu od sąsiedniej
reklamy procentowej. Wycena wagowa korzysta także z jawnej podstawy ceny
wydrukowanej przy cenie przed obniżką. Cena poza promocją jest odzyskiwana
z zawiniętej etykiety, jeżeli wtrącona przekreślona kwota i kwota z jednostką
są identyczne. Sprzeczne kwoty nie tworzą ceny odniesienia.

Spis kontrolny dla 10.12 zawiera 97 unikalnych, datowanych ofert składników
posiłków ze wskazanych w teście stron. Powtórzone karty liczą się raz.
Obejmuje mięso i ryby, nabiał, owoce, warzywa, pieczywo i spiżarnię. Porównanie
wymaga zgodności nazwy, dat, ilości i podstawy sprzedaży, ceny, zestawu,
ceny poza promocją, minimum, wielokrotności, limitu, karty oraz kuponu.
Test wymaga co najmniej 80% zgodności i zera niezgodnych automatycznych
publikacji na objętych nim stronach.

| Wydanie | Pełna zgodność ze spisem | Błędne publikacje na badanych stronach |
|---|---:|---:|
| 3.12 | 43/46 (93,5%) | 0 |
| 7.12 | 56/59 (94,9%) | 0 |
| 10.12 | 89/97 (91,8%) | 0 |

To pomiar względem jawnego spisu datowanych składników, a nie deklaracja
pokrycia wszystkich kart spożywczych w całej gazetce. Spis nie wlicza kart
bez wydrukowanego końca okresu, regionalnego miodu ani reklam całych grup
produktów bez jednej ceny i ilości. Osiem brakujących pozycji pozostaje
w mianowniku: awokado i majonez 1+1, kiwi, karp z dwiema cenami, dwie
odmiany pomidorów, bagietka z dwiema gramaturami oraz stek.

Lokalny Docker opublikował 89 produktów i 151 wariantów cenowych zamiast
24 produktów i 45 wariantów. Na 10.12 dostępnych jest 80 grup składników
zamiast 21, przed filtrowaniem diety użytkownika. Różne marki, opakowania
i terminy tego samego składnika mogą należeć do jednej grupy w aplikacji.
Pozostało 132 kandydatów do sprawdzenia, 85 odrzuconych i 10 powtórzeń.
Pełny odczyt PDF i OCR trwał około 17 sekund; płatne wywołania: 0.
Zmiana wersji źródła unieważnia stary wynik w bazie i uruchamia odświeżenie.

[Spis 10.12](../backendApi/src/test/resources/offers/lidl-december-audit-10.txt) ·
[Test pokrycia](../backendApi/src/test/java/org/jakub/backendapi/services/LidlLeafletCoverageTest.java) ·
[Fragmenty PDF do regresji dat](../scripts/offers/fixtures/lidl-2026-12-10-date-pages.json)

Po połączeniu z aktualnym `develop` wersja źródła wynosi 15. Obejmuje
również nowsze reguły kart produktów i wymusza ponowne przeliczenie cache.
