# Exchange Integrations

This module provides functions to fetch user balance data from cryptocurrency exchanges for use in GPOR attestations.

## Supported Exchanges

- ✅ **OKX** - Full support (trading, funding accounts)
- ✅ **Binance** - Full support (spot, margin, futures accounts)
- ✅ **Bybit** - Full support (unified, spot, funding accounts)

## OKX Integration

### API Credentials

OKX requires three credentials:

- **API Key**: Your OKX API key
- **API Secret**: Your OKX API secret
- **Passphrase**: Your OKX API passphrase

**Security Note**: Never hardcode credentials. Use environment variables or secure credential management.

### Usage Example

```typescript
import { Exchanges } from '@gpor/core';

const credentials: Exchanges.ExchangeCredentials = {
  apiKey: process.env.OKX_API_KEY!,
  apiSecret: process.env.OKX_API_SECRET!,
  passphrase: process.env.OKX_PASSPHRASE!,
};

// Fetch complete balance snapshot
const snapshot = await Exchanges.OKX.fetchBalanceSnapshot(credentials);

console.log(`Exchange: ${snapshot.exchange}`);
console.log(`Total Equity: $${snapshot.totalEquityUSD}`);

for (const account of snapshot.accounts) {
  console.log(`${account.accountType} account:`);
  for (const balance of account.balances) {
    console.log(`  ${balance.asset}: ${balance.total}`);
  }
}
```

### API Functions

#### `fetchBalanceSnapshot(credentials)`

Fetches a complete balance snapshot across all account types (trading and funding).

**Returns**: `Promise<BalanceSnapshot>`

```typescript
interface BalanceSnapshot {
  exchange: string;
  userId?: string;
  accounts: AccountBalance[];
  totalEquityUSD?: string;
  timestamp: number;
}
```

#### `fetchTradingBalance(credentials)`

Fetches balances from the unified trading account (includes spot, futures, margin).

**Returns**: `Promise<AccountBalance[]>`

#### `fetchFundingBalance(credentials)`

Fetches balances from the funding account.

**Returns**: `Promise<AccountBalance>`

#### `fetchAccountInfo(credentials)`

Fetches account configuration including UID and account level.

**Returns**: `Promise<{ uid: string; accountLevel: string }>`

#### `formatForClaim(snapshot)`

Formats a balance snapshot into a structure suitable for creating GPOR object claims.

**Returns**: `Record<string, unknown>`

**Example**:

```typescript
const snapshot = await Exchanges.OKX.fetchBalanceSnapshot(credentials);
const claimData = Exchanges.OKX.formatForClaim(snapshot);

// Use in object claim
const balanceClaim = new ObjectClaim({
  id: 'okx_balance',
  data: claimData,
  format: 'json',
  // ... other properties
});
```

### Creating Attestations with OKX Data

```typescript
import {
  Exchanges,
  AttestationBuilder,
  ObjectClaim,
  NumericClaim,
  signClaim,
} from '@gpor/core';

// 1. Fetch balance data
const snapshot = await Exchanges.OKX.fetchBalanceSnapshot(credentials);

// 2. Format for claim
const balanceData = Exchanges.OKX.formatForClaim(snapshot);

// 3. Create object claim
const balanceClaimData = {
  id: 'okx_balance_snapshot',
  // TODO: Add schemaId and schemaHash for validation
  data: balanceData,
  timestamp: new Date().toISOString(),
};

const proof = signClaim(balanceClaimData, custodianPrivateKey, {
  signerIdentity: 'Exchange Custodian',
});

const balanceClaim = new ObjectClaim({
  ...balanceClaimData,
  format: 'json',
  proof,
});

// 4. Create source-backed claims for specific balances
const usdtClaim = NumericClaim.sourceBacked({
  id: 'okx_usdt_balance',
  dataSource: 'okx_balance_snapshot#/accounts/0/balances/USDT/total',
  description: 'USDT balance in OKX',
});

// 5. Build attestation
const builder = new AttestationBuilder({
  issuer: { identity: '0x...', name: 'My Protocol' },
});

builder
  .addClaim(balanceClaim)
  .addClaim(usdtClaim);

const attestation = await builder.sign(issuerPrivateKey);
```

