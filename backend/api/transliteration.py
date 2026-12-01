import re
from fastapi import APIRouter, Query
from pydantic import BaseModel
from typing import Dict, Any

router = APIRouter(prefix="/api", tags=["Transliteration"])

# High-frequency Roman Urdu Dictionary (Prioritized for POS, Bakery, Retail & Grocery)
URDU_DICTIONARY: Dict[str, str] = {
    # Core user requirements
    "doodh": "دودھ",
    "dudh": "دودھ",
    "cheeni": "چینی",
    "chini": "چینی",
    "aata": "آٹا",
    "atta": "آٹا",
    "ata": "آٹا",
    "chawal": "چاول",
    "chawl": "چاول",
    "chaawal": "چاول",
    "ghee": "گھی",
    "ghi": "گھی",
    "biscuits": "بسکٹ",
    "biscuit": "بسکٹ",
    "biskut": "بسکٹ",
    "biskit": "بسکٹ",

    # Bakery & Confectionery
    "cake": "کیک",
    "cakes": "کیک",
    "bread": "بریڈ",
    "double roti": "ڈبل روٹی",
    "doubleroti": "ڈبل روٹی",
    "roti": "روٹی",
    "rusk": "رسک",
    "rusks": "رسک",
    "ras": "رس",
    "rus": "رس",
    "bun": "بن",
    "buns": "بن",
    "patty": "پیٹی",
    "patties": "پیٹیز",
    "pattie": "پیٹی",
    "pastry": "پیسٹری",
    "pastries": "پیسٹریز",
    "roll": "رول",
    "rolls": "رول",
    "pizza": "پیزا",
    "burger": "برگر",
    "burgers": "برگر",
    "sandwich": "سینڈوچ",
    "shawarma": "شاورما",
    "nimko": "نمکو",
    "chips": "چپس",
    "cream": "کریم",
    "butter": "مکھن",
    "makhan": "مکھن",
    "makkhan": "مکھن",
    "cheese": "پنیر",
    "paneer": "پنیر",
    "dahi": "دہی",
    "yogurt": "دہی",
    "milk": "دودھ",
    "egg": "انڈا",
    "eggs": "انڈے",
    "anda": "انڈا",
    "ande": "انڈے",
    "anday": "انڈے",

    # Sweets & Desserts
    "mithai": "مٹھائی",
    "jalebi": "جلیبی",
    "gulab jamun": "گلاب جامن",
    "gulabjamun": "گلاب جامن",
    "barfi": "برفی",
    "halwa": "حلوہ",
    "rasgulla": "رس گلہ",
    "laddu": "لڈو",
    "laddoo": "لڈو",
    "kheer": "کھیر",
    "custard": "کسٹرڈ",
    "ice cream": "آئس کریم",
    "icecream": "آئس کریم",

    # Snacks & Savory
    "samosa": "سموسہ",
    "samose": "سموسے",
    "pakora": "پکوڑا",
    "pakore": "پکوڑے",
    "kachori": "کچوری",
    "chaat": "چاٹ",

    # Grocery & Staples
    "sugar": "چینی",
    "flour": "آٹا",
    "maida": "میدہ",
    "suji": "سوجی",
    "besan": "بیسن",
    "rice": "چاول",
    "basmati": "باسمتی",
    "daal": "دال",
    "dal": "دال",
    "chana": "چنا",
    "chane": "چنے",
    "masoor": "مسور",
    "moong": "مونگ",
    "mash": "ماش",
    "oil": "تیل",
    "tel": "تیل",
    "cooking oil": "کوکنگ آئل",
    "namak": "نمک",
    "salt": "نمک",
    "mirch": "مرچ",
    "laal mirch": "لال مرچ",
    "lal mirch": "لال مرچ",
    "hari mirch": "ہری مرچ",
    "kali mirch": "کالی مرچ",
    "haldi": "ہلدی",
    "zeera": "زیرہ",
    "dhania": "دھنیا",
    "garam masala": "گرم مصالحہ",
    "masala": "مصالحہ",
    "shakar": "شکر",
    "gur": "گڑ",

    # Beverages
    "chai": "چائے",
    "chaye": "چائے",
    "tea": "چائے",
    "patti": "پتی",
    "coffee": "کافی",
    "pani": "پانی",
    "water": "پانی",
    "sharbat": "شربت",
    "juice": "جوس",
    "cold drink": "کولڈ ڈرنک",
    "colddrink": "کولڈ ڈرنک",
    "pepsi": "پیپسی",
    "coke": "کوک",
    "sprite": "سپرائٹ",
    "fanta": "فینٹا",
    "seven up": "سیون اپ",
    "sevenup": "سیون اپ",
    "dew": "ڈیو",
    "sting": "اسٹنگ",

    # Household
    "sabun": "صابن",
    "soap": "صابن",
    "surf": "سرف",
    "shampoo": "شیمپو",
    "tissue": "ٹشو",
    "shopper": "شاپر",
    "bag": "بیگ",

    # Units & Adjectives
    "meetha": "میٹھا",
    "meethi": "میٹھی",
    "namkeen": "نمکین",
    "chota": "چھوٹا",
    "choti": "چھوٹی",
    "chotay": "چھوٹے",
    "bara": "بڑا",
    "bari": "بڑی",
    "bare": "بڑے",
    "special": "خصوصی",
    "super": "سپر",
    "fresh": "تازہ",
    "taza": "تازہ",
    "kilo": "کلو",
    "kg": "کلو",
    "gram": "گرام",
    "gm": "گرام",
    "liter": "لیٹر",
    "litre": "لیٹر",
    "ltr": "لیٹر",
    "packet": "پیکٹ",
    "pack": "پیک",
    "dabba": "ڈبہ",
    "box": "باکس",
    "darjan": "درجن",
    "dozen": "درجن",
    "half": "ہاف",
    "full": "فل",
}

