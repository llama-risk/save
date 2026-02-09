#!/usr/bin/env node
/**
 * GPOR CLI - Verify Attestation
 * 
 * Command-line tool to verify GPOR attestation files
 * 
 * Usage:
 *   gpor-verify <attestation.json> [options]
 *   gpor-verify attestation.json --output verification.json
 *   gpor-verify attestation.json --verifier-name "My Verifier" --verifier-key 0x123...
 *   gpor-verify attestation.json --publish --registry 0x... --rpc-url https://...
 */

import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import type { AttestationData, Verifier, VerificationData } from '../types/index.js';
import { verifyAttestation } from '../verification/index.js';
import { generateKeyPair, getPublicKey } from '../crypto/ecdsa.js';

export interface CLIOptions {
  input: string;
  output?: string;
  verifierName?: string;
  verifierKey?: string;
  verifierDid?: string;
  verbose?: boolean;
  publish?: boolean;
  registry?: string;
  rpcUrl?: string;
  ipfsUrl?: string;
  ipfsUsername?: string;
  ipfsPassword?: string;
  privateKey?: string;
  envFile?: string;
  vlayerClientId?: string;
  vlayerAuthToken?: string;
}

/**
 * Load environment variables from a .env file
 */
export function loadEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) {
    throw new Error(`Environment file not found: ${filePath}`);
  }
  
  const content = readFileSync(filePath, 'utf-8');
  const env: Record<string, string> = {};
  
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    
    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    
    // Parse KEY=VALUE
    const match = trimmed.match(/^([^=]+)=(.*)$/);
    if (match) {
      const key = match[1].trim();
      let value = match[2].trim();
      
      // Remove surrounding quotes if present
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      
      env[key] = value;
    }
  }
  
  return env;
}

/**
 * Parse command line arguments
 */
