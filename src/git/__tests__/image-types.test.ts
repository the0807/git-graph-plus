import { describe, it, expect } from 'vitest';
import { imageMimeType, isImagePath } from '../image-types';

describe('image types', () => {
  it('knows images by extension, in any case', () => {
    expect(isImagePath('a/logo.PNG')).toBe(true);
    expect(isImagePath('icon.svg')).toBe(true);
    expect(isImagePath('notes.txt')).toBe(false);
    expect(isImagePath('png')).toBe(false);
  });

  it('gives the MIME type, PNG when unknown', () => {
    expect(imageMimeType('photo.jpeg')).toBe('image/jpeg');
    expect(imageMimeType('icon.svg')).toBe('image/svg+xml');
    expect(imageMimeType('blob.bin')).toBe('image/png');
  });
});
