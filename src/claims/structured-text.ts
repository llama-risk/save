/**
 * Structured text utilities for object claims
 * 
 * Provides parsing and validation for key-value text format.
 */

import type {
  StructuredTextData,
  StructuredTextField,
  StructuredTextTemplate,
  TemplateFieldType,
  ValidationResult,
  ValidationError,
  ValidationWarning,
} from '../types/object-format.js';

/**
 * Parse structured text into structured data format.
 * 
 * Expected format:
 * Key: Value
 * AnotherKey: Another Value
 * 
 * @example
 * ```typescript
 * const text = `Token: mHYPER
 * Date: 1/7/2025
 * Timestamp: 1767795418
 * CEX NAV: 12543863`;
 * 
 * const parsed = parseStructuredText(text, template);
 * // Access field by line
 * const token = parsed.fields[0];
 * // token.value === 'mHYPER'
 * // token.position.line === 1
 * // token.position.valueStartChar === 7
 * ```
 */
export function parseStructuredText(
  rawText: string,
  template: StructuredTextTemplate
): StructuredTextData {
  const lines = rawText.split('\n');
  const fields: StructuredTextField[] = [];
  let absoluteCharOffset = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineNumber = lineIndex + 1;

    // Skip empty lines
    if (line.trim() === '') {
      absoluteCharOffset += line.length + 1; // +1 for newline
      continue;
    }

    // Parse "Key: Value" format
    const colonIndex = line.indexOf(':');
    if (colonIndex === -1) {
      // Line doesn't match format, skip or warn
      absoluteCharOffset += line.length + 1;
      continue;
    }

    const key = line.substring(0, colonIndex).trim();
    const rawValue = line.substring(colonIndex + 1).trim();
    const valueStartChar = colonIndex + 1 + (line.substring(colonIndex + 1).length - rawValue.length);
    const valueEndChar = valueStartChar + rawValue.length;

    // Determine expected type from template
    const expectedType = template?.fields.find(f => f.key === key)?.type;
    
    // Parse value based on type
    const parsedValue = parseValue(rawValue, expectedType);

    fields.push({
      key,
      value: parsedValue,
      rawValue,
      position: {
        line: lineNumber,
        valueStartChar,
        valueEndChar,
        absoluteCharStart: absoluteCharOffset + valueStartChar,
        absoluteCharEnd: absoluteCharOffset + valueEndChar,
      },
    });

    absoluteCharOffset += line.length + 1; // +1 for newline
  }

  return {
    raw: rawText,
    format: 'structured-text',
    fields,
    template,
  };
}

/**
 * Parse a value string into the appropriate type
 */
function parseValue(
  rawValue: string,
  expectedType?: TemplateFieldType
): string | number | boolean {
  // If no type hint, try to infer
  if (!expectedType) {
    // Try number
    const numValue = parseFloat(rawValue.replace(/,/g, ''));
    if (!isNaN(numValue)) {
      return numValue;
    }
    
    // Try boolean
    const lowerValue = rawValue.toLowerCase();
    if (lowerValue === 'true') return true;
    if (lowerValue === 'false') return false;
    
    // Default to string
    return rawValue;
  }

  // Parse based on expected type
  switch (expectedType) {
    case 'number':
      // Remove commas and parse
      const cleaned = rawValue.replace(/,/g, '');
      const num = parseFloat(cleaned);
      if (isNaN(num)) {
        throw new Error(`Cannot parse "${rawValue}" as number`);
      }
      return num;

    case 'timestamp':
      // Can be unix timestamp or ISO string
      const ts = parseInt(rawValue, 10);
      if (!isNaN(ts)) {
        return ts;
      }
      // Try as date string
      const date = new Date(rawValue);
      if (!isNaN(date.getTime())) {
        return date.toISOString();
      }
      throw new Error(`Cannot parse "${rawValue}" as timestamp`);

    case 'date':
      // Try to parse as date
      const d = new Date(rawValue);
      if (isNaN(d.getTime())) {
        throw new Error(`Cannot parse "${rawValue}" as date`);
      }
      return d.toISOString();

    case 'boolean':
      const lower = rawValue.toLowerCase();
      if (lower === 'true' || lower === '1' || lower === 'yes') return true;
      if (lower === 'false' || lower === '0' || lower === 'no') return false;
      throw new Error(`Cannot parse "${rawValue}" as boolean`);

    case 'string':
    default:
      return rawValue;
  }
}

/**
 * Validate structured text data against a template.
 * All fields in the template are required and must match expected types.
 */