## Binance Integration

### API Credentials

Binance requires two credentials:

- **API Key**: Your Binance API key
- **API Secret**: Your Binance API secret

**Security Note**: Never hardcode credentials. Use environment variables or secure credential management.

### Usage Example

```typescript
import { Exchanges } from '@gpor/core';

const credentials: Exchanges.ExchangeCredentials = {
  apiKey: process.env.BINANCE_API_KEY!,
  apiSecret: process.env.BINANCE_API_SECRET!,
};

// Fetch complete balance snapshot
const snapshot = await Exchanges.Binance.fetchBalanceSnapshot(credentials);

console.log(`Exchange: ${snapshot.exchange}`);
console.log(`Total Equity: $${snapshot.totalEquityUSD}`);

for (const account of snapshot.accounts) {
  console.log(`${account.accountType} account:`);
  for (const balance of account.balances) {
    console.log(`  ${balance.asset}: ${balance.total}`);
  }
}
```

### API Functions

#### `fetchBalanceSnapshot(credentials)`

Fetches a complete balance snapshot across all account types (spot, margin, futures).

**Returns**: `Promise<BalanceSnapshot>`

```typescript
interface BalanceSnapshot {
  exchange: string;
  userId?: string;
  accounts: AccountBalance[];
  totalEquityUSD?: string;
  timestamp: number;
}
```

#### `fetchSpotBalance(credentials)`

Fetches balances from the spot account.

**Returns**: `Promise<AccountBalance>`

#### `fetchMarginBalance(credentials)`

Fetches balances from the cross margin account.

**Returns**: `Promise<AccountBalance>`

**Note**: Returns empty balances if margin account is not enabled.

#### `fetchFuturesBalance(credentials)`

Fetches balances from the USDT-M futures account.

**Returns**: `Promise<AccountBalance>`

**Note**: Returns empty balances if futures account is not enabled.

#### `fetchAccountInfo(credentials)`

Fetches account status information.

**Returns**: `Promise<{ uid?: string }>`

**Note**: Binance doesn't expose UID via API, so uid will be undefined.

#### `formatForClaim(snapshot)`

Formats a balance snapshot into a structure suitable for creating GPOR object claims.

**Returns**: `Record<string, unknown>`

**Example**:

```typescript
const snapshot = await Exchanges.Binance.fetchBalanceSnapshot(credentials);
const claimData = Exchanges.Binance.formatForClaim(snapshot);

// Use in object claim
const balanceClaim = new ObjectClaim({
  id: 'binance_balance',
  data: claimData,
  format: 'json',
  // ... other properties
});
```

### Creating Attestations with Binance Data

```typescript
import {
  Exchanges,
  AttestationBuilder,
  createNumericClaim,
  signClaim,
} from '@gpor/core';

// 1. Fetch balance data
const snapshot = await Exchanges.Binance.fetchBalanceSnapshot(credentials);

// 2. Create attestation builder
const builder = new AttestationBuilder({
  issuer: { identity: '0x...', name: 'My Protocol' },
  publicKeySource: 'https://example.com/.well-known/gpor-keys.json',
});

// 3. Add balance snapshot as object claim
const balanceData = Exchanges.Binance.formatForClaim(snapshot);
const balanceClaimId = await builder.addObjectClaim({
  subject: {
    identity: custodianPublicKey,
    role: 'custodian',
  },
  data: balanceData,
  signatureParams: {
    privateKey: issuerPrivateKey,
  },
});

// 4. Create source-backed numeric claims
const usdtClaim = createNumericClaim({
  value: parseFloat(spotAccount.balances.USDT.total),
  description: 'Total USDT in Binance spot account',
});

const signedUsdtClaim = await signClaim(usdtClaim, issuerPrivateKey);
signedUsdtClaim.source = balanceClaimId;
signedUsdtClaim.sourcePath = 'accounts.0.balances.USDT.total';

builder.addClaim(signedUsdtClaim);

// 5. Build final attestation
const attestation = builder.build();
```

## Bybit Integration

### API Credentials

