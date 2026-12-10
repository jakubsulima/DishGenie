#!/usr/bin/env python3
"""Pilot: extract priced offer candidates from a complete official Lidl PDF.

No AI calls, no publication API and no writes to the application's database.
Usage: python import_lidl_leaflet.py --metadata flyer.json --pdf leaflet.pdf --output reports/leaflet
Optional --flyer-url downloads metadata/PDF from the official leaflet service.
"""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
from copy import deepcopy
import csv
from datetime import date, datetime, timedelta
from decimal import Decimal
import hashlib
import html
import json
from io import BytesIO, StringIO
import os
from pathlib import Path
import re
import resource
import subprocess
import sys
from tempfile import NamedTemporaryFile
import time
import unicodedata
from urllib.error import HTTPError
from urllib.parse import urlencode, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID
from zoneinfo import ZoneInfo

VERSION = "lidl-native-pdf-3"
OCR_LANGUAGE = "pol"
MAX_OCR_PAGES = 32
DATE_FLAGS = {"START_DATE_NOT_STATED", "END_DATE_NOT_STATED", "VALIDITY_MISSING_OR_AMBIGUOUS", "MULTIPLE_VALIDITY_WINDOWS"}
FOOD = {"COOKING", "MEAT_FISH", "DAIRY_EGGS", "VEGETABLES", "FRUIT_NUTS", "DRY_GOODS", "BAKERY", "PLANT_DRINKS"}
MONEY = re.compile(r"^(\d{1,4}[,.]\d{2})\*?$")
PACK = re.compile(r"^(?:(\d+)\s*[x×]\s*)?(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|szt\.?)$", re.I)
DATE_TOKEN = r"(\d{1,2})\.(\d{2})(?!\d|\.\d)"
WEEKDAY = r"(?:\s+(?:pon\w*|wt\w*|śr\w*|czw\w*|pt|piąt\w*|sob\w*|ndz|niedz\w*)[.,]*)?"
OFFER_DATE = re.compile(r"\b(tylko(?:\s+w(?:e)?)?|od|do)" + WEEKDAY + r"\s+" + DATE_TOKEN, re.I)
DATED_WEEKDAY = re.compile(r"\b(?:tylko(?:\s+w(?:e)?)?|od|do)\s+(pon\w*|wt\w*|śr\w*|czw\w*|pt|piąt\w*|sob\w*|ndz|niedz\w*)[.,]*\s+" + DATE_TOKEN, re.I)
WEEKDAYS_POLISH = {"pon": 0, "wt": 1, "śr": 2, "czw": 3, "pt": 4, "piąt": 4, "sob": 5, "ndz": 6, "niedz": 6}
LEAFLETS_PAGE = "https://www.lidl.pl/c/nasze-gazetki/s10008614"
LEAFLET_URL = r"https://www\.lidl\.pl/l/pl/gazetki/([a-z0-9-]+)/ar/0(?:\?_ab=1)?"
WEEKLY_LINK = re.compile(r'href="(https://www\.lidl\.pl/l/pl/gazetki/gazetka-\d{2}-\d{2}-(?:[a-z]+-)?kw\d{1,2}/ar/0)(?:\?_ab=1)?"')


def normalize(value):
    return " ".join(unicodedata.normalize("NFC", value).replace("\x00", "").split()).strip()


def money(value):
    return str(Decimal(value.replace(",", ".")).quantize(Decimal("0.01")))


def bbox(words):
    return [min(w["x0"] for w in words), min(w["top"] for w in words),
            max(w["x1"] for w in words), max(w["bottom"] for w in words)]


def lines(words, gap=12):
    """Preserve physical lines and split adjacent columns rather than PDF object order."""
    rows = []
    for word in sorted(words, key=lambda w: (w["top"], w["x0"])):
        row = next((r for r in reversed(rows[-5:]) if abs(r[0]["top"] - word["top"]) < 1.4), None)
        if row is None:
            rows.append([word])
        else:
            row.append(word)
    result = []
    for row in rows:
        segment = []
        for word in sorted(row, key=lambda w: w["x0"]):
            if segment and word["x0"] - segment[-1]["x1"] > gap:
                result.append(segment)
                segment = []
            segment.append(word)
        if segment:
            result.append(segment)
    return sorted(result, key=lambda row: (row[0]["top"], row[0]["x0"]))


def line_text(row):
    text = ""
    previous = None
    for word in row:
        if previous is not None:
            # The PDF sometimes switches font subsets within a word or before its comma.
            touches = abs(word["x0"] - previous["x1"]) <= .15
            same_face = word["fontname"].split("+")[-1].replace(",", "-") == previous["fontname"].split("+")[-1].replace(",", "-")
            fragment = len(previous["text"]) == 1 or len(word["text"]) == 1
            if not (touches and same_face and fragment):
                text += " "
        text += word["text"]
        previous = word
    return normalize(text)


def name_blocks(words):
    title = [w for w in words if "CondPro-Bold" in w["fontname"].replace(",", "-") and 7 <= w["size"] <= 18]
    blocks = []
    for row in lines(title):
        box = bbox(row)
        prior = next((b for b in reversed(blocks) if abs(b["bbox"][0] - box[0]) < 4
                      and -0.5 <= box[1] - b["bbox"][3] < 5), None)
        if prior is None:
            blocks.append({"words": list(row), "bbox": box})
        else:
            prior["words"].extend(row)
            prior["bbox"] = bbox(prior["words"])
    result = []
    for block in blocks:
        block["name"] = normalize(" ".join(line_text(r) for r in lines(block.pop("words"))))
        if not re.match(r"^(?:Limit|Szczegóły|Co to|Produkty|Więcej|R \d|KUCHNIALIDLA)\b", block["name"], re.I):
            result.append(block)
    return result


def classify(name):
    """Classify discovery only; this never maps a branded product to a generic ingredient."""
    value = name.lower()
    if re.search(r"\b(?:karma|kota|psa|kosmetyk|szampon|serum|krem do|płyn do|pościel|skarpet|świeca|dekorac|środek do|kąpielow|twarzy|ciała|prania|perfum|dezodorant|parkside|akumulator|wiertark)", value):
        return "NON_FOOD"
    if re.search(r"\btwaróg\s+sernikowy\b", value):
        return "DAIRY_EGGS"
    patterns = [
        ("COOKING", r"przypraw|oliwa|olej|ocet|sos\b|majonez|musztard|koncentrat|passat|przecier"),
        ("SWEETS_SNACKS", r"czekolad|cukierk|ciast[ak]|piernik|pralin|krówk|chips|żelk|chałw|delicje|kalendarz adwentowy|lody|rogal|pącz|drożdżów|babka |sernik|tort\b"),
        ("READY_MEALS", r"dania gotowe|zupa|antipasti|pełnowartościowy posiłek|pizza|panini|zapiekank|bigos"),
        ("PLANT_DRINKS", r"napój (?:migdałowy|owsiany|sojowy|ryżowy)"),
        ("DAIRY_EGGS", r"\bser minisalami\b"),
        ("MEAT_FISH", r"kurczak|schab|wołow|wieprz|indyk|indycz|kaczk|gęs|mięso|mielon|kiełbas|szynk|wędlin|parów|bekon|boczek|salami|kindziuk|kabanos|burger|łoso|pstrąg|karp\b|dorsz|śled|makrel|tuńczyk|krewet|halibut|morszczuk|mintaj|zębacz|perliczk|królik|polędwic|karków|wędzonka"),
        ("DAIRY_EGGS", r"mleko|masło|\bser\b|serek|skyr|twar|jogurt|kefir|śmietan|mozzarella|burrata|brie\b|camembert|mascarpone|jaja|jajka|gouda|fantasia w stylu greckim"),
        ("VEGETABLES", r"warzyw|pomidor|ogór|kapust|dyni|cukini|papryk|marchew|ziemniak|cebul|czosnek|broku|bruksel|kalafior|sałat|szpinak|burak|pieczar|rzodkiew|seler|imbir|ćwikła|chrzan|barszcz czerwony familijny"),
        ("DRY_GOODS", r"grzyby suszone"),
        ("FRUIT_NUTS", r"banan|jabł|śliw|nektaryn|mandaryn|pomarań|pomelo|awokad|kiwi|kaki|granat|mango|winogron|cytryn|grusz|borów|truskaw|malin|orzech|migdał|rodzyn|daktyl|morel|żurawin|bakali|pistacj"),
        ("DRY_GOODS", r"ryż|makaron|kasz|mąk|płatki|otręby|groch|fasol|ciecierzyc|soczewic|cukier\b|sól\b|skrobi|budyń|proszek do pieczenia"),
        ("BAKERY", r"chleb|bułk|bagiet|pinsa|spody do pizzy|tortill"),
        ("DRINKS", r"herbat|kaw[ayę]|napój|napoje|wod[ayę]|pepsi|sok|nektar|piwo|jasne pełne|budweiser|lech\b|paulaner|wino\b"),
    ]
    return next((category for category, pattern in patterns if re.search(pattern, value)), "UNCLASSIFIED")