export function validateStructuredText(
  data: StructuredTextData,
  template: StructuredTextTemplate
): ValidationResult {
  const errors: ValidationError[] = [];
  const warnings: ValidationWarning[] = [];

  // Check all template fields are present
  for (let i = 0; i < template.fields.length; i++) {
    const templateField = template.fields[i];
    const dataField = data.fields[i];

    // Check field exists at expected position
    if (!dataField) {
      errors.push({
        field: templateField.key,
        message: `Missing field "${templateField.key}" at line ${i + 1}`,
        line: i + 1,
      });
      continue;
    }

    // Check key matches
    if (dataField.key !== templateField.key) {
      errors.push({
        field: templateField.key,
        message: `Expected field "${templateField.key}" at line ${i + 1}, found "${dataField.key}"`,
        line: dataField.position.line,
      });
      continue;
    }

    // Validate type
    const actualType = typeof dataField.value;
    const expectedType = templateField.type;

    if (expectedType === 'number' && actualType !== 'number') {
      errors.push({
        field: templateField.key,
        message: `Field "${templateField.key}" should be number, got ${actualType}`,
        line: dataField.position.line,
      });
    } else if (expectedType === 'boolean' && actualType !== 'boolean') {
      errors.push({
        field: templateField.key,
        message: `Field "${templateField.key}" should be boolean, got ${actualType}`,
        line: dataField.position.line,
      });
    } else if (
      (expectedType === 'string' || expectedType === 'date' || expectedType === 'timestamp') &&
      actualType !== 'string' && actualType !== 'number'
    ) {
      errors.push({
        field: templateField.key,
        message: `Field "${templateField.key}" should be ${expectedType}, got ${actualType}`,
        line: dataField.position.line,
      });
    }
  }

  // Check for extra fields beyond template
  if (data.fields.length > template.fields.length) {
    for (let i = template.fields.length; i < data.fields.length; i++) {
      warnings.push({
        field: data.fields[i].key,
        message: `Unexpected field "${data.fields[i].key}" at line ${i + 1}`,
        line: data.fields[i].position.line,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Extract a value from structured text using a pointer.
 * 
 * Pointer formats:
 * - "line:3" - Get entire line 3
 * - "char:11-20" - Get characters 11-20
 * - "lines:1-3" - Get lines 1-3
 */
export function extractFromStructuredText(
  data: StructuredTextData,
  pointer: string
): unknown {
  const [pointerType, pointerValue] = pointer.split(':');

  switch (pointerType) {
    case 'line': {
      const lineNum = parseInt(pointerValue, 10);
      const lines = data.raw.split('\n');
      if (lineNum < 1 || lineNum > lines.length) {
        throw new Error(`Line ${lineNum} out of range (1-${lines.length})`);
      }
      return lines[lineNum - 1];
    }

    case 'char': {
      const [start, end] = pointerValue.split('-').map(s => parseInt(s, 10));
      if (start < 0 || end > data.raw.length) {
        throw new Error(`Character range ${start}-${end} out of bounds`);
      }
      return data.raw.substring(start, end);
    }

    case 'lines': {
      const [startLine, endLine] = pointerValue.split('-').map(s => parseInt(s, 10));
      const lines = data.raw.split('\n');
      if (startLine < 1 || endLine > lines.length) {
        throw new Error(`Line range ${startLine}-${endLine} out of range`);
      }
      return lines.slice(startLine - 1, endLine).join('\n');
    }

    default:
      throw new Error(`Unknown pointer type: ${pointerType}. Supported types: line, char, lines`);
  }
}

/**
 * Create a helper object for easier field access by index/line
 */
export function createStructuredTextAccessor(data: StructuredTextData) {
  return {
    /** Get field by index (0-based) */
    getByIndex(index: number): StructuredTextField | undefined {
      return data.fields[index];
    },

    /** Get field by line number (1-based) */
    getByLine(lineNum: number): StructuredTextField | undefined {
      return data.fields.find(f => f.position.line === lineNum);
    },

    /** Get all fields */
    getAllFields(): StructuredTextField[] {
      return data.fields;
    },

    /** Get raw text */
    getRaw(): string {
      return data.raw;
    },

    /** Get line by number (1-based) */
    getLine(lineNum: number): string {
      const lines = data.raw.split('\n');
      if (lineNum < 1 || lineNum > lines.length) {
        throw new Error(`Line ${lineNum} out of range`);
      }
      return lines[lineNum - 1];
    },
  };
}
