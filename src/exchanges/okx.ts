/**
 * OKX Exchange API Integration
 * 
 * Provides functions to fetch user balances from OKX using REST API v5
 * 
 * Documentation: https://www.okx.com/docs-v5/en/
 */

import type {
  ExchangeCredentials,
  AccountBalance,
  AssetBalance,
  BalanceSnapshot,
  ExchangeAPIError,
} from './types.js';

const OKX_API_BASE_URL = 'https://www.okx.com';

/** OKX API request options */
interface OKXRequestOptions {
  method: 'GET' | 'POST';
  endpoint: string;
  body?: Record<string, unknown>;
}

/**
 * Convert Uint8Array to base64 string
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Generate OKX API signature using Web Crypto API
 * OKX uses: Base64(HMAC-SHA256(timestamp + method + requestPath + body, secretKey))
 */
async function generateSignature(
  timestamp: string,
  method: string,
  requestPath: string,
  body: string,
  secretKey: string
): Promise<string> {
  const encoder = new TextEncoder();
  const prehash = timestamp + method + requestPath + body;
  const keyData = encoder.encode(secretKey);
  const message = encoder.encode(prehash);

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
  
  // Convert to base64 string
  return arrayBufferToBase64(signature);
}

/**
 * Make authenticated request to OKX API
 */