def date_near(day, month, anchor):
    candidates = []
    for year in (anchor.year - 1, anchor.year, anchor.year + 1):
        try:
            candidates.append(date(year, int(month), int(day)))
        except ValueError:
            continue
    return min(candidates, key=lambda value: abs(value - anchor)).isoformat() if candidates else None


def offer_dates(text, anchor):
    starts, ends = set(), set()
    for marker, day, month in OFFER_DATE.findall(text):
        parsed = date_near(day, month, anchor)
        if parsed is None:
            continue
        if marker.lower() != "do":
            starts.add(parsed)
        if marker.lower() != "od":
            ends.add(parsed)
    return starts, ends


def has_weekday_conflict(text, anchor):
    for weekday, day, month in DATED_WEEKDAY.findall(text):
        parsed = date_near(day, month, anchor)
        expected = next(value for prefix, value in WEEKDAYS_POLISH.items() if weekday.lower().startswith(prefix))
        if parsed and date.fromisoformat(parsed).weekday() != expected:
            return True
    return False


def repair_font_maps(pdf):
    """Restore missing Unicode entries from the same embedded font and glyph mapping."""
    from pdfminer.pdftypes import PDFObjRef, resolve1
    from pdfminer.psparser import literal_name

    fonts = defaultdict(list)
    seen = set()
    for page in pdf.pages:
        for ref in resolve1(page.page_obj.resources.get("Font", {})).values():
            if not isinstance(ref, PDFObjRef) or ref.objid in seen:
                continue
            seen.add(ref.objid)
            spec = resolve1(ref)
            if (literal_name(spec.get("Subtype")) != "Type0"
                    or literal_name(spec.get("Encoding")) != "Identity-H"
                    or "LidlFont" not in literal_name(spec.get("BaseFont"))
                    or "ToUnicode" not in spec):
                continue
            descendant = resolve1(resolve1(spec["DescendantFonts"])[0])
            if literal_name(descendant.get("Subtype")) != "CIDFontType2":
                continue
            program = resolve1(descendant.get("FontDescriptor", {})).get("FontFile2")
            glyph_map = descendant.get("CIDToGIDMap")
            if not isinstance(program, PDFObjRef):
                continue
            if isinstance(glyph_map, PDFObjRef):
                encoding = glyph_map.objid
            elif glyph_map is None or literal_name(glyph_map) == "Identity":
                encoding = None
            else:
                continue
            unicode_map = pdf.rsrcmgr.get_font(ref.objid, spec).unicode_map
            if unicode_map is not None:
                fonts[program.objid, encoding].append(unicode_map.cid2unichr)

    for siblings in fonts.values():
        if len(siblings) < 2:
            continue
        characters = defaultdict(set)
        for mapping in siblings:
            for cid, value in mapping.items():
                characters[cid].add(value)
        agreed = {cid: next(iter(values)) for cid, values in characters.items() if len(values) == 1}
        for mapping in siblings:
            for cid, value in agreed.items():
                mapping.setdefault(cid, value)


def offer_dates(text, anchor):
    starts, ends = set(), set()
    for marker, day, month in OFFER_DATE.findall(text):
        parsed = date_near(day, month, anchor)
        if parsed is None:
            continue
        if marker.lower() != "do":
            starts.add(parsed)
        if marker.lower() != "od":
            ends.add(parsed)
    return starts, ends


def has_weekday_conflict(text, anchor):
    for weekday, day, month in DATED_WEEKDAY.findall(text):
        parsed = date_near(day, month, anchor)
        expected = next(value for prefix, value in WEEKDAYS_POLISH.items() if weekday.lower().startswith(prefix))
        if parsed and date.fromisoformat(parsed).weekday() != expected:
            return True
    return False


def repair_font_maps(pdf):
    """Restore missing Unicode entries from the same embedded font and glyph mapping."""
    from pdfminer.pdftypes import PDFObjRef, resolve1
    from pdfminer.psparser import literal_name

    fonts = defaultdict(list)
    seen = set()
    for page in pdf.pages:
        for ref in resolve1(page.page_obj.resources.get("Font", {})).values():
            if not isinstance(ref, PDFObjRef) or ref.objid in seen:
                continue
            seen.add(ref.objid)
            spec = resolve1(ref)
            if (literal_name(spec.get("Subtype")) != "Type0"
                    or literal_name(spec.get("Encoding")) != "Identity-H"
                    or "LidlFont" not in literal_name(spec.get("BaseFont"))
                    or "ToUnicode" not in spec):
                continue
            descendant = resolve1(resolve1(spec["DescendantFonts"])[0])
            if literal_name(descendant.get("Subtype")) != "CIDFontType2":
                continue
            program = resolve1(descendant.get("FontDescriptor", {})).get("FontFile2")
            glyph_map = descendant.get("CIDToGIDMap")
            if not isinstance(program, PDFObjRef):
                continue
            if isinstance(glyph_map, PDFObjRef):
                encoding = glyph_map.objid
            elif glyph_map is None or literal_name(glyph_map) == "Identity":
                encoding = None
            else:
                continue
            unicode_map = pdf.rsrcmgr.get_font(ref.objid, spec).unicode_map
            if unicode_map is not None:
                fonts[program.objid, encoding].append(unicode_map.cid2unichr)

    for siblings in fonts.values():
        if len(siblings) < 2:
            continue
        characters = defaultdict(set)
        for mapping in siblings:
            for cid, value in mapping.items():
                characters[cid].add(value)
        agreed = {cid: next(iter(values)) for cid, values in characters.items() if len(values) == 1}
        for mapping in siblings:
            for cid, value in agreed.items():
                mapping.setdefault(cid, value)


