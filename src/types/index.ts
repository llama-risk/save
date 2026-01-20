/**
 * GPOR Type Definitions
 */

export * from './common.js';
export * from './proof.js';
export * from './aggregation.js';
export * from './claim.js';
export * from './attestation.js';

// Object format types
export type {
  ObjectClaimFormat,
  StructuredTextTemplate,
  TemplateField,
  TemplateFieldType,
  StructuredTextData,
  StructuredTextField,
  StructuredTextPointer,
  ValidationResult,
  ValidationError,
  ValidationWarning,
} from './object-format.js';
