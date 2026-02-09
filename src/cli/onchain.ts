/**
 * On-chain contract interaction for verification publishing
 */

/**
 * Call setVerification on the registry contract
 */
export async function setVerification(
  registryAddress: string,
  porId: string,
  attestationHash: string,
  verificationHash: string,
  rpcUrl: string,
  privateKey: string
): Promise<void> {
  // Use viem for contract interaction (lazy-loaded)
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
 * Fetch the latest attestation info from the registry contract
 */
export async function fetchLatestAttestation(
  registryAddress: string,
  porId: string,
  rpcUrl: string
): Promise<{ attestationHash: string; attestor: string; timestamp: unknown }> {
  const { createPublicClient, http } = await import('viem');
  const { sepolia } = await import('viem/chains');

  const publicClient = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  });

  const [attestationHash, attestor, timestamp] = await publicClient.readContract({
    address: registryAddress as `0x${string}`,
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

  return {
    attestationHash: attestationHash as string,
    attestor: attestor as string,
    timestamp,
  };
}
