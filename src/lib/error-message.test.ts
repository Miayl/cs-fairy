import { describe, expect, it } from 'vitest';
import { getErrorMessage } from './error-message';

describe('getErrorMessage', () => {
  it('uses error messages when present and otherwise falls back', () => {
    expect(getErrorMessage(new Error('Fehler'), 'Fallback')).toBe('Fehler');
    expect(getErrorMessage(new Error(''), 'Fallback')).toBe('Fallback');
    expect(getErrorMessage('text', 'Fallback')).toBe('Fallback');
  });
});
