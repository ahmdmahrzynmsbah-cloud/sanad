export interface StoredAdminCredentials {
  username: string;
  passwordHash: string;
  salt: string;
  iterations: number;
  updatedAt: string;
}

const DEFAULT_PBKDF2_ITERATIONS = 100000;
const DERIVED_KEY_LENGTH_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const normalized = hex.trim().toLowerCase();
  const len = Math.floor(normalized.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  password: string,
  saltHex: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<string> {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('Web Crypto API unavailable for secure password hashing');
  }

  const encoder = new TextEncoder();
  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = new ArrayBuffer(saltBytes.byteLength);
  new Uint8Array(saltBuffer).set(saltBytes);

  const derivedBits = await cryptoObj.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_KEY_LENGTH_BITS
  );

  return bytesToHex(new Uint8Array(derivedBits));
}

export async function hashAdminPassword(password: string): Promise<{
  passwordHash: string;
  salt: string;
  iterations: number;
}> {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || !cryptoObj.getRandomValues) {
    throw new Error('Crypto PRNG unavailable');
  }

  const saltBytes = new Uint8Array(16);
  cryptoObj.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const iterations = DEFAULT_PBKDF2_ITERATIONS;
  const passwordHash = await derivePbkdf2Hex(password, salt, iterations);

  return {
    passwordHash,
    salt,
    iterations,
  };
}

export async function verifyAdminPassword(
  candidatePassword: string,
  stored?: Partial<StoredAdminCredentials> | null,
  defaultFallbackPassword: string = 'admin123'
): Promise<boolean> {
  const candidate = String(candidatePassword ?? '');
  if (!candidate) return false;

  if (stored && stored.passwordHash && stored.salt) {
    const iterations =
      typeof stored.iterations === 'number' && stored.iterations > 0
        ? stored.iterations
        : DEFAULT_PBKDF2_ITERATIONS;
    const candidateHash = await derivePbkdf2Hex(candidate, stored.salt, iterations);
    return timingSafeEqualStrings(candidateHash, String(stored.passwordHash));
  }

  return timingSafeEqualStrings(candidate, defaultFallbackPassword);
}
