/**
 * SAVE Example: Comprehensive Attestation
 * 
 * This example demonstrates all three types of claims:
 * 1. Inline claims (predefined structure with proof)
 * 2. Source-backed claims (pointers to object claims)
 * 3. Aggregated claims (computed from other claims)
 * 
 * Scenario:
 * - Protocol holds assets on-chain (attested by Custodian A via inline claims)
 * - Protocol holds assets and liabilities on CEX (signed by CEX custodian via object claim)
 * - Net positions and totals computed via aggregation (combining inline and source-backed claims)
 */

import {
  // Claim creation
  createNumericClaim,
  NumericClaim,
  ObjectClaim,
  // Signing
  signClaim,
  // Aggregation
  sum,
  subtract,
  // Attestation building
  AttestationBuilder,
  // Crypto utilities
  generateKeyPair,
  // Types
  type NumericAggregation,
  type AggregationOperand,
} from '../src/index.js';

/** Format an aggregation expression for display */
function formatAggregation(agg: NumericAggregation): string {
  const formatOperand = (op: AggregationOperand): string => {
    if (typeof op === 'string') {
      return op;
    }
    return formatAggregation(op);
  };
  
  return `${agg.function}(${agg.operands.map(formatOperand).join(', ')})`;
}

async function main() {
  console.log('='.repeat(70));
  console.log('SAVE Example: Comprehensive Proof of Reserves Attestation');
  console.log('='.repeat(70));
  console.log();

  // ============================================================
  // STEP 1: Generate key pairs for the different parties
  // In production, these would be pre-existing keys
  // ============================================================
  
  const issuerKeys = generateKeyPair();
  const custodianKeys = generateKeyPair();
  const creWorkflowKeys = generateKeyPair();

  console.log('Generated key pairs for:');
  console.log(`  - Issuer (Protocol): ${issuerKeys.publicKey.slice(0, 20)}...`);
  console.log(`  - Custodian: ${custodianKeys.publicKey.slice(0, 20)}...`);
  console.log(`  - CRE Workflow Signer: ${creWorkflowKeys.publicKey.slice(0, 20)}...`);
  console.log();

  // Export key pairs to files
  const fs = await import('fs/promises');
  await fs.mkdir('examples/output', { recursive: true });
  
  const keyPairsOutput = {
    issuer: issuerKeys,
    custodian: custodianKeys,
    creWorkflowSigner: creWorkflowKeys,
  };
  
  await fs.writeFile(
    'examples/output/key-pairs.json',
    JSON.stringify(keyPairsOutput, null, 2),
    'utf-8'
  );
  
  console.log('✅ Key pairs exported to: examples/output/key-pairs.json');
  console.log();

  // ============================================================
  // STEP 2: Create INLINE claims (predefined structure + proof)
  // External parties create and sign their claims with enforced structure
  // ============================================================

  console.log('Creating INLINE claims (numeric data with signatures)...');
  console.log();

  // On-chain asset claim
  const onchainAssetContent = createNumericClaim({
    id: 'onchain_asset',
    value: 800_000,
    unit: 'USD',
    asset: {
      address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      chainId: 1,
    },
    description: 'On-chain asset holdings',
  });
  const onchainAssetProof = signClaim(
    onchainAssetContent,
    custodianKeys.privateKey,
    {
      signerIdentity: 'Custodian - Secure Holdings Inc',
      publicKeySource: 'https://custodian.example/.well-known/gpor-keys.json',
    }
  );
  const onchainAssetClaim = NumericClaim.inline({
    claim: onchainAssetContent,
    proof: onchainAssetProof,
  });

  console.log('  ✓ On-chain asset: 800,000 USD (signed by Custodian)');

  // On-chain liability claim
  const onchainLiabilityContent = createNumericClaim({
    id: 'onchain_liability',
    value: 200_000,
    unit: 'USD',
    description: 'On-chain liabilities',
  });
  const onchainLiabilityProof = signClaim(
    onchainLiabilityContent,
    custodianKeys.privateKey,
    { signerIdentity: 'Custodian - Secure Holdings Inc' }
  );
  const onchainLiabilityClaim = NumericClaim.inline({
    claim: onchainLiabilityContent,
    proof: onchainLiabilityProof,
  });

  console.log('  ✓ On-chain liability: 200,000 USD (signed by Custodian)');
  console.log();

  // ============================================================
  // STEP 3: Create an OBJECT CLAIM (proven data container)
  // This simulates a CEX snapshot with reputational proof
  // ============================================================

  console.log('Creating OBJECT CLAIM (CEX snapshot with custodian signature)...');
  console.log();

  // First, create the object claim data
  const cexSnapshotData = {
    id: 'cex_snapshot_001',
    // TODO: Add schemaId and schemaHash for validation
    data: {
      accounts: [
        {
          id: 'protocol_account',
          balances: {
            assets: {
              value: 500_000,
              unit: 'USD',
            },
            liabilities: {
              value: 100_000,
              unit: 'USD',
            },
          },
        },
      ],
      timestamp: '2025-11-14T12:00:00Z',
      provider: 'ExampleCEX',
    },
    description: 'CEX balance snapshot verified by custodian',
  };

  // Create the object claim with the reputational proof
  const cexObjectClaim = new ObjectClaim({
    ...cexSnapshotData,
    proof: signClaim(
      {
        ...cexSnapshotData,
        claimType: 'inline' as const,
        dataType: 'object' as const,
        format: 'json' as const,
      },
      custodianKeys.privateKey,
      {
        signerIdentity: 'CEX Custodian - ExampleCEX Attestation Service',
        publicKeySource: 'https://examplecex.com/.well-known/gpor-keys.json',
      }
    ),
  });

  console.log('  ✓ Object claim created: cex_snapshot_001');
  console.log('    - CEX assets: 500,000 USD');
  console.log('    - CEX liabilities: 100,000 USD');
  console.log('    - Proof: ECDSA signature from CEX custodian');
  console.log();

  // ============================================================
  // STEP 4: Create SOURCE-BACKED claims (pointers to object claim)
  // These claims reference data in the object claim via JSON Pointers
  // Many different claims can reference the same object
  // ============================================================

  console.log('Creating SOURCE-BACKED claims (pointers to object claim)...');
  console.log();

  const cexAssetClaim = NumericClaim.sourceBacked({
    id: 'cex_asset',
    dataPointer: 'cex_snapshot_001#/accounts/0/balances/assets',
    unit: 'USD',
    description: 'CEX asset holdings from snapshot',
  });

  const cexLiabilityClaim = NumericClaim.sourceBacked({
    id: 'cex_liability',
    dataPointer: 'cex_snapshot_001#/accounts/0/balances/liabilities',
    unit: 'USD',
    description: 'CEX liabilities from snapshot',
  });

  console.log('  ✓ CEX asset claim (pointer: /accounts/0/balances/assets)');
  console.log('  ✓ CEX liability claim (pointer: /accounts/0/balances/liabilities)');
  console.log();

  // ============================================================
  // STEP 5: Create AGGREGATED claims (computed from other claims)
  // These demonstrate the DAG structure and computation
  // Can combine inline and source-backed claims
  // ============================================================

  console.log('Creating AGGREGATED claims (computed from inline and source-backed)...');
  console.log();

  // On-chain net position
  const onchainNetClaim = NumericClaim.aggregated({
    id: 'onchain_net',
    description: 'Net on-chain position',
    aggregation: subtract('onchain_asset', 'onchain_liability'),
  });

  console.log('  ✓ On-chain net: subtract(onchain_asset, onchain_liability)');

  // CEX net position
  const cexNetClaim = NumericClaim.aggregated({
    id: 'cex_net',
    description: 'Net CEX position',
    aggregation: subtract('cex_asset', 'cex_liability'),
  });

  console.log('  ✓ CEX net: subtract(cex_asset, cex_liability)');

  // Total net position (top-level aggregation)
  const totalNetClaim = NumericClaim.aggregated({
    id: 'total_net_position',
    description: 'Total net position across all sources',
    aggregation: sum('onchain_net', 'cex_net'),
  });

  console.log('  ✓ Total net: sum(onchain_net, cex_net)');
  console.log();

  // ============================================================
  // STEP 6: Build and sign the attestation
  // ============================================================

  console.log('Building attestation with object claim and other claims...');
  console.log();

  const attestation = new AttestationBuilder({
    issuer: {
      identity: '0x1234567890abcdef1234567890abcdef12345678',
      name: 'Protocol X',
    },
    createdAt: new Date().toISOString(),
    publicKeySource: 'https://protocol-x.example/.well-known/save-keys.json',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(), // 7 days
  })
    // Add the object claim (data container for source-backed claims)
    .addClaim(cexObjectClaim)
    // Add inline claims (predefined structure with proofs)
    .addClaim(onchainAssetClaim)
    .addClaim(onchainLiabilityClaim)
    // Add source-backed claims (pointers to object claim)
    .addClaim(cexAssetClaim)
    .addClaim(cexLiabilityClaim)
    // Add aggregated claims (combine inline and source-backed)
    .addClaim(onchainNetClaim)
    .addClaim(cexNetClaim)
    .addClaim(totalNetClaim)
    // Sign the attestation
    .sign(issuerKeys.privateKey);

  // ============================================================
  // STEP 7: Display results
  // ============================================================

  console.log('✅ Attestation created and signed!');
  console.log();
  console.log('─'.repeat(70));
  console.log('ATTESTATION SUMMARY');
  console.log('─'.repeat(70));
  console.log(`ID:           ${attestation.id}`);
  console.log(`Issuer:       ${attestation.issuer.name}`);
  console.log(`Timestamp:    ${attestation.createdAt}`);
  console.log(`Expires:      ${attestation.expiresAt}`);
  const objectClaimCount = attestation.claims.filter(c => c.dataType === 'object').length;
  console.log(`Object claims: ${objectClaimCount}`);
  console.log(`Claims:       ${attestation.claims.length}`);
  console.log();

  // Display claim breakdown
  console.log('─'.repeat(70));
  console.log('CLAIMS BREAKDOWN');
  console.log('─'.repeat(70));
  
  let inlineCount = 0;
  let sourceBackedCount = 0;
  let aggregatedCount = 0;
  let objectCount = 0;

  for (const claim of attestation.claims) {
    if (claim.dataType === 'object') {
      objectCount++;
      continue; // Skip object claims in the detailed breakdown
    }

    const claimType = claim.claimType;

    let type = '';
    if (claimType === 'inline') {
      type = '[INLINE]';
      inlineCount++;
    } else if (claimType === 'source-backed') {
      type = '[SOURCE-BACKED]';
      sourceBackedCount++;
    } else if (claimType === 'aggregation') {
      type = '[AGGREGATED]';
      aggregatedCount++;
    }

    let dataStr = '';
    if (claim.claimType === 'source-backed') {
      dataStr = `pointer: ${claim.pointer}`;
      if (claim.resolvedValue !== undefined) {
        dataStr += ` (resolved: ${claim.resolvedValue})`;
      }
    } else if (claim.claimType === 'aggregation') {
      if (claim.resolvedValue !== undefined) {
        dataStr = `resolved value: ${claim.resolvedValue.toLocaleString()}`;
      } else {
        dataStr = `value: pending resolution`;
      }
    } else if (claim.data) {
      if (claim.dataType === 'numeric' && 'unit' in claim.data) {
        dataStr = `value: ${claim.data.value.toLocaleString()} ${claim.data.unit}`;
      } else {
        dataStr = `value: ${claim.data.value}`;
      }
    }

    console.log();
    console.log(`${type} ${claim.id}`);
    console.log(`  ${dataStr}`);
    if (claim.dataType === 'numeric' && 'aggregation' in claim && claim.aggregation) {
      console.log(`  Aggregation: ${formatAggregation(claim.aggregation)}`);
    }
    if (claim.claimType === 'inline' && 'proof' in claim) {
      console.log(
        `  Proof: ${(claim as any).proof.trustModel}/${(claim as any).proof.mechanism}`
      );
    }
  }

  console.log();
  console.log('─'.repeat(70));
  console.log('TYPE SUMMARY');
  console.log('─'.repeat(70));
  console.log(`Inline claims:        ${inlineCount} (predefined structure + proof)`);
  console.log(`Source-backed claims: ${sourceBackedCount} (pointers to object claims)`);
  console.log(`Aggregated claims:    ${aggregatedCount} (computed from other claims)`);
  console.log();

  // Export the attestation
  const outputPath = 'examples/output/attestation.json';
  await attestation.exportToFile(outputPath);
  console.log(`✅ Attestation exported to: ${outputPath}`);
  console.log();

  // Show the dependency graph
  console.log('─'.repeat(70));
  console.log('DEPENDENCY GRAPH');
  console.log('─'.repeat(70));
  console.log();
  console.log('onchain_asset ──────┐');
  console.log('                    ├─> onchain_net ──┐');
  console.log('onchain_liability ──┘                  │');
  console.log('                                       ├─> total_net_position');
  console.log('cex_asset ──────────┐                  │');
  console.log('  (from object)     ├─> cex_net ──────┘');
  console.log('cex_liability ──────┘');
  console.log('  (from object)');
  console.log();
  console.log('='.repeat(70));
}

main().catch(console.error);