Bybit requires two credentials:

- **API Key**: Your Bybit API key
- **API Secret**: Your Bybit API secret

**Security Note**: Never hardcode credentials. Use environment variables or secure credential management.

### Usage Example

```typescript
import { Exchanges } from '@gpor/core';

const credentials: Exchanges.ExchangeCredentials = {
  apiKey: process.env.BYBIT_API_KEY!,
  apiSecret: process.env.BYBIT_API_SECRET!,
};

// Fetch complete balance snapshot
const snapshot = await Exchanges.Bybit.fetchBalanceSnapshot(credentials);

console.log(`Exchange: ${snapshot.exchange}`);
console.log(`Total Equity: $${snapshot.totalEquityUSD}`);

for (const account of snapshot.accounts) {
  console.log(`${account.accountType} account:`);
  for (const balance of account.balances) {
    console.log(`  ${balance.asset}: ${balance.total}`);
  }
}
```

### API Functions

#### `fetchBalanceSnapshot(credentials)`

Fetches a complete balance snapshot across all account types (unified, spot, funding).

**Returns**: `Promise<BalanceSnapshot>`

```typescript
interface BalanceSnapshot {
  exchange: string;
  userId?: string;
  accounts: AccountBalance[];
  totalEquityUSD?: string;
  timestamp: number;
}
```

#### `fetchUnifiedBalance(credentials)`

Fetches balances from the unified trading account (UTA - combines spot, derivatives).

**Returns**: `Promise<AccountBalance[]>`

**Note**: Bybit's Unified Trading Account (UTA) is their recommended account type that combines spot, derivatives, and options trading.

#### `fetchSpotBalance(credentials)`

Fetches balances from the classic spot account.

**Returns**: `Promise<AccountBalance>`

**Note**: Returns empty balances if spot account is not enabled or user is on UTA.

#### `fetchFundingBalance(credentials)`

Fetches balances from the funding account.

**Returns**: `Promise<AccountBalance>`

**Note**: Returns empty balances if funding account is not enabled.

#### `fetchAccountInfo(credentials)`

Fetches API key information.

**Returns**: `Promise<{ uid?: string }>`

#### `formatForClaim(snapshot)`

Formats a balance snapshot into a structure suitable for creating GPOR object claims.

**Returns**: `Record<string, unknown>`

**Example**:

```typescript
const snapshot = await Exchanges.Bybit.fetchBalanceSnapshot(credentials);
const claimData = Exchanges.Bybit.formatForClaim(snapshot);

// Use in object claim
const balanceClaim = new ObjectClaim({
  id: 'bybit_balance',
  data: claimData,
  format: 'json',
  // ... other properties
});
```

### Creating Attestations with Bybit Data

```typescript
import {
  Exchanges,
  AttestationBuilder,
  NumericClaim,
  signClaim,
} from '@gpor/core';

// 1. Fetch balance data
const snapshot = await Exchanges.Bybit.fetchBalanceSnapshot(credentials);

// 2. Create attestation builder
const builder = new AttestationBuilder({
  issuer: { identity: '0x...', name: 'My Protocol' },
  publicKeySource: 'https://example.com/.well-known/gpor-keys.json',
});

// 3. Add balance snapshot as object claim
const balanceData = Exchanges.Bybit.formatForClaim(snapshot);
const balanceClaimData = {
  id: 'bybit_balance_snapshot',
  // TODO: Add schemaId and schemaHash for validation
  data: balanceData,
  description: 'Bybit account balance snapshot',
  timestamp: new Date().toISOString(),
};

const balanceProof = signClaim(
  balanceClaimData,
  custodianPrivateKey,
  {
    signerIdentity: 'Exchange Custodian',
    publicKeySource: 'https://bybit.com/.well-known/gpor-keys.json',
  }
);

const balanceClaim = new ObjectClaim({
  ...balanceClaimData,
  format: 'json',
  proof: balanceProof,
});

builder.addClaim(balanceClaim);

// 4. Create source-backed numeric claims
const usdtClaim = NumericClaim.sourceBacked({
  id: 'bybit_usdt_unified',
  dataSource: 'bybit_balance_snapshot#/accounts/0/balances/USDT/total',
  description: 'USDT balance in Bybit unified account',
});

builder.addClaim(usdtClaim);

// 5. Build and sign
const attestation = await builder.sign(issuerPrivateKey);
```

