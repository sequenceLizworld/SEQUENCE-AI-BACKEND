import { assertSafeExternalUrl } from '../../src/utils/ssrf';

describe('SSRF Protection Utility', () => {
  it('allows valid public HTTPS URLs', () => {
    const parsed = assertSafeExternalUrl('https://github.com/octocat/Hello-World');
    expect(parsed.hostname).toBe('github.com');
  });

  it('blocks non-HTTP/HTTPS schemes such as file://, ftp://, and javascript:', () => {
    expect(() => assertSafeExternalUrl('file:///etc/passwd')).toThrow();
    expect(() => assertSafeExternalUrl('ftp://example.com/archive.zip')).toThrow();
    expect(() => assertSafeExternalUrl('javascript:alert(1)')).toThrow();
  });

  it('blocks localhost and loopback addresses', () => {
    expect(() => assertSafeExternalUrl('http://localhost:5000/api/v1/monitoring/metrics')).toThrow();
    expect(() => assertSafeExternalUrl('http://127.0.0.1:5432')).toThrow();
    expect(() => assertSafeExternalUrl('http://[::1]:8080')).toThrow();
    expect(() => assertSafeExternalUrl('http://0.0.0.0')).toThrow();
  });

  it('blocks RFC1918 private networks and cloud metadata IPs', () => {
    expect(() => assertSafeExternalUrl('http://10.0.0.12/admin')).toThrow();
    expect(() => assertSafeExternalUrl('http://172.16.5.4/internal')).toThrow();
    expect(() => assertSafeExternalUrl('http://192.168.1.1/router')).toThrow();
    expect(() => assertSafeExternalUrl('http://169.254.169.254/latest/meta-data/')).toThrow();
  });

  it('blocks embedded URL credentials', () => {
    expect(() => assertSafeExternalUrl('https://user:pass@example.com')).toThrow();
  });
});