def extract_fields(name, text_lines, header, metadata, partial_banner=False):
    text = "\n".join(text_lines)
    lower = text.lower()
    reasons = []
    quantities = []
    for index, line in enumerate(text_lines):
        line = re.sub(r"^\d{1,4}[,.]\d{2}\*+\s+", "", line.strip())
        match = PACK.fullmatch(line)
        if match:
            count, value, unit = match.groups()
            if index and unit.lower().startswith("szt") and re.search(
                    r"(?:przy zakupie|wielokrotności|cena za)\s*$", text_lines[index - 1], re.I):
                continue
            amount = Decimal(value.replace(",", ".")) * int(count or 1)
            unit = unit.lower().rstrip(".")
            if unit in {"kg", "l"}:
                amount *= 1000
            unit = {"kg": "g", "l": "ml", "szt": "pcs"}.get(unit, unit)
            quantity = {"amount": format(amount.normalize(), "f"), "unit": unit, "sourceText": line}
            if quantity not in quantities:
                quantities.append(quantity)
    if len(quantities) != 1:
        reasons.append("QUANTITY_MISSING_OR_AMBIGUOUS")
    quantity = quantities[0] if len(quantities) == 1 else None
    category = classify(name)
    per_pack = re.search(r"cena\s+za\s+1\s+opak\.", lower)
    if quantity and quantity["unit"] == "g" and quantity["sourceText"].strip() in {"1 kg", "100 g"}:
        if "luzem" in name.lower():
            quantity["meaning"] = "WEIGHT_PRICE_BASIS"
        elif category == "MEAT_FISH" and not per_pack:
            quantity["meaning"] = "WEIGHT_PRICE_BASIS_PACK_WEIGHT_UNKNOWN"
            reasons.append("VARIABLE_PACK_WEIGHT")
        else:
            quantity["meaning"] = "ADVERTISED_AMOUNT"
    elif quantity:
        quantity["meaning"] = "ADVERTISED_AMOUNT"
    anchor = date.fromisoformat(metadata["offerStartDate"])
    card_start, card_end = offer_dates(text, anchor)
    header_start, header_end = offer_dates(header, anchor)
    # A local banner can be split by the card crop: its first line sits above the
    # title/price and its second line is inside it. Only join complementary pieces
    # from that spatially assigned banner, never the publication's metadata dates.
    if partial_banner:
        if not card_start and len(card_end) == len(header_start) == 1 and (not header_end or header_end == card_end):
            card_start = header_start
        elif not card_end and len(card_start) == len(header_end) == 1 and (not header_start or header_start == card_start):
            card_end = header_end
    matches_header = (len(header_start) == len(header_end) == 1
                      and ((card_start == header_start and not card_end) or (card_end == header_end and not card_start)))
    has_card_dates = bool(card_start or card_end) and not matches_header
    starts, ends = (card_start, card_end) if has_card_dates else (header_start, header_end)
    start = next(iter(starts)) if len(starts) == 1 else None
    end = next(iter(ends)) if len(ends) == 1 else None
    validity = {"from": None, "to": None, "basis": "CARD" if has_card_dates else "PAGE"}
    if start and end and start <= end:
        validity.update({"from": start, "to": end})
    elif start and not ends:
        validity["from"] = start
        reasons.append("END_DATE_NOT_STATED")
    elif end and not starts:
        validity["to"] = end
        reasons.append("START_DATE_NOT_STATED")
    else:
        reasons.append("VALIDITY_MISSING_OR_AMBIGUOUS")
    minimum = re.search(r"przy zakupie\s+(\d+)", lower)
    multiple = re.search(r"wielokrotności\s+(\d+)", lower)
    limit = re.search(r"limit:\s*(\d+(?:[,.]\d+)?)\s*(kg|opak\.|szt\.|pusz\.)", lower)
    complex_promo = bool(re.search(r"gratis|miksuj|mieszaj|drugi|druga|trzeci|tańszy produkt|wybrane produkty", lower))
    if complex_promo:
        reasons.append("COMPLEX_PROMOTION")
    if "region" in lower or "region" in header.lower():
        reasons.append("REGIONAL_SCOPE")
    if "przy zakupie" in lower and not minimum:
        reasons.append("MINIMUM_NOT_PARSED")
    if category in {"UNCLASSIFIED", "NON_FOOD"}:
        reasons.append(category)
    return {"quantity": quantity, "validity": validity, "category": category,
            "loyaltyRequired": "aplikacj" in lower or "lidl plus" in lower,
            "couponRequired": "kupon" in lower,
            "minimumItems": int(minimum.group(1)) if minimum else 1,
            "multipleItems": int(multiple.group(1)) if multiple else 1,
            "limit": {"value": limit.group(1), "unit": limit.group(2)} if limit else None,
            "conditionsText": text, "reviewReasons": reasons}


def is_free_pair_banner(words, regular, effective):
    """Tie both price labels and the 1+1 banner to the same horizontal pair."""
    first = regular["x0"]
    top = regular["top"]
    labels = [word for word in words if first - 5 <= word["x0"] < effective["x1"]
              and top - 130 <= word["top"] < top]
    regular_label = [word for word in labels if word["x0"] < effective["x0"] and word["top"] >= top - 65]
    if "cena poza promocją" not in " ".join(line_text(row).lower() for row in lines(regular_label)):
        return False
    for row in lines([word for word in labels if word["size"] >= 24], gap=35):
        if not re.fullmatch(r"1\s*\+\s*1", line_text(row)):
            continue
        right = bbox(row)[2]
        if any(word["text"].lower() == "gratis" and right <= word["x0"] <= right + 26
               and 0 <= word["top"] - row[0]["top"] <= 36 for word in labels):
            return True
    return False


def section_banners(schedule_lines, page_width, anchor):
    banners = []
    for row in schedule_lines:
        left, top, right, bottom = bbox(row)
        if abs(left + right - page_width) > page_width * .04 or right - left < page_width * .22:
            continue
        if min(word["size"] for word in row) < 16:
            continue
        text = line_text(row)
        starts, ends = offer_dates(text, anchor)
        if len(starts) == len(ends) == 1:
            banners.append((top, bottom, text))
    return banners


