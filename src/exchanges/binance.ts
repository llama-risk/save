/**
 * Binance Exchange API Integration
 * 
 * Provides functions to fetch user balances from Binance using REST API
 * 
 * Documentation: https://binance-docs.github.io/apidocs/spot/en/
 */

import type {
  ExchangeCredentials,
  AccountBalance,
  AssetBalance,
  BalanceSnapshot,
  ExchangeAPIError,
} from './types.js';

const BINANCE_API_BASE_URL = 'https://api.binance.com';

/** Binance API request options */
interface BinanceRequestOptions {
  endpoint: string;
  params?: Record<string, string | number>;
  signed?: boolean;
}

/**
 * Convert hex string to Uint8Array
 */
function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

/**
 * Convert Uint8Array to hex string
 */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generate Binance API signature using Web Crypto API
 * Binance uses: HMAC-SHA256(queryString, secretKey) in hex format
 */
async function generateSignature(
  queryString: string,
  secretKey: string
): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secretKey);
  const message = encoder.encode(queryString);

  // Import the key for HMAC
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  // Generate HMAC signature
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, message);
  
  // Convert to hex string
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Make authenticated request to Binance API
 */
async function makeRequest<T>(
  credentials: ExchangeCredentials,
  options: BinanceRequestOptions
): Promise<T> {
  const params: Record<string, string | number> = {
    ...options.params,
  };

  // Add timestamp and signature for signed requests
  if (options.signed !== false) {
    params.timestamp = Date.now();
    params.recvWindow = 5000; // 5 second window

    const queryString = Object.entries(params)
      .map(([key, value]) => `${key}=${value}`)
      .join('&');

    const signature = await generateSignature(queryString, credentials.apiSecret);
    params.signature = signature;
  }

  const queryString = Object.entries(params)
    .map(([key, value]) => `${key}=${value}`)
    .join('&');

  const url = `${BINANCE_API_BASE_URL}${options.endpoint}?${queryString}`;
  
  const headers: Record<string, string> = {
    'X-MBX-APIKEY': credentials.apiKey,
  };

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
    });

    const jsonData = await response.json() as any;

    // Binance error response format: { code: -1000, msg: "error message" }
    if (jsonData.code && jsonData.code < 0) {
      const error = new Error(`Binance API Error: ${jsonData.msg}`) as ExchangeAPIError;
      error.name = 'ExchangeAPIError';
      (error as any).exchange = 'Binance';
      (error as any).code = jsonData.code.toString();
      (error as any).details = jsonData;
      throw error;
    }

    return jsonData as T;
  } catch (error) {
    if ((error as any).name === 'ExchangeAPIError') {
      throw error;
    }
    throw new Error(
      `Failed to make Binance API request: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

/**
 * Fetch spot account balance
 * Endpoint: GET /api/v3/account
 */
export async function fetchSpotBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BinanceAccountInfo {
    balances: Array<{
      asset: string;
      free: string;
      locked: string;
    }>;
    updateTime: number;
  }

  const data = await makeRequest<BinanceAccountInfo>(credentials, {
    endpoint: '/api/v3/account',
    signed: true,
  });

  const balances: AssetBalance[] = data.balances
    .filter(item => parseFloat(item.free) > 0 || parseFloat(item.locked) > 0)
    .map(item => ({
      asset: item.asset,
      available: item.free,
      frozen: item.locked,
      total: (parseFloat(item.free) + parseFloat(item.locked)).toString(),
    }));

  return {
    accountType: 'spot',
    balances,
    timestamp: data.updateTime,
  };
}

/**
 * Fetch margin account balance
 * Endpoint: GET /sapi/v1/margin/account
 */
export async function fetchMarginBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BinanceMarginAccount {
    userAssets: Array<{
      asset: string;
      free: string;
      locked: string;
      borrowed: string;
      interest: string;
      netAsset: string;
    }>;
  }

  try {
    const data = await makeRequest<BinanceMarginAccount>(credentials, {
      endpoint: '/sapi/v1/margin/account',
      signed: true,
    });

    const balances: AssetBalance[] = data.userAssets
      .filter(item => parseFloat(item.netAsset) > 0)
      .map(item => ({
        asset: item.asset,
        available: item.free,
        frozen: item.locked,
        total: item.netAsset,
      }));

    return {
      accountType: 'margin',
      balances,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If margin account is not enabled, return empty balances
    if ((error as any).code === '-11001') {
      return {
        accountType: 'margin',
        balances: [],
        timestamp: Date.now(),
      };
    }
    throw error;
  }
}

/**
 * Fetch futures account balance (USDT-M)
 * Endpoint: GET /fapi/v2/balance
 */
export async function fetchFuturesBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BinanceFuturesBalance {
    asset: string;
    availableBalance: string;
    balance: string;
    crossWalletBalance: string;
    crossUnPnl: string;
    maxWithdrawAmount: string;
    updateTime: number;
  }

  try {
    const data = await makeRequest<BinanceFuturesBalance[]>(credentials, {
      endpoint: '/fapi/v2/balance',
      signed: true,
    });

    const balances: AssetBalance[] = data
      .filter(item => parseFloat(item.balance) > 0)
      .map(item => {
        const total = parseFloat(item.balance);
        const available = parseFloat(item.availableBalance);
        const frozen = total - available;

        return {
          asset: item.asset,
          available: available.toString(),
          frozen: frozen.toString(),
          total: item.balance,
        };
      });

    return {
      accountType: 'futures',
      balances,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If futures account is not enabled, return empty balances
    if ((error as any).code === '-2015') {
      return {
        accountType: 'futures',
        balances: [],
        timestamp: Date.now(),
      };
    }
    throw error;
  }
}

/**
 * Fetch complete balance snapshot across all account types
 */
export async function fetchBalanceSnapshot(
  credentials: ExchangeCredentials
): Promise<BalanceSnapshot> {
  // Fetch all account types in parallel
  const [spotAccount, marginAccount, futuresAccount] = await Promise.all([
    fetchSpotBalance(credentials),
    fetchMarginBalance(credentials).catch(() => ({
      accountType: 'margin' as const,
      balances: [],
      timestamp: Date.now(),
    })),
    fetchFuturesBalance(credentials).catch(() => ({
      accountType: 'futures' as const,
      balances: [],
      timestamp: Date.now(),
    })),
  ]);

  const allAccounts = [spotAccount, marginAccount, futuresAccount].filter(
    account => account.balances.length > 0
  );

  // Calculate total equity in USD (approximate using stablecoins)
  let totalEquityUSD = '0';
  for (const account of allAccounts) {
    for (const balance of account.balances) {
      if (balance.asset === 'USDT' || balance.asset === 'USDC' || balance.asset === 'BUSD') {
        totalEquityUSD = (
          parseFloat(totalEquityUSD) + parseFloat(balance.total)
        ).toString();
      }
    }
  }

  return {
    exchange: 'Binance',
    accounts: allAccounts,
    totalEquityUSD,
    timestamp: Date.now(),
  };
}

/**
 * Fetch account information (to get UID)
 * Endpoint: GET /sapi/v1/account/status
 */
export async function fetchAccountInfo(
  credentials: ExchangeCredentials
): Promise<{ uid?: string }> {
  interface BinanceAccountStatus {
    data: string; // Account status
  }

  const data = await makeRequest<BinanceAccountStatus>(credentials, {
    endpoint: '/sapi/v1/account/status',
    signed: true,
  });

  // Binance doesn't expose UID in the same way as OKX
  // The account status endpoint gives us verification status
  return {
    uid: undefined, // Binance doesn't provide UID via API
  };
}

/**
 * Format balance snapshot for use in GPOR claims
 * Converts the raw balance data into a structured format suitable for object claims
 */
export function formatForClaim(snapshot: BalanceSnapshot): Record<string, unknown> {
  return {
    exchange: snapshot.exchange,
    userId: snapshot.userId,
    timestamp: new Date(snapshot.timestamp).toISOString(),
    accounts: snapshot.accounts.map(account => ({
      type: account.accountType,
      balances: account.balances.reduce(
        (acc, balance) => {
          acc[balance.asset] = {
            available: parseFloat(balance.available),
            frozen: parseFloat(balance.frozen),
            total: parseFloat(balance.total),
          };
          return acc;
        },
        {} as Record<string, { available: number; frozen: number; total: number }>
      ),
    })),
    summary: {
      totalEquityUSD: snapshot.totalEquityUSD ? parseFloat(snapshot.totalEquityUSD) : 0,
    },
  };
}
