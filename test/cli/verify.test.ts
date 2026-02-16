import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseArgs, loadEnvFile, base58Decode, ipfsCidToHash } from '../../src/cli/verify.js';
import { AttestationBuilder } from '../../src/attestation/builder.js';
import { NumericClaim, createNumericClaim } from '../../src/claims/numeric.js';
import { signClaim } from '../../src/proofs/signature.js';
import { generateKeyPair } from '../../src/crypto/ecdsa.js';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

// ─── parseArgs ──────────────────────────────────────────────────────────────

describe('cli/verify - parseArgs', () => {
  it('parses input file as first positional arg', () => {
    const opts = parseArgs(['attestation.json']);
    expect(opts.input).toBe('attestation.json');
  });

  it('parses --output / -o', () => {
    expect(parseArgs(['in.json', '--output', 'out.json']).output).toBe('out.json');
    expect(parseArgs(['in.json', '-o', 'out.json']).output).toBe('out.json');
  });

  it('parses --verifier-name / -n', () => {
    expect(parseArgs(['in.json', '--verifier-name', 'Alice']).verifierName).toBe('Alice');
    expect(parseArgs(['in.json', '-n', 'Alice']).verifierName).toBe('Alice');
  });

  it('parses --verifier-key / -k', () => {
    expect(parseArgs(['in.json', '-k', '0xabc']).verifierKey).toBe('0xabc');
  });

  it('parses --verifier-did / -d', () => {
    expect(parseArgs(['in.json', '-d', 'did:example:123']).verifierDid).toBe('did:example:123');
  });

  it('parses --verbose / -v', () => {
    expect(parseArgs(['in.json', '--verbose']).verbose).toBe(true);
    expect(parseArgs(['in.json', '-v']).verbose).toBe(true);
    expect(parseArgs(['in.json']).verbose).toBeUndefined();
  });

  it('parses --publish / -p', () => {
    expect(parseArgs(['in.json', '--publish']).publish).toBe(true);
    expect(parseArgs(['in.json', '-p']).publish).toBe(true);
  });

  it('parses --registry', () => {
    expect(parseArgs(['in.json', '--registry', '0xReg']).registry).toBe('0xReg');
  });

  it('parses --rpc-url', () => {
    expect(parseArgs(['in.json', '--rpc-url', 'https://rpc.example']).rpcUrl).toBe('https://rpc.example');
  });

  it('parses IPFS options', () => {
    const opts = parseArgs([
      'in.json',
      '--ipfs-url', 'https://ipfs.example',
      '--ipfs-username', 'user',
      '--ipfs-password', 'pass',
    ]);
    expect(opts.ipfsUrl).toBe('https://ipfs.example');
    expect(opts.ipfsUsername).toBe('user');
    expect(opts.ipfsPassword).toBe('pass');
  });

  it('parses --private-key', () => {
    expect(parseArgs(['in.json', '--private-key', '0xkey']).privateKey).toBe('0xkey');
  });

  it('parses --env-file / -e', () => {
    expect(parseArgs(['in.json', '--env-file', '.env']).envFile).toBe('.env');
    expect(parseArgs(['in.json', '-e', '.env']).envFile).toBe('.env');
  });

  it('parses vlayer options', () => {
    const opts = parseArgs([
      'in.json',
      '--vlayer-client-id', 'cid',
      '--vlayer-auth-token', 'tok',
    ]);
    expect(opts.vlayerClientId).toBe('cid');
    expect(opts.vlayerAuthToken).toBe('tok');
  });

  it('returns empty input when no positional arg', () => {
    expect(parseArgs([]).input).toBe('');
    expect(parseArgs(['--verbose']).input).toBe('');
  });

  it('parses all options together', () => {
    const opts = parseArgs([
      'att.json',
      '-o', 'ver.json',
      '-n', 'Verifier',
      '-k', '0xkey',
      '-v',
      '-p',
      '--registry', '0xReg',
      '--rpc-url', 'https://rpc',
      '--private-key', '0xpk',
    ]);
    expect(opts.input).toBe('att.json');
    expect(opts.output).toBe('ver.json');
    expect(opts.verifierName).toBe('Verifier');
    expect(opts.verifierKey).toBe('0xkey');
    expect(opts.verbose).toBe(true);
    expect(opts.publish).toBe(true);
    expect(opts.registry).toBe('0xReg');
    expect(opts.rpcUrl).toBe('https://rpc');
    expect(opts.privateKey).toBe('0xpk');
  });
});

// ─── loadEnvFile ────────────────────────────────────────────────────────────