def extract_page(page, metadata, enhanced=False):
    words = [w for w in page.extract_words(extra_attrs=["fontname", "size"])
             if w["x0"] >= 0 and w["top"] >= 0 and w["x1"] <= page.width + .1 and w["bottom"] <= page.height + .1]
    names = name_blocks(words)
    prices = [w for w in words if "LidlFontPrice" in w["fontname"] and w["size"] >= 20 and MONEY.fullmatch(w["text"])]
    campaign_prices = [w for w in words if "LidlFontPrice" in w["fontname"] and w["size"] >= 20
                       and re.fullmatch(r"[−-]?\d{1,3}%\*?", w["text"])] if enhanced else []
    header = "\n".join(line_text(row) for row in lines([w for w in words if w["top"] < 62 and w["size"] <= 22]))
    anchor = date.fromisoformat(metadata["offerStartDate"])
    schedule_words = [w for w in words if "LidlFontPrice" not in w["fontname"] and w["size"] <= 22]
    schedule_lines = lines(schedule_words)
    page_starts, page_ends = offer_dates("\n".join(line_text(row) for row in schedule_lines), anchor)
    banners = section_banners(schedule_lines, page.width, anchor)
    one_page_window = len(page_starts) == len(page_ends) == 1
    regional = any("regionie" in w["text"].lower() for w in words)
    matches = []
    for price in prices:
        x = price["x0"]
        row_peers = [other["x0"] for other in prices if abs(other["top"] - price["top"]) <= 12
                     and abs(other["x0"] - x) >= page.width * .32]
        left_column = max(((x + peer) / 2 for peer in row_peers if peer < x), default=0)
        right_column = min(((x + peer) / 2 for peer in row_peers if peer > x), default=page.width)
        candidates = []
        for index, name in enumerate(names):
            box = name["bbox"]
            dx, dy = abs(price["x0"] - box[0]), price["top"] - box[3]
            if dx > page.width * .48 or dy > page.height * .34 or dy < -110:
                continue
            score = abs(dy) + dx * 1.65 + (140 if dy < -15 else 0)
            if not left_column <= box[0] <= right_column:
                score += 70
            elif box[1] <= price["bottom"] and box[3] >= price["top"]:
                score = dx * .8
            candidates.append((score, index))
        candidates.sort()
        if candidates:
            matches.append((price, candidates[0][1], candidates[1][0] - candidates[0][0] if len(candidates) > 1 else 999))
    # "Cena poza promocją / To wychodzi za sztukę" is one card with two prices.
    # The effective price may be physically nearer the neighbouring product's title.
    pair_prices = {}
    for k, (price, index, margin) in enumerate(matches):
        labels = [w for w in words if price["x0"] - 5 <= w["x0"] <= price["x0"] + 100
                  and price["top"] - 65 <= w["top"] < price["top"]]
        if "wychodzi" not in " ".join(w["text"] for w in labels).lower():
            continue
        paired = [(p, i, m) for p, i, m in matches if p["x0"] < price["x0"]
                  and price["x0"] - p["x0"] < page.width * .4 and abs(p["top"] - price["top"]) < 8]
        if paired:
            regular, index, regular_margin = max(paired, key=lambda v: v[0]["x0"])
            matches[k] = (price, index, margin)
            if regular_margin >= 25 and is_free_pair_banner(words, regular, price):
                pair_prices[id(price)] = (money(MONEY.fullmatch(regular["text"]).group(1)), id(regular))
    reference_prices = {reference for _, reference in pair_prices.values()} if enhanced else set()
    reuse = Counter(index for _, index, _ in matches)
    result = []
    for price, index, margin in matches:
        name = names[index]
        left = min(name["bbox"][0], price["x0"])
        right_candidates = [p["x0"] - 6 for p in prices if p["x0"] > left + 85 and abs(p["top"] - price["top"]) < 55]
        # Percentage-only campaigns also separate cards, even without a money anchor.
        right_candidates += [p["x0"] - 6 for p in campaign_prices if p["x0"] > left + 85
                             and abs(p["top"] - price["top"]) < 55]
        right_candidates += [n["bbox"][0] - 6 for other_index, n in enumerate(names) if other_index != index
                             and n["bbox"][0] > left + 85 and abs(n["bbox"][1] - name["bbox"][1]) < 40]
        right = min(right_candidates, default=page.width - 8)
        top = min(name["bbox"][1], price["top"] - 45)
        # Some date banners sit above the product title (e.g. a second offer window).
        upper_edge = min(name["bbox"][1], price["top"])
        previous_bottom = max([p["bottom"] for p in prices if p["bottom"] < upper_edge
                               and left - 3 <= p["x0"] < right], default=0)
        section = next(((bottom, text) for y, bottom, text in reversed(banners)
                        if bottom <= upper_edge and (one_page_window or previous_bottom < y)), None)
        banner_floor = max(section[0], previous_bottom) if section else previous_bottom
        above = [w for w in words if max(0, left - 12) <= w["x0"] < right and banner_floor < w["top"] < upper_edge
                 and w["size"] <= 22]
        banner = "\n".join(line_text(row) for row in lines(above))
        banner_starts, banner_ends = offer_dates(banner, anchor)
        if not (banner_starts or banner_ends) and section:
            banner = section[1]
            banner_starts, banner_ends = offer_dates(banner, anchor)
        has_banner = len(banner_starts) == len(banner_ends) == 1
        bottom = min([n["bbox"][1] - 5 for n in names if left - 3 <= n["bbox"][0] < right
                      and n["bbox"][1] > max(name["bbox"][3] + 8, price["top"] + price["size"] * .5)], default=page.height - 28)
        bottom = min(bottom, max(name["bbox"][3] + 85, price["bottom"] + 45), page.height - 28)
        context = [w for w in words if left - 2 <= w["x0"] < right and top - 1 <= w["top"] < bottom
                   and w["size"] <= 18 and "LidlFontPrice" not in w["fontname"]]
        text_lines = [line_text(row) for row in lines(context)]
        if enhanced:
            footer = next((i for i, line in enumerate(text_lines)
                           if re.search(r"^\*?\s*(?:ustalona w oparciu o ceny|co to jest nutri-score\?)", line, re.I)), len(text_lines))
            text_lines = text_lines[:footer]
        local_dates = bool(banner_starts or banner_ends)
        fields = extract_fields(name["name"], text_lines, banner if local_dates else header, metadata,
                                partial_banner=local_dates)
        if fields["validity"]["basis"] == "PAGE" and has_banner:
            fields["validity"]["basis"] = "BANNER"
        if fields["validity"]["basis"] == "PAGE" and (len(page_starts) > 1 or len(page_ends) > 1):
            fields["validity"] = {"from": None, "to": None, "basis": "AMBIGUOUS_PAGE"}
            fields["reviewReasons"].append("MULTIPLE_VALIDITY_WINDOWS")
        if page.page_number == 1 and len(prices) > 3:
            fields["reviewReasons"].append("COVER_TEASER")
        if regional and "REGIONAL_SCOPE" not in fields["reviewReasons"]:
            fields["reviewReasons"].append("REGIONAL_SCOPE")
        if reuse[index] > 1:
            fields["reviewReasons"].append("MULTIPLE_PRICES_FOR_NAME")
        if margin < 25:
            fields["reviewReasons"].append("AMBIGUOUS_LAYOUT")
        if name["bbox"][2] > right:
            fields["reviewReasons"].append("NAME_CROSSES_CARD_BOUNDARY")
        if price["top"] < name["bbox"][1]:
            fields["reviewReasons"].append("PRICE_PRECEDES_NAME")
        # Keep both anchors and the review flags. Publication also verifies the small print.
        pair = pair_prices.get(id(price))
        if pair and reuse[index] == 2:
            fields["freePairPrice"] = pair[0]
        if id(price) in reference_prices and reuse[index] == 2:
            fields["priceRole"] = "BUNDLE_REFERENCE"
        if enhanced:
            fields["nameBbox"] = [round(v, 2) for v in name["bbox"]]
            fields["sectionText"] = banner if local_dates else ""
            date_evidence = fields["conditionsText"] if fields["validity"]["basis"] == "CARD" else banner if has_banner else header
            if local_dates:
                date_evidence += "\n" + banner
            if has_weekday_conflict(date_evidence, anchor):
                fields["reviewReasons"].append("DATE_WEEKDAY_CONFLICT")
            if price["top"] < name["bbox"][1] and margin >= 25 and reuse[index] == 1 and (
                    name["bbox"][1] <= price["top"] + 14 and 0 <= name["bbox"][0] - price["x1"] <= 50
                    and name["bbox"][2] <= right):
                fields["reviewReasons"].remove("PRICE_PRECEDES_NAME")
            for line in page.lines:
                if (line["bottom"] - line["top"] < 2 and line["width"] >= (price["x1"] - price["x0"]) * .75
                        and line["x0"] <= price["x0"] + 5 and line["x1"] >= price["x1"] - 5
                        and price["top"] + price["size"] * .33 < line["top"] < price["bottom"] - price["size"] * .28):
                    fields["reviewReasons"].append("STRUCK_PRICE")
                    break
        result.append({"name": name["name"], "advertisedPrice": money(MONEY.fullmatch(price["text"]).group(1)),
                       "currency": "PLN", "page": page.page_number,
                       "bbox": [round(left - 2, 2), round(top - 2, 2), round(right, 2), round(bottom, 2)],
                       "priceBbox": [round(v, 2) for v in bbox([price])],
                       "pageHeader": header, **fields})
    stats = {"page": page.page_number, "textWords": len(words), "priceAnchors": len(prices),
             "unmatchedPriceAnchors": len(prices) - len(matches)}
    if enhanced:
        stats.update(width=page.width, height=page.height,
                     foodPage=page.page_number > 1 and (not words or any(classify(n["name"]) in FOOD for n in names)))
    return result, stats


AUDIT_FIELDS = ("name", "advertisedPrice", "quantity.amount", "quantity.unit", "quantity.meaning",
                "validity.from", "validity.to", "minimumItems", "multipleItems", "loyaltyRequired", "couponRequired", "limit")


def nested(row, path):
    for key in path.split("."):
        if not isinstance(row, dict):
            return None
        row = row.get(key)
    return row


def apply_audit(result, audit):
    """Compare independent source annotations, never turn parser confidence into verification."""
    if audit["pdfSha256"] != result["pdfSha256"]:
        raise ValueError("Audit belongs to a different source PDF")
    expected = {(r["page"], tuple(r["priceBbox"])): r for r in audit["records"]}
    if len(expected) != len(audit["records"]):
        raise ValueError("Duplicate audit anchors")
    found, outcomes = set(), []
    for row in result["offers"]:
        key = (row["page"], tuple(row["priceBbox"]))
        annotation = expected.get(key)
        if annotation is None:
            continue
        if set(annotation["expected"]) != set(AUDIT_FIELDS):
            raise ValueError("Every audit must check all required fields")
        found.add(key)
        errors = {field: {"expected": value, "actual": nested(row, field)}
                  for field, value in annotation["expected"].items() if nested(row, field) != value}
        row["verification"] = "MISMATCH" if errors else "VERIFIED_AGAINST_SOURCE"
        row["auditErrors"] = errors
        outcomes.append({"id": row["id"], "page": row["page"], "name": row["name"],
                         "outcome": row["verification"], "errors": errors})
    if set(expected) - found:
        raise ValueError("Audited offer missing from current extraction")
    matched = [r for r in result["offers"] if r.get("verification") == "VERIFIED_AGAINST_SOURCE"]
    result["audit"] = {"method": audit["method"], "reviewer": audit["reviewer"], "recordsChecked": len(outcomes),
        "matchingRecords": len(matched), "mismatchingRecords": len(outcomes) - len(matched), "outcomes": outcomes}
    result["summary"]["verified"] = len(matched)
    result["summary"]["verifiedDistinctProducts"] = len({(normalize(r["name"]).lower(), nested(r, "quantity.amount"), nested(r, "quantity.unit")) for r in matched})
    result["summary"]["verifiedWithoutReviewFlags"] = sum(not r["reviewReasons"] for r in matched)


