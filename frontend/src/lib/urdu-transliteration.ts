/**
 * Urdu Phonetic Transliteration Engine
 * 
 * Converts Roman Urdu (English phonetic typing) to Urdu script.
 * Examples:
 *   "Doodh"    -> "دودھ"
 *   "Cheeni"   -> "چینی"
 *   "Aata"     -> "آٹا"
 *   "Chawal"   -> "چاول"
 *   "Ghee"     -> "گھی"
 *   "Biscuits" -> "بسکٹ"
 */

// 1. High-frequency Roman Urdu Dictionary (Prioritized for POS, Bakery, Retail & Grocery)
export const URDU_DICTIONARY: Record<string, string> = {
  // Required core examples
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

  // Bakery & Confectionery items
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
  "shwarma": "شاورما",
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
  "fresh milk": "تازہ دودھ",
  "egg": "انڈا",
  "eggs": "انڈے",
  "anda": "انڈا",
  "ande": "انڈے",
  "anday": "انڈے",

  // Sweets & Desserts
  "mithai": "مٹھائی",
  "jalebi": "جلیبی",
  "gulab jamun": "گلاب جامن",
  "gulabjamun": "گلاب جامن",
  "barfi": "برفی",
  "halwa": "حلوہ",
  "rasgulla": "رس گلہ",
  "laddu": "لڈو",
  "laddoo": "لڈو",
  "cham cham": "چم چم",
  "chamcham": "چم چم",
  "kheer": "کھیر",
  "custard": "کسٹرڈ",
  "pudding": "پڈنگ",
  "falooda": "فالودہ",
  "ice cream": "آئس کریم",
  "icecream": "آئس کریم",

  // Snacks & Savory
  "samosa": "سموسہ",
  "samose": "سموسے",
  "pakora": "پکوڑا",
  "pakore": "پکوڑے",
  "kachori": "کچوری",
  "chaat": "چاٹ",
  "chana chaat": "چنا چاٹ",
  "dahi bhallay": "دہی بھلے",

  // Grocery & Staples
  "sugar": "چینی",
  "flour": "آٹا",
  "maida": "میدہ",
  "suji": "سوجی",
  "sooji": "سوجی",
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
  "sarson": "سرسوں",
  "namak": "نمک",
  "salt": "نمک",
  "mirch": "مرچ",
  "laal mirch": "لال مرچ",
  "lal mirch": "لال مرچ",
  "hari mirch": "ہری مرچ",
  "kali mirch": "کالی مرچ",
  "haldi": "ہلدی",
  "zeera": "زیرہ",
  "zira": "زیرہ",
  "dhania": "دھنیا",
  "dhaniya": "دھنیا",
  "garam masala": "گرم مصالحہ",
  "masala": "مصالحہ",
  "shakar": "شکر",
  "gur": "گڑ",
  "gurr": "گڑ",

  // Beverages
  "chai": "چائے",
  "chaye": "چائے",
  "tea": "چائے",
  "patti": "پتی",
  "coffee": "کافی",
  "pani": "پانی",
  "water": "پانی",
  "sharbat": "شربت",
  "juice": "جوس",
  "mango juice": "مینگو جوس",
  "apple juice": "ایپل جوس",
  "orange juice": "اورنج جوس",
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

  // Toiletries & Household
  "sabun": "صابن",
  "soap": "صابن",
  "surf": "سرف",
  "detergent": "سرف",
  "shampoo": "شیمپو",
  "toothpaste": "ٹوتھ پیسٹ",
  "tissue": "ٹشو",
  "tissues": "ٹشو",
  "shopper": "شاپر",
  "bag": "بیگ",

  // Adjectives, Packaging & Units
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
  "saaf": "صاف",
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
  "quarter": "کوارٹر",
  "one": "ایک",
  "two": "دو",
  "three": "تین",
  "four": "چار",
  "five": "پانچ",
  "six": "چھ",
  "seven": "سات",
  "eight": "آٹھ",
  "nine": "نو",
  "ten": "دس",
  "aik": "ایک",
  "ek": "ایک",
  "do": "دو",
  "teen": "تین",
  "chaar": "چار",
  "char": "چار",
  "paanch": "پانچ",
  "che": "چھ",
  "saat": "سات",
  "aath": "آٹھ",
  "ath": "آٹھ",
  "nau": "نو",
  "das": "دس",
};

