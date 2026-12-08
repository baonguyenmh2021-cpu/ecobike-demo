/**
 * Exact decimal helpers for report composition. Values arrive as PostgreSQL
 * numeric text (scale <= 2) and never pass through JavaScript floats.
 */
const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

export function decimalToCents(value: string): bigint {
  const match = DECIMAL_PATTERN.exec(value);
  if (!match) {
    throw new RangeError('Giá trị tiền trong báo cáo không hợp lệ.');
  }
  const sign = match[1];
  const whole = match[2];
  const fraction = (match[3] ?? '').padEnd(2, '0');
  const cents = BigInt(whole) * 100n + BigInt(fraction);
  return sign === '-' ? -cents : cents;
}

export function centsToDecimal(cents: bigint): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${fraction}`;
}

export function sumDecimals(values: string[]): string {
  let total = 0n;
  for (const value of values) {
    total += decimalToCents(value);
  }
  return centsToDecimal(total);
}

export function subtractDecimals(left: string, right: string): string {
  return centsToDecimal(decimalToCents(left) - decimalToCents(right));
}

export function sumIntegers(values: Array<string | number>): string {
  let total = 0n;
  for (const value of values) {
    const text = String(value);
    if (!/^-?\d+$/.test(text)) {
      throw new RangeError('Số lượng trong báo cáo không hợp lệ.');
    }
    total += BigInt(text);
  }
  return total.toString();
}

/**
 * Exact half-up percentage to 2 decimal places (`12.34` means 12.34%).
 * Returns null when the denominator is <= 0 (`DEC-REPORT-03` N/A margin rule).
 */
export function percentRatio(numerator: string, denominator: string): string | null {
  const den = decimalToCents(denominator);
  if (den <= 0n) {
    return null;
  }
  const num = decimalToCents(numerator);
  const absNum = num < 0n ? -num : num;
  const basisPoints = (2n * absNum * 10000n + den) / (2n * den);
  if (basisPoints === 0n) {
    return '0.00';
  }
  return `${num < 0n ? '-' : ''}${centsToDecimal(basisPoints)}`;
}