export function parseArgs(args: string[]): CLIOptions {
  const options: CLIOptions = {
    input: '',
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (!arg.startsWith('-') && !options.input) {
      options.input = arg;
    } else if (arg === '--output' || arg === '-o') {
      options.output = args[++i];
    } else if (arg === '--verifier-name' || arg === '-n') {
      options.verifierName = args[++i];
    } else if (arg === '--verifier-key' || arg === '-k') {
      options.verifierKey = args[++i];
    } else if (arg === '--verifier-did' || arg === '-d') {
      options.verifierDid = args[++i];
    } else if (arg === '--verbose' || arg === '-v') {
      options.verbose = true;
    } else if (arg === '--publish' || arg === '-p') {
      options.publish = true;
    } else if (arg === '--registry') {
      options.registry = args[++i];
    } else if (arg === '--rpc-url') {
      options.rpcUrl = args[++i];
    } else if (arg === '--ipfs-url') {
      options.ipfsUrl = args[++i];
    } else if (arg === '--ipfs-username') {
      options.ipfsUsername = args[++i];
    } else if (arg === '--ipfs-password') {
      options.ipfsPassword = args[++i];
    } else if (arg === '--private-key') {
      options.privateKey = args[++i];
    } else if (arg === '--env-file' || arg === '-e') {
      options.envFile = args[++i];
    } else if (arg === '--vlayer-client-id') {
      options.vlayerClientId = args[++i];
    } else if (arg === '--vlayer-auth-token') {
      options.vlayerAuthToken = args[++i];
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
  }

  return options;
}

/**
 * Print help message
 */
function printHelp(): void {
  console.log(`
GPOR Attestation Verifier

Usage:
  gpor-verify <attestation.json> [options]

Options:
  -o, --output <file>           Output file for verification (default: verification.json)
  -n, --verifier-name <name>    Name of the verifier (default: "Anonymous Verifier")
  -k, --verifier-key <key>      Verifier's private key in hex (generates new if not provided)
  -d, --verifier-did <did>      Verifier's DID identifier
  -v, --verbose                 Show detailed verification output
  -p, --publish                 Publish verification to IPFS and on-chain registry
  --registry <address>          Registry contract address (required with --publish)
  --rpc-url <url>               RPC URL for blockchain connection (required with --publish)
  --ipfs-url <url>              IPFS API URL (default: https://gpor-ipfs.llamarisk.com)
  --ipfs-username <user>        IPFS username for authentication
  --ipfs-password <pass>        IPFS password for authentication
  --private-key <key>           Private key for signing on-chain transaction (required with --publish)
  --vlayer-client-id <id>       Vlayer client ID for ZK-TLS proof verification
  --vlayer-auth-token <token>   Vlayer auth token for ZK-TLS proof verification
  -e, --env-file <file>         Load credentials from .env file (recommended for special chars in passwords)
  -h, --help                    Show this help message

Examples:
  gpor-verify attestation.json
  gpor-verify attestation.json -o my-verification.json
  gpor-verify attestation.json -n "TrustedVerifier Inc" -k 0x123...
  gpor-verify attestation.json --publish --env-file .env
  gpor-verify attestation.json --publish --registry 0x123... --rpc-url https://... --private-key 0x...

For more information, visit: https://github.com/your-org/gpor
  `);
}

/**
 * Base58 alphabet for IPFS CIDs
 */
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Decode a base58 string to bytes
 */
export function base58Decode(source: string): Uint8Array {
  if (source.length === 0) return new Uint8Array(0);
  
  // Count leading zeros
  let zeros = 0;
  let length = 0;
  let pbegin = 0;
  const pend = source.length;
  
  while (source[pbegin] === '1') {
    pbegin++;
    zeros++;
  }
  
  // Allocate enough space in big-endian base256 representation
  const size = ((pend - pbegin) * 733 / 1000 + 1) >>> 0;
  const b256 = new Uint8Array(size);
  
  // Process the characters
  while (pbegin !== pend) {
    const ch = source[pbegin];
    let carry = BASE58_ALPHABET.indexOf(ch);
    
    if (carry === -1) throw new Error('Invalid base58 character');
    
    // Apply "b256 = b256 * 58 + carry"
    let i = 0;
    for (let it = size - 1; (carry !== 0 || i < length) && (it !== -1); it--, i++) {
      carry += (58 * b256[it]) >>> 0;
      b256[it] = (carry % 256) >>> 0;
      carry = (carry / 256) >>> 0;
    }
    
    if (carry !== 0) throw new Error('Non-zero carry');
    length = i;
    pbegin++;
  }
  
  // Skip leading zeros in base256 result
  let it = size - length;
  while (it !== size && b256[it] === 0) {
    it++;
  }
  
  // Prepend leading zeros
  const result = new Uint8Array(zeros + (size - it));
  result.fill(0, 0, zeros);
  
  let resultIndex = zeros;
  for (; it < size; ++it) {
    result[resultIndex++] = b256[it];
  }
  
  return result;
}

/**
 * Convert IPFS CID to bytes32 hash
 */
export function ipfsCidToHash(cid: string): string {
  // Decode base58
  const bytes = base58Decode(cid);
  
  // Check multihash prefix (0x1220 = SHA-256, 32 bytes)
  if (bytes.length < 34) {
    throw new Error('Invalid IPFS CID: too short');
  }
  
  if (bytes[0] !== 0x12 || bytes[1] !== 0x20) {
    throw new Error('Invalid IPFS CID: expected SHA-256 multihash prefix (0x1220)');
  }
  
  // Extract the 32-byte hash (skip the 2-byte prefix)
  const hash = bytes.slice(2, 34);
  
  // Convert to hex string
  let hex = '0x';
  for (let i = 0; i < hash.length; i++) {
    hex += hash[i].toString(16).padStart(2, '0');
  }
  
  return hex;
}

/**
 * Push verification to IPFS using Kubo API
 * Matches the implementation in midas-gpor/mhyper/api.ts
 */
async function pushToIpfs(
  verification: VerificationData,
  ipfsUrl: string,
  username?: string,
  password?: string
): Promise<string> {
  const jsonString = JSON.stringify(verification, null, 2);
  
  // Create multipart/form-data body (same as workflow implementation)
  const boundary = `----WebKitFormBoundary${Math.random().toString(36).substring(2)}`;
  const multipartBody = [
    `--${boundary}`,
    `Content-Disposition: form-data; name="file"; filename="verification.json"`,
    `Content-Type: application/json`,
    ``,
    jsonString,
    `--${boundary}--`,
    ``
  ].join('\r\n');

  // Create headers
  const headers: Record<string, string> = {
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
  };

  // Add Basic Auth for Kubo if credentials provided
  if (username && password) {
    const authCredentials = `${username}:${password}`;
    headers['Authorization'] = `Basic ${Buffer.from(authCredentials).toString('base64')}`;
  }

  const response = await fetch(`${ipfsUrl}/api/v0/add`, {
    method: 'POST',
    headers,
    body: multipartBody,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`IPFS upload failed (${response.status} ${response.statusText}): ${errorText}`);
  }

  const result = (await response.json()) as { Hash: string };
  return result.Hash;
}

/**
 * Call setVerification on the registry
 */
async function setVerification(
  registryAddress: string,
  porId: string,
  attestationHash: string,
  verificationHash: string,
  rpcUrl: string,
  privateKey: string
): Promise<void> {
  // Use viem for contract interaction
  const { createWalletClient, http, publicActions } = await import('viem');
  const { privateKeyToAccount } = await import('viem/accounts');
  const { sepolia } = await import('viem/chains');

  const account = privateKeyToAccount(privateKey as `0x${string}`);
  
  const client = createWalletClient({
    account,
    chain: sepolia,
    transport: http(rpcUrl),
  }).extend(publicActions);

  // ABI for setVerification function
  const abi = [{
    name: 'setVerification',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'porId', type: 'bytes32' },
      { name: 'expectedAttestationHash', type: 'bytes32' },
      { name: 'verificationHash', type: 'bytes32' },
    ],
    outputs: [],
  }];

  const hash = await client.writeContract({
    address: registryAddress as `0x${string}`,
    abi,
    functionName: 'setVerification',
    args: [porId as `0x${string}`, attestationHash as `0x${string}`, verificationHash as `0x${string}`],
  });

  console.log(`Transaction hash: ${hash}`);
  
  // Wait for transaction confirmation
  const receipt = await client.waitForTransactionReceipt({ hash });
  console.log(`Transaction confirmed in block ${receipt.blockNumber}`);
}

