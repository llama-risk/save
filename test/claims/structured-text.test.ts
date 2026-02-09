import { describe, it, expect } from 'vitest';
import {
  extractFromStructuredText,
  resolveObjectPointer,
} from '../../src/claims/structured-text.js';

describe('claims/structured-text', () => {
  describe('extractFromStructuredText', () => {
    const text = 'Line 1\nLine 2\nLine 3\nLine 4';

    it('extracts a single line', () => {
      expect(extractFromStructuredText(text, 'line:1')).toBe('Line 1');
      expect(extractFromStructuredText(text, 'line:3')).toBe('Line 3');
    });

    it('extracts a character range', () => {
      expect(extractFromStructuredText(text, 'char:0-6')).toBe('Line 1');
    });

    it('extracts a line range', () => {
      expect(extractFromStructuredText(text, 'lines:2-3')).toBe('Line 2\nLine 3');
    });

    it('throws for out-of-range line', () => {
      expect(() => extractFromStructuredText(text, 'line:99')).toThrow('out of range');
    });

    it('throws for unknown pointer type', () => {
      expect(() => extractFromStructuredText(text, 'unknown:1')).toThrow('Unknown pointer type');
    });
  });

  describe('resolveObjectPointer', () => {
    const jsonData = {
      accounts: [
        { id: 'acc1', balance: { value: 500, unit: 'USD' } },
      ],
      name: 'Test',
    };

    it('resolves JSON paths', () => {
      expect(resolveObjectPointer(jsonData, '/accounts/0/balance/value')).toBe(500);
      expect(resolveObjectPointer(jsonData, '/name')).toBe('Test');
    });

    it('resolves array indices', () => {
      expect(resolveObjectPointer(jsonData, '/accounts/0/id')).toBe('acc1');
    });

    it('resolves root with empty path', () => {
      expect(resolveObjectPointer(jsonData, '/')).toEqual(jsonData);
    });

    it('throws for non-existent path', () => {
      expect(() => resolveObjectPointer(jsonData, '/missing/path')).toThrow();
    });

    it('resolves combined JSON + structured-text pointer', () => {
      const data = { content: 'Line A\nLine B\nLine C' };
      expect(resolveObjectPointer(data, '/content#line:2')).toBe('Line B');
    });

    it('throws for invalid pointer format', () => {
      expect(() => resolveObjectPointer(jsonData, 'noslash')).toThrow('Invalid pointer');
    });

    describe('transformations', () => {
      it('@parseJson parses a JSON string field', () => {
        const data = { body: '{"key": "value"}' };
        expect(resolveObjectPointer(data, '/@parseJson(body)/key')).toBe('value');
      });

      it('@parseJson(.) applies to current value', () => {
        const data = { nested: '{"a": 1}' };
        const result = resolveObjectPointer(data, '/nested/@parseJson(.)/a');
        expect(result).toBe(1);
      });

      it('@decodeBase64 decodes base64 string', () => {
        const encoded = btoa('hello world');
        const data = { encoded };
        expect(resolveObjectPointer(data, '/@decodeBase64(encoded)')).toBe('hello world');
      });

      it('@parseTable parses key-value table', () => {
        const table = 'Name: Alice\nAge: 30\n\nName: Bob\nAge: 25';
        const data = { table };
        const result = resolveObjectPointer(data, '/@parseTable(table)') as any[];
        expect(result).toHaveLength(2);
        expect(result[0].Name).toBe('Alice');
        expect(result[1].Age).toBe('25');
      });

      it('throws for unknown transformation', () => {
        const data = { val: 'x' };
        expect(() => resolveObjectPointer(data, '/@unknown(val)')).toThrow('Unknown transformation');
      });
    });
  });
});
