import { describe, it, expect } from 'vitest';
import {
  isClaimReference,
  isNestedAggregation,
  isSumAggregation,
  isSubtractAggregation,
  getReferencedClaimIds,
} from '../../src/types/aggregation.js';
import type { SumAggregation, SubtractAggregation } from '../../src/types/aggregation.js';

describe('types/aggregation', () => {
  const sumAgg: SumAggregation = { function: 'sum', operands: ['a', 'b'] };
  const subAgg: SubtractAggregation = { function: 'subtract', operands: ['x', 'y'] };

  it('isClaimReference', () => {
    expect(isClaimReference('claimId')).toBe(true);
    expect(isClaimReference(sumAgg)).toBe(false);
  });

  it('isNestedAggregation', () => {
    expect(isNestedAggregation(sumAgg)).toBe(true);
    expect(isNestedAggregation('claimId')).toBe(false);
  });

  it('isSumAggregation', () => {
    expect(isSumAggregation(sumAgg)).toBe(true);
    expect(isSumAggregation(subAgg)).toBe(false);
  });

  it('isSubtractAggregation', () => {
    expect(isSubtractAggregation(subAgg)).toBe(true);
    expect(isSubtractAggregation(sumAgg)).toBe(false);
  });

  describe('getReferencedClaimIds', () => {
    it('extracts simple claim references', () => {
      const ids = getReferencedClaimIds(sumAgg);
      expect(ids).toEqual(['a', 'b']);
    });

    it('extracts from nested aggregations', () => {
      const nested: SumAggregation = {
        function: 'sum',
        operands: ['a', { function: 'subtract', operands: ['b', 'c'] }],
      };
      const ids = getReferencedClaimIds(nested);
      expect(ids.sort()).toEqual(['a', 'b', 'c']);
    });

    it('deduplicates references', () => {
      const agg: SumAggregation = { function: 'sum', operands: ['a', 'a', 'b'] };
      const ids = getReferencedClaimIds(agg);
      expect(ids.sort()).toEqual(['a', 'b']);
    });
  });
});