async function makeRequest<T>(
  credentials: ExchangeCredentials,
  options: OKXRequestOptions
): Promise<T> {
  if (!credentials.passphrase) {
    throw new Error('OKX requires passphrase in credentials');
  }

  const timestamp = new Date().toISOString();
  const method = options.method;
  const requestPath = `/api/v5${options.endpoint}`;
  const body = options.body ? JSON.stringify(options.body) : '';

  const signature = await generateSignature(
    timestamp,
    method,
    requestPath,
    body,
    credentials.apiSecret
  );

  const headers: Record<string, string> = {
    'OK-ACCESS-KEY': credentials.apiKey,
    'OK-ACCESS-SIGN': signature,
    'OK-ACCESS-TIMESTAMP': timestamp,
    'OK-ACCESS-PASSPHRASE': credentials.passphrase,
    'Content-Type': 'application/json',
  };

  const url = `${OKX_API_BASE_URL}${requestPath}`;
  const fetchOptions: RequestInit = {
    method,
    headers,
  };

  if (body) {
    fetchOptions.body = body;
  }

  try {

    const response = await fetch(url, fetchOptions);
    const responseText = await response.text();
    const jsonData = JSON.parse(responseText) as { code: string; msg: string; data: T };

    // OKX API response format: { code: "0", msg: "", data: [...] }
    if (jsonData.code !== '0') {
      const error = new Error(`OKX API Error: ${jsonData.msg}`) as ExchangeAPIError;
      error.name = 'ExchangeAPIError';
      (error as any).exchange = 'OKX';
      (error as any).code = jsonData.code;
      (error as any).details = jsonData;
      throw error;
    }

    return jsonData.data;
  } catch (error) {
    if ((error as any).name === 'ExchangeAPIError') {
      throw error;
    }
    throw new Error(
      `Failed to make OKX API request: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

/**
 * Fetch trading account balance (spot, futures, margin)
 * Endpoint: GET /api/v5/account/balance
 */
export async function fetchTradingBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance[]> {
  interface OKXBalanceResponse {
    adjEq: string; // Adjusted equity in USD
    details: Array<{
      availBal: string; // Available balance
      availEq: string; // Available equity
      ccy: string; // Currency
      cashBal: string; // Cash balance
      frozenBal: string; // Frozen balance
      eq: string; // Equity (in asset's currency)
      eqUsd: string; // Equity in USD
    }>;
    totalEq: string; // Total equity in USD
    uTime: string; // Update time (milliseconds)
  }

  const data = await makeRequest<OKXBalanceResponse[]>(credentials, {
    method: 'GET',
    endpoint: '/account/balance',
  });

  if (!data || data.length === 0) {
    return [];
  }

  const accountData = data[0];
  const balances: AssetBalance[] = accountData.details
    .filter(detail => parseFloat(detail.eq) > 0) // Only include non-zero balances
    .map(detail => ({
      asset: detail.ccy,
      available: detail.availBal,
      frozen: detail.frozenBal,
      total: detail.eq,
      usdValue: detail.eqUsd, // OKX provides USD value via eqUsd field
    }));

  return [
    {
      accountType: 'futures', // OKX unified account includes spot, futures, margin
      balances,
      totalEquityUSD: accountData.totalEq,
      timestamp: parseInt(accountData.uTime),
    },
  ];
}

/**
 * Fetch funding account balance
 * Endpoint: GET /api/v5/asset/balances
 */
export async function fetchFundingBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface OKXFundingBalance {
    availBal: string; // Available balance
    bal: string; // Balance
    ccy: string; // Currency
    frozenBal: string; // Frozen balance
  }

  const data = await makeRequest<OKXFundingBalance[]>(credentials, {
    method: 'GET',
    endpoint: '/asset/balances',
  });

  const balances: AssetBalance[] = data
    .filter(item => parseFloat(item.bal) > 0)
    .map(item => ({
      asset: item.ccy,
      available: item.availBal,
      frozen: item.frozenBal,
      total: item.bal,
      usdValue: undefined, // Funding account doesn't provide individual USD values
    }));

  // Calculate approximate total equity for funding account (stablecoins only)
  let totalEquityUSD = '0';
  for (const balance of balances) {
    if (balance.asset === 'USD' || balance.asset === 'USDT' || balance.asset === 'USDC') {
      totalEquityUSD = (
        parseFloat(totalEquityUSD) + parseFloat(balance.total)
      ).toString();
    }
  }

  return {
    accountType: 'funding',
    balances,
    totalEquityUSD: totalEquityUSD !== '0' ? totalEquityUSD : undefined,
    timestamp: Date.now(),
  };
}

/**
 * Fetch asset valuation (total USD value across all accounts)
 * Endpoint: GET /api/v5/asset/asset-valuation
 */
export async function fetchAssetValuation(
  credentials: ExchangeCredentials
): Promise<string> {
  interface OKXAssetValuationResponse {
    details: Array<{
      totalBal: string; // Total balance in USD
      ts: string; // Timestamp
    }>;
  }

  try {
    const data = await makeRequest<OKXAssetValuationResponse>(credentials, {
      method: 'GET',
      endpoint: '/asset/asset-valuation',
    });

    if (!data || !data.details || data.details.length === 0) {
      return '0';
    }

    return data.details[0].totalBal;
  } catch (error) {
    console.error('Failed to fetch asset valuation:', error);
    return '0';
  }
}

/**
 * Fetch complete balance snapshot across all account types
 */
export async function fetchBalanceSnapshot(
  credentials: ExchangeCredentials
): Promise<BalanceSnapshot> {
  // First, fetch account info
  try {
    const accountInfo = await fetchAccountInfo(credentials);
    console.log('──────────────────────────────────────────────────────────────────────');
    console.log('OKX ACCOUNT INFORMATION:');
    console.log('──────────────────────────────────────────────────────────────────────');
    console.log('UID:', accountInfo.uid);
    console.log('Account Level:', accountInfo.accountLevel, 
      '(1=Simple, 2=Single-currency margin, 3=Multi-currency margin, 4=Portfolio margin)');
    console.log('──────────────────────────────────────────────────────────────────────\n');
  } catch (error) {
    console.error('Failed to fetch OKX account info:', error);
  }

  const [tradingAccounts, fundingAccount, savingsAccount, assetValuation] = await Promise.all([
    fetchTradingBalance(credentials).catch((error) => {
      console.error('OKX Trading Account fetch failed:', error.message || error);
      if ((error as any).details) {
        console.error('API Details:', (error as any).details);
      }
      return [];
    }),
    fetchFundingBalance(credentials).catch((error) => {
      console.error('OKX Funding Account fetch failed:', error.message || error);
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
    fetchSavingsBalance(credentials).catch((error) => {
      console.error('OKX Savings Account fetch failed:', error.message || error);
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
    fetchAssetValuation(credentials),
  ]);

  const allAccounts = [
    ...tradingAccounts,
    ...(fundingAccount.balances.length > 0 ? [fundingAccount] : []),
    ...(savingsAccount.balances.length > 0 ? [savingsAccount] : []),
  ];

  // Use asset valuation API for accurate total USD value across all accounts
  // This includes proper market pricing for all assets (not just stablecoins)
  const totalEquityUSD = assetValuation;

  // Calculate per-account totals for display (may be incomplete for funding/savings)
  let calculatedTotal = '0';
  for (const account of allAccounts) {
    if (account.totalEquityUSD) {
      calculatedTotal = (
        parseFloat(calculatedTotal) + parseFloat(account.totalEquityUSD)
      ).toString();
    }
  }

  console.log('\n──────────────────────────────────────────────────────────────────────');
  console.log('OKX BALANCE SUMMARY:');
  console.log('──────────────────────────────────────────────────────────────────────');
  console.log(`Total Accounts Found: ${allAccounts.length}`);
  console.log('\nAccount Details:');
  for (const account of allAccounts) {
    const assetCount = account.balances.length;
    console.log(`  - ${account.accountType.toUpperCase()}: $${account.totalEquityUSD || '0'} (${assetCount} assets)`);
  }
  console.log(`\nCalculated Total (may exclude non-stablecoin funding assets): $${calculatedTotal}`);
  console.log(`Actual Total Equity (from asset valuation API): $${totalEquityUSD}`);
  console.log('──────────────────────────────────────────────────────────────────────\n');

  return {
    exchange: 'OKX',
    accounts: allAccounts,
    totalEquityUSD,
    timestamp: Date.now(),
  };
}

/**
 * Fetch savings/earn account balance
 * Endpoint: GET /api/v5/finance/savings/balance
 */
export async function fetchSavingsBalance(
  credentials: ExchangeCredentials
): Promise<AccountBalance> {
  interface OKXSavingsBalance {
    ccy: string;
    amt: string; // Amount
    earnings: string; // Accumulated earnings
  }

  try {
    const data = await makeRequest<OKXSavingsBalance[]>(credentials, {
      method: 'GET',
      endpoint: '/finance/savings/balance',
    });

    const balances: AssetBalance[] = data
      .filter(item => parseFloat(item.amt) > 0)
      .map(item => ({
        asset: item.ccy,
        available: item.amt, // In savings, amount is available
        frozen: '0',
        total: item.amt,
        usdValue: undefined,
      }));

    // Calculate approximate total equity for savings account (stablecoins only)
    let totalEquityUSD = '0';
    for (const balance of balances) {
      if (balance.asset === 'USD' || balance.asset === 'USDT' || balance.asset === 'USDC') {
        totalEquityUSD = (
          parseFloat(totalEquityUSD) + parseFloat(balance.total)
        ).toString();
      }
    }

    return {
      accountType: 'funding', // Use funding as savings is a type of funding
      balances,
      totalEquityUSD: totalEquityUSD !== '0' ? totalEquityUSD : undefined,
      timestamp: Date.now(),
    };
  } catch (error) {
    // If savings not available, return empty
    return {
      accountType: 'funding',
      balances: [],
      totalEquityUSD: undefined,
      timestamp: Date.now(),
    };
  }
}

/**
 * Fetch account configuration (to get account level and UID)
 * Endpoint: GET /api/v5/account/config
 */
export async function fetchAccountInfo(
  credentials: ExchangeCredentials
): Promise<{ uid: string; accountLevel: string }> {
  interface OKXAccountConfig {
    uid: string;
    acctLv: string; // Account level: 1=Simple, 2=Single-currency margin, 3=Multi-currency margin, 4=Portfolio margin
    posMode: string; // Position mode
    autoLoan: boolean;
  }

  const data = await makeRequest<OKXAccountConfig[]>(credentials, {
    method: 'GET',
    endpoint: '/account/config',
  });

  if (!data || data.length === 0) {
    throw new Error('Failed to fetch OKX account configuration');
  }

  return {
    uid: data[0].uid,
    accountLevel: data[0].acctLv,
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
