// Dice odds for John Company checks: roll n dice, the LOWEST die decides: 1-2 success, 3-4 failure, 5-6 catastrophic failure.
export interface Odds { success: number; failure: number; catastrophe: number }
export function checkOdds(dice: number): Odds {
  if (dice <= 0) return { success: 0, failure: 1, catastrophe: 0 }
  const noSuccess = Math.pow(4 / 6, dice) // every die >= 3
  const allHigh = Math.pow(2 / 6, dice) // every die >= 5
  return { success: 1 - noSuccess, failure: noSuccess - allHigh, catastrophe: allHigh }
}
export const pct = (x: number): string => (x > 0 && x < 0.005 ? '<1%' : x < 1 && x > 0.995 ? '>99%' : `${Math.round(x * 100)}%`) // never print a real risk as 0%
/** Probability a given die roll (d6) of 6 occurs at least once among n dice (officer loss checks). */
export const atLeastOneSix = (n: number): number => 1 - Math.pow(5 / 6, n)