def apply_publication_review(result, review):
    """A reviewed source is an explicit allowlist, bound to the complete PDF and price anchors.

    Parser output for a changed/unreviewed document is never automatically published.
    Source corrections remain distinguishable from the raw extraction in offers.json.
    """
    if (review["pdfSha256"] != result["pdfSha256"] or review["pages"] != result["summary"]["pages"]
            or review["sourceId"] != result["source"]["id"]):
        raise ValueError("UNREVIEWED_LEAFLET: source PDF changed; publication review required")
    key = lambda r: (r["page"], tuple(r["priceBbox"]))
    annotations = {key(r): r for r in review["records"]}
    if len(annotations) != len(review["records"]) or set(annotations) != {key(r) for r in result["offers"]}:
        raise ValueError("INCOMPLETE_REVIEW: every extracted offer must have exactly one disposition")
    application = []
    for row in result["offers"]:
        annotation = annotations[key(row)]
        if annotation["sourcePrice"] != row["advertisedPrice"]:
            raise ValueError("REVIEW_PRICE_MISMATCH")
        row["publicationReview"] = {"decision": annotation["decision"], "reason": annotation["reason"]}
        if annotation["decision"] != "PUBLISH":
            continue
        offer = dict(annotation["offer"])
        if not offer["validFrom"] or not offer["validTo"] or offer["validFrom"] > offer["validTo"]:
            raise ValueError("Invalid reviewed dates")
        if Decimal(offer["amount"]) <= 0 or offer["unit"] not in {"g", "ml", "pcs"}:
            raise ValueError("Invalid reviewed amount")
        if offer["weighted"] and (offer["unit"] != "g" or offer["minimum"] != 1 or offer["multiple"] != 1):
            raise ValueError("Unsupported weighted offer")
        if offer["price"] is None and not (offer["bundlePrice"] and offer["bundleSize"]):
            raise ValueError("Missing exact reviewed price")
        offer.update(page=row["page"], sourcePrice=row["advertisedPrice"], sourceUrl=result["source"]["flyerUrlAbsolute"],
                     productId=f"leaflet:{result['pdfSha256'][:16]}:{row['id']}")
        application.append(offer)
        row["publicationReview"]["correctedFields"] = offer
    result["applicationOffers"] = application
    result["summary"].update(reviewedCandidates=len(annotations), reviewedProducts=len(application),
                             dispositions=dict(Counter(r["decision"] for r in review["records"])),
                             reviewReasons=dict(Counter(r["reason"] for r in review["records"] if r["decision"] != "PUBLISH")))


def fetch(url, allowed_host, target, max_bytes, timeout=20, revalidate=False):
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname != allowed_host or parsed.username or parsed.port not in {None, 443}:
        raise ValueError("Unexpected source URL")
    headers = {"User-Agent": "DishGenie-LeafletPilot/1.0"}
    etag_path = target.with_suffix(target.suffix + ".etag")
    if revalidate and target.exists() and etag_path.exists():
        headers["If-None-Match"] = etag_path.read_text(encoding="utf-8")
    request = Request(url, headers=headers)
    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            raise ValueError("Source redirects are not allowed")
    try:
        with build_opener(NoRedirect).open(request, timeout=timeout) as response:
            if urlparse(response.url).hostname != allowed_host:
                raise ValueError("Unexpected source redirect")
            body = response.read(max_bytes + 1)
            etag = response.headers.get("ETag")
    except HTTPError as error:
        if error.code == 304 and "If-None-Match" in headers:
            error.close()
            target.touch()
            return 0
        raise
    if len(body) > max_bytes:
        raise ValueError("Source exceeds size limit")
    with NamedTemporaryFile(dir=target.parent, delete=False) as temporary:
        temporary_path = Path(temporary.name)
        try:
            temporary.write(body)
            temporary.close()
            temporary_path.replace(target)
        finally:
            temporary_path.unlink(missing_ok=True)
    if revalidate:
        if etag:
            etag_path.write_text(etag, encoding="utf-8")
        else:
            etag_path.unlink(missing_ok=True)
    return len(body)


def leaflet_metadata(url, cache, refresh=False):
    match = re.fullmatch(LEAFLET_URL, url)
    if not match:
        raise ValueError("Use an official Polish nationwide leaflet URL")
    slug = match.group(1)
    target = cache / f"{slug}.json"
    size = 0
    fetched = refresh or not target.exists() or time.time() - target.stat().st_mtime > 21600
    if fetched:
        api = "https://endpoints.leaflets.schwarz/v4/flyer?" + urlencode({"flyer_identifier": slug, "region_id": 0, "region_code": 0})
        try:
            size = fetch(api, "endpoints.leaflets.schwarz", target, 5_000_000)
        except HTTPError as error:
            if error.code in {404, 410}:
                error.close()
                raise ValueError("LEAFLET_SOURCE_RETIRED") from error
            raise
    payload = json.loads(target.read_text())
    metadata = payload["flyer"]
    if not payload.get("success") or metadata.get("clientLocale") != "lidl/pl-PL" or not metadata.get("pages"):
        raise ValueError("Unsupported leaflet metadata")
    UUID(metadata["id"])
    if not re.fullmatch(LEAFLET_URL, metadata["flyerUrlAbsolute"]):
        raise ValueError("Unsupported leaflet URL")
    return metadata, size, int(fetched)


def leaflet_pdf(metadata, cache, refresh=False):
    revision = hashlib.sha256(metadata["pdfUrl"].encode()).hexdigest()[:16]
    target = cache / f"{metadata['id']}-{revision}.pdf"
    if refresh or not target.exists() or time.time() - target.stat().st_mtime > 21600:
        return target, fetch(metadata["pdfUrl"], "assets.leaflets.schwarz", target, 60_000_000, timeout=30, revalidate=True), 1
    return target, 0, 0


def acquire(url, cache, refresh=False):
    metadata, size, requests = leaflet_metadata(url, cache, refresh)
    pdf, pdf_size, pdf_requests = leaflet_pdf(metadata, cache, refresh)
    return metadata, pdf, size + pdf_size, requests + pdf_requests


def discover_current(cache, today, refresh=False):
    overview = cache / "leaflets-overview.html"
    transferred = fetch(LEAFLETS_PAGE, "www.lidl.pl", overview, 2_000_000, timeout=10)
    requests = 1
    urls = list(dict.fromkeys(WEEKLY_LINK.findall(overview.read_text(encoding="utf-8"))))
    if not urls or len(urls) > 8:
        raise ValueError("Unsupported weekly leaflet list")
    matches = []
    for url in urls:
        # The link date is only a prefilter. Publication dates come from the official metadata.
        slug = re.fullmatch(LEAFLET_URL, url).group(1)
        link_date = date_near(slug[8:10], slug[11:13], today)
        if not link_date or not today - timedelta(days=14) <= date.fromisoformat(link_date) <= today:
            continue
        try:
            metadata, size, fetched = leaflet_metadata(url, cache, refresh=True)
        except ValueError as error:
            if str(error) == "LEAFLET_SOURCE_RETIRED":
                continue
            raise
        transferred += size
        requests += fetched
        start = date.fromisoformat(metadata["offerStartDate"])
        end = date.fromisoformat(metadata["offerEndDate"])
        if metadata["name"] == "Gazetka" and start <= today <= end:
            matches.append((start, metadata))
    if not matches:
        raise ValueError("NO_CURRENT_LEAFLET")
    _, metadata = max(matches, key=lambda entry: entry[0])
    # Metadata discovery always confirms the selected file. A local hit alone cannot extend offer freshness.
    pdf, size, fetched = leaflet_pdf(metadata, cache, True)
    return metadata, pdf, transferred + size, requests + fetched