/**
 * Main CLI function
 */
async function main() {
  try {
    // Parse arguments (skip node and script name)
    const options = parseArgs(process.argv.slice(2));

    // Load environment variables from file if specified
    let envVars: Record<string, string> = {};
    if (options.envFile) {
      if (options.verbose) {
        console.log(`Loading environment from: ${options.envFile}`);
      }
      envVars = loadEnvFile(options.envFile);
    }

    // Apply env file values as defaults (CLI args take precedence)
    options.ipfsUrl = options.ipfsUrl || envVars.IPFS_URL;
    options.ipfsUsername = options.ipfsUsername || envVars.IPFS_USERNAME;
    options.ipfsPassword = options.ipfsPassword || envVars.IPFS_PASSWORD;
    options.privateKey = options.privateKey || envVars.DEPLOYER_PRIVATE_KEY || envVars.PRIVATE_KEY;
    options.rpcUrl = options.rpcUrl || envVars.RPC_URL;
    options.registry = options.registry || envVars.REGISTRY_ADDRESS;
    options.vlayerClientId = options.vlayerClientId || envVars.VLAYER_CLIENT_ID;
    options.vlayerAuthToken = options.vlayerAuthToken || envVars.VLAYER_AUTH_TOKEN;

    // Validate input
    if (!options.input) {
      console.error('Error: No input file specified\n');
      printHelp();
      process.exit(1);
    }

    // Resolve paths
    const inputPath = resolve(options.input);
    const outputPath = resolve(options.output || 'verification.json');

    if (options.verbose) {
      console.log('GPOR Attestation Verifier');
      console.log('='.repeat(50));
      console.log(`Input:  ${inputPath}`);
      console.log(`Output: ${outputPath}\n`);
    }

    // Read attestation file
    if (options.verbose) {
      console.log('Reading attestation...');
    }
    
    const attestationJson = await readFile(inputPath, 'utf-8');
    const attestation: AttestationData = JSON.parse(attestationJson);

    // Generate or use provided verifier keys
    let verifierPrivateKey: string;
    let verifierPublicKey: string;
    
    if (options.verifierKey) {
      // User provided a private key
      verifierPrivateKey = options.verifierKey.startsWith('0x') ? options.verifierKey : `0x${options.verifierKey}`;
      verifierPublicKey = getPublicKey(verifierPrivateKey as `0x${string}`);
    } else {
      // Generate new key pair
      if (options.verbose) {
        console.log('Generating verifier key pair...');
      }
      const keyPair = generateKeyPair();
      verifierPrivateKey = keyPair.privateKey;
      verifierPublicKey = keyPair.publicKey;
    }

    // Create verifier info
    const verifier: Verifier = {
      name: options.verifierName || 'Anonymous Verifier',
      publicKey: verifierPublicKey as `0x${string}`,
      did: options.verifierDid,
    };

    // Verify the attestation
    if (options.verbose) {
      console.log('Verifying attestation...');
      console.log(`  Attestation ID: ${attestation.metadata.attestationId}`);
      console.log(`  Issuer: ${attestation.metadata.issuer.name}`);
      console.log(`  Claims: ${attestation.claims.length}\n`);
    }

    // Get POR ID from attestation metadata
    const porId = attestation.metadata.porId;

    // Verify the attestation
    const verification = await verifyAttestation(attestation, {
      verifier,
      signingKey: verifierPrivateKey as `0x${string}`,
      // Pass vlayer credentials if available (uses default FetchHttpClient)
      vlayerCredentials: options.vlayerClientId && options.vlayerAuthToken
        ? { clientId: options.vlayerClientId, authToken: options.vlayerAuthToken }
        : undefined,
    });

    // Write verification file
    if (options.verbose) {
      console.log('Writing verification...');
    }

    await writeFile(
      outputPath,
      JSON.stringify(verification, null, 2),
      'utf-8'
    );

    // Print summary
    console.log('\nVerification Summary:');
    console.log('='.repeat(50));
    console.log(`Total Claims:     ${verification.summary.totalClaims}`);
    console.log(`Valid Claims:     ${verification.summary.validClaims}`);
    console.log(`Invalid Claims:   ${verification.summary.invalidClaims}`);
    console.log(`Uncertain Claims: ${verification.summary.uncertainClaims}`);
    console.log(`Overall Status:   ${verification.summary.overallStatus}`);
    console.log('='.repeat(50));

    if (options.verbose) {
      console.log('\nClaim Details:');
      for (const outcome of verification.outcomes) {
        console.log(`  [${outcome.status}] ${outcome.claimId}`);
        if (outcome.error) {
          console.log(`    Error: ${outcome.error}`);
        }
        if ('notes' in outcome.evidence && outcome.evidence.notes) {
          console.log(`    Notes: ${outcome.evidence.notes}`);
        }
      }
    }

    console.log(`\nVerification saved to: ${outputPath}`);

    // Publish to IPFS and registry if requested
    if (options.publish) {
      console.log('\n='.repeat(50));
      console.log('Publishing verification...');
      console.log('='.repeat(50));

      // Validate required options
      if (!options.registry) {
        throw new Error('--registry is required with --publish');
      }
      if (!options.rpcUrl) {
        throw new Error('--rpc-url is required with --publish');
      }
      if (!options.privateKey) {
        throw new Error('--private-key is required with --publish');
      }
      if (!porId) {
        throw new Error('Attestation does not contain a porId. Cannot publish to registry.');
      }

      // Push to IPFS
      if (options.verbose) {
        console.log('\nPushing verification to IPFS...');
      }

      const ipfsUrl = options.ipfsUrl || 'https://gpor-ipfs.llamarisk.com';
      
      // Debug: Print IPFS configuration
      console.log('\nIPFS Configuration:');
      console.log(`  Endpoint: ${ipfsUrl}`);
      console.log(`  Username: ${options.ipfsUsername || '(not provided)'}`);
      console.log(`  Password: ${options.ipfsPassword ? '********' : '(not provided)'}`);
      console.log('');
      
      const verificationCid = await pushToIpfs(
        verification,
        ipfsUrl,
        options.ipfsUsername,
        options.ipfsPassword
      );

      console.log(`Verification uploaded to IPFS: ${verificationCid}`);

      // Convert CID to bytes32 hash
      const verificationHash = ipfsCidToHash(verificationCid);
      console.log(`Verification hash: ${verificationHash}`);

      // Fetch the latest attestation hash from the registry contract
      if (options.verbose) {
        console.log('\nFetching latest attestation hash from registry...');
      }

      // Import viem for contract reading
      const { createPublicClient, http } = await import('viem');
      const { sepolia } = await import('viem/chains');

      const publicClient = createPublicClient({
        chain: sepolia,
        transport: http(options.rpcUrl),
      });

      const [attestationHash, attestor, timestamp] = await publicClient.readContract({
        address: options.registry as `0x${string}`,
        abi: [{
          name: 'porIdToLatestAttestation',
          type: 'function',
          stateMutability: 'view',
          inputs: [{ name: 'porId', type: 'bytes32' }],
          outputs: [
            { name: 'attestationHash', type: 'bytes32' },
            { name: 'attestor', type: 'address' },
            { name: 'timestamp', type: 'uint48' }
          ],
        }],
        functionName: 'porIdToLatestAttestation',
        args: [porId as `0x${string}`],
      });

      console.log(`Latest attestation hash from registry: ${attestationHash}`);
      console.log(`Attestor: ${attestor}`);
      console.log(`Timestamp: ${timestamp}`);

      // Add attestation hash to verification metadata
      verification.metadata.attestationHash = attestationHash as `0x${string}`;

      // Re-write verification file with updated metadata
      await writeFile(
        outputPath,
        JSON.stringify(verification, null, 2),
        'utf-8'
      );

      // Push to registry
      if (options.verbose) {
        console.log('\nPushing verification to registry...');
      }

      await setVerification(
        options.registry,
        porId,
        attestationHash as string,
        verificationHash,
        options.rpcUrl,
        options.privateKey
      );

      console.log('\n✅ Verification published successfully!');
      console.log(`  - IPFS CID: ${verificationCid}`);
      console.log(`  - Verification Hash: ${verificationHash}`);
      console.log(`  - POR ID: ${porId}`);
      console.log(`  - Attestation Hash: ${attestationHash}`);
    }

    // Note: We don't exit with error code even if verification failed,
    // because the verification should still be published
    // Exit code is now always 0 if the process completes successfully

  } catch (error) {
    console.error('\nError:', error instanceof Error ? error.message : 'Unknown error');
    
    if (process.argv.includes('--verbose') || process.argv.includes('-v')) {
      console.error('\nStack trace:');
      console.error(error);
    }
    
    process.exit(1);
  }
}

// Run CLI only when executed directly (not imported for testing)
const isDirectExecution = process.argv[1]?.endsWith('verify.ts') || process.argv[1]?.endsWith('verify.js');
if (isDirectExecution) {
  main();
}
