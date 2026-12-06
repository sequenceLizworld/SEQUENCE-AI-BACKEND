import { hashPassword, verifyPassword, validatePasswordStrength } from '../../src/utils/password';

describe('Password Hashing & Strength Validation', () => {
  it('hashes a password with Argon2id and verifies matching plaintext', async () => {
    const plain = 'Str0ng!Sequence#Pass2026';
    const hash = await hashPassword(plain);

    expect(hash).not.toBe(plain);
    expect(hash.startsWith('$argon2id$')).toBe(true);

    const valid = await verifyPassword(hash, plain);
    const invalid = await verifyPassword(hash, 'WrongPassword123!');

    expect(valid).toBe(true);
    expect(invalid).toBe(false);
  });

  it('rejects weak passwords missing complexity requirements', () => {
    expect(validatePasswordStrength('short1!')).toBeTruthy();
    expect(validatePasswordStrength('alllowercase123!')).toBeTruthy();
    expect(validatePasswordStrength('ALLUPPERCASE123!')).toBeTruthy();
    expect(validatePasswordStrength('NoDigitsHere!!')).toBeTruthy();
    expect(validatePasswordStrength('NoSpecialChar123')).toBeTruthy();
    expect(validatePasswordStrength('ValidStrongPass#2026')).toBeNull();
  });
});