def render_review(result, pdf_path, output):
    import pypdfium2 as pdfium
    document = pdfium.PdfDocument(pdf_path)
    image_path = f"pages/{result['pdfSha256'][:12]}"
    images = output / image_path
    images.mkdir(parents=True, exist_ok=True)
    for n in sorted({o["page"] for o in result["offers"] if o["category"] != "NON_FOOD"}):
        target = images / f"{n:03}.jpg"
        if not target.exists():
            document[n - 1].render(scale=1.8).to_pil().convert("RGB").save(target, quality=82)
    cards = []
    for row in result["offers"]:
        if row["category"] == "NON_FOOD":
            continue
        quantity = row["quantity"]
        amount = f"{quantity['amount']} {quantity['unit']}" if quantity else "?"
        reviewed = row.get("publicationReview", {})
        verified = row.get("verification") == "VERIFIED_AGAINST_SOURCE" or reviewed.get("decision") == "PUBLISH"
        correction = ('<p>Sprawdzone pola do aplikacji:</p><pre>' + html.escape(json.dumps(reviewed["correctedFields"], ensure_ascii=False, indent=2)) + '</pre>') if "correctedFields" in reviewed else ''
        cards.append(f'<article data-verified="{str(verified).lower()}"><h3>{html.escape(row["id"])} · s. {row["page"]} · {html.escape(row["name"])}</h3>'
                     f'<p><b>{row["advertisedPrice"]} PLN · {amount}</b> · {html.escape(str(row["validity"]))}</p>'
                     f'<p>{html.escape(row.get("verification", "UNREVIEWED"))} · {html.escape(", ".join(row["reviewReasons"]) or "STRUCTURE_OK_UNAUDITED")}</p>'
                     f'<p>{html.escape(reviewed.get("decision", ""))} {html.escape(reviewed.get("reason", ""))}</p>'
                     f'{correction}<details><summary>Surowy odczyt i strona źródłowa</summary><pre>{html.escape(row["conditionsText"])}</pre>'
                     f'<img loading="lazy" src="{image_path}/{row["page"]:03}.jpg" alt="Strona {row["page"]}"></details></article>')
    summary = result["summary"]
    checked = f'{summary["reviewedCandidates"]} rozstrzygniętych rekordów' if "reviewedCandidates" in summary else f'{summary["verified"]} potwierdzonych wystąpień'
    intro = (f'<p><b>{summary.get("reviewedProducts", summary.get("verifiedDistinctProducts", 0))} pozycji potwierdzonych do wykorzystania</b> '
             f'({checked}). {summary["candidates"]} rekordów-kandydatów z {summary["pages"]} stron. '
             f'Koszt zewnętrznego API: 0 USD.</p>'
             '<p>Surowy odczyt jest oddzielony od sprawdzonych pól. Ten plik jest raportem ekstrakcji; nie zapisuje cen w bazie aplikacji. Nie oznacza pełnego pokrycia reklam procentowych i samych zdjęć.</p>'
             '<label>Szukaj <input id="search" type="search"></label> '
             '<label>Widok <select id="filter"><option value="all">Wszystkie</option><option value="verified">Potwierdzone</option><option value="other">Pozostałe</option></select></label>')
    controls = '<script>function filter(){const q=document.querySelector("#search").value.toLocaleLowerCase();const v=document.querySelector("#filter").value;document.querySelectorAll("article").forEach(a=>{a.hidden=!a.textContent.toLocaleLowerCase().includes(q)||(v==="verified"&&a.dataset.verified!=="true")||(v==="other"&&a.dataset.verified==="true")})}document.querySelector("#search").oninput=filter;document.querySelector("#filter").onchange=filter;'
    if summary["verified"]:
        controls += 'document.querySelector("#filter").value="verified";filter();'
    controls += '</script>'
    output.joinpath("review.html").write_text('<!doctype html><meta charset="utf-8"><title>Lidl — kontrola importu</title>'
        '<style>body{font:16px system-ui;max-width:1100px;margin:30px auto;padding:16px;background:#fafafa}article{background:white;border:1px solid #ccc;padding:16px;margin:15px 0}pre{white-space:pre-wrap}img{max-width:850px;width:100%}</style>'
        '<h1>Lidl — kontrola importu pełnej gazetki</h1>' + intro + "".join(cards) + controls, encoding="utf-8")


def confirm_weight(row):
    quantity = row["quantity"]
    if not quantity or quantity["unit"] != "g":
        return
    text = normalize(row["conditionsText"]).lower()
    declared = re.findall(r"(?:cena (?:za|poza promocją:|przed obniżką:)\s*|/)\s*(\d+(?:[,.]\d+)?)\s*(kg|g)\b", text)
    bases = {Decimal(value.replace(",", ".")) * (1000 if unit == "kg" else 1) for value, unit in declared}
    advertised = re.findall(r"cena za\s+(\d+(?:[,.]\d+)?)\s*(kg|g)\b", text)
    advertised_bases = {Decimal(value.replace(",", ".")) * (1000 if unit == "kg" else 1) for value, unit in advertised}
    explicit = Decimal(quantity["amount"]) in bases
    by_weight = quantity["meaning"].startswith("WEIGHT_PRICE_BASIS")
    fixed = bool(re.search(r"cena\s+za\s+1\s+opak\.|\d[,.]\d{2}/opak\.", text))
    loose = "luzem" in row["name"].lower()
    weight_limit = bool(re.search(r"\blimit:\s*\d+(?:[,.]\d+)?\s*kg\b", text))
    repeated_basis = quantity["sourceText"] == "1 kg" and sum(line.strip() == "1 kg" for line in row["conditionsText"].lower().splitlines()) > 1
    # A limit in kilograms on a card with an explicit reference per gram/kilogram disambiguates
    # deli counters, including cheese. A fixed pack keeps its explicit price per package.
    by_weight = by_weight or weight_limit and explicit and not fixed and not re.search(r"[x×]", quantity["sourceText"])
    if by_weight and fixed:
        if not loose and not bases:
            quantity["meaning"] = "ADVERTISED_AMOUNT"
        else:
            row["reviewReasons"].append("CONFLICTING_SALE_UNITS")
            return
    elif by_weight and advertised_bases - {Decimal(quantity["amount"])}:
        row["reviewReasons"].append("CONFLICTING_SALE_UNITS")
        return
    elif by_weight and (loose or explicit or weight_limit or repeated_basis):
        quantity["meaning"] = "WEIGHT_PRICE_BASIS"
        quantity["packageWeight"] = None
    else:
        return
    row["reviewReasons"] = [reason for reason in row["reviewReasons"] if reason != "VARIABLE_PACK_WEIGHT"]


def atomic_json(path, document):
    with NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as temporary:
        temporary_path = Path(temporary.name)
    try:
        temporary_path.write_text(json.dumps(document, ensure_ascii=False), encoding="utf-8")
        temporary_path.replace(path)
    finally:
        temporary_path.unlink(missing_ok=True)


def ocr_fragment(document, page, bounds, scale, psm, deadline):
    left, top, right, bottom = bounds
    if not (left < right and top < bottom):
        raise ValueError("Invalid OCR fragment")
    scale = min(scale, 2200 / max(right - left, bottom - top))
    with closing(document[page["page"] - 1]) as source:
        with closing(source.render(scale=scale, crop=(left, page["height"] - bottom, page["width"] - right, top))) as bitmap:
            image = BytesIO()
            bitmap.to_pil().save(image, format="PNG")
    output = subprocess.run(["tesseract", "stdin", "stdout", "-l", OCR_LANGUAGE, "--psm", str(psm), "-c", "tessedit_create_tsv=1"],
                            input=image.getvalue(), capture_output=True, check=True,
                            env={**os.environ, "OMP_THREAD_LIMIT": "1"},
                            timeout=max(.1, min(5, deadline - time.monotonic()))).stdout.decode("utf-8")
    grouped = defaultdict(list)
    for token in csv.DictReader(StringIO(output), delimiter="\t", quoting=csv.QUOTE_NONE):
        if token["level"] == "5" and token["text"] and float(token["conf"]) >= 45:
            grouped[tuple(token[field] for field in ("block_num", "par_num", "line_num"))].append(token["text"])
    return "\n".join(" ".join(words) for words in grouped.values())[:6000]


def preview(pdf_path, number, kind, bounds, target):
    import pypdfium2 as pdfium

    with pdfium.PdfDocument(pdf_path) as document:
        with closing(document[number - 1]) as page:
            width, height = page.get_size()
            if kind == "header":
                bounds = [0, 0, width, min(66, height)]
            left, top, right, bottom = bounds
            left, top, right, bottom = max(0, left), max(0, top), min(width, right), min(height, bottom)
            if not (left < right and top < bottom):
                raise ValueError("Invalid source fragment")
            scale = min(3, 1100 / max(right - left, bottom - top))
            crop = (left, height - bottom, width - right, top)
            with closing(page.render(scale=scale, crop=crop)) as bitmap:
                bitmap.to_pil().convert("RGB").save(target, quality=85)


