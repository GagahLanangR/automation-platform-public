import { describe, expect, it } from 'vitest';
import {
  bankDedupKey,
  normalizeExtractionOutput,
  normalizeTestCaseOutput,
  RequirementAiOutputError,
} from './schema';

describe('normalizeExtractionOutput', () => {
  it('menormalkan output valid (snake_case) dan mengisi default enum', () => {
    const result = normalizeExtractionOutput({
      requirements: [
        {
          title: 'Login pengguna',
          description: 'User bisa login',
          type: 'FUNCTIONAL',
          priority: 'high',
          source_excerpt: 'Pengguna harus dapat login dengan email dan password.',
          acceptance_criteria: [
            { statement: 'Given user terdaftar, When login valid, Then masuk dashboard', type: 'positive' },
            { statement: 'Password salah 3x memblokir akun', type: 'NEGATIVE' },
          ],
        },
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe('functional');
    expect(result[0].priority).toBe('High');
    expect(result[0].acceptanceCriteria).toHaveLength(2);
    expect(result[0].acceptanceCriteria[1].type).toBe('negative');
  });

  it('membuang requirement tanpa source_excerpt (anti-halusinasi)', () => {
    expect(() =>
      normalizeExtractionOutput({
        requirements: [
          {
            title: 'Tanpa bukti',
            acceptance_criteria: [{ statement: 'x', type: 'positive' }],
          },
        ],
      })
    ).toThrow(RequirementAiOutputError);
  });

  it('membuang requirement tanpa AC, error bila tidak ada yang valid', () => {
    expect(() =>
      normalizeExtractionOutput({ requirements: [{ title: 'A', source_excerpt: 'quote', acceptance_criteria: [] }] })
    ).toThrow(RequirementAiOutputError);
  });

  it('menolak bentuk dasar yang salah', () => {
    expect(() => normalizeExtractionOutput('bukan objek')).toThrow(RequirementAiOutputError);
    expect(() => normalizeExtractionOutput({ items: [] })).toThrow(RequirementAiOutputError);
  });
});

describe('normalizeTestCaseOutput', () => {
  const AC_ID = '3b2f8f5e-1111-2222-3333-444455556666';

  it('menerima test case yang merujuk AC yang diizinkan', () => {
    const result = normalizeTestCaseOutput(
      {
        test_cases: [
          {
            acceptance_criteria_ref: AC_ID,
            title: 'Login sukses',
            steps: ['Buka halaman login', 'Isi kredensial valid', 'Klik login'],
            expected_result: 'Dashboard tampil',
            type: 'positive',
            priority: 'High',
          },
        ],
      },
      [AC_ID]
    );
    expect(result).toHaveLength(1);
    expect(result[0].acceptanceCriteriaRef).toBe(AC_ID);
    expect(result[0].steps).toHaveLength(3);
  });

  it('membuang test case yang merujuk AC di luar daftar (AI mengarang id)', () => {
    expect(() =>
      normalizeTestCaseOutput(
        {
          test_cases: [
            {
              acceptance_criteria_ref: 'id-ngarang',
              title: 'X',
              steps: ['a'],
              expected_result: 'b',
            },
          ],
        },
        [AC_ID]
      )
    ).toThrow(RequirementAiOutputError);
  });

  it('menerima KODE kriteria sebagai alias dan memetakan balik ke id', () => {
    const result = normalizeTestCaseOutput(
      {
        test_cases: [
          { acceptance_criteria_ref: 'REQ-001-AC01', title: 'X', steps: ['a'], expected_result: 'b' },
        ],
      },
      [{ id: AC_ID, aliases: ['REQ-001-AC01'] }]
    );
    expect(result[0].acceptanceCriteriaRef).toBe(AC_ID);
  });

  it('fallbackToSingle: ref salah tetap ditautkan bila hanya 1 kriteria diminta', () => {
    const result = normalizeTestCaseOutput(
      {
        test_cases: [
          { acceptance_criteria_ref: 'ngarang-total', title: 'X', steps: ['a'], expected_result: 'b' },
        ],
      },
      [{ id: AC_ID, aliases: ['REQ-001-AC01'] }],
      { fallbackToSingle: true }
    );
    expect(result[0].acceptanceCriteriaRef).toBe(AC_ID);
  });

  it('fallbackToSingle TIDAK berlaku bila kriteria lebih dari satu', () => {
    expect(() =>
      normalizeTestCaseOutput(
        { test_cases: [{ acceptance_criteria_ref: 'ngarang', title: 'X', steps: ['a'], expected_result: 'b' }] },
        [{ id: AC_ID }, { id: '99999999-1111-2222-3333-444455556666' }],
        { fallbackToSingle: true }
      )
    ).toThrow(RequirementAiOutputError);
  });

  it('membuang test case tanpa steps / expected_result', () => {
    expect(() =>
      normalizeTestCaseOutput(
        { test_cases: [{ acceptance_criteria_ref: AC_ID, title: 'X', steps: [], expected_result: '' }] },
        [AC_ID]
      )
    ).toThrow(RequirementAiOutputError);
  });
});

describe('bankDedupKey', () => {
  it('case-insensitive dan menormalkan spasi', () => {
    expect(bankDedupKey('Login', 'Login  Sukses')).toBe(bankDedupKey('login', 'login sukses'));
    expect(bankDedupKey('A', 'B')).not.toBe(bankDedupKey('A', 'C'));
  });
});
