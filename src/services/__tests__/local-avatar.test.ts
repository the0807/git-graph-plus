import { describe, it, expect } from 'vitest';
import { localAvatar } from '../local-avatar';

function decode(uri: string): string {
  return Buffer.from(uri.replace(/^data:image\/svg\+xml;base64,/, ''), 'base64').toString('utf8');
}

describe('localAvatar', () => {
  it('returns an SVG data URI', () => {
    const uri = localAvatar('alice@example.com', 96);
    expect(uri).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(decode(uri)).toMatch(/^<svg [^>]*width="96" height="96" viewBox="0 0 10 10"/);
  });

  it('is deterministic and ignores email case and surrounding whitespace', () => {
    expect(localAvatar('Alice@Example.com', 96)).toBe(localAvatar('  alice@example.com  ', 96));
  });

  it('gives different people different avatars', () => {
    expect(localAvatar('alice@example.com', 96)).not.toBe(localAvatar('bob@example.com', 96));
  });

  it('never embeds the email in the image', () => {
    expect(decode(localAvatar('alice@example.com', 96))).not.toContain('alice');
  });
});