// 2. Ordered Phonetic Transliteration Rules (Longest-match-first)
const PHONETIC_RULES: [string, string][] = [
  // 3-character sequences
  ["chh", "چھ"],

  // 2-character aspirated consonants & digraphs
  ["kh", "کھ"],
  ["gh", "گھ"],
  ["ch", "چ"],
  ["jh", "جھ"],
  ["th", "تھ"],
  ["Th", "ٹھ"],
  ["dh", "دھ"],
  ["Dh", "ڈھ"],
  ["ph", "پھ"],
  ["bh", "بھ"],
  ["rh", "ڑھ"],
  ["sh", "ش"],
  ["zh", "ژ"],

  // 2-character vowels / diphthongs
  ["oo", "و"],
  ["ee", "ی"],
  ["aa", "ا"],
  ["ai", "ائی"],
  ["au", "او"],
  ["aw", "او"],
  ["ou", "و"],
  ["ea", "ی"],
  ["ie", "ی"],
  ["ey", "ے"],
  ["ay", "ے"],

  // Single characters
  ["T", "ٹ"],
  ["t", "ت"],
  ["D", "ڈ"],
  ["d", "د"],
  ["R", "ڑ"],
  ["r", "ر"],
  ["b", "ب"],
  ["p", "پ"],
  ["j", "ج"],
  ["z", "ز"],
  ["s", "س"],
  ["S", "ص"],
  ["f", "ف"],
  ["q", "ق"],
  ["k", "ک"],
  ["g", "گ"],
  ["l", "ل"],
  ["m", "م"],
  ["n", "ن"],
  ["w", "و"],
  ["v", "و"],
  ["h", "ہ"],
  ["H", "ح"],
  ["y", "ی"],
  ["x", "کس"],
  ["c", "ک"],
];

/**
 * Transliterates a single Roman Urdu word into Urdu script
 */
export function transliterateWord(word: string): string {
  if (!word) return "";

  const trimmed = word.trim();
  const lower = trimmed.toLowerCase();

  // 1. Check dictionary exact match
  if (URDU_DICTIONARY[lower]) {
    return URDU_DICTIONARY[lower];
  }

  // Check English plural suffixes ('s' or 'es')
  if (lower.endsWith("s") && URDU_DICTIONARY[lower.slice(0, -1)]) {
    return URDU_DICTIONARY[lower.slice(0, -1)];
  }
  if (lower.endsWith("es") && URDU_DICTIONARY[lower.slice(0, -2)]) {
    return URDU_DICTIONARY[lower.slice(0, -2)];
  }

  // 2. Algorithmic Phonetic Transliteration
  let res = "";
  let i = 0;
  const n = trimmed.length;

  // Handle word-initial vowels
  if (trimmed.startsWith("aa") || trimmed.startsWith("Aa") || trimmed.startsWith("AA")) {
    res += "آ";
    i = 2;
  } else if (trimmed.startsWith("a") || trimmed.startsWith("A")) {
    res += "ا";
    i = 1;
  } else if (trimmed.startsWith("ee") || trimmed.startsWith("Ee") || trimmed.startsWith("i") || trimmed.startsWith("I")) {
    res += "ای";
    i = trimmed.startsWith("ee") || trimmed.startsWith("Ee") ? 2 : 1;
  } else if (trimmed.startsWith("oo") || trimmed.startsWith("Oo") || trimmed.startsWith("u") || trimmed.startsWith("U") || trimmed.startsWith("o") || trimmed.startsWith("O")) {
    res += "او";
    i = trimmed.startsWith("oo") || trimmed.startsWith("Oo") ? 2 : 1;
  }

  while (i < n) {
    let matched = false;

    // Try multi-character patterns: length 3, 2, 1
    for (const len of [3, 2, 1]) {
      if (i + len <= n) {
        const sub = trimmed.slice(i, i + len);
        for (const [pat, urdu] of PHONETIC_RULES) {
          if (sub === pat || sub.toLowerCase() === pat.toLowerCase()) {
            res += urdu;
            i += len;
            matched = true;
            break;
          }
        }
        if (matched) break;
      }
    }

    if (!matched) {
      const ch = trimmed[i];
      const chLower = ch.toLowerCase();
      if ("aeiou".includes(chLower)) {
        if (chLower === "a") res += "ا";
        else if (chLower === "i" || chLower === "e") res += "ی";
        else if (chLower === "o" || chLower === "u") res += "و";
      } else {
        // Keep non-alphabetic or unhandled chars as is
        res += ch;
      }
      i += 1;
    }
  }

  return res;
}

/**
 * Transliterates all Roman Urdu / English words in a text string into Urdu script,
 * preserving numbers, punctuation, whitespace, and existing Urdu characters intact.
 */
export function transliterateText(text: string): string {
  if (!text) return "";

  // Regular expression matching continuous sequences of Latin characters [a-zA-Z]+
  return text.replace(/[a-zA-Z]+/g, (match) => {
    return transliterateWord(match);
  });
}

/**
 * Checks whether the text contains any English / Latin characters [a-zA-Z]
 */
export function containsLatin(text: string): boolean {
  return /[a-zA-Z]/.test(text);
}
