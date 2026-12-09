# Wymagane kontrole pull requestów

Scalenie do `main` wymaga checka **Required PR Checks** z aplikacji GitHub Actions oraz aktualności względem `main`. Reguła wymaga pull requesta, ma pustą listę wyjątków i nie wymaga dodatkowego recenzenta. Dotychczasowy ruleset chroniący przed usunięciem i force pushem pozostaje osobny.

Check zbiorczy czeka na testy frontendu i backendu, E2E, lint, typy, kompilację, Knip, PMD, audyt zależności, skan sekretów, CodeQL, walidację Compose, lint Dockerfile oraz buildy obrazów ze skanowaniem. Każde niepowodzenie lub anulowanie blokuje wynik. Zadanie potrzebne według klasyfikacji zmian musi zakończyć się sukcesem; jego pominięcie również blokuje wynik. Kontrole niezmienionych obszarów mogą być pominięte.

Raport duplikacji pozostaje doradczy. Publikacja obrazów i wdrożenie są wykonywane po scaleniu; wdrożenie zależy również od checka zbiorczego.

Definicja reguły: `required-pr-ruleset.json`. Zmiana pliku w Git nie aktualizuje ustawień GitHub automatycznie. Administrator stosuje ją przez API, zachowując istniejący identyfikator reguły:

```sh
gh api --method PUT repos/jakubsulima/DishGenie/rulesets/RULESET_ID --input .github/required-pr-ruleset.json
```

Walidacja logiki checka:

```sh
python3 -m unittest discover -s .github/scripts -p 'test_*.py' -v
```

Przy dodawaniu nowych obowiązkowych zadań należy uzupełnić `needs` w `required-checks` oraz przyporządkowanie obszarów w `scripts/required_checks.py`. Nowy check lub zmiana jego nazwy wymaga także aktualizacji reguły na GitHub.

## Zależności Gradle i Maven Central

Zadania Java używają `gradle/actions/setup-gradle` do zapisywania uzupełnianego cache zależności także na `develop` i w odizolowanym cache PR. Nie łączymy tego z `setup-java` i opcją `cache: gradle`: dawny wspólny, niezmienny klucz przywracał częściową paczkę, której udane pobrania nowych zależności nie mogły uzupełnić. Zadanie integracyjne uruchamia się po testach backendu, ograniczając równoczesne pobieranie tych samych bibliotek.

Komendy Gradle przechodzą przez `scripts/gradle_ci.py`. Skrypt wykonuje najwyżej jedno ponowienie po 60 sekundach, wyłącznie po rozpoznaniu błędu pobierania `GET` lub `HEAD` z `repo.maven.apache.org/maven2/` ze statusem HTTP 429. Zwykła porażka testu, błąd kompilacji, HTTP 404 lub 429 z API aplikacji nie powodują ponowienia. Utrzymujący się limit lub błąd po ponowieniu nadal blokuje wymagany check i merge.
