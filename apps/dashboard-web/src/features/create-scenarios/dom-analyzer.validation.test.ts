import { describe, expect, it } from 'vitest';

import {
  analyzeInteractiveElements,
  MEDIA_ASSET_CATEGORY,
  VALIDATION_TEXT_CATEGORY,
} from '@/features/create-scenarios/dom-analyzer';

const HTML = `
  <main>
    <h1>Dashboard Penjualan</h1>
    <form>
      <label for="email">Email</label>
      <input id="email" type="email" />
      <button type="submit">Kirim</button>
      <span class="error-message">Email tidak valid</span>
    </form>
    <div role="status" aria-live="polite">Data berhasil disimpan</div>
    <p>Total: Rp 1.000.000</p>
    <div class="wrapper"><span>Teks dalam container</span></div>
    <ul><li>Item satu</li><li>Item dua</li></ul>
  </main>
`;

describe('analyzeInteractiveElements — validation/text pass', () => {
  const elements = analyzeInteractiveElements(HTML);
  const validation = elements.filter((el) => el.category === VALIDATION_TEXT_CATEGORY);
  const texts = validation.map((el) => el.textContent);

  it('captures non-interactive text elements for assertions', () => {
    expect(texts).toContain('Email tidak valid');
    expect(texts).toContain('Total: Rp 1.000.000');
    expect(texts).toContain('Teks dalam container');
    expect(texts).toContain('Item satu');
  });

  it('captures headings with a heading role', () => {
    const heading = validation.find((el) => el.textContent === 'Dashboard Penjualan');
    expect(heading).toBeDefined();
    expect(heading?.role).toBe('heading');
  });

  it('captures live-region status messages', () => {
    const status = validation.find((el) => el.textContent === 'Data berhasil disimpan');
    expect(status).toBeDefined();
    expect(status?.componentType).toBe('status-message');
  });

  it('still classifies real controls as interactive, not validation', () => {
    const button = elements.find((el) => el.tag === 'button');
    const input = elements.find((el) => el.tag === 'input');
    expect(button?.category).not.toBe(VALIDATION_TEXT_CATEGORY);
    expect(input?.category).not.toBe(VALIDATION_TEXT_CATEGORY);
  });

  it('does not emit the wrapper container itself (no direct text) as one big blob', () => {
    // The wrapper <div> has no direct text (only a child <span>), so only the
    // inner span is captured — never a descriptor whose text is the whole block.
    const blob = validation.find(
      (el) => el.tag === 'div' && el.textContent.includes('Teks dalam container')
    );
    expect(blob).toBeUndefined();
  });

  it('gives validation elements low risk and assertion-friendly selectors', () => {
    const error = validation.find((el) => el.textContent === 'Email tidak valid');
    expect(error?.risk).toBe('low');
    expect(error?.difficultToAutomate).toBe(false);
    expect(error?.bestSelector).toBeTruthy();
  });
});

const SELECT_HTML = `
  <select class="form-control" id="add_request_type" name="add_request_type">
    <option value="">-- Pilih Jenis Pengajuan --</option>
    <option value="1">Transport Antar Wilayah</option>
    <option value="2">Transport Bandara</option>
    <option value="3" disabled="">Penginapan (Sudah ada pengajuan)</option>
    <option value="4">Uang Harian</option>
    <option value="5">Lain-lainnya</option>
  </select>
`;

describe('analyzeInteractiveElements — <select> option items', () => {
  const elements = analyzeInteractiveElements(SELECT_HTML);
  const select = elements.find((el) => el.tag === 'select');

  it('captures structured option items with value, label and disabled', () => {
    expect(select).toBeDefined();
    const items = select?.optionItems ?? [];
    // Empty placeholder option is excluded; the other 5 are kept.
    expect(items.map((o) => o.value)).toEqual(['1', '2', '3', '4', '5']);
    expect(items.find((o) => o.value === '1')?.label).toBe('Transport Antar Wilayah');
  });

  it('flags the disabled option so random selection can skip it', () => {
    const items = select?.optionItems ?? [];
    const disabled = items.filter((o) => o.disabled);
    expect(disabled).toHaveLength(1);
    expect(disabled[0].value).toBe('3');
    // Selectable (non-disabled) options used for random = 4.
    expect(items.filter((o) => !o.disabled)).toHaveLength(4);
  });

  it('classifies the select as a native dropdown', () => {
    expect(select?.category).toBe('Dropdown / Select / Picker');
    expect(select?.dropdownImplementation).toBe('native-select');
  });
});

const MEDIA_HTML = `
  <main>
    <img src="/assets/logo.png" alt="Logo Perusahaan" />
    <img src="/assets/banner.jpg" />
    <iframe src="https://maps.example.com/embed"></iframe>
    <img alt="tanpa-sumber" />
  </main>
`;

describe('analyzeInteractiveElements — media/src elements', () => {
  const elements = analyzeInteractiveElements(MEDIA_HTML);
  const media = elements.filter((el) => el.category === MEDIA_ASSET_CATEGORY);

  it('captures images and iframes that have a src', () => {
    const tags = media.map((el) => el.tag).sort();
    expect(tags).toEqual(['iframe', 'img', 'img']);
  });

  it('uses get_by_alt_text as the best selector when alt is present', () => {
    const logo = media.find((el) => el.textContent === 'Logo Perusahaan');
    expect(logo).toBeDefined();
    expect(logo?.bestSelector).toContain('get_by_alt_text');
    expect(logo?.value).toBe('/assets/logo.png'); // src exposed for assert-attribute
  });

  it('falls back to the file name as label when alt is missing', () => {
    const banner = media.find((el) => el.value === '/assets/banner.jpg');
    expect(banner).toBeDefined();
    expect(banner?.textContent).toBe('banner.jpg');
  });

  it('skips media with no src/source (nothing to assert)', () => {
    expect(media.find((el) => el.textContent === 'tanpa-sumber')).toBeUndefined();
  });
});
