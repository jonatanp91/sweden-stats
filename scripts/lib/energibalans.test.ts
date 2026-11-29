import { describe, expect, it } from 'vitest';
import { buildEnergyBalance, ROW } from './energibalans.ts';

/** Energibalansen 2025 i TWh (avrundad), från Energimyndigheten EN0202_A. */
const Y2025: Record<string, Record<string, number>> = {
  [ROW.tillforsel]: {
    '0': 492, '1': 135, '19': 16, '20': 1, '21': 192, '22': -83, '31': 8, '35': 12, '36': 131, '37': 5, '40': 67, '41': 38, '42': 4, '43': -34,
  },
  [ROW.anvandning]: { '0': 492 },
  [ROW.icke]: { '0': 23 },
  [ROW.slutlig]: { '0': 352 },
  [ROW.industri]: { '0': 138 },
  [ROW.bygg]: { '0': 4 },
  [ROW.transport]: { '0': 83 },
  [ROW.ovriga]: { '0': 127 },
};
const v = (data: typeof Y2025) => (row: string, c: string) => data[row]?.[c] ?? null;

describe('buildEnergyBalance', () => {
  it('slår ihop energivaror och flyttar nettoexporten av el till höger sida', () => {
    const r = buildEnergyBalance(v(Y2025), '2025');
    expect(r.values.olja).toBe(109);
    expect(r.values.kol).toBe(17);
    expect(r.values.el).toBeUndefined();
    expect(r.values['el-motsatt']).toBe(34);
    expect(r.extraNodes.find((n) => n.id === 'el-motsatt')).toMatchObject({ label: 'Nettoexport av el', side: 'out' });
    expect(r.values.forluster).toBe(492 - 352 - 23);
    expect(r.values.bostader).toBe(131);
    expect(r.figures.elnetto).toBe(34);
    expect(r.figures.fornybart).toBe(135 + 67 + 38 + 4);
  });

  it('balanserar: inflöden = utflöden', () => {
    const r = buildEnergyBalance(v(Y2025), '2025');
    const inIds = ['bio', 'vatten', 'vind', 'sol', 'olja', 'kol', 'gas', 'karn', 'ovriga', 'varme'];
    const inSum = inIds.reduce((a, id) => a + (r.values[id] ?? 0), 0);
    const outSum = ['industri', 'transport', 'bostader', 'icke', 'forluster', 'el-motsatt'].reduce((a, id) => a + (r.values[id] ?? 0), 0);
    expect(inSum).toBe(outSum);
  });

  it('stoppar när energivarorna inte summerar till total tillförsel', () => {
    const broken = { ...Y2025, [ROW.tillforsel]: { ...Y2025[ROW.tillforsel], '36': 10 } };
    expect(() => buildEnergyBalance(v(broken), '2025')).toThrow(/total tillförsel/);
  });

  it('lägger statistisk differens som saldo, med ett id per sida', () => {
    const pos = buildEnergyBalance(v({ ...Y2025, [ROW.anvandning]: { '0': 490 } }), '2025');
    expect(pos.values['diff-out']).toBe(2);
    expect(pos.extraNodes.find((n) => n.id === 'diff-out')).toMatchObject({ side: 'out', role: 'balance' });
    // Negativ differens (som 2005): på vänster sida, och förlusterna räknas på den större användningen
    const neg = buildEnergyBalance(v({ ...Y2025, [ROW.anvandning]: { '0': 494 } }), '2005');
    expect(neg.values['diff-in']).toBe(2);
    expect(neg.values['diff-out']).toBeUndefined();
  });
});