def refine_card(row, metadata, header, card_text):
    native = row["conditionsText"]
    anchor = date.fromisoformat(metadata["offerStartDate"])
    evidence = row.setdefault("ocrEvidence", {})
    validity = row["validity"]
    if header:
        starts, ends = offer_dates(header["text"], anchor)
        if len(starts) == len(ends) == 1 and not has_weekday_conflict(header["text"], anchor):
            start, end = next(iter(starts)), next(iter(ends))
            if validity["basis"] not in {"CARD", "BANNER", "AMBIGUOUS_PAGE"} and (not validity["from"] or validity["from"] == start) and (
                    not validity["to"] or validity["to"] == end) and start <= end:
                row["validity"] = {"from": start, "to": end, "basis": "OCR_PAGE"}
                row["reviewReasons"] = [flag for flag in row["reviewReasons"] if flag not in DATE_FLAGS]
                evidence["validity"] = header
            elif validity["basis"] in {"PAGE", "AMBIGUOUS_PAGE"}:
                row["reviewReasons"].append("OCR_DATE_CONFLICT")
                evidence["validity"] = header
    if card_text:
        evidence["card"] = card_text
        ocr = card_text["text"]
        observed = extract_fields(row["name"], ocr.splitlines(), "", metadata)
        if observed["couponRequired"] and not row["couponRequired"]:
            row["couponRequired"] = True
            evidence["couponRequired"] = card_text
        if (observed["loyaltyRequired"] or row["couponRequired"]) and not row["loyaltyRequired"]:
            row["loyaltyRequired"] = True
            evidence["loyaltyRequired"] = card_text
        known, other = row["quantity"], observed["quantity"]
        if other and known and (known["amount"], known["unit"]) != (other["amount"], other["unit"]):
            row["reviewReasons"].append("OCR_QUANTITY_CONFLICT")
        elif other and not known and re.search(r"(?m)^\s*(?:\d+(?:[,.]\d+)?\s*)(?:g|kg|ml|l|szt\.)\s*$", ocr, re.I):
            row["quantity"] = other
            row["reviewReasons"] = [flag for flag in row["reviewReasons"] if flag != "QUANTITY_MISSING_OR_AMBIGUOUS"]
            confirm_weight(row)
        card_validity = observed["validity"]
        if card_validity["from"] and card_validity["to"] and not has_weekday_conflict(ocr, anchor):
            if row["validity"]["basis"] == "CARD" and any(row["validity"][key] not in {None, card_validity[key]} for key in ("from", "to")):
                row["reviewReasons"].append("OCR_DATE_CONFLICT")
            elif row["validity"]["basis"] != "CARD" or not all(row["validity"][key] for key in ("from", "to")):
                row["validity"] = {**card_validity, "basis": "OCR_CARD"}
                row["reviewReasons"] = [flag for flag in row["reviewReasons"] if flag not in DATE_FLAGS]
        term_patterns = {
            "minimumItems": r"przy zakupie\s+(\d+)\s+(opak\.|szt\.)",
            "multipleItems": r"wielokrotności\s+(\d+)\s+(opak\.|szt\.)",
            "limit": r"limit:\s*(\d+(?:[,.]\d+)?)\s*(kg|g|opak\.|szt\.) na (kupon|paragon|ofertę)\b",
        }
        for field, pattern in term_patterns.items():
            native_terms = set(re.findall(pattern, normalize(native).lower()))
            matches = list(re.finditer(pattern, normalize(ocr).lower()))
            read_terms = {m.groups() for m in matches}
            if read_terms and read_terms - native_terms:
                marker = {"minimumItems": "przy zakupie", "multipleItems": "wielokrotności", "limit": "limit:"}[field]
                if not native_terms and len(read_terms) == 1 and normalize(native).lower().endswith(marker):
                    row["conditionsText"] = native.rstrip()[:-len(marker)] + matches[0].group()
                    amount, unit, *_ = matches[0].groups()
                    row[field] = {"value": amount, "unit": unit} if field == "limit" else int(amount)
                    if field == "minimumItems":
                        row["reviewReasons"] = [flag for flag in row["reviewReasons"] if flag != "MINIMUM_NOT_PARSED"]
                    evidence[field] = card_text
                else:
                    row["reviewReasons"].append("OCR_TERMS_REQUIRE_REVIEW")
        if row.get("freePairPrice"):
            expected = normalize(ocr).lower()
            terms = re.search(r"cena za 1 (opak\.|szt\.) przy zakupie 2 \1:\s*(\d+[,.]\d{2})/\1", expected)
            if terms:
                if money(terms[2]) != row["advertisedPrice"]:
                    row["reviewReasons"].append("OCR_PRICE_CONFLICT")
                elif not re.search(r"przy zakupie 2 (?:opak\.|szt\.):\s*\d+[,.]\d{2}/", normalize(native).lower()):
                    row["conditionsText"] += "\n" + terms[0]


def apply_ocr(result, pdf_path, cache, metadata, cache_key, max_pages, deadline):
    import pypdfium2 as pdfium

    started = time.monotonic()
    measurement = {"ocrPages": [], "ocrCalls": 0, "ocrCacheHits": 0, "ocrSeconds": 0, "partialReason": None}
    if not max_pages:
        return measurement
    try:
        version = subprocess.run(["tesseract", "--version"], capture_output=True, check=True, timeout=2).stdout.splitlines()[0]
        languages = subprocess.run(["tesseract", "--list-langs"], capture_output=True, check=True, timeout=2).stdout.decode()
        if OCR_LANGUAGE not in languages.splitlines():
            raise ValueError("Polish OCR data unavailable")
    except (OSError, ValueError, subprocess.SubprocessError):
        return {**measurement, "partialReason": "OCR_UNAVAILABLE"}
    language_dir = re.search(r'"([^"]+)"', languages.splitlines()[0])
    model = Path(language_dir[1]) / f"{OCR_LANGUAGE}.traineddata" if language_dir else None
    model_hash = hashlib.sha256(model.read_bytes()).digest() if model and model.is_file() else languages.encode()
    version = hashlib.sha256(version + model_hash).hexdigest()[:16]
    rows_by_page = defaultdict(list)
    for row in result["offers"]:
        if row["category"] in FOOD and row["page"] > 1:
            rows_by_page[row["page"]].append(row)

    def page_priority(page):
        rows = rows_by_page[page["page"]]
        return (not any(row.get("freePairPrice") or "Od Od" in row["pageHeader"] for row in rows), page["page"])

    with pdfium.PdfDocument(pdf_path) as document:
        for page in sorted(result["pages"], key=page_priority):
            page_number = page["page"]
            width, height = page["width"], page["height"]
            rendered = False

            def read(bounds, scale, psm):
                nonlocal rendered
                bounds = [round(value, 2) for value in bounds]
                key = hashlib.sha256(repr((cache_key, version, OCR_LANGUAGE, page_number, bounds, scale, psm)).encode()).hexdigest()
                target = cache / f"ocr-{key}.json"
                if target.exists():
                    measurement["ocrCacheHits"] += 1
                    return json.loads(target.read_text())
                if time.monotonic() >= deadline:
                    measurement["partialReason"] = "OCR_TIME_BUDGET"
                    return None
                if not rendered and len(measurement["ocrPages"]) >= max_pages:
                    measurement["partialReason"] = measurement["partialReason"] or "OCR_PAGE_BUDGET"
                    return None
                if not rendered:
                    measurement["ocrPages"].append(page_number)
                    rendered = True
                measurement["ocrCalls"] += 1
                try:
                    text = ocr_fragment(document, page, bounds, scale, psm, deadline)
                    evidence = {"page": page_number, "bbox": bounds, "text": text}
                    atomic_json(target, evidence)
                    return evidence
                except (OSError, subprocess.SubprocessError, ValueError):
                    measurement["partialReason"] = "OCR_FRAGMENT_FAILED"
                    return None

            rows = rows_by_page[page_number]
            need_header = any(set(row["reviewReasons"]) & DATE_FLAGS and row["validity"]["basis"] != "CARD" for row in rows)
            header = read([0, 0, width, min(66, height)], 3, 6) if need_header else None
            for row in rows:
                left, top, right, bottom = row["bbox"]
                card = None
                terms_read = normalize(row["conditionsText"]).lower()
                if (row.get("freePairPrice") or "QUANTITY_MISSING_OR_AMBIGUOUS" in row["reviewReasons"]
                        or row["validity"]["basis"] == "CARD" and set(row["reviewReasons"]) & DATE_FLAGS
                        or terms_read.endswith(("limit:", "przy zakupie", "wielokrotności"))):
                    # The pair's effective price is placed to the right of the regular-price column.
                    if row.get("freePairPrice"):
                        right = max(right, row["priceBbox"][2] + 8)
                    card = read([max(0, left), max(0, top), min(width, right), min(height, bottom)], 3.4, 6)
                refine_card(row, metadata, header if set(row["reviewReasons"]) & DATE_FLAGS else None, card)
            if page["foodPage"] and (not page["priceAnchors"] or page["unmatchedPriceAnchors"]):
                scanned = read([0, 0, width, height], 2.4, 11)
                if scanned and re.search(r"\d[,.]\d\d\b", scanned["text"]):
                    page["unmatchedOcr"] = scanned
    measurement["ocrSeconds"] = round(time.monotonic() - started, 4)
    return measurement


