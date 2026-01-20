/**
 * Claim builders and utilities
 */

export {
  NumericClaim,
  createNumericClaim,
} from './numeric.js';

export type {
  CreateNumericClaimOptions,
  InlineNumericClaimOptions,
  SourceBackedNumericClaimOptions,
  AggregatedNumericClaimOptions,
} from './numeric.js';

export { ObjectClaim } from './object.js';
export type { ObjectClaimOptions, StructuredTextClaimOptions } from './object.js';

// Structured text utilities
export {
  parseStructuredText,
  validateStructuredText,
  extractFromStructuredText,
  createStructuredTextAccessor,
} from './structured-text.js';
