/**
 * Tailwind CSS Class Merger Utility
 * ==================================
 * Combines conditional class names (clsx) and resolves conflicting Tailwind CSS rules (tailwind-merge).
 */

import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Merges multiple conditional class names into a single clean Tailwind class string.
 *
 * @param inputs - Variable list of string, array, or conditional class objects
 * @returns Deduplicated and resolved Tailwind CSS class string
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