def run(metadata, pdf_path, output, cache, render=False, reviewed_sha=None, enhanced=False, ocr_pages=0, deadline=None):
    import pdfplumber
    started, cpu = time.perf_counter(), time.process_time()
    if pdf_path.stat().st_size > 60_000_000:
        raise ValueError("PDF exceeds 60 MB limit")
    sha = hashlib.sha256(pdf_path.read_bytes()).hexdigest()
    parser_hash = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    enhanced = enhanced and sha != reviewed_sha
    recover_fonts = sha != reviewed_sha
    cache_key = hashlib.sha256((VERSION + parser_hash + sha + str(recover_fonts)
                                + str(enhanced) + json.dumps(metadata, sort_keys=True)).encode()).hexdigest()
    cached = cache / f"extracted-{cache_key}.json"
    hit = cached.exists()
    if hit:
        result = json.loads(cached.read_text())
    else:
        rows, pages = [], []
        with pdfplumber.open(pdf_path) as pdf:
            if len(pdf.pages) != len(metadata["pages"]) or len(pdf.pages) > 200:
                raise ValueError("Incomplete PDF or oversized leaflet")
            # Reviewed editions are bound to precisely the original set of price anchors.
            if recover_fonts:
                repair_font_maps(pdf)
            for page in pdf.pages:
                offers, stats = extract_page(page, metadata, enhanced)
                rows.extend(offers)
                pages.append(stats)
                page.close()
        if not enhanced and not any(p["priceAnchors"] for p in pages):
            raise ValueError("No native price text: OCR is required; no empty catalog produced")
        for index, row in enumerate(sorted(rows, key=lambda r: (r["page"], r["priceBbox"][1], r["priceBbox"][0])), 1):
            row["id"] = f"offer-{index:03}"
            row["sourceUrl"] = metadata["flyerUrlAbsolute"]
            row["status"] = "NEEDS_REVIEW" if row["reviewReasons"] else "STRUCTURE_OK_UNAUDITED"
        result = {"version": VERSION, "pdfSha256": sha, "source": {k: metadata[k] for k in
                  ["id", "title", "pdfUrl", "flyerUrlAbsolute", "offerStartDate", "offerEndDate"]}, "pages": pages, "offers": rows}
        atomic_json(cached, result)
    result["measurement"] = {"cacheHit": hit, "extractionSeconds": round(time.perf_counter() - started, 4),
        "cpuSeconds": round(time.process_time() - cpu, 4), "peakRssBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (1 if sys.platform == "darwin" else 1024),
        "paidModelApiCalls": 0, "paidModelApiCostUsd": "0.00", "ocrCalls": 0,
        "pagesProcessed": 0 if hit else len(result["pages"]), "pdfBytes": pdf_path.stat().st_size,
        "excludes": ["engineering time", "manual verification", "hosting and electricity"]}
    if enhanced:
        result["enhanced"] = True
        # A separate name keeps the exact revision available even if the shop replaces the URL.
        revision = cache / f"source-{sha}.pdf"
        if not revision.exists() and pdf_path.parent == cache:
            try:
                os.link(pdf_path, revision)
            except FileExistsError:
                pass
        for row in result["offers"]:
            row["native"] = {field: deepcopy(row[field]) for field in ("quantity", "validity", "conditionsText", "reviewReasons")}
            confirm_weight(row)
        result["measurement"].update(apply_ocr(result, pdf_path, cache, metadata, parser_hash + sha, ocr_pages, deadline or time.monotonic() + 55))
        for row in result["offers"]:
            row["status"] = "NEEDS_REVIEW" if row["reviewReasons"] else "STRUCTURE_OK_UNAUDITED"
    result["summary"] = {"pages": len(result["pages"]), "priceAnchors": sum(p["priceAnchors"] for p in result["pages"]),
        "candidates": len(result["offers"]), "categories": dict(Counter(r["category"] for r in result["offers"])),
        "structurallyCompleteUnaudited": sum(not r["reviewReasons"] for r in result["offers"]),
        "published": 0, "verified": 0}
    output.mkdir(parents=True, exist_ok=True)
    output.joinpath("offers.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    if render:
        render_started = time.perf_counter()
        render_review(result, pdf_path, output)
        result["measurement"]["reviewRenderSeconds"] = round(time.perf_counter() - render_started, 4)
    result["measurement"]["runSeconds"] = round(time.perf_counter() - started, 4)
    return result


def main():
    started = time.perf_counter()
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--flyer-url")
    source.add_argument("--current", action="store_true", help="Download the active Polish weekly Lidl leaflet")
    parser.add_argument("--metadata", type=Path)
    parser.add_argument("--pdf", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cache-dir", type=Path, default=Path("reports/leaflet-cache"))
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--enhanced", action="store_true", help="Validate weight bases and use local OCR on uncertain cards")
    parser.add_argument("--ocr-pages", type=int, default=MAX_OCR_PAGES, choices=range(0, MAX_OCR_PAGES + 1), metavar="0..32")
    parser.add_argument("--render-review", action="store_true")
    parser.add_argument("--audit", type=Path, help="Source annotations for measured correctness, not model confidence")
    parser.add_argument("--publication-review", type=Path, help="Complete reviewed publication allowlist, bound to source SHA-256")
    args = parser.parse_args()
    args.cache_dir.mkdir(parents=True, exist_ok=True)
    if args.current:
        cutoff = time.time() - 14 * 86400
        for pattern in ("gazetka-*.json", "extracted-*.json", "ocr-*.json", "*.pdf", "*.pdf.etag"):
            for entry in args.cache_dir.glob(pattern):
                if entry.is_file() and entry.stat().st_mtime < cutoff:
                    entry.unlink(missing_ok=True)
    if args.flyer_url:
        metadata, pdf_path, downloaded, requests = acquire(args.flyer_url, args.cache_dir, args.refresh)
    elif args.current:
        metadata, pdf_path, downloaded, requests = discover_current(
            args.cache_dir, datetime.now(ZoneInfo("Europe/Warsaw")).date(), args.refresh)
    elif args.metadata and args.pdf:
        payload = json.loads(args.metadata.read_text())
        metadata, pdf_path, downloaded, requests = payload.get("flyer", payload), args.pdf, 0, 0
    else:
        parser.error("Provide --current, --flyer-url or both --metadata and --pdf")
    review = json.loads(args.publication_review.read_text()) if args.publication_review else None
    result = run(metadata, pdf_path, args.output, args.cache_dir, args.render_review, review["pdfSha256"] if review else None,
                 enhanced=args.enhanced, ocr_pages=args.ocr_pages, deadline=time.monotonic() + max(0, 78 - (time.perf_counter() - started)))
    if args.publication_review:
        if not args.current or review["pdfSha256"] == result["pdfSha256"]:
            apply_publication_review(result, review)
            if args.render_review:
                render_review(result, pdf_path, args.output)
    if args.audit:
        apply_audit(result, json.loads(args.audit.read_text()))
        verified = [r for r in result["offers"] if r.get("verification") == "VERIFIED_AGAINST_SOURCE"]
        args.output.joinpath("verified-offers.json").write_text(json.dumps({"source": result["source"], "pdfSha256": result["pdfSha256"],
            "notice": "Source-checked extraction. Not published, not yet mapped to recipe ingredients.", "offers": verified}, ensure_ascii=False, indent=2), encoding="utf-8")
        if args.render_review:
            render_review(result, pdf_path, args.output)
    else:
        args.output.joinpath("verified-offers.json").unlink(missing_ok=True)
    result["measurement"]["downloadedBytes"] = downloaded
    result["measurement"]["sourceHttpRequests"] = requests
    result["measurement"]["totalSeconds"] = round(time.perf_counter() - started, 4)
    args.output.joinpath("offers.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"summary": result["summary"], "measurement": result["measurement"]}, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) == 10 and sys.argv[1] == "--preview":
        preview(Path(sys.argv[2]), int(sys.argv[3]), sys.argv[4], list(map(float, sys.argv[5:9])), Path(sys.argv[9]))
    else:
        main()
