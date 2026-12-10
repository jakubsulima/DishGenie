# Import pełnej gazetki Lidla

## Integracja z aplikacją — 11 listopada 2026

Administrator może wyłączyć dostęp zwykłych użytkowników w panelu:
**Promocje z gazetek → Udostępniaj promocje użytkownikom**. Ustawienie jest
zapamiętywane w bazie; administratorzy zachowują dostęp do importera i promocji.
Backend blokuje też użycie zapisanych cen automatycznych przez zwykłe konta.
Podstawowy planer oraz prywatne ceny ręczne pozostają dostępne.

Przycisk **Lista zakupów → Pobierz promocje** pobiera ceny z bazy i zleca sprawdzenie
aktualnego wykazu Lidla w tle. W trakcie pracy importera aplikacja pokazuje zapisany
katalog i sprawdza wynik po zakończeniu.
Importer pobiera ogólnopolską gazetkę tygodniową, której okres obowiązywania
obejmuje bieżący dzień w Polsce. Każda cena jest filtrowana według daty zakupów.
Zapisuje oferty składników z jednoznaczną ceną, jednostką, okresem ważności
i obsługiwanymi warunkami. Oferty regionalne oraz niejednoznaczne zestawy
są pomijane. Pełne wydanie pozostaje dostępne przez odnośnik Lidla.

Backend wykonuje skrypt `backendApi/src/main/resources/offers/import_lidl_leaflet.py`.
Sprawdzone ręcznie wydanie jest powiązane z SHA-256 PDF-u. W wydaniach bez
adnotacji parser stosuje filtr automatyczny. Przy awarii źródła dostępne zapisane
ceny pozostają widoczne zgodnie z ich datami ważności.

- `LIDL_PRICE_IMPORT_ENABLED=true` włącza pobieranie cen.
- `LIDL_LEAFLET_IMPORT_ENABLED=true` (domyślnie) wybiera gazetkę, a `false` starszy adapter JSON.
- `LIDL_LEAFLET_PYTHON=/path/to/venv/bin/python` wskazuje interpreter z zależnościami
  z `backendApi/src/main/resources/offers/requirements.txt`.

Uruchomienie na bieżącym wydaniu:

```bash
python scripts/offers/import_lidl_leaflet.py --current --output reports/lidl-current
```

Produkcyjny Dockerfile i lokalny Dockerfile.dev instalują zależności Pythona
i Tesseract z językiem polskim.
Lokalnie bez kontenera potrzebny jest venv oraz język `pol` widoczny w
`tesseract --list-langs`. Import ma limit 90 sekund. Diagnostyka administratora
pokazuje liczbę kart, rozłączne wyniki walidacji, powody pominięcia oraz czas PDF i OCR.
Na ARM64 Linux przypięto sprawdzoną wersję `cryptography` 46.0.7 po odtworzeniu
SIGILL w 50.0.2. Obraz wykonuje `import pdfplumber` już podczas budowania;
testy rzeczywistego przycisku przeszły również na tym obrazie jako użytkownik
bez uprawnień roota.

## Pilotaż PDF i OCR

- `LIDL_LEAFLET_MODE=LEGACY` wybiera dotychczasową publikację i jest wartością domyślną.
- `LIDL_LEAFLET_MODE=SHADOW` zapisuje porównanie i kolejkę kontroli dla administratora.
  Publikacja korzysta z dotychczasowej ścieżki. Akceptacja karty zapisuje decyzję do weryfikacji.
- `LIDL_LEAFLET_MODE=PUBLISH` dopuszcza do katalogu kompletny i poprawny wynik OCR.
  Przed zmianą trybu obowiązują kryteria odbioru z [planu wdrożenia](../../docs/PLAN_WDROZENIA_ODCZYTU_GAZETEK_LIDLA.md).
  Powrót do `LEGACY` przywraca dotychczasowy import i dostęp do jego cen.

Domyślny budżet OCR obejmuje 32 nowe strony w przebiegu, pojedynczy proces Tesseract
i czas do 78 sekund od startu skryptu. Po osiągnięciu limitu aplikacja korzysta z ostatniego
zapisanego katalogu. Następna próba wykorzystuje już odczytane fragmenty. Zapisane ceny
mają maksymalnie 48 godzin świeżości oraz własne daty ważności. Czas weryfikacji wynika
z potwierdzenia źródła danej oferty. Na zmianę pliku wskazuje jego SHA-256.

Instancje backendu korzystające z tego samego PostgreSQL współdzielą blokadę
przetwarzania i publikacji. Przy wielu replikach należy współdzielić katalog
`LIDL_LEAFLET_WORK_DIR` do ponownego użycia OCR oraz podglądu kart. Compose używa
wolumenu na katalog `/var/lib/dishgenie/leaflets`. Cache przechowuje źródło przez
14 dni, a partie i decyzje pozostają w bazie danych.

