import { encryptSecret, decryptSecret, sha256Hex } from '../../src/utils/crypto';

describe('Crypto Utility (AES-256-GCM & SHA-256)', () => {
  it('encrypts and decrypts sensitive strings symmetrically', () => {
    const plaintext = 'ghp_ExampleScopedGitHubTokenValue1234567890';
    const ciphertext = encryptSecret(plaintext);

    expect(ciphertext).not.toContain(plaintext);
    expect(ciphertext.split(':')).toHaveLength(3);

    const decrypted = decryptSecret(ciphertext);
    expect(decrypted).toBe(plaintext);
  });

  it('produces unique IVs on repeated encryptions of identical plaintext', () => {
    const first = encryptSecret('secret-value');
    const second = encryptSecret('secret-value');
    expect(first).not.toBe(second);
  });

  it('rejects tampered ciphertext authentication tags', () => {
    const ciphertext = encryptSecret('sensitive-api-credential');
    const parts = ciphertext.split(':');
    const tamperedPayload =
      parts[2].slice(0, -2) + (parts[2].endsWith('00') ? 'ff' : '00');
    const tampered = `${parts[0]}:${parts[1]}:${tamperedPayload}`;

    expect(() => decryptSecret(tampered)).toThrow();
  });

  it('rejects malformed encrypted payload format', () => {
    expect(() => decryptSecret('not-a-valid-ciphertext')).toThrow('Invalid encrypted payload format');
  });

  it('computes deterministic SHA-256 hex digests', () => {
    const hashA = sha256Hex('sequence-ai');
    const hashB = sha256Hex('sequence-ai');
    expect(hashA).toHaveLength(64);
    expect(hashA).toBe(hashB);
  });
});