describe('cli/verify - loadEnvFile', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gpor-env-'));
  });

  async function writeEnv(content: string): Promise<string> {
    const fp = path.join(tmpDir, '.env');
    await fsp.writeFile(fp, content, 'utf-8');
    return fp;
  }

  it('parses KEY=VALUE pairs', async () => {
    const fp = await writeEnv('FOO=bar\nBAZ=qux');
    const env = loadEnvFile(fp);
    expect(env).toEqual({ FOO: 'bar', BAZ: 'qux' });
  });

  it('strips surrounding quotes', async () => {
    const fp = await writeEnv('A="hello"\nB=\'world\'');
    const env = loadEnvFile(fp);
    expect(env.A).toBe('hello');
    expect(env.B).toBe('world');
  });

  it('skips empty lines and comments', async () => {
    const fp = await writeEnv('# comment\n\nKEY=val\n  \n# another comment');
    const env = loadEnvFile(fp);
    expect(env).toEqual({ KEY: 'val' });
  });

  it('handles values with equals signs', async () => {
    const fp = await writeEnv('URL=https://example.com?a=1&b=2');
    const env = loadEnvFile(fp);
    expect(env.URL).toBe('https://example.com?a=1&b=2');
  });

  it('trims whitespace around keys and values', async () => {
    const fp = await writeEnv('  KEY  =  value  ');
    const env = loadEnvFile(fp);
    expect(env.KEY).toBe('value');
  });

  it('throws for non-existent file', () => {
    expect(() => loadEnvFile('/tmp/definitely-not-a-file-xyz.env')).toThrow('not found');
  });
});

// ─── base58Decode ───────────────────────────────────────────────────────────

describe('cli/verify - base58Decode', () => {
  it('decodes empty string to empty array', () => {
    expect(base58Decode('')).toEqual(new Uint8Array(0));
  });

  it('decodes known base58 values', () => {
    // "1" in base58 = 0x00
    const result = base58Decode('1');
    expect(result).toEqual(new Uint8Array([0]));
  });

  it('handles leading zeros (1s in base58)', () => {
    const result = base58Decode('111');
    expect(result[0]).toBe(0);
    expect(result[1]).toBe(0);
    expect(result[2]).toBe(0);
  });

  it('throws on invalid base58 character', () => {
    expect(() => base58Decode('0OIl')).toThrow('Invalid base58');
  });

  it('decodes a real IPFS CID prefix correctly', () => {
    // QmNisGpzZc1pTNTNPcXoEK1RZMqm4DLCQRdm3LMjmJuw4k is a real CID from the workflow
    const cid = 'QmNisGpzZc1pTNTNPcXoEK1RZMqm4DLCQRdm3LMjmJuw4k';
    const bytes = base58Decode(cid);
    // CIDv0 starts with 0x12 0x20 (SHA-256, 32 bytes)
    expect(bytes[0]).toBe(0x12);
    expect(bytes[1]).toBe(0x20);
    expect(bytes.length).toBe(34); // 2-byte prefix + 32-byte hash
  });
});

// ─── ipfsCidToHash ──────────────────────────────────────────────────────────

