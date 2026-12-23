import { fileSlug } from './save-file';

describe('fileSlug', () => {
  it('keeps names readable in any file system', () => {
    expect(fileSlug('Мої ключі (дім)')).toBe('moi-kliuchi-dim');
    expect(fileSlug('***')).toBe('');
  });
});
