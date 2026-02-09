/**
 * Bybit Exchange API Integration
 * 
 * Provides functions to fetch user balances from Bybit using REST API v5
 * 
 * Documentation: https://bybit-exchange.github.io/docs/v5/intro
 */

import type {
  ExchangeCredentials,
  AccountBalance,
  AssetBalance,
  BalanceSnapshot,
  ExchangeAPIError,
} from './types.js';

const BYBIT_API_BASE_URL = 'https://api.bybit.com';

/** Bybit API request options */
interface BybitRequestOptions {
  endpoint: string;
  params?: Record<string, string | number>;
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
 * Generate Bybit API signature using Web Crypto API
 * Bybit v5 uses: HMAC-SHA256(timestamp + apiKey + recvWindow + queryString, secretKey)
 */
async function generateSignature(
  timestamp: number,
  apiKey: string,
  recvWindow: number,
  queryString: string,
  secretKey: string
): Promise<string> {
  const encoder = new TextEncoder();
  const paramStr = timestamp + apiKey + recvWindow + queryString;
  const keyData = encoder.encode(secretKey);
  const message = encoder.encode(paramStr);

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
 * Make authenticated request to Bybit API
 */
async function makeRequest<T>(
  credentials: ExchangeCredentials,
  options: BybitRequestOptions
): Promise<T> {
  const timestamp = Date.now();
  const recvWindow = 5000;

  const params: Record<string, string | number> = {
    ...options.params,
  };

  const queryString = Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');

  const signature = await generateSignature(
    timestamp,
    credentials.apiKey,
    recvWindow,
    queryString,
    credentials.apiSecret
  );

  const url = queryString 
    ? `${BYBIT_API_BASE_URL}${options.endpoint}?${queryString}`
    : `${BYBIT_API_BASE_URL}${options.endpoint}`;
  
  const headers: Record<string, string> = {
    'X-BAPI-API-KEY': credentials.apiKey,
    'X-BAPI-SIGN': signature,
    'X-BAPI-TIMESTAMP': timestamp.toString(),
    'X-BAPI-RECV-WINDOW': recvWindow.toString(),
  };

  try {

    const response = await fetch(url, {
      method: 'GET',
      headers,
    });

    const responseText = await response.text();
    const jsonData = JSON.parse(responseText) as any;

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('🔵 BYBIT HTTP RESPONSE');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('Status:', response.status, response.statusText);
    console.log('\nResponse Headers:');
    response.headers.forEach((value, key) => {
      console.log(`  ${key}: ${value}`);
    });
    console.log('\nResponse Body:');
    console.log(JSON.stringify(jsonData, null, 2));
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // Bybit API response format: { retCode: 0, retMsg: "OK", result: {...} }
    if (jsonData.retCode !== 0) {
      const error = new Error(`Bybit API Error: ${jsonData.retMsg}`) as ExchangeAPIError;
      error.name = 'ExchangeAPIError';
      (error as any).exchange = 'Bybit';
      (error as any).code = jsonData.retCode.toString();
      (error as any).details = jsonData;
      throw error;
    }

    return jsonData.result as T;
  } catch (error) {
    if ((error as any).name === 'ExchangeAPIError') {
      throw error;
    }
    throw new Error(
      `Failed to make Bybit API request: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

/**
 * Fetch unified account balance (spot, derivatives, etc.)
 * Endpoint: GET /v5/account/wallet-balance
 */
export async function fetchUnifiedBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance[]> {
  interface BybitWalletBalance {
    accountType: string;
    accountIMRate: string;
    accountMMRate: string;
    totalEquity: string;
    totalWalletBalance: string;
    totalMarginBalance: string;
    totalAvailableBalance: string;
    coin: Array<{
      coin: string;
      equity: string;
      walletBalance: string;
      availableToWithdraw: string;
      locked: string;
      usdValue: string;
    }>;
  }

  interface BybitWalletResponse {
    list: BybitWalletBalance[];
  }

  const data = await makeRequest<BybitWalletResponse>(credentials, {
    endpoint: '/v5/account/wallet-balance',
    params: {
      accountType: 'UNIFIED',
    },
  });

  if (!data.list || data.list.length === 0) {
    return [];
  }

  const accounts: AccountBalance[] = [];

  for (const account of data.list) {
    const balances: AssetBalance[] = account.coin
      .filter(item => parseFloat(item.walletBalance) > 0)
      .map(item => ({
        asset: item.coin,
        available: item.availableToWithdraw,
        frozen: item.locked,
        total: item.walletBalance,
        usdValue: item.usdValue,
      }));

    if (balances.length > 0) {
      accounts.push({
        accountType: 'futures', // Unified account combines spot, derivatives
        balances,
        totalEquityUSD: account.totalEquity,
        timestamp: Date.now(),
      });
    }
  }

  return accounts;
}

/**
 * Fetch spot account balance
 * Endpoint: GET /v5/account/wallet-balance
 */
export async function fetchSpotBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BybitWalletBalance {
    accountType: string;
    totalEquity?: string;
    coin: Array<{
      coin: string;
      walletBalance: string;
      transferBalance: string;
      bonus: string;
      locked: string;
      usdValue?: string;
    }>;
  }

  interface BybitWalletResponse {
    list: BybitWalletBalance[];
  }

  try {
    const data = await makeRequest<BybitWalletResponse>(credentials, {
      endpoint: '/v5/account/wallet-balance',
      params: {
        accountType: 'SPOT',
      },
    });

    if (!data.list || data.list.length === 0) {
      return {
        accountType: 'spot',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }

    const account = data.list[0];
    const balances: AssetBalance[] = account.coin
      .filter(item => parseFloat(item.walletBalance) > 0)
      .map(item => {
        const total = parseFloat(item.walletBalance);
        const locked = parseFloat(item.locked);
        const available = total - locked;

        return {
          asset: item.coin,
          available: available.toString(),
          frozen: item.locked,
          total: item.walletBalance,
          usdValue: item.usdValue,
        };
      });

    return {
      accountType: 'spot',
      balances,
      totalEquityUSD: account.totalEquity,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If spot account is not enabled, return empty balances
    if ((error as any).code === '10001') {
      return {
        accountType: 'spot',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }
    throw error;
  }
}

/**
 * Fetch contract account balance (for non-unified account users)
 * Endpoint: GET /v5/account/wallet-balance
 */
export async function fetchContractBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BybitWalletBalance {
    accountType: string;
    totalEquity?: string;
    coin: Array<{
      coin: string;
      walletBalance: string;
      transferBalance: string;
      bonus: string;
      locked: string;
      usdValue?: string;
    }>;
  }

  interface BybitWalletResponse {
    list: BybitWalletBalance[];
  }

  try {
    const data = await makeRequest<BybitWalletResponse>(credentials, {
      endpoint: '/v5/account/wallet-balance',
      params: {
        accountType: 'CONTRACT',
      },
    });

    if (!data.list || data.list.length === 0) {
      return {
        accountType: 'futures',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }

    const account = data.list[0];
    const balances: AssetBalance[] = account.coin
      .filter(item => parseFloat(item.walletBalance) > 0)
      .map(item => {
        const total = parseFloat(item.walletBalance);
        const locked = parseFloat(item.locked || '0');
        const available = total - locked;

        return {
          asset: item.coin,
          available: available.toString(),
          frozen: locked.toString(),
          total: item.walletBalance,
          usdValue: item.usdValue,
        };
      });

    return {
      accountType: 'futures',
      balances,
      totalEquityUSD: account.totalEquity,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If contract account is not enabled, return empty balances
    if ((error as any).code === '10001') {
      return {
        accountType: 'futures',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }
    throw error;
  }
}

/**
 * Fetch options account balance
 * Endpoint: GET /v5/account/wallet-balance
 */
export async function fetchOptionBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BybitWalletBalance {
    accountType: string;
    totalEquity?: string;
    coin: Array<{
      coin: string;
      walletBalance: string;
      transferBalance: string;
      bonus: string;
      locked: string;
      usdValue?: string;
    }>;
  }

  interface BybitWalletResponse {
    list: BybitWalletBalance[];
  }

  try {
    const data = await makeRequest<BybitWalletResponse>(credentials, {
      endpoint: '/v5/account/wallet-balance',
      params: {
        accountType: 'OPTION',
      },
    });

    if (!data.list || data.list.length === 0) {
      return {
        accountType: 'margin',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }

    const account = data.list[0];
    const balances: AssetBalance[] = account.coin
      .filter(item => parseFloat(item.walletBalance) > 0)
      .map(item => {
        const total = parseFloat(item.walletBalance);
        const locked = parseFloat(item.locked || '0');
        const available = total - locked;

        return {
          asset: item.coin,
          available: available.toString(),
          frozen: locked.toString(),
          total: item.walletBalance,
          usdValue: item.usdValue,
        };
      });

    return {
      accountType: 'margin',
      balances,
      totalEquityUSD: account.totalEquity,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If option account is not enabled, return empty balances
    if ((error as any).code === '10001') {
      return {
        accountType: 'margin',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }
    throw error;
  }
}

/**
 * Fetch funding account balance
 * Endpoint: GET /v5/account/wallet-balance
 */
export async function fetchFundingBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface BybitWalletBalance {
    accountType: string;
    totalEquity?: string;
    coin: Array<{
      coin: string;
      walletBalance: string;
      transferBalance: string;
      bonus: string;
      locked: string;
      usdValue?: string;
    }>;
  }

  interface BybitWalletResponse {
    list: BybitWalletBalance[];
  }

  try {
    const data = await makeRequest<BybitWalletResponse>(credentials, {
      endpoint: '/v5/account/wallet-balance',
      params: {
        accountType: 'FUND',
      },
    });

    if (!data.list || data.list.length === 0) {
      return {
        accountType: 'funding',
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }

    const account = data.list[0];
    const balances: AssetBalance[] = account.coin
      .filter(item => parseFloat(item.walletBalance) > 0)
      .map(item => {
        const total = parseFloat(item.walletBalance);
        const locked = parseFloat(item.locked || '0');
        const available = total - locked;

        return {
          asset: item.coin,
          available: available.toString(),
          frozen: locked.toString(),
          total: item.walletBalance,
          usdValue: item.usdValue,
        };
      });

    return {
      accountType: 'funding',
      balances,
      totalEquityUSD: account.totalEquity,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If funding account is not enabled, return empty balances
    if ((error as any).code === '10001') {
      return {
        accountType: 'funding',
        balances: [],
        totalEquityUSD: undefined,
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
  // First, list available accounts and permissions
  try {
    const accountInfo = await listAvailableAccounts(credentials);
    console.log('──────────────────────────────────────────────────────────────────────');
    console.log('BYBIT ACCOUNT INFORMATION:');
    console.log('──────────────────────────────────────────────────────────────────────');
    console.log('UID:', accountInfo.uid);
    console.log('API Key Note:', accountInfo.apiKeyNote || 'N/A');
    console.log('Read Only:', accountInfo.readOnly);
    console.log('Available Account Types:', accountInfo.availableAccountTypes.join(', ') || 'None detected');
    console.log('\nPermissions:');
    console.log('  - Wallet:', accountInfo.permissions.Wallet.join(', ') || 'None');
    console.log('  - Spot:', accountInfo.permissions.Spot.join(', ') || 'None');
    console.log('  - Contract Trade:', accountInfo.permissions.ContractTrade.join(', ') || 'None');
    console.log('  - Derivatives:', accountInfo.permissions.Derivatives.join(', ') || 'None');
    console.log('  - Options:', accountInfo.permissions.Options.join(', ') || 'None');
    console.log('  - Exchange:', accountInfo.permissions.Exchange.join(', ') || 'None');
    console.log('──────────────────────────────────────────────────────────────────────\n');
  } catch (error) {
    console.error('Failed to fetch account info:', error);
  }

  // Fetch all account types in parallel (all 5 Bybit account types)
  const [unifiedAccounts, spotAccount, fundingAccount, contractAccount, optionAccount] = await Promise.all([
    fetchUnifiedBalance(credentials).catch((error) => {
      console.error('Bybit Unified Account fetch failed:', error.message || error);
      if ((error as any).details) {
        console.error('API Details:', (error as any).details);
      }
      return [];
    }),
    fetchSpotBalance(credentials).catch((error) => {
      console.error('Bybit Spot Account fetch failed:', error.message || error);
      if ((error as any).details) {
        console.error('API Details:', (error as any).details);
      }
      return {
        accountType: 'spot' as const,
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }),
    fetchFundingBalance(credentials).catch((error) => {
      console.error('Bybit Funding Account fetch failed:', error.message || error);
      if ((error as any).details) {
        console.error('API Details:', (error as any).details);
      }
      return {
        accountType: 'funding' as const,
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }),
    fetchContractBalance(credentials).catch((error) => {
      console.error('Bybit Contract Account fetch failed:', error.message || error);
      if ((error as any).details) {
        console.error('API Details:', (error as any).details);
      }
      return {
        accountType: 'futures' as const,
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }),
    fetchOptionBalance(credentials).catch((error) => {
      console.error('Bybit Option Account fetch failed:', error.message || error);
      if ((error as any).details) {
        console.error('API Details:', (error as any).details);
      }
      return {
        accountType: 'margin' as const,
        balances: [],
        totalEquityUSD: undefined,
        timestamp: Date.now(),
      };
    }),
  ]);

  const allAccounts = [
    ...unifiedAccounts,
    ...(spotAccount.balances.length > 0 ? [spotAccount] : []),
    ...(fundingAccount.balances.length > 0 ? [fundingAccount] : []),
    ...(contractAccount.balances.length > 0 ? [contractAccount] : []),
    ...(optionAccount.balances.length > 0 ? [optionAccount] : []),
  ];

  // Calculate total equity in USD by summing totalEquityUSD from all accounts
  let totalEquityUSD = '0';
  for (const account of allAccounts) {
    if (account.totalEquityUSD) {
      totalEquityUSD = (
        parseFloat(totalEquityUSD) + parseFloat(account.totalEquityUSD)
      ).toString();
    }
  }

  console.log('\n──────────────────────────────────────────────────────────────────────');
  console.log('BYBIT BALANCE SUMMARY:');
  console.log('──────────────────────────────────────────────────────────────────────');
  console.log(`Total Accounts Found: ${allAccounts.length}`);
  console.log('\nAccount Details:');
  for (const account of allAccounts) {
    const assetCount = account.balances.length;
    console.log(`  - ${account.accountType.toUpperCase()}: $${account.totalEquityUSD || '0'} (${assetCount} assets)`);
  }
  console.log(`\nCombined Total Equity: $${totalEquityUSD}`);
  console.log('──────────────────────────────────────────────────────────────────────\n');

  return {
    exchange: 'Bybit',
    accounts: allAccounts,
    totalEquityUSD,
    timestamp: Date.now(),
  };
}

/**
 * Fetch account information (to get UID)
 * Endpoint: GET /v5/user/query-api
 */
export async function fetchAccountInfo(
  credentials: ExchangeCredentials
): Promise<{ uid?: string }> {
  interface BybitApiKeyInfo {
    id: string;
    note: string;
    apiKey: string;
    readOnly: number;
    permissions: {
      ContractTrade: string[];
      Spot: string[];
      Wallet: string[];
      Options: string[];
      Derivatives: string[];
      Exchange: string[];
    };
  }

  try {
    const data = await makeRequest<BybitApiKeyInfo>(credentials, {
      endpoint: '/v5/user/query-api',
    });

    return {
      uid: data.id,
    };
  } catch (error) {
    // UID not critical, return undefined if fails
    return {
      uid: undefined,
    };
  }
}

/**
 * List available accounts and API key permissions
 * Helps debug what account types the user has access to
 */
export async function listAvailableAccounts(
  credentials: ExchangeCredentials
): Promise<{
  uid?: string;
  apiKeyNote?: string;
  readOnly: boolean;
  permissions: {
    ContractTrade: string[];
    Spot: string[];
    Wallet: string[];
    Options: string[];
    Derivatives: string[];
    Exchange: string[];
  };
  availableAccountTypes: string[];
}> {
  interface BybitApiKeyInfo {
    id: string;
    note: string;
    apiKey: string;
    readOnly: number;
    permissions: {
      ContractTrade: string[];
      Spot: string[];
      Wallet: string[];
      Options: string[];
      Derivatives: string[];
      Exchange: string[];
    };
  }

  const data = await makeRequest<BybitApiKeyInfo>(credentials, {
    endpoint: '/v5/user/query-api',
  });

  // Determine which account types are likely available based on permissions
  const availableAccountTypes: string[] = [];
  
  if (data.permissions.Wallet && data.permissions.Wallet.length > 0) {
    // Check what wallet permissions exist
    const walletPerms = data.permissions.Wallet;
    if (walletPerms.includes('AccountTransfer') || 
        walletPerms.includes('SubMemberTransfer') ||
        walletPerms.includes('ViewBalance')) {
      availableAccountTypes.push('UNIFIED', 'SPOT', 'FUND');
    }
  }

  return {
    uid: data.id,
    apiKeyNote: data.note,
    readOnly: data.readOnly === 1,
    permissions: data.permissions,
    availableAccountTypes,
  };
}

/**
 * Format balance snapshot for use in SAVE claims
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
