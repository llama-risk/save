/**
 * Common types for exchange integrations
 */

/** Exchange API credentials */
export interface ExchangeCredentials {
  apiKey: string;
  apiSecret: string;
  passphrase?: string; // Required for OKX, optional for others
}

/** Balance for a single asset */
export interface AssetBalance {
  asset: string;
  available: string;
  frozen: string;
  total: string;
  usdValue?: string; // USD value of the asset (if provided by exchange)
}

/** Account balance summary */
export interface AccountBalance {
  accountType: 'spot' | 'futures' | 'margin' | 'funding';
  balances: AssetBalance[];
  totalEquityUSD?: string; // Total equity in USD for this account (if provided by exchange)
  timestamp: number;
}

/** Complete balance snapshot across all account types */
export interface BalanceSnapshot {
  exchange: string;
  userId?: string;
  accounts: AccountBalance[];
  totalEquityUSD?: string;
  timestamp: number;
}

/** Exchange API error */
export class ExchangeAPIError extends Error {
  constructor(
    public exchange: string,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(`[${exchange}] ${code}: ${message}`);
    this.name = 'ExchangeAPIError';
  }
}
