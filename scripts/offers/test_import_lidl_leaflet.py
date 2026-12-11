from datetime import date
from importlib.util import find_spec
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from import_lidl_leaflet import discover_current, leaflet_metadata, apply_audit, apply_publication_review, AUDIT_FIELDS, classify, extract_fields, extract_page, money
from import_lidl_leaflet import confirm_weight, refine_card


class Page:
    def __init__(self, number):
        self.data = json.loads((Path(__file__).parent / f"fixtures/lidl-2026-11-12-page-{number}.json").read_text())
        self.page_number, self.width, self.height = number, self.data["width"], self.data["height"]

    def extract_words(self, **kwargs):
        return self.data["words"]


class LeafletImportTest(unittest.TestCase):
    metadata = {"offerStartDate": "2026-11-12"}

    def test_december_dates_split_above_and_inside_a_card_are_reunited(self):
        recording = json.loads((Path(__file__).parent / "fixtures/lidl-2026-12-10-date-pages.json").read_text())
        expected = {58: ("SUPERFISH Krewetki gotowane, bez ogonków", "2026-12-10"),
                    64: ("DELUXE Twaróg sernikowy 24%", "2026-12-07")}
        for number, (name, start) in expected.items():
            data = recording["pages"][str(number)]
            page = SimpleNamespace(page_number=number, width=data["width"], height=data["height"],
                                   lines=data["lines"], extract_words=lambda **_: data["words"])
            with self.subTest(page=number, product=name):
                rows, _ = extract_page(page, {"offerStartDate": "2026-12-10"}, enhanced=True)
                row = next(row for row in rows if row["name"] == name)
                self.assertEqual(row["validity"]["from"], start)
                self.assertEqual(row["validity"]["to"], "2026-12-13")
                self.assertFalse(set(row["reviewReasons"]) & {"START_DATE_NOT_STATED", "END_DATE_NOT_STATED"})

    def test_indented_price_keeps_its_own_date_banner_and_does_not_date_the_neighbour(self):
        recording = json.loads((Path(__file__).parent / "fixtures/lidl-2026-12-10-date-pages.json").read_text())
        data = recording["pages"]["56"]
        page = SimpleNamespace(page_number=56, width=data["width"], height=data["height"], lines=data["lines"],
                               extract_words=lambda **_: data["words"])
        rows, _ = extract_page(page, {"offerStartDate": "2026-12-10", "offerEndDate": "2026-12-13"}, enhanced=True)
        carp = next(row for row in rows if row["advertisedPrice"] == "3.25")
        self.assertEqual(carp["validity"]["from"], "2026-12-10")
        self.assertEqual(carp["validity"]["to"], "2026-12-13")
        neighbour = next(row for row in rows if row["advertisedPrice"] == "6.99")
        self.assertIsNone(neighbour["validity"]["to"])
        self.assertIn("END_DATE_NOT_STATED", neighbour["reviewReasons"])

    def test_column_banners_override_the_top_banner_only_for_their_own_section(self):
        recording = json.loads((Path(__file__).parent / "fixtures/lidl-2026-12-10-date-pages.json").read_text())
        data = recording["pages"]["9"]
        page = SimpleNamespace(page_number=9, width=data["width"], height=data["height"], lines=data["lines"],
                               extract_words=lambda **_: data["words"])
        rows, _ = extract_page(page, {"offerStartDate": "2026-12-10"}, enhanced=True)
        for row in rows:
            expected = "2026-12-12" if row["name"] == "E.WEDEL Ptasie Mleczko®" else "2026-12-13"
            self.assertEqual(row["validity"]["from"], expected)
            self.assertEqual(row["validity"]["to"], expected)

    def test_quark_card_does_not_inherit_the_neighbouring_egg_promotion(self):
        recording = json.loads((Path(__file__).parent / "fixtures/lidl-2026-12-10-date-pages.json").read_text())
        data = recording["pages"]["62"]
        page = SimpleNamespace(page_number=62, width=data["width"], height=data["height"], lines=data["lines"],
                               extract_words=lambda **_: data["words"])
        rows, _ = extract_page(page, {"offerStartDate": "2026-12-10"}, enhanced=True)
        row = next(row for row in rows if row["name"] == "PIĄTNICA Twaróg sernikowy, 18%")
        self.assertNotIn("COMPLEX_PROMOTION", row["reviewReasons"])
        self.assertFalse(row["loyaltyRequired"])
        self.assertEqual(row["minimumItems"], 2)
        self.assertEqual(row["multipleItems"], 2)
        self.assertEqual(row["validity"]["to"], "2026-12-13")

    def test_quantity_recovered_with_coupon_keeps_coupon_requirement(self):
        row = extract_fields("PILOS Masło ekstra 83%", ["Tylko z Lidl Plus"], "Od czw., 12.11 do 14.11", self.metadata)
        row["name"] = "PILOS Masło ekstra 83%"
        self.assertFalse(row["couponRequired"])
        refine_card(row, self.metadata, None, {"text": "PILOS Masło ekstra 83%\n200 g\nAktywuj kupon"})
        self.assertEqual(row["quantity"]["amount"], "200")
        self.assertTrue(row["couponRequired"])
        self.assertTrue(row["loyaltyRequired"])

    def test_explicit_historical_weight_reference_confirms_the_printed_weight_basis(self):
        row = extract_fields("RZEŹNIK Schab wieprzowy bez kości", ["1 kg", "* cena przed obniżką: 1 kg = 15,95"],
                             "Tylko w czwartek, 10.12", {"offerStartDate": "2026-12-10"})
        row["name"] = "RZEŹNIK Schab wieprzowy bez kości"
        confirm_weight(row)
        self.assertEqual(row["quantity"]["meaning"], "WEIGHT_PRICE_BASIS")
        self.assertNotIn("VARIABLE_PACK_WEIGHT", row["reviewReasons"])
        self.assertEqual(row["validity"]["from"], "2026-12-10")
        self.assertEqual(row["validity"]["to"], "2026-12-10")

    def test_december_pdf_and_ocr_evidence_reproduce_the_reference_cards(self):
        source = Path(__file__).resolve().parents[2] / "backendApi/src/test/resources/offers/lidl-december-reference.json"
        editions = json.loads(source.read_text())
        for edition in editions.values():
            for expected in edition["offers"]:
                with self.subTest(page=expected["page"], name=expected["name"], price=expected["advertisedPrice"]):
                    native = {**expected, **expected["native"], "ocrEvidence": {}}
                    evidence = expected.get("ocrEvidence", {})
                    confirm_weight(native)
                    refine_card(native, edition["source"], evidence.get("validity"), evidence.get("card"))
                    for field in ("quantity", "validity", "reviewReasons", "conditionsText"):
                        self.assertEqual(native[field], expected[field])

    def test_conflicting_card_date_and_sale_unit_require_review(self):
        row = extract_fields("Schab wieprzowy bez kości",
                             ["100 g", "Cena za 1 kg", "Od poniedziałku, 7.12 do 9.12"],
                             "", {"offerStartDate": "2026-12-07"})
        row["name"] = "Schab wieprzowy bez kości"
        confirm_weight(row)
        refine_card(row, {"offerStartDate": "2026-12-07"}, None, {"text": "Od poniedziałku, 7.12 do 10.12"})
        self.assertIn("CONFLICTING_SALE_UNITS", row["reviewReasons"])
        self.assertIn("OCR_DATE_CONFLICT", row["reviewReasons"])

    def test_crossed_out_anchor_is_not_an_enhanced_price(self):
        page = self.layout_page([
            self.word("Pomidory", 14, 62, 65),
            self.word("500 g", 14, 45, 80, 8, "LidlFontCondPro-Regular"),
            self.word("7,99", 14, 120, 100, 50, "LidlFontPrice-Pt"),
        ])
        page.lines = [{"x0": 14, "x1": 125, "top": 126, "bottom": 126, "width": 111}]
        rows, _ = extract_page(page, {"offerStartDate": "2026-12-07"}, enhanced=True)
        self.assertIn("STRUCK_PRICE", rows[0]["reviewReasons"])

    def test_discovery_ignores_catalogs_and_unpublished_editions(self):
        base = "https://www.lidl.pl/l/pl/gazetki/"
        previous = base + "gazetka-26-11-czw-kw48/ar/0"
        current = base + "gazetka-30-11-pon-kw49/ar/0"
        upcoming = base + "gazetka-03-12-czw-kw49/ar/0"
        other = base + "gazetka-30-11-katalog-kw49/ar/0"
        html = "".join(f'<a href="{url}?_ab=1">Gazetka</a>' for url in (upcoming, other, previous, current, current))
        editions = {
            previous: {"name": "Gazetka", "offerStartDate": "2026-11-26", "offerEndDate": "2026-11-29"},
            current: {"name": "Gazetka", "offerStartDate": "2026-11-30", "offerEndDate": "2026-12-02"},
            upcoming: {"name": "Gazetka", "offerStartDate": "2026-12-03", "offerEndDate": "2026-12-06"},
            other: {"name": "Katalog", "offerStartDate": "2026-11-30", "offerEndDate": "2026-12-12"},
        }

        def overview(_url, _host, output, _limit, **_options):
            return output.write_text(html, encoding="utf-8")

        metadata = Mock(side_effect=lambda url, *_args, **_kwargs: (editions[url], 1, 1))
        pdf = Mock(return_value=(Path("current.pdf"), 1, 1))
        with TemporaryDirectory() as work, patch.dict(discover_current.__globals__, fetch=overview,
                                                       leaflet_metadata=metadata, leaflet_pdf=pdf):
            self.assertEqual(discover_current(Path(work), date(2026, 12, 1), refresh=True)[0], editions[current])
            pdf.assert_called_once_with(editions[current], Path(work), True)
            self.assertEqual(discover_current(Path(work), date(2026, 12, 3))[0], editions[upcoming])
        self.assertNotIn(upcoming, [call.args[0] for call in metadata.call_args_list[:3]])

    def test_metadata_distinguishes_removed_editions_from_temporary_failures(self):
        url = "https://www.lidl.pl/l/pl/gazetki/gazetka-12-11-czw-kw46/ar/0"
        with TemporaryDirectory() as cache:
            for status, expected in ((404, ValueError), (410, ValueError), (503, HTTPError)):
                with self.subTest(status=status), HTTPError(url, status, "Unavailable", {}, BytesIO()) as failure:
                    with patch.dict(leaflet_metadata.__globals__, fetch=Mock(side_effect=failure)):
                        with self.assertRaises(expected) as raised:
                            leaflet_metadata(url, Path(cache), refresh=True)
                    if status == 503:
                        self.assertEqual(raised.exception.code, 503)
                    else:
                        self.assertEqual(str(raised.exception), "LEAFLET_SOURCE_RETIRED")

    def test_explicit_dates_can_cross_into_the_new_year(self):
        result = extract_fields("Pomidory", ["1 kg", "Od czw., 31.12 do sob., 2.01"], "",
                                {"offerStartDate": "2026-12-31"})
        self.assertEqual(result["validity"], {"from": "2026-12-31", "to": "2027-01-02", "basis": "CARD"})

    def test_single_day_banner_sets_both_dates(self):
        result = extract_fields("Pomarańcze deserowe, luzem", ["1 kg"], "Tylko w niedzielę, 6.12",
                                {"offerStartDate": "2026-12-03"})
        self.assertEqual(result["validity"], {"from": "2026-12-06", "to": "2026-12-06", "basis": "PAGE"})
        self.assertNotIn("END_DATE_NOT_STATED", result["reviewReasons"])

    def test_comparison_date_does_not_override_offer_period(self):
        result = extract_fields("Cukinia, luzem", ["1 kg", "Cena według stanu na 1.12.2026 r."],
                                "Od czwartku, 3.12 do 6.12", {"offerStartDate": "2026-12-03"})
        self.assertEqual(result["validity"], {"from": "2026-12-03", "to": "2026-12-06", "basis": "PAGE"})

    def test_only_end_date_is_not_treated_as_start(self):
        result = extract_fields("Banany, luzem", ["1 kg", "do ndz., 6.12"], "",
                                {"offerStartDate": "2026-12-03"})
        self.assertIsNone(result["validity"]["from"])
        self.assertEqual(result["validity"]["to"], "2026-12-06")
        self.assertIn("START_DATE_NOT_STATED", result["reviewReasons"])

    def test_reference_price_and_wrapped_purchase_count_do_not_hide_package_amount(self):
        self.assertEqual(extract_fields("Buraki gotowane", ["4,79* 500 g"], "", self.metadata)["quantity"]["amount"], "500")
        result = extract_fields("Bułka", ["100 g", "lub wielokrotności", "4 szt."], "", self.metadata)
        self.assertEqual(result["quantity"]["amount"], "100")
        self.assertEqual(result["multipleItems"], 4)

    def test_explicit_hundred_gram_pack_is_not_variable_weight(self):
        fixed = extract_fields("PIKOK Salami", ["100 g", "Cena poza promocją: 5,25/opak.",
                                              "Cena za 1 opak. przy zakupie 2 opak."], "", self.metadata)
        variable = extract_fields("Karp, płat ze skórą", ["100 g", "1 kg = 44,90",
                                                        "Cena przed obniżką: 6,49/100 g"], "", self.metadata)
        self.assertEqual(fixed["quantity"]["meaning"], "ADVERTISED_AMOUNT")
        self.assertNotIn("VARIABLE_PACK_WEIGHT", fixed["reviewReasons"])
        self.assertIn("VARIABLE_PACK_WEIGHT", variable["reviewReasons"])

    def test_section_banner_can_cross_the_card_columns(self):
        words = [
            self.word("Tylko w czwartek, 3.12", 141, 326, 14, 19, "LidlFontPro-Bold"),
            self.word("Tylko w piątek, 4.12", 152, 315, 387, 19, "LidlFontPro-Bold"),
            self.word("6,99", 14, 120, 567, 80, "LidlFontPrice-Pt"),
            self.word("3,49", 184, 279, 570, 76, "LidlFontPrice-Pt"),
            self.word("Mascarpone", 14, 62, 656, 10),
            self.word("250 g", 14, 45, 668, 8, "LidlFontCondPro-Regular"),
        ]
        rows, _ = extract_page(self.layout_page(words), {"offerStartDate": "2026-12-03"})
        self.assertEqual({row["validity"]["from"] for row in rows}, {"2026-12-04"})
        self.assertEqual({row["validity"]["to"] for row in rows}, {"2026-12-04"})

    def test_single_section_window_applies_to_lower_rows(self):
        words = [
            self.word("Od poniedziałku, 30.11 do 2.12", 106, 362, 236, 19, "LidlFontPro-Bold"),
            self.word("PIKOK Salami", 14, 88, 407),
            self.word("160 g", 14, 42, 422, 8, "LidlFontCondPro-Regular"),
            self.word("8,39", 14, 78, 479, 50, "LidlFontPrice-Pt"),
            self.word("PIKOK Szynka wieprzowa", 14, 115, 615),
            self.word("100 g", 14, 41, 630, 8, "LidlFontCondPro-Regular"),
            self.word("4,79", 14, 86, 689, 50, "LidlFontPrice-Pt"),
        ]
        rows, _ = extract_page(self.layout_page(words), {"offerStartDate": "2026-11-30"})
        self.assertEqual({row["validity"]["from"] for row in rows}, {"2026-11-30"})
        self.assertEqual({row["validity"]["to"] for row in rows}, {"2026-12-02"})

    def test_price_beside_right_column_is_not_attached_to_the_left_title(self):
        words = [
            self.word("Od czw., 3.12", 251, 323, 615, 12, "LidlFontPro-Bold"),
            self.word("do ndz., 6.12", 251, 321, 628, 12, "LidlFontPro-Bold"),
            self.word("Od czw., 3.12", 17, 89, 635, 12, "LidlFontPro-Bold"),
            self.word("do ndz., 6.12", 17, 87, 648, 12, "LidlFontPro-Bold"),
            self.word("Ogórki", 353, 381, 648),
            self.word("zielone długie", 353, 418, 659),
            self.word("1 szt.", 353, 380, 672, 8, "LidlFontCondPro-Regular"),
            self.word("Polska sałata batawska", 117, 207, 678),
            self.word("z korzeniem", 117, 174, 689),
            self.word("1 szt.", 117, 144, 702, 8, "LidlFontCondPro-Regular"),
            self.word("4,79", 14, 79, 689, 50, "LidlFontPrice-Pt"),
            self.word("2,39*", 248, 320, 689, 50, "LidlFontPrice-Pt"),
        ]
        rows, _ = extract_page(self.layout_page(words), {"offerStartDate": "2026-12-03"})
        cucumber = next(row for row in rows if row["advertisedPrice"] == "2.39")
        self.assertEqual(cucumber["name"], "Ogórki zielone długie")
        self.assertEqual(cucumber["quantity"]["unit"], "pcs")

    @unittest.skipUnless(find_spec("pdfminer"), "PDF parser dependencies are missing")
    def test_sibling_font_only_fills_unambiguous_missing_characters(self):
        from pdfminer.pdftypes import PDFObjRef
        from pdfminer.psparser import LIT
        from import_lidl_leaflet import repair_font_maps

        font_specs = {}
        document = SimpleNamespace(getobj=font_specs.__getitem__)
        def font_ref(objid, program, glyph_map="Identity"):
            font_specs[objid] = {"Subtype": LIT("Type0"), "Encoding": LIT("Identity-H"), "ToUnicode": True,
                                 "BaseFont": LIT("LidlFontPro-Bold"), "DescendantFonts": [{
                                     "Subtype": LIT("CIDFontType2"), "CIDToGIDMap": LIT(glyph_map),
                                     "FontDescriptor": {"FontFile2": PDFObjRef(document, program)}}]}
            return PDFObjRef(document, objid)

        mappings = {1: {1: "A", 2: "1"}, 2: {1: "Ą", 3: "2"}, 3: {4: "3"},
                    4: {5: "4"}, 5: {6: "5"}}
        fonts = {str(i): font_ref(i, 100 if i < 4 or i == 5 else 101,
                                  "Other" if i == 5 else "Identity") for i in mappings}
        pdf = SimpleNamespace(pages=[SimpleNamespace(page_obj=SimpleNamespace(resources={"Font": fonts}))],
                              rsrcmgr=Mock())
        pdf.rsrcmgr.get_font.side_effect = lambda objid, _: SimpleNamespace(
            unicode_map=SimpleNamespace(cid2unichr=mappings[objid]))
        repair_font_maps(pdf)

        self.assertEqual(mappings[1], {1: "A", 2: "1", 3: "2", 4: "3"})
        self.assertEqual(mappings[2][1], "Ą")
        self.assertEqual(mappings[3], {2: "1", 3: "2", 4: "3"})
        self.assertEqual(mappings[4], {5: "4"})
        self.assertEqual(mappings[5], {6: "5"})

    @staticmethod
    def word(text, left, right, top, size=10, font="LidlFontCondPro-Bold"):
        return {"text": text, "x0": left, "x1": right, "top": top, "bottom": top + size,
                "size": size, "fontname": font}

    @staticmethod
    def layout_page(words):
        return SimpleNamespace(width=468, height=791, page_number=2, extract_words=lambda **_: words)

    def test_single_day_banner_applies_to_the_card_in_its_own_section(self):
        def word(text, left, top, size=12, font="Body"):
            return {"text": text, "x0": left, "x1": left + len(text) * 5,
                    "top": top, "bottom": top + size, "size": size, "fontname": font}

        words = [word("Tylko w sobotę, 5.12", 150, 15, 19),
                 word("Bakłażan", 25, 100, font="CondPro-Bold"),
                 word("500 g", 25, 122), word("5,29", 25, 185, 35, "LidlFontPrice"),
                 word("Tylko w niedzielę, 6.12", 150, 410, 19),
                 word("Pomarańcze deserowe, luzem", 25, 500, font="CondPro-Bold"),
                 word("1 kg", 25, 525), word("3,49", 25, 647, 35, "LidlFontPrice")]
        page = Mock(page_number=5, width=468, height=800)
        page.extract_words.return_value = words

        rows, _ = extract_page(page, {"offerStartDate": "2026-12-03"})

        self.assertEqual([(r["validity"]["from"], r["validity"]["to"]) for r in rows],
                         [("2026-12-05", "2026-12-05"), ("2026-12-06", "2026-12-06")])
        self.assertNotIn("END_DATE_NOT_STATED", rows[1]["reviewReasons"])

    def test_six_dairy_cards_do_not_borrow_the_next_cards_quantity(self):
        rows, stats = extract_page(Page(55), self.metadata)
        self.assertEqual(stats["priceAnchors"], 6)
        milk = next(r for r in rows if r["name"] == "ŁACIATE Mleko UHT 3,2%")
        self.assertEqual(milk["advertisedPrice"], "2.25")
        self.assertEqual(milk["quantity"]["amount"], "1000")
        self.assertEqual(milk["quantity"]["unit"], "ml")
        self.assertEqual(milk["minimumItems"], 6)
        self.assertEqual(milk["multipleItems"], 6)
        self.assertEqual(milk["validity"]["to"], "2026-11-25")
        self.assertNotIn("BAKOMA", milk["conditionsText"])
        skyr = next(r for r in rows if "Skyr" in r["name"])
        self.assertEqual(skyr["quantity"]["amount"], "150")
        self.assertNotIn("NAME_CROSSES_CARD_BOUNDARY", skyr["reviewReasons"])

    def test_second_date_banner_is_not_replaced_by_the_first_page_header(self):
        rows, _ = extract_page(Page(9), self.metadata)
        milk = next(r for r in rows if "Mleko" in r["name"])
        self.assertEqual(milk["validity"]["to"], "2026-11-25")

    def test_mixed_two_and_three_column_layout_keeps_quantities_separate(self):
        rows, _ = extract_page(Page(83), self.metadata)
        antipasti = next(r for r in rows if "Antipasti" in r["name"])
        self.assertEqual(antipasti["quantity"]["amount"], "150")
        self.assertNotIn("HORTEX", antipasti["conditionsText"])
        vegetables = next(r for r in rows if "Airfryera" in r["name"])
        self.assertEqual(vegetables["quantity"]["amount"], "450")
        self.assertEqual(vegetables["advertisedPrice"], "5.19")

    def test_effective_free_item_price_is_not_silently_accepted_as_simple_price(self):
        rows, _ = extract_page(Page(37), self.metadata)
        effective = next(r for r in rows if r["advertisedPrice"] == "2.49")
        self.assertEqual(effective["name"], "Kaki")
        self.assertTrue(effective["reviewReasons"])

    def test_prices_next_to_titles_do_not_attach_to_the_next_row(self):
        rows, _ = extract_page(Page(53), self.metadata)
        self.assertEqual(next(r for r in rows if r['advertisedPrice'] == '7.49')['name'], 'Dorsz pacyficzny, filet bez skóry')
        rows, _ = extract_page(Page(46), self.metadata)
        self.assertIn('wysokobłonnikowa', next(r for r in rows if r['advertisedPrice'] == '1.19')['name'])

    def test_unknown_mass_and_open_ended_dates_are_retained_without_invention(self):
        result = extract_fields("Kurczak filet", ["1 kg", "Od czw., 12.11"], "", self.metadata)
        self.assertEqual(result["quantity"]["meaning"], "WEIGHT_PRICE_BASIS_PACK_WEIGHT_UNKNOWN")
        self.assertIsNone(result["validity"]["to"])
        self.assertIn("VARIABLE_PACK_WEIGHT", result["reviewReasons"])
        self.assertIn("END_DATE_NOT_STATED", result["reviewReasons"])

    def test_classification_does_not_turn_body_cosmetics_into_food(self):
        self.assertEqual(classify("Kredki kąpielowe do malowania twarzy i ciała"), "NON_FOOD")
        self.assertEqual(classify("Napój migdałowy bez dodatku cukrów"), "PLANT_DRINKS")
        self.assertEqual(classify("Pizza z kurczakiem"), "READY_MEALS")
        self.assertEqual(money("14,90"), "14.90")

    def test_verification_requires_a_matching_source_and_all_independent_fields(self):
        row = {"id": "x", "page": 1, "priceBbox": [1, 2, 3, 4], "name": "Test", "reviewReasons": [], "advertisedPrice": "2.00"}
        result = {"pdfSha256": "source", "offers": [row], "summary": {}}
        expected = {field: None for field in AUDIT_FIELDS}
        expected.update({"name": "Test", "advertisedPrice": "1.00"})
        audit = {"pdfSha256": "source", "method": "manual", "reviewer": "test", "records": [
            {"page": 1, "priceBbox": [1, 2, 3, 4], "expected": expected}]}
        apply_audit(result, audit)
        self.assertEqual(result["summary"]["verified"], 0)
        self.assertEqual(row["verification"], "MISMATCH")
        audit["pdfSha256"] = "different"
        with self.assertRaises(ValueError):
            apply_audit(result, audit)

    def test_publication_review_refuses_changed_sources_and_incomplete_coverage(self):
        review = json.loads((Path(__file__).resolve().parents[2] / 'backendApi/src/main/resources/offers/lidl-2026-11-12-review.json').read_text())
        result = {'pdfSha256': 'changed', 'summary': {'pages': 97}, 'source': {'id': review['sourceId']}, 'offers': []}
        with self.assertRaisesRegex(ValueError, 'UNREVIEWED_LEAFLET'):
            apply_publication_review(result, review)
        result['pdfSha256'] = review['pdfSha256']
        with self.assertRaisesRegex(ValueError, 'INCOMPLETE_REVIEW'):
            apply_publication_review(result, review)

    def test_real_source_annotations_match_dairy_cards_and_reject_the_ambiguous_free_price(self):
        annotation = json.loads((Path(__file__).parent / "fixtures/lidl-2026-11-12-audit.json").read_text())
        for number in [55, 37]:
            rows, _ = extract_page(Page(number), self.metadata)
            for index, row in enumerate(rows):
                row["id"] = str(index)
            audit = {**annotation, "records": [r for r in annotation["records"] if r["page"] == number]}
            result = {"pdfSha256": annotation["pdfSha256"], "offers": rows, "summary": {}}
            apply_audit(result, audit)
            if number == 55:
                self.assertEqual(result["summary"]["verified"], 4)
            else:
                self.assertEqual(result["audit"]["mismatchingRecords"], 1)
                self.assertEqual(result["summary"]["verified"], 1)  # The correctly read plum offer.

    def test_replaced_source_uses_its_own_review_and_corrected_mandarin_price(self):
        resources = Path(__file__).resolve().parents[2] / 'backendApi/src/main/resources/offers'
        review = json.loads((resources / 'lidl-2026-11-12-review-v2.json').read_text())
        original = json.loads((resources / 'lidl-2026-11-12-review.json').read_text())
        source = json.loads((Path(__file__).parent / 'fixtures/lidl-2026-11-12-replaced-source.json').read_text())
        with self.assertRaisesRegex(ValueError, 'UNREVIEWED_LEAFLET'):
            apply_publication_review(source, original)
        apply_publication_review(source, review)
        self.assertEqual(source['summary']['reviewedCandidates'], 310)
        self.assertEqual(source['summary']['reviewedProducts'], 48)
        mandarin = next(row for row in source['applicationOffers'] if row['ingredientKey'] == 'mandarin')
        self.assertEqual((mandarin['price'], mandarin['amount'], mandarin['unit'], mandarin['page']), ('4.99', '1000', 'g', 7))
        milk = next(row for row in source['applicationOffers'] if row['ingredientKey'] == 'milk')
        self.assertEqual((milk['page'], milk['validTo'], milk['minimum'], milk['multiple']), (10, '2026-11-25', 6, 6))
        self.assertFalse(any(row['page'] == 8 for row in source['applicationOffers']))
        source['pdfSha256'] = 'another-unreviewed-replacement'
        with self.assertRaisesRegex(ValueError, 'UNREVIEWED_LEAFLET'):
            apply_publication_review(source, review)


if __name__ == "__main__":
    unittest.main()
