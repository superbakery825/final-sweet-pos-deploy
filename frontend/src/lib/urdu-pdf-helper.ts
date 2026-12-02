/**
 * Urdu & Arabic PDF Reshaper and Font Integration for jsPDF
 * 
 * Provides:
 * 1. Base64 font registration into jsPDF Virtual File System (VFS)
 * 2. Contextual Arabic/Urdu character reshaping into Unicode Presentation Forms
 * 3. Bidirectional (BiDi) reordering for Left-to-Right rendering engines like jsPDF
 */

import type jsPDF from "jspdf";
import { NOTO_SANS_ARABIC_BASE64 } from "./urdu-font-base64";

export const ARABIC_FONT_NAME = "NotoSansArabic";

// Mapping of Urdu / Arabic characters to Unicode Presentation Forms
// Array structure: [isolated, initial, medial, final, connectsWithNext]
const ARABIC_GLYPHS: Record<number, [number, number, number, number, boolean]> = {
  0x0622: [0xFE81, 0xFE81, 0xFE82, 0xFE82, false], // آ
  0x0627: [0xFE8D, 0xFE8D, 0xFE8E, 0xFE8E, false], // ا
  0x0628: [0xFE8F, 0xFE91, 0xFE92, 0xFE90, true],  // ب
  0x067E: [0xFB56, 0xFB58, 0xFB59, 0xFB57, true],  // پ
  0x062A: [0xFE95, 0xFE97, 0xFE98, 0xFE96, true],  // ت
  0x0679: [0xFB66, 0xFB68, 0xFB69, 0xFB67, true],  // ٹ
  0x062B: [0xFE99, 0xFE9B, 0xFE9C, 0xFE9A, true],  // ث
  0x062C: [0xFE9D, 0xFE9F, 0xFEA0, 0xFE9E, true],  // ج
  0x0686: [0xFB7A, 0xFB7C, 0xFB7D, 0xFB7B, true],  // چ
  0x062D: [0xFEA1, 0xFEA3, 0xFEA4, 0xFEA2, true],  // ح
  0x062E: [0xFEA5, 0xFEA7, 0xFEA8, 0xFEA6, true],  // خ
  0x062F: [0xFEA9, 0xFEA9, 0xFEAA, 0xFEAA, false], // د
  0x0688: [0xFB88, 0xFB88, 0xFB89, 0xFB89, false], // ڈ
  0x0630: [0xFEAB, 0xFEAB, 0xFEAC, 0xFEAC, false], // ذ
  0x0631: [0xFEAD, 0xFEAD, 0xFEAE, 0xFEAE, false], // ر
  0x0691: [0xFB8C, 0xFB8C, 0xFB8D, 0xFB8D, false], // ڑ
  0x0632: [0xFEAF, 0xFEAF, 0xFEB0, 0xFEB0, false], // ز
  0x0698: [0xFB8A, 0xFB8A, 0xFB8B, 0xFB8B, false], // ژ
  0x0633: [0xFEB1, 0xFEB3, 0xFEB4, 0xFEB2, true],  // س
  0x0634: [0xFEB5, 0xFEB7, 0xFEB8, 0xFEB6, true],  // ش
  0x0635: [0xFEB9, 0xFEBB, 0xFEBC, 0xFEBA, true],  // ص
  0x0636: [0xFEBD, 0xFEBF, 0xFEC0, 0xFEBE, true],  // ض
  0x0637: [0xFEC1, 0xFEC3, 0xFEC4, 0xFEC2, true],  // ط
  0x0638: [0xFEC5, 0xFEC7, 0xFEC8, 0xFEC6, true],  // ظ
  0x0639: [0xFEC9, 0xFECB, 0xFECC, 0xFECA, true],  // ع
  0x063A: [0xFECD, 0xFECF, 0xFED0, 0xFECE, true],  // غ
  0x0641: [0xFED1, 0xFED3, 0xFED4, 0xFED2, true],  // ف
  0x0642: [0xFED5, 0xFED7, 0xFED8, 0xFED6, true],  // ق
  0x06A9: [0xFED9, 0xFEDB, 0xFEDC, 0xFEDA, true],  // ک
  0x0643: [0xFED9, 0xFEDB, 0xFEDC, 0xFEDA, true],  // ك
  0x06AF: [0xFB92, 0xFB94, 0xFB95, 0xFB93, true],  // گ
  0x0644: [0xFEDD, 0xFEDF, 0xFEE0, 0xFEDE, true],  // ل
  0x0645: [0xFEE1, 0xFEE3, 0xFEE4, 0xFEE2, true],  // م
  0x0646: [0xFEE5, 0xFEE7, 0xFEE8, 0xFEE6, true],  // ن
  0x06BA: [0xFB9E, 0xFB9E, 0xFB9F, 0xFB9F, false], // ں
  0x0648: [0xFEED, 0xFEED, 0xFEEE, 0xFEEE, false], // و
  0x0624: [0xFE85, 0xFE85, 0xFE86, 0xFE86, false], // ؤ
  0x06C1: [0xFEE9, 0xFEEB, 0xFEEC, 0xFEEA, true],  // ہ
  0x0647: [0xFEE9, 0xFEEB, 0xFEEC, 0xFEEA, true],  // ه
  0x06BE: [0xFBAA, 0xFBAC, 0xFBAD, 0xFBAB, true],  // ھ
  0x0621: [0xFE80, 0xFE80, 0xFE80, 0xFE80, false], // ء
  0x0626: [0xFE89, 0xFE8B, 0xFE8C, 0xFE8A, true],  // ئ
  0x06CC: [0xFEF1, 0xFEF3, 0xFEF4, 0xFEF2, true],  // ی
  0x064A: [0xFEF1, 0xFEF3, 0xFEF4, 0xFEF2, true],  // ي
  0x06D2: [0xFBAE, 0xFBAE, 0xFBAF, 0xFBAF, false], // ے
  0x0651: [0x0651, 0x0651, 0x0651, 0x0651, false], // Shaddah
};