Porównanie z zapisanego źródłowego PDF-u:

```bash
python scripts/offers/import_lidl_leaflet.py --metadata flyer.json --pdf leaflet.pdf \
  --enhanced --ocr-pages 0 --cache-dir reports/lidl-cache --output reports/lidl-native
python scripts/offers/import_lidl_leaflet.py --metadata flyer.json --pdf leaflet.pdf \
  --enhanced --cache-dir reports/lidl-cache --output reports/lidl-ocr
```

Wyniki zawierają współrzędne i dowody OCR. Pomiary 3–6.12 i 7–9.12 na Linux ARM64
wykazały odpowiednio 9,45 i 6,61 s odczytu PDF oraz 11,06 i 13,30 s na uzupełnienie
OCR po zbudowaniu cache PDF. Kolejny przebieg z wynikiem obu etapów w cache trwał
0,12 i 0,17 s. Każdy przebieg miał zero płatnych wywołań. Pomiary dotyczą
plików lokalnych. Referencyjne fragmenty do testów zawierają wydania, SHA-256,
wymiary stron, pozycje pól i odczyty obu metod.
[Dane referencyjne](../../backendApi/src/test/resources/offers/lidl-december-reference.json)

Test przeglądarkowy uruchamia izolowany backend i Chromium, zapisuje oferty
z grudniowych kart i porównuje koszt wagowy przed i po potwierdzeniu kuponu:

```bash
cd backendApi
RUN_LIDL_LEAFLET_BROWSER=1 ./gradlew test --tests '*LidlLeafletBrowserIT'
```

Test odbioru pokrycia czyta pełne pliki `offers.json` z trybu `--enhanced`.
Użyj zarchiwizowanych plików PDF i metadanych z obu grudniowych wydań, a wynik
odczytu zapisz w podkatalogach `prior` (3–6.12) i `current` (7–9.12) jednego
katalogu. Test sprawdza sumy SHA-256, porównuje pola z ręcznym spisem
i wymaga co najmniej 80% zgodnych ofert w każdym wydaniu oraz zera błędnie
dopuszczonych kart na badanych stronach.

```bash
cd backendApi
LIDL_LEAFLET_AUDIT_DIR=/path/to/leaflet-audit ./gradlew test --tests '*LidlLeafletCoverageTest'
```