## API Requirements

### OKX API Permissions

Your OKX API key must have the following permissions:

- **Read** permission for account information
- **Read** permission for asset balances

**Note**: Trading permissions are NOT required - only read access to balance data.

### Binance API Permissions

Your Binance API key must have the following permissions:

- **Enable Reading** permission (can view account information)
- **Enable Spot & Margin Trading** permission (for reading spot/margin balances)
- **Enable Futures** permission (for reading futures balances, if applicable)

**Important**: 
- Trading permissions are for READ access only
- Never enable withdrawal permissions for attestation keys
- Use IP whitelisting for additional security

### Bybit API Permissions

Your Bybit API key must have the following permissions:

- **Read-Write** permission level (but only read operations are used)
- **Contract** - Read (for derivatives balances)
- **Spot** - Read (for spot balances)
- **Wallet** - Read (for wallet/funding balances)

**Important**:
- Only read operations are performed, despite needing Read-Write permission level
- Never enable withdrawal permissions
- Use IP whitelist for additional security
- Bybit API v5 is used

### Rate Limits

Be aware of exchange rate limits:

- **OKX**: 20 requests per 2 seconds per endpoint
- **Binance**: 1200 requests per minute (weight-based)
- **Bybit**: 120 requests per minute per endpoint (adjustable based on VIP level)
- Implement appropriate rate limiting in production

## Error Handling

```typescript
try {
  const snapshot = await Exchanges.OKX.fetchBalanceSnapshot(credentials);
} catch (error) {
  if (error instanceof Exchanges.ExchangeAPIError) {
    console.error(`${error.exchange} Error ${error.code}: ${error.message}`);
    console.error('Details:', error.details);
  } else {
    console.error('Unexpected error:', error);
  }
}
```

## Testing

### OKX Example

Run the OKX example with real credentials:

```bash
export OKX_API_KEY="your_api_key"
export OKX_API_SECRET="your_api_secret"
export OKX_PASSPHRASE="your_passphrase"
npm run example:okx
```

Or run with mock data (no credentials required):

```bash
npm run example:okx
```

### Binance Example

Run the Binance example with real credentials:

```bash
export BINANCE_API_KEY="your_api_key"
export BINANCE_API_SECRET="your_api_secret"
npx tsx examples/binance-balance-attestation.ts
```

Or run with mock data (no credentials required):

```bash
npx tsx examples/binance-balance-attestation.ts
```

### Bybit Example

Run the Bybit example with real credentials:

```bash
export BYBIT_API_KEY="your_api_key"
export BYBIT_API_SECRET="your_api_secret"
npx tsx examples/bybit-balance-attestation.ts
```

Or run with mock data (no credentials required):

```bash
npx tsx examples/bybit-balance-attestation.ts
```

## Security Best Practices

1. **Never commit credentials** to version control
2. Use **read-only API keys** whenever possible
3. Implement **IP whitelisting** on your exchange API keys
4. Store credentials in **secure vault** (e.g., AWS Secrets Manager, HashiCorp Vault)
5. Rotate API keys regularly
6. Monitor API key usage for suspicious activity

## Future Development

### Additional Exchanges (Planned)

- Kraken
- Coinbase
- Bitfinex
- Deribit

## Contributing

To add a new exchange integration:

1. Create `src/exchanges/[exchange-name].ts`
2. Implement balance fetching functions
3. Follow the `ExchangeCredentials` and `BalanceSnapshot` interfaces
4. Add comprehensive error handling
5. Create an example in `examples/[exchange-name]-balance-attestation.ts`
6. Update this README

## References

- [OKX API Documentation](https://www.okx.com/docs-v5/en/)
- [Binance API Documentation](https://binance-docs.github.io/apidocs/spot/en/)
- [Bybit API Documentation](https://bybit-exchange.github.io/docs/v5/intro)
- [GPOR Specification](../../CLAIMS.md)
