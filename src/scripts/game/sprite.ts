/** The player: an 11 x 17 pixel version of the portrait (dark suit, white shirt, silver tie). */
export const SPRITE = {
  stand: [
    "..HHHHHHH..",
    ".HHHHHHHHH.",
    ".HHHHHHHHH.",
    ".HSSSSSSSH.",
    "..SSSESSE..",
    "..SSSSSSS..",
    "...SSSSS...",
    "..KWWTWWK..",
    ".KKKWTWKKK.",
    ".KKKKTKKKK.",
    ".KKKKTKKKK.",
    ".SKKKKKKKS.",
    "..KKKKKKK..",
    "..KKK.KKK..",
    "..KKK.KKK..",
    "..KK...KK..",
    ".KKK...KKK.",
  ],
  walk: ["...KKKKK...", "...KK.KK...", "..KK...KK..", ".KKK....KK.", ".........KK"],
  jump: ["..KKKKKKK..", ".KKK...KKK.", ".KK.....KK.", "...........", "..........."],
};
export const COLORS: Record<string, string> = {
  H: "#1f1714",
  S: "#c69276",
  E: "#1f1714",
  W: "#f1ece6",
  T: "#c8cdd3",
  K: "#141010",
};
export const PX = 3;
