/**
 * ECDSA cryptographic utilities using secp256k1 curve
 */

import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';
import type { HexString } from '../types/index.js';

/** Ensure hex string has 0x prefix */
function ensureHexPrefix(hex: string): HexString {
  if (hex.startsWith('0x')) {
    return hex as HexString;
  }
  return `0x${hex}`;
}

/** Remove 0x prefix from hex string */
function stripHexPrefix(hex: string): string {
  if (hex.startsWith('0x')) {
    return hex.slice(2);
  }
  return hex;
}

/**
 * Generate a UUID v4 (random UUID)
 * WASM-compatible implementation using Math.random()
 */
export function randomUUID(): string {
  // Generate 16 random bytes using Math.random()
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  
  // Set version (4) and variant bits according to RFC 4122
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // Version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variant 10
  
  const hex = bytesToHex(bytes);
  
  // Format as UUID: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Generate a new ECDSA key pair
 * @returns Object with private key and public key in hex format
 */
export function generateKeyPair(): { privateKey: HexString; publicKey: HexString } {
  const privateKeyBytes = randomBytes(32);
  const publicKeyBytes = secp256k1.getPublicKey(privateKeyBytes, true); // compressed
  
  return {
    privateKey: ensureHexPrefix(bytesToHex(privateKeyBytes)),
    publicKey: ensureHexPrefix(bytesToHex(publicKeyBytes)),
  };
}

/**
 * Derive public key from private key
 * @param privateKey - Private key in hex format
 * @returns Public key in hex format (compressed)
 */
export function getPublicKey(privateKey: HexString): HexString {
  const privateKeyBytes = hexToBytes(stripHexPrefix(privateKey));
  const publicKeyBytes = secp256k1.getPublicKey(privateKeyBytes, true);
  return ensureHexPrefix(bytesToHex(publicKeyBytes));
}

/**
 * Hash data using SHA-256
 * @param data - Data to hash (string or bytes)
 * @returns Hash in hex format
 */
export function hashData(data: string | Uint8Array): HexString {
  const dataBytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hashBytes = sha256(dataBytes);
  return ensureHexPrefix(bytesToHex(hashBytes));
}

/**
 * Sign data using ECDSA
 * @param data - Data to sign (will be hashed with SHA-256)
 * @param privateKey - Private key in hex format
 * @returns Signature in hex format
 */
export function sign(data: string | Uint8Array, privateKey: HexString): HexString {
  const dataBytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = sha256(dataBytes);
  const privateKeyBytes = hexToBytes(stripHexPrefix(privateKey));
  const signature = secp256k1.sign(hash, privateKeyBytes);
  return ensureHexPrefix(bytesToHex(signature.toCompactRawBytes()));
}

/**
 * Verify an ECDSA signature
 * @param data - Original data that was signed
 * @param signature - Signature to verify (compact format)
 * @param publicKey - Public key of the signer
 * @returns True if signature is valid
 */
export function verify(
  data: string | Uint8Array,
  signature: HexString,
  publicKey: HexString
): boolean {
  try {
    const dataBytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const hash = sha256(dataBytes);
    const signatureHex = stripHexPrefix(signature);
    const publicKeyBytes = hexToBytes(stripHexPrefix(publicKey));
    
    // Reconstruct signature from compact hex format
    const sig = secp256k1.Signature.fromCompact(signatureHex);
    // Verify using DER format bytes
    return secp256k1.verify(sig.toDERRawBytes(), hash, publicKeyBytes);
  } catch {
    return false;
  }
}

/**
 * Serialize data to a canonical JSON string for signing.
 * Deep-sorts all object keys for deterministic output.
 * @param data - Data to serialize
 * @returns Canonical JSON string
 */
export function canonicalize(data: unknown): string {
  return JSON.stringify(sortObjectKeys(data));
}

/**
 * Deep sort object keys for canonical serialization
 * @param obj - Object to sort
 * @returns New object with sorted keys
 */
export function sortObjectKeys<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys) as T;
  }
  
  const sorted: Record<string, unknown> = {};
  const keys = Object.keys(obj as object).sort();
  
  for (const key of keys) {
    sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
  }
  
  return sorted as T;
}

/**
 * Create a canonical hash of an object
 * @param obj - Object to hash
 * @returns SHA-256 hash of the canonicalized object
 */
export function hashObject(obj: unknown): HexString {
  const sorted = sortObjectKeys(obj);
  const json = JSON.stringify(sorted);
  return hashData(json);
}