Test obejmuje także spis 97 datowanych ofert składników z wydania 10.12.
Wynik tego odczytu zapisz jako `latest/offers.json` obok `prior` i `current`.
Wersja źródła 14 osiągnęła 89/97 (91,8%) pełnej zgodności pól i zero
niezgodnych automatycznych publikacji na sprawdzanych stronach. To pokrycie
zdefiniowanego spisu składników z pełnymi terminami, nie wszystkich kart
spożywczych w gazetce. [Zakres i ograniczenia pomiaru](../../docs/PLAN_WDROZENIA_ODCZYTU_GAZETEK_LIDLA.md#poprawa-dat-i-pokrycia--wersja-źródła-14).

```bash
python scripts/offers/import_lidl_leaflet.py \
  --flyer-url 'https://www.lidl.pl/l/pl/gazetki/gazetka-12-11-czw-kw46/ar/0' \
  --output reports/lidl-leaflet-integrated-review --render-review \
  --publication-review backendApi/src/main/resources/offers/lidl-2026-11-12-review.json
```

Zestawy 1+1 używają dokładnej ceny dwóch sztuk (np. 4,99 zł), a nie dwukrotności
zaokrąglonej ceny efektywnej 2,49 zł. Limit trzech gratisów oznacza sześć sztuk
w zestawach. Aplikacja i potwierdzenie kuponu pozostają osobne. Daty ofert także
pozostają oddzielne, w tym mleko do 25.11. Brakujące masy i daty nie są wymyślane.

Test rzeczywistego przycisku na izolowanym backendzie:

```bash
cd frontend/recipeai
PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 RECIPEAI_LEAFLET_BACKEND=1 \
  npx playwright test e2e/lidl-leaflet-backend.spec.ts --workers=1
```

Poniżej historyczny opis pierwotnego pilota i częściowej próby kontrolnej.

`import_lidl_leaflet.py` pobiera jedną oficjalną polską gazetkę i odczytuje
położenie tekstu, cen oraz kart produktów w całym PDF-ie. Nie korzysta z AI ani
OCR. Nie publikuje cen i nie łączy się z bazą aplikacji. To narzędzie pilotażowe,
nie produkcyjny importer kompletnego katalogu.

## Uruchomienie

Python 3.12+ w osobnym środowisku:

```bash
python3 -m venv /tmp/recipeai-leaflet-venv
/tmp/recipeai-leaflet-venv/bin/pip install -r scripts/offers/requirements-leaflet.txt
/tmp/recipeai-leaflet-venv/bin/python scripts/offers/import_lidl_leaflet.py \
  --flyer-url 'https://www.lidl.pl/l/pl/gazetki/gazetka-12-11-czw-kw46/ar/0?_ab=1' \
  --output reports/lidl-leaflet-pilot \
  --cache-dir reports/leaflet-cache \
  --render-review
```

Adres w powyższym przykładzie wskazuje historyczną gazetkę pilota z 12 listopada 2026. Odczyt źródła jest zapamiętywany na sześć godzin;
`--refresh` ponownie pobiera metadane i PDF. Wynik parsowania jest buforowany
według SHA-256 PDF-u, metadanych i kodu parsera. Zmiana parsera unieważnia cache.
Obrazy dowodowe są rozdzielone według identyfikatora treści PDF-u.

Przebieg offline na zachowanych plikach:

```bash
python scripts/offers/import_lidl_leaflet.py \
  --metadata /path/to/flyer.json --pdf /path/to/leaflet.pdf \
  --output reports/lidl-leaflet-pilot --render-review
```

Zapisane publiczne metadane mają postać odpowiedzi `flyer` z usługi oficjalnej
przeglądarki gazetek. PDF ma limit 60 MB i 200 stron. Niekompletna liczba stron
lub brak natywnych cen kończy przebieg błędem; skanowane gazetki wymagają osobnej
ścieżki OCR. Transport dopuszcza tylko znane oficjalne domeny i odrzuca przekierowania.

## Wyniki i sprawdzanie poprawności

- `offers.json`: kandydaci, współrzędne dowodów, tekst, ceny, ilości, daty,
  warunki, powody niepewności i pomiary czasu. Kategorie są heurystyczne.
- `review.html` + `pages/`: przeszukiwalny widok porównania z obrazem strony.
- `verified-offers.json`: powstaje tylko z `--audit`; zawiera wyłącznie odczyty
  zgodne z niezależnymi adnotacjami źródłowymi. Nadal nie jest formatem publikacji.

`STRUCTURE_OK_UNAUDITED` oznacza kompletność rozpoznanej struktury, a nie pewność
poprawności. `NEEDS_REVIEW` zachowuje problemy, w tym cenę efektywną przy gratisie,
różne okresy na stronie, nieznaną masę opakowania, regionalność i brak daty końca.
Masa 1 kg przy surowym mięsie jest podstawą ceny, nie wymyślonym opakowaniem 1 kg.
Jawna data końca nie jest zastępowana datą całej gazetki. Nieznana data pozostaje pusta.

Do odtworzenia audytu konkretnego PDF-u:

```bash
python scripts/offers/import_lidl_leaflet.py \
  --metadata /path/to/flyer.json --pdf /path/to/leaflet.pdf \
  --output reports/lidl-leaflet-pilot --render-review \
  --audit scripts/offers/fixtures/lidl-2026-11-12-audit.json
```

Adnotacje są związane z SHA-256 źródła. Obejmują 42 wybrane wystąpienia i
12 pól: nazwę, cenę, ilość, jednostkę, znaczenie ilości, obie daty, minimum,
wielokrotność, aplikację, kupon i limit. Sprawdzono je na renderowanych obrazach,
nie przez uznanie deklarowanej pewności parsera. Jest to próba dogodna do
kontroli i jeden trudny przypadek 1+1; nie losowa próba, pomiar recall ani
gwarancja poprawności pozostałych rekordów. Część stron wykorzystano również
podczas rozwijania parsera, więc nie jest to niezależny benchmark generalizacji.

W pilocie znaleziono 313 kandydatów; audyt potwierdził 41 wystąpień odpowiadających
37 różnym pozycjom według nazwy i ilości. Rodzina smaków/wariantów liczy się jako
jedna pozycja, nie jako kilka SKU. Jeden sprawdzony przypadek 1+1 pozostał błędnie
przypisany do sąsiedniej nazwy; ma flagi przeglądu i nie trafia do potwierdzonego
eksportu. Reszta nie jest uznana za zweryfikowaną.

## Koszt

Program zapisuje osobno czas odczytu, CPU, pamięć, transfer, żądania źródła,
renderowanie dowodów oraz trafienie w cache. Płatne wywołania modeli i ich koszt
wynoszą zero. Czas pracy programisty, ręcznej kontroli, hostingu i energii nie
jest wliczony w tę kwotę. Cache dokumentu nie oznacza jeszcze selektywnego OCR
zmienionych stron; OCR nie jest częścią tego pilota.

## Testy

```bash
python -m unittest discover -s scripts/offers -p 'test_*.py' -v
```

Testy logiki wykorzystują zredukowane pozycje słów z rzeczywistych stron 9, 37,
55 i 83 oraz niezależne adnotacje. Nie wymagają sieci ani płatnych kluczy.
