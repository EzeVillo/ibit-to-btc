import { describe, expect, it } from 'vitest';
import { ratesEndpoint } from './rates-endpoint';

describe('public gateway endpoint configuration', () => {
  it('uses local snapshot routing when no public gateway is configured', () => {
    expect(ratesEndpoint('')).toBe('/api/rates');
  });
  it.each(['https://user:secret@gateway.test/api/rates', 'https://gateway.test/api/rates?token=secret',
    'https://gateway.test/api/rates#fragment', 'http://gateway.test/api/rates', 'https://gateway.test/update',
    'https://gateway.test/nested/api/rates'])('rejects %s', value => {
    expect(() => ratesEndpoint(value)).toThrow();
  });
  it('accepts HTTPS production and loopback development URLs', () => {
    expect(ratesEndpoint('https://gateway.test/api/rates')).toBe('https://gateway.test/api/rates');
    expect(ratesEndpoint('http://127.0.0.1:8787/api/rates')).toBe('http://127.0.0.1:8787/api/rates');
  });
});
