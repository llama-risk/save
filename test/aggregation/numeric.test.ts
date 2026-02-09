import { describe, it, expect } from 'vitest';
import {
  sum,
  subtract,
  executeNumericAggregation,
  MAX_AGGREGATION_DEPTH,
} from '../../src/aggregation/numeric.js';

describe('aggregation/numeric', () => {
  describe('sum()', () => {
    it('creates a sum aggregation', () => {
      const agg = sum('a', 'b', 'c');
      expect(agg.function).toBe('sum');
      expect(agg.operands).toEqual(['a', 'b', 'c']);
    });

    it('throws with no operands', () => {
      expect(() => sum()).toThrow('at least one operand');
    });

    it('accepts nested aggregations as operands', () => {
      const agg = sum('a', subtract('b', 'c'));
      expect(agg.operands[1]).toEqual({ function: 'subtract', operands: ['b', 'c'] });
    });
  });

  describe('subtract()', () => {
    it('creates a subtraction aggregation', () => {
      const agg = subtract('x', 'y');
      expect(agg.function).toBe('subtract');
      expect(agg.operands).toEqual(['x', 'y']);
    });

    it('throws with fewer than 2 operands', () => {
      expect(() => subtract('solo' as any)).toThrow('at least two operands');
    });
  });

  describe('executeNumericAggregation', () => {
    const values = new Map<string, number>([
      ['a', 100],
      ['b', 50],
      ['c', 25],
    ]);

    it('computes sum', () => {
      expect(executeNumericAggregation(sum('a', 'b', 'c'), values)).toBe(175);
    });

    it('computes subtraction', () => {
      expect(executeNumericAggregation(subtract('a', 'b'), values)).toBe(50);
    });

    it('computes chained subtraction (a - b - c)', () => {
      expect(executeNumericAggregation(subtract('a', 'b', 'c'), values)).toBe(25);
    });

    it('computes nested aggregations', () => {
      // sum(a, subtract(b, c)) = 100 + (50 - 25) = 125
      const agg = sum('a', subtract('b', 'c'));
      expect(executeNumericAggregation(agg, values)).toBe(125);
    });

    it('throws for unresolved claim', () => {
      expect(() =>
        executeNumericAggregation(sum('a', 'missing'), values)
      ).toThrow('has not been resolved');
    });

    it('throws when max depth exceeded', () => {
      // Build a deeply nested aggregation
      let agg: any = sum('a');
      for (let i = 0; i < MAX_AGGREGATION_DEPTH + 1; i++) {
        agg = sum(agg);
      }
      expect(() => executeNumericAggregation(agg, values)).toThrow('depth');
    });
  });
});
