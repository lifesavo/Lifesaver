// Barcode encoders for store loyalty cards. Pure functions, no dependencies.
// Each encoder returns a string of modules: "1" = bar, "0" = space.

export type BarcodeFormat = "auto" | "code128" | "upca" | "ean13" | "none";
export type ResolvedFormat = Exclude<BarcodeFormat, "auto">;

const C128 =
  "11011001100 11001101100 11001100110 10010011000 10010001100 10001001100 10011001000 10011000100 10001100100 11001001000 11001000100 11000100100 10110011100 10011011100 10011001110 10111001100 10011101100 10011100110 11001110010 11001011100 11001001110 11011100100 11001110100 11101101110 11101001100 11100101100 11100100110 11101100100 11100110100 11100110010 11011011000 11011000110 11000110110 10100011000 10001011000 10001000110 10110001000 10001101000 10001100010 11010001000 11000101000 11000100010 10110111000 10110001110 10001101110 10111011000 10111000110 10001110110 11101110110 11010001110 11000101110 11011101000 11011100010 11011101110 11101011000 11101000110 11100010110 11101101000 11101100010 11100011010 11101111010 11001000010 11110001010 10100110000 10100001100 10010110000 10010000110 10000101100 10000100110 10110010000 10110000100 10011010000 10011000010 10000110100 10000110010 11000010010 11001010000 11110111010 11000010100 10001111010 10100111100 10010111100 10010011110 10111100100 10011110100 10011110010 11110100100 11110010100 11110010010 11011011110 11011110110 11110110110 10101111000 10100011110 10001011110 10111101000 10111100010 11110101000 11110100010 10111011110 10111101110 11101011110 11110101110 11010000100 11010010000 11010011100".split(
    " ",
  );
const C128_STOP = "1100011101011";
const START_B = 104;
const START_C = 105;
const CODE_B = 100;

/** Characters Code 128 set B can carry (printable ASCII). */
export function code128Ok(text: string) {
  return text.length > 0 && text.length <= 48 && /^[\x20-\x7e]+$/.test(text);
}

/** Code 128 symbol values (start, data, checksum) for the text, using set C for digit runs. */
export function code128Values(text: string): number[] {
  if (!code128Ok(text)) return [];
  const values: number[] = [];
  const allDigits = /^\d+$/.test(text);
  let i = 0;
  if (allDigits && text.length >= 2) {
    values.push(START_C);
    for (; i + 1 < text.length; i += 2) values.push(Number(text.slice(i, i + 2)));
    if (i < text.length) {
      values.push(CODE_B);
      values.push(text.charCodeAt(i) - 32);
      i++;
    }
  } else {
    values.push(START_B);
    for (; i < text.length; i++) values.push(text.charCodeAt(i) - 32);
  }
  let sum = values[0];
  for (let k = 1; k < values.length; k++) sum += k * values[k];
  values.push(sum % 103);
  return values;
}

export function code128(text: string): string {
  const values = code128Values(text);
  if (!values.length) return "";
  return values.map((v) => C128[v]).join("") + C128_STOP;
}


const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** GS1 check digit for the digits given (without the check digit). */
export function gs1Check(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[digits.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return String((10 - (sum % 10)) % 10);
}

export function validEan13(text: string) {
  return /^\d{13}$/.test(text) && gs1Check(text.slice(0, 12)) === text[12];
}

export function validUpcA(text: string) {
  return /^\d{12}$/.test(text) && gs1Check(text.slice(0, 11)) === text[11];
}

/** EAN-13 modules for a 13-digit code with a valid check digit. */
export function ean13(text: string): string {
  if (!validEan13(text)) return "";
  const parity = EAN_PARITY[Number(text[0])];
  let out = "101";
  for (let i = 1; i <= 6; i++) {
    const d = Number(text[i]);
    out += parity[i - 1] === "L" ? EAN_L[d] : EAN_G[d];
  }
  out += "01010";
  for (let i = 7; i <= 12; i++) out += EAN_R[Number(text[i])];
  return out + "101";
}

/** UPC-A is EAN-13 with a leading zero. */
export function upcA(text: string): string {
  return validUpcA(text) ? ean13("0" + text) : "";
}

export function resolveFormat(format: BarcodeFormat, value: string): ResolvedFormat {
  const v = value.trim();
  if (format !== "auto") return format;
  if (validUpcA(v)) return "upca";
  if (validEan13(v)) return "ean13";
  if (code128Ok(v)) return "code128";
  return "none";
}

export function encode(format: ResolvedFormat, value: string): string {
  const v = value.trim();
  if (format === "code128") return code128(v);
  if (format === "ean13") return ean13(v);
  if (format === "upca") return upcA(v);
  return "";
}

export const FORMAT_LABEL: Record<BarcodeFormat, string> = {
  auto: "Auto",
  code128: "Code 128",
  upca: "UPC-A",
  ean13: "EAN-13",
  none: "Number only",
};

/** Map a BarcodeDetector format name to ours. */
export function fromDetectorFormat(name: string, value: string): BarcodeFormat {
  if (name === "upc_a" && validUpcA(value)) return "upca";
  if (name === "ean_13" && validEan13(value)) return "ean13";
  if (name === "code_128") return "code128";
  if (name === "qr_code" || name === "pdf417" || name === "aztec" || name === "data_matrix") return "none";
  return "auto";
}