function handleLamAlif(text: string): string {
  return text
    .replace(/لا/g, "\uFEFB")
    .replace(/لآ/g, "\uFEF5")
    .replace(/لأ/g, "\uFEF7")
    .replace(/لإ/g, "\uFEF9");
}

export function isArabicChar(code: number): boolean {
  return (code >= 0x0600 && code <= 0x06FF) || (code >= 0xFB50 && code <= 0xFDFF) || (code >= 0xFE70 && code <= 0xFEFF);
}

export function containsArabic(text: string): boolean {
  if (!text) return false;
  for (let i = 0; i < text.length; i++) {
    if (isArabicChar(text.charCodeAt(i))) return true;
  }
  return false;
}

function reshapeString(text: string): string {
  text = handleLamAlif(text);
  const chars = Array.from(text);
  const result: string[] = [];

  for (let i = 0; i < chars.length; i++) {
    const code = chars[i].charCodeAt(0);
    const entry = ARABIC_GLYPHS[code];
    if (!entry) {
      result.push(chars[i]);
      continue;
    }

    let prevConnects = false;
    if (i > 0) {
      const prevCode = chars[i - 1].charCodeAt(0);
      const prevEntry = ARABIC_GLYPHS[prevCode];
      if (prevEntry && prevEntry[4]) prevConnects = true;
    }

    let nextConnects = false;
    if (i < chars.length - 1) {
      const nextCode = chars[i + 1].charCodeAt(0);
      const nextEntry = ARABIC_GLYPHS[nextCode];
      if (nextEntry) nextConnects = true;
    }

    let formIdx = 0;
    if (prevConnects && nextConnects && entry[4]) {
      formIdx = 2; // medial
    } else if (prevConnects) {
      formIdx = 3; // final
    } else if (nextConnects && entry[4]) {
      formIdx = 1; // initial
    } else {
      formIdx = 0; // isolated
    }

    result.push(String.fromCharCode(Number(entry[formIdx])));
  }
  return result.join("");
}

/**
 * Reshapes Urdu/Arabic words into cursive ligatures and reorders text chunks
 * so they render Right-to-Left correctly inside jsPDF.
 */
export function shapeUrdu(text: string): string {
  if (!text) return "";
  if (!containsArabic(text)) return text;

  const reshaped = reshapeString(text);
  
  // Segment into tokens: Urdu words vs numbers, punctuation, Latin words
  const tokens = reshaped.split(/(\s+|[0-9\.\,\:\-\+\/\(\)]+)/);
  const reversedTokens = tokens.map((token) => {
    let hasRtl = false;
    for (let i = 0; i < token.length; i++) {
      if (isArabicChar(token.charCodeAt(i))) {
        hasRtl = true;
        break;
      }
    }
    if (hasRtl) {
      return Array.from(token).reverse().join("");
    }
    return token;
  }).reverse();

  return reversedTokens.join("");
}

/**
 * Registers NotoSansArabic-Regular TrueType font in the jsPDF document.
 */
export function ensureArabicFont(doc: jsPDF): string {
  try {
    const fontFileName = "NotoSansArabic-Regular.ttf";
    if (!(doc as any).existsFileInVFS?.(fontFileName)) {
      doc.addFileToVFS(fontFileName, NOTO_SANS_ARABIC_BASE64);
    }
    const fontList = doc.getFontList();
    const existing = fontList[ARABIC_FONT_NAME] || [];
    if (!existing.includes("normal")) {
      doc.addFont(fontFileName, ARABIC_FONT_NAME, "normal");
    }
    if (!existing.includes("bold")) {
      doc.addFont(fontFileName, ARABIC_FONT_NAME, "bold");
    }
    return ARABIC_FONT_NAME;
  } catch (err) {
    console.error("Could not register Arabic font in jsPDF:", err);
    return "times";
  }
}