PHONETIC_RULES = [
    ("chh", "چھ"),
    ("kh", "کھ"),
    ("gh", "گھ"),
    ("ch", "چ"),
    ("jh", "جھ"),
    ("th", "تھ"),
    ("Th", "ٹھ"),
    ("dh", "دھ"),
    ("Dh", "ڈھ"),
    ("ph", "پھ"),
    ("bh", "بھ"),
    ("rh", "ڑھ"),
    ("sh", "ش"),
    ("zh", "ژ"),
    ("oo", "و"),
    ("ee", "ی"),
    ("aa", "ا"),
    ("ai", "ائی"),
    ("au", "او"),
    ("aw", "او"),
    ("ou", "و"),
    ("ea", "ی"),
    ("ie", "ی"),
    ("ey", "ے"),
    ("ay", "ے"),
    ("T", "ٹ"),
    ("t", "ت"),
    ("D", "ڈ"),
    ("d", "د"),
    ("R", "ڑ"),
    ("r", "ر"),
    ("b", "ب"),
    ("p", "پ"),
    ("j", "ج"),
    ("z", "ز"),
    ("s", "س"),
    ("S", "ص"),
    ("f", "ف"),
    ("q", "ق"),
    ("k", "ک"),
    ("g", "گ"),
    ("l", "ل"),
    ("m", "م"),
    ("n", "ن"),
    ("w", "و"),
    ("v", "و"),
    ("h", "ہ"),
    ("H", "ح"),
    ("y", "ی"),
    ("x", "کس"),
    ("c", "ک"),
]

def transliterate_word(word: str) -> str:
    if not word:
        return ""
    
    clean_lower = word.strip().lower()
    if clean_lower in URDU_DICTIONARY:
        return URDU_DICTIONARY[clean_lower]
        
    if clean_lower.endswith("s") and clean_lower[:-1] in URDU_DICTIONARY:
        return URDU_DICTIONARY[clean_lower[:-1]]
    if clean_lower.endswith("es") and clean_lower[:-2] in URDU_DICTIONARY:
        return URDU_DICTIONARY[clean_lower[:-2]]
        
    res = ""
    i = 0
    n = len(word)
    
    if word.startswith(("aa", "Aa", "AA")):
        res += "آ"
        i = 2
    elif word.startswith(("a", "A")):
        res += "ا"
        i = 1
    elif word.startswith(("ee", "Ee", "i", "I")):
        res += "ای"
        i = 2 if word.startswith(("ee", "Ee")) else 1
    elif word.startswith(("oo", "Oo", "u", "U", "o", "O")):
        res += "او"
        i = 2 if word.startswith(("oo", "Oo")) else 1
        
    while i < n:
        matched = False
        for l in (3, 2, 1):
            if i + l <= n:
                sub = word[i:i+l]
                for pat, ur in PHONETIC_RULES:
                    if sub == pat or sub.lower() == pat.lower():
                        res += ur
                        i += l
                        matched = True
                        break
                if matched:
                    break
        if not matched:
            ch = word[i]
            if ch.lower() in "aeiou":
                if ch.lower() == "a":
                    res += "ا"
                elif ch.lower() in "ie":
                    res += "ی"
                elif ch.lower() in "ou":
                    res += "و"
            else:
                res += ch
            i += 1
            
    return res

def transliterate_text(text: str) -> str:
    if not text:
        return ""
    return re.sub(r'[a-zA-Z]+', lambda m: transliterate_word(m.group(0)), text)

class TransliterateRequest(BaseModel):
    text: str

@router.get("/transliterate-urdu")
def transliterate_get(text: str = Query(..., description="Text in Roman Urdu to transliterate")):
    return {"original": text, "urdu": transliterate_text(text)}

@router.post("/transliterate-urdu")
def transliterate_post(req: TransliterateRequest):
    return {"original": req.text, "urdu": transliterate_text(req.text)}
