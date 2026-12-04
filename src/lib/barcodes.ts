const MAX_SEQUENCE = 99_999_999_999n;

export function isInternalEan13(value: string) {
  if (!/^2\d{12}$/.test(value)) return false;
  const payload = value.slice(0, 12);
  const sum = [...payload].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return Number(value[12]) === (10 - (sum % 10)) % 10;
}

export function createInternalEan13(sequence: bigint) {
  if (sequence < 1n || sequence > MAX_SEQUENCE) {
    throw new RangeError("La secuencia de códigos EAN-13 se agotó.");
  }
  const payload = `2${sequence.toString().padStart(11, "0")}`;
  const sum = [...payload].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return `${payload}${(10 - (sum % 10)) % 10}`;
}