describe('cli/verify - ipfsCidToHash', () => {
  it('converts a valid IPFS CIDv0 to bytes32 hex hash', () => {
    const cid = 'QmNisGpzZc1pTNTNPcXoEK1RZMqm4DLCQRdm3LMjmJuw4k';
    const hash = ipfsCidToHash(cid);
    expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('returns consistent results', () => {
    const cid = 'QmSEtJLXYk9V3AuyAo4DWfj4qh5LoQ146n7QQ6tsRHUrSn';
    expect(ipfsCidToHash(cid)).toBe(ipfsCidToHash(cid));
  });

  it('returns different hashes for different CIDs', () => {
    const a = ipfsCidToHash('QmNisGpzZc1pTNTNPcXoEK1RZMqm4DLCQRdm3LMjmJuw4k');
    const b = ipfsCidToHash('QmSEtJLXYk9V3AuyAo4DWfj4qh5LoQ146n7QQ6tsRHUrSn');
    expect(a).not.toBe(b);
  });

  it('throws for too-short CID', () => {
    expect(() => ipfsCidToHash('Qm')).toThrow('too short');
  });

  it('throws for non-SHA256 multihash', () => {
    // Construct a base58 string that decodes to bytes with wrong prefix
    // "2" in base58 decodes to [1], which is not 0x1220...
    // We need 34+ bytes with a wrong prefix. Use a known CID and corrupt it.
    // Actually, just test the error path:
    expect(() => ipfsCidToHash('1111111111111111111111111111111111111111111111')).toThrow('expected SHA-256');
  });

  it('matches known workflow output', () => {
    // From the CRE workflow log: CID QmNisGpzZc1pTNTNPcXoEK1RZMqm4DLCQRdm3LMjmJuw4k
    // → hash 0x05b0fbf1177e026a2a9d1ec734e5ebf417a63a74e05c5dc69c40d5d039d7bba1
    const hash = ipfsCidToHash('QmNisGpzZc1pTNTNPcXoEK1RZMqm4DLCQRdm3LMjmJuw4k');
    expect(hash).toBe('0x05b0fbf1177e026a2a9d1ec734e5ebf417a63a74e05c5dc69c40d5d039d7bba1');
  });
});

// ─── main (integration, mocked fs/network) ──────────────────────────────────

describe('cli/verify - main integration', () => {
  const issuerKeys = generateKeyPair();
  const custodianKeys = generateKeyPair();

  function buildTestAttestation() {
    const content = createNumericClaim({ id: 'test_asset', value: 1000, unit: 'USD' });
    const proof = signClaim(content, custodianKeys.privateKey, { signerIdentity: 'custodian' });
    return new AttestationBuilder({
      issuer: { identity: '0x1234', name: 'TestIssuer' },
      createdAt: new Date().toISOString(),
    })
      .addClaim(NumericClaim.inline({ claim: content, proof }))
      .sign(issuerKeys.privateKey);
  }

  it('verifies an attestation file and writes output', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gpor-cli-'));
    const inputPath = path.join(tmpDir, 'attestation.json');
    const outputPath = path.join(tmpDir, 'verification.json');

    try {
      // Write test attestation
      const attestation = buildTestAttestation();
      await fsp.writeFile(inputPath, attestation.toJSON(), 'utf-8');

      // Dynamically import main to avoid the auto-execution guard
      // Instead, replicate the core flow: read → verify → write
      const { verifyAttestation } = await import('../../src/verification/verifier.js');
      const attestationJson = await fsp.readFile(inputPath, 'utf-8');
      const attestationData = JSON.parse(attestationJson);

      const verifierKeys = generateKeyPair();
      const verification = await verifyAttestation(attestationData, {
        verifier: { name: 'Test Verifier', publicKey: verifierKeys.publicKey, identity: '0xTest' },
        verifiedAt: new Date().toISOString(),
        signingKey: verifierKeys.privateKey,
      });

      await fsp.writeFile(outputPath, JSON.stringify(verification, null, 2), 'utf-8');

      // Read back and validate
      const outputJson = await fsp.readFile(outputPath, 'utf-8');
      const result = JSON.parse(outputJson);

      expect(result.summary.totalClaims).toBe(1);
      expect(result.summary.validClaims).toBe(1);
      expect(result.summary.overallStatus).toBe('Valid');
      expect(result.metadata.verifier.name).toBe('Test Verifier');
      expect(result.signature).toBeDefined();
    } finally {
      await fsp.rm(tmpDir, { recursive: true });
    }
  });

  it('loadEnvFile integrates with parseArgs defaults', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gpor-cli-'));
    const envPath = path.join(tmpDir, '.env');

    try {
      await fsp.writeFile(envPath, [
        'IPFS_URL=https://ipfs.test',
        'IPFS_USERNAME=testuser',
        'IPFS_PASSWORD=testpass',
        'RPC_URL=https://rpc.test',
        'REGISTRY_ADDRESS=0xRegistry',
        'DEPLOYER_PRIVATE_KEY=0xDeployerKey',
        'VLAYER_CLIENT_ID=vlayer_cid',
        'VLAYER_AUTH_TOKEN=vlayer_tok',
      ].join('\n'), 'utf-8');

      // Simulate what main() does: parse args then apply env defaults
      const options = parseArgs(['att.json', '-e', envPath]);
      const envVars = loadEnvFile(options.envFile!);

      options.ipfsUrl = options.ipfsUrl || envVars.IPFS_URL;
      options.ipfsUsername = options.ipfsUsername || envVars.IPFS_USERNAME;
      options.ipfsPassword = options.ipfsPassword || envVars.IPFS_PASSWORD;
      options.privateKey = options.privateKey || envVars.DEPLOYER_PRIVATE_KEY || envVars.PRIVATE_KEY;
      options.rpcUrl = options.rpcUrl || envVars.RPC_URL;
      options.registry = options.registry || envVars.REGISTRY_ADDRESS;
      options.vlayerClientId = options.vlayerClientId || envVars.VLAYER_CLIENT_ID;
      options.vlayerAuthToken = options.vlayerAuthToken || envVars.VLAYER_AUTH_TOKEN;

      expect(options.ipfsUrl).toBe('https://ipfs.test');
      expect(options.ipfsUsername).toBe('testuser');
      expect(options.ipfsPassword).toBe('testpass');
      expect(options.rpcUrl).toBe('https://rpc.test');
      expect(options.registry).toBe('0xRegistry');
      expect(options.privateKey).toBe('0xDeployerKey');
      expect(options.vlayerClientId).toBe('vlayer_cid');
      expect(options.vlayerAuthToken).toBe('vlayer_tok');
    } finally {
      await fsp.rm(tmpDir, { recursive: true });
    }
  });

  it('CLI args take precedence over env file values', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gpor-cli-'));
    const envPath = path.join(tmpDir, '.env');

    try {
      await fsp.writeFile(envPath, 'RPC_URL=https://env-rpc\nREGISTRY_ADDRESS=0xEnvReg', 'utf-8');

      const options = parseArgs([
        'att.json',
        '-e', envPath,
        '--rpc-url', 'https://cli-rpc',
      ]);
      const envVars = loadEnvFile(options.envFile!);

      // CLI value wins
      options.rpcUrl = options.rpcUrl || envVars.RPC_URL;
      options.registry = options.registry || envVars.REGISTRY_ADDRESS;

      expect(options.rpcUrl).toBe('https://cli-rpc');
      // Env value used as fallback
      expect(options.registry).toBe('0xEnvReg');
    } finally {
      await fsp.rm(tmpDir, { recursive: true });
    }
  });
});
