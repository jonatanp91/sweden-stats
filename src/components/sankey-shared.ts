/**
 * Gemensam Sankey-logik för FlowSankey (kommun/region/staten) och TaxSankey (skattekalkylatorn).
 *
 * Kolumner: vänsterlöv → (vänstergrupp) → centrum → (högergrupp) → högerlöv. En gruppnod (`role: 'group'`)
 * har inget eget belopp – det är summan av noderna som pekar på den med `parent`. Löv utan grupp placeras i
 * yttersta kolumnen (länken hoppar då över gruppkolumnen).
 *
 * Utan mittnod: om någon utflödesnod har `from` (källa → belopp) går länkarna direkt från källorna till
 * mottagarna (kalkylatorn: bruttolön och arbetsgivaravgifter var för sig). Då ritas inget centrum.
 *
 * Kompakt läge (smal skärm, se `compactItems`/`compactGeometry`): diagrammet ritas i behållarens bredd utan
 * sidledsscroll. Mellansteg tas bort, små poster slås ihop till "Övriga …" och etiketterna radbryts.
 */
import type { EChartsCoreOption } from 'echarts/core';
import { formatNumber } from '../lib/format';
import { escapeHtml, FONT, textWidth, tooltipRow, tooltipStyle, type Theme } from './chart-shared';

export { textWidth };

export const CENTER = '__center';

export interface SankeyItem {
  id: string;
  label: string;
  side: 'in' | 'out';
  role?: 'balance' | 'group';
  parent?: string;
  description?: string;
  value: number;
  /** Utan mittnod: inflödesnod-id → belopp som går direkt till denna mottagare. */
  from?: Record<string, number>;
}

export const pct = (v: number, total: number) =>
  total > 0 ? `${formatNumber((v / total) * 100, v / total < 0.01 ? 1 : 0)} %` : '–';


/**
 * Lägger till gruppnodernas belopp (summan av barnen), tar bort tomma noder och sorterar så att barnen
 * ligger i samma ordning som sina grupper (färre korsande länkar).
 */
export function withGroups(items: SankeyItem[]): SankeyItem[] {
  const groupSum = new Map<string, number>();
  for (const it of items) if (it.parent && it.value > 0) groupSum.set(it.parent, (groupSum.get(it.parent) ?? 0) + it.value);
  const filled = items
    .map((it) => (it.role === 'group' ? { ...it, value: groupSum.get(it.id) ?? 0 } : it))
    .filter((it) => it.value > 0);
  const groupOrder = new Map(filled.filter((g) => g.role === 'group').map((g, i) => [g.id, i]));
  const rank = (it: SankeyItem) =>
    it.role === 'group' ? (groupOrder.get(it.id) ?? 0) : it.parent ? (groupOrder.get(it.parent) ?? 0) : groupOrder.size;
  // Stabil sortering: inom samma grupp behålls ursprunglig ordning
  return filled.map((it, i) => ({ it, i })).sort((a, b) => rank(a.it) - rank(b.it) || a.i - b.i).map((x) => x.it);
}

export interface SankeyLayout {
  items: SankeyItem[];
  total: number;
  hasGroups: boolean;
  /** Antal noder i den högsta kolumnen – styr diagrammets höjd. */
  maxColumn: number;
}

export function layoutItems(rawItems: SankeyItem[]): SankeyLayout {
  const items = withGroups(rawItems);
  const total = items.filter((i) => i.side === 'in' && !i.parent).reduce((a, i) => a + i.value, 0);
  const hasGroups = items.some((i) => i.role === 'group');
  const col = (side: 'in' | 'out', leaf: boolean) => items.filter((i) => i.side === side && (i.role === 'group') !== leaf).length;
  const maxColumn = Math.max(col('in', true), col('out', true), col('in', false), col('out', false), 1);
  return { items, total, hasGroups, maxColumn };
}

/** Bredd (px) under vilken Sankey-diagrammen ritas kompakt. */
export const COMPACT_PX = 720;

/** Flest noder per sida i kompakt läge (utöver över-/underskott). */
export const COMPACT_MAX_PER_SIDE = 7;

/**
 * Förenklar posterna för smal skärm. Indata ska ha gruppbelopp ifyllda (`withGroups`).
 * - Med direkta länkar (`from`, kalkylatorn): grupperna blir slutnoder och deras barn tas bort
 *   (bara första steget: källa → mottagare).
 * - Annars: gruppnoderna tas bort och barnen blir vanliga noder.
 * Därefter behålls de största posterna per sida; resten slås ihop till en "Övriga …"-nod (summan oförändrad).
 * Över-/underskott (`role: 'balance'`) behålls alltid.
 */
export function compactItems(
  items: SankeyItem[],
  otherLabel: { in: string; out: string } = { in: 'Övriga intäkter', out: 'Övriga kostnader' },
  maxPerSide = COMPACT_MAX_PER_SIDE,
): SankeyItem[] {
  const direct = items.some((i) => i.from);
  const groupIds = new Set(items.filter((i) => i.role === 'group').map((i) => i.id));
  const flat: SankeyItem[] = direct
    ? items
        .filter((i) => !(i.parent && groupIds.has(i.parent)))
        .map((i) => (i.role === 'group' ? { ...i, role: undefined } : i))
    : items.filter((i) => i.role !== 'group').map((i) => ({ ...i, parent: undefined }));

  const out: SankeyItem[] = [];
  for (const side of ['in', 'out'] as const) {
    const all = flat.filter((i) => i.side === side);
    const balance = all.filter((i) => i.role === 'balance');
    const rest = all.filter((i) => i.role !== 'balance');
    if (rest.length <= maxPerSide) {
      out.push(...all);
      continue;
    }
    const keep = new Set([...rest].sort((a, b) => b.value - a.value).slice(0, maxPerSide - 1).map((i) => i.id));
    const merged = rest.filter((i) => !keep.has(i.id));
    const from: Record<string, number> = {};
    for (const m of merged) for (const [k, v] of Object.entries(m.from ?? {})) from[k] = (from[k] ?? 0) + v;
    out.push(
      ...rest.filter((i) => keep.has(i.id)),
      {
        id: `__ovrigt-${side}`,
        label: `${otherLabel[side]} (${merged.length})`,
        side,
        value: merged.reduce((a, m) => a + m.value, 0),
        description: `Sammanslagna poster: ${merged.map((m) => m.label).join(', ')}`,
        ...(direct && side === 'out' ? { from } : {}),
      },
      ...balance,
    );
  }
  return out;
}

/** Radbryter en etikett till högst `maxLines` rader inom `width` px; sista raden kortas med "…" vid behov. */
export function wrapLabel(text: string, width: number, size: number, maxLines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i]!;
    if (!cur || textWidth(next, size) <= width) {
      cur = next;
      continue;
    }
    if (lines.length === maxLines - 1) {
      cur = `${cur} ${words.slice(i).join(' ')}`;
      break;
    }
    lines.push(cur);
    cur = words[i]!;
  }
  if (cur) lines.push(cur);
  const last = lines.length - 1;
  if (last >= 0 && textWidth(lines[last]!, size) > width) {
    let t = lines[last]!;
    while (t.length > 1 && textWidth(`${t}…`, size) > width) t = t.slice(0, -1);
    lines[last] = `${t.trimEnd()}…`;
  }
  return lines;
}

const COMPACT_SIZE = 11;
const COMPACT_LINE = 13;

/** Mått för kompakt läge: etikettbredd per sida, radbrutna namn och avstånd mellan noderna. */
export interface CompactGeometry {
  labelWidth: number;
  names: Map<string, string[]>;
  nodeGap: number;
  height: number;
  /** Marginal ovan/under noderna: etiketterna centreras på noden och får inte klippas i kanten. */
  top: number;
  bottom: number;
}

export function compactGeometry(layout: SankeyLayout, width: number): CompactGeometry {
  const direct = layout.items.some((i) => i.from);
  // Två kolumner (direkta länkar) behöver mindre mittyta än tre (källa → centrum → mottagare)
  const middle = direct ? 64 : 96;
  const labelWidth = Math.max(88, Math.min(180, Math.floor((width - middle) / 2) - 8));
  const names = new Map(layout.items.map((it) => [it.id, wrapLabel(it.label, labelWidth, COMPACT_SIZE)]));
  const lines = Math.max(...[...names.values()].map((n) => n.length), 1) + 1; // + raden med belopp
  // Etiketterna centreras på noden: avståndet måste rymma en hel etikett så att grannar inte överlappar
  const nodeGap = lines * COMPACT_LINE + 4;
  const n = layout.maxColumn;
  const half = Math.ceil((lines * COMPACT_LINE) / 2) + 2;
  const top = direct ? half : Math.max(40, half);
  const bottom = half;
  const height = Math.max(300, top + bottom + (n - 1) * nodeGap + Math.max(160, n * 22));
  return { labelWidth, names, nodeGap, height, top, bottom };
}

export interface SankeyOptions {
  title: string;
  layout: SankeyLayout;
  theme: Theme;
  narrow: boolean;
  /** Formaterar ett belopp, t.ex. formatMnkr eller "12 345 kr". */
  fmt: (v: number) => string;
  /** Extra text per belopp, t.ex. "5 012 kr/inv" (null = utelämnas). */
  extra?: (v: number) => string | null;
  /** Etiketter i tooltip: andel av totalen för in- resp. utflöden. */
  shareLabels?: { in: string; out: string };
  /** Färg per nod (standard: inflöden serie 1, utflöden serie 2, saldo nedtonat). */
  colorOf?: (it: SankeyItem, theme: Theme) => string;
  /** false = statiskt diagram (ingen tooltip/markering, släpper pekgester) – används på pekskärmar. */
  interactive?: boolean;
  /** Brett diagram (≥ WIDE_PX): etiketterna får plats på en rad även med grupper. */
  wide?: boolean;
  /** Kompakt läge för smal skärm (posterna ska redan vara förenklade med `compactItems`). */
  compact?: CompactGeometry;
}

/** Diagrambredd (px) från vilken etiketterna i diagram med grupper ritas på en rad. */
export const WIDE_PX = 1300;

const defaultColor = (it: SankeyItem, theme: Theme) =>
  it.role === 'balance' ? theme.muted : it.side === 'in' ? theme.series[0]! : theme.series[1]!;

export function buildSankeyOption(o: SankeyOptions): EChartsCoreOption {
  const { layout, theme, fmt, extra } = o;
  const { items, total } = layout;
  // Med grupper (fyra kolumner) blir etiketterna tvåradiga så att kolumnerna får plats
  const stacked = o.narrow || (layout.hasGroups && !o.wide);
  const colorOf = (it: SankeyItem) => (o.colorOf ?? defaultColor)(it, theme);
  const byId = new Map(items.map((i) => [i.id, i]));
  const compact = o.compact;
  const size = compact ? COMPACT_SIZE : o.narrow ? 11 : 12;
  const inGroups = items.some((i) => i.side === 'in' && i.role === 'group');
  const outGroups = items.some((i) => i.side === 'out' && i.role === 'group');
  // Utan mittnod går länkarna direkt från källorna till mottagarna
  const direct = items.some((i) => i.from);
  const center = direct ? 0 : inGroups ? 2 : 1;
  const last = center + (outGroups ? 2 : 1);
  const depthOf = (it: SankeyItem) => {
    if (it.side === 'in') return it.role === 'group' ? 1 : 0;
    if (it.role === 'group') return center + 1;
    return last;
  };

  const valueText = (v: number) => {
    // Kompakt: bara belopp och andel (per invånare finns i tabellen)
    const e = compact ? null : extra?.(v);
    return `${fmt(v)} · ${pct(v, total)}${e ? ` · ${e}` : ''}`;
  };
  const rich = {
    name: { color: theme.textPrimary, fontSize: size, fontFamily: FONT },
    gname: { color: theme.textPrimary, fontSize: size, fontWeight: 600, fontFamily: FONT },
    val: { color: theme.textSecondary, fontSize: size, fontFamily: FONT },
    title: { color: theme.textPrimary, fontSize: 13, fontWeight: 600, fontFamily: FONT },
  };
  const leafLabel = (it: SankeyItem) => {
    if (compact) {
      const lines = compact.names.get(it.id) ?? [it.label];
      return `${lines.map((l) => `{name|${l}}`).join('\n')}\n{val|${valueText(it.value)}}`;
    }
    return stacked ? `{name|${it.label}}\n{val|${valueText(it.value)}}` : `{name|${it.label}}  {val|${valueText(it.value)}}`;
  };
  // Gruppetiketter ligger i luckan mot centrum (över länkarna) och får därför en bakgrund
  const groupLabel = (it: SankeyItem) => ({
    position: it.side === 'in' ? 'right' : 'left',
    formatter: `{gname|${it.label}}\n{val|${fmt(it.value)} · ${pct(it.value, total)}}`,
    rich,
    backgroundColor: theme.surface,
    borderRadius: 4,
    padding: [3, 6],
    opacity: 0.94,
    lineHeight: 16,
  });

  const nodes = [
    ...items.map((it) => ({
      name: it.id,
      depth: depthOf(it),
      itemStyle: { color: colorOf(it), borderWidth: 0 },
      label:
        it.role === 'group'
          ? groupLabel(it)
          : {
              position: it.side === 'in' ? 'left' : 'right',
              formatter: leafLabel(it),
              rich,
              lineHeight: compact ? COMPACT_LINE : size + 4,
            },
    })),
    ...(direct
      ? []
      : [
          {
            name: CENTER,
            depth: center,
            itemStyle: { color: theme.flowCenter, borderWidth: 0 },
            label: { position: 'top', formatter: `{title|${o.title}}\n{val|${fmt(total)}}`, rich, align: 'center', lineHeight: 16 },
          },
        ]),
  ];
  const links = direct
    ? items.flatMap((it) => {
        if (it.side === 'out' && it.parent && byId.has(it.parent)) {
          return [{ source: it.parent, target: it.id, value: it.value, lineStyle: { color: colorOf(it) } }];
        }
        // Källa → mottagare, färgad efter mottagaren så att källans fördelning syns
        return Object.entries(it.from ?? {})
          .filter(([src, v]) => v > 0 && byId.has(src))
          .map(([src, v]) => ({ source: src, target: it.id, value: v, lineStyle: { color: colorOf(it) } }));
      })
    : items.map((it) => {
        const other = it.parent && byId.has(it.parent) ? it.parent : CENTER;
        const [source, target] = it.side === 'in' ? [it.id, other] : [other, it.id];
        return { source, target, value: it.value, lineStyle: { color: colorOf(it) } };
      });

  const leafWidth = (side: 'in' | 'out') =>
    compact
      ? compact.labelWidth
      : Math.ceil(
      items
        .filter((i) => i.side === side && i.role !== 'group')
        .reduce((max, it) => {
          const name = textWidth(it.label, size);
          const val = textWidth(valueText(it.value), size);
          return Math.max(max, stacked ? Math.max(name, val) : name + 8 + val);
        }, 60),
    );

  const shareLabels = o.shareLabels ?? { in: 'Andel av inflödet', out: 'Andel av utflödet' };
  const describe = (it: SankeyItem, v: number) => {
    const parent = it.parent ? byId.get(it.parent) : undefined;
    const e = extra?.(v);
    return (
      `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(it.label)}</div>` +
      tooltipRow(theme, 'Belopp', fmt(v)) +
      tooltipRow(theme, it.side === 'in' ? shareLabels.in : shareLabels.out, pct(v, total)) +
      (parent ? tooltipRow(theme, `Andel av ${parent.label.toLowerCase()}`, pct(v, parent.value)) : '') +
      (e ? tooltipRow(theme, 'Per invånare', e.replace(/\/inv$/, '')) : '') +
      (it.description ? `<div style="color:${theme.axisLabel};font-size:12px;margin-top:4px">${escapeHtml(it.description)}</div>` : '')
    );
  };

  // Länk direkt från en källa till en mottagare
  const describeDirect = (src: SankeyItem, dst: SankeyItem, v: number) =>
    `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(src.label)} → ${escapeHtml(dst.label)}</div>` +
    tooltipRow(theme, 'Belopp', fmt(v)) +
    tooltipRow(theme, `Andel av ${src.label.toLowerCase()}`, pct(v, src.value)) +
    tooltipRow(theme, `Andel av ${dst.label.toLowerCase()}`, pct(v, dst.value)) +
    (dst.description ? `<div style="color:${theme.axisLabel};font-size:12px;margin-top:4px">${escapeHtml(dst.description)}</div>` : '');

  const interactive = o.interactive !== false;
  return {
    textStyle: { fontFamily: FONT },
    tooltip: {
      show: interactive,
      trigger: 'item',
      ...tooltipStyle(theme),
      formatter: (p: { dataType: string; name: string; data: { source?: string; target?: string }; value: number }) => {
        if (p.dataType === 'edge' && direct) {
          const src = byId.get(p.data.source!);
          const dst = byId.get(p.data.target!);
          if (src && dst && src.side === 'in' && dst.side === 'out') return describeDirect(src, dst, p.value);
          return dst ? describe(dst, p.value) : '';
        }
        if (p.dataType === 'edge') {
          // Länken beskriver noden längst från centrum
          const src = byId.get(p.data.source!);
          const id = src && src.side === 'in' ? p.data.source! : p.data.target!;
          const it = byId.get(id);
          return it ? describe(it, p.value) : '';
        }
        if (p.name === CENTER) {
          return `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(o.title)}</div>${tooltipRow(theme, 'Totalt', fmt(total))}`;
        }
        const it = byId.get(p.name);
        return it ? describe(it, p.value) : '';
      },
    },
    series: [
      {
        type: 'sankey',
        left: leafWidth('in') + 12,
        right: leafWidth('out') + 12,
        top: compact ? compact.top : direct ? 16 : 44,
        // Utrymme för den nedersta etiketten (centrerad på en liten nod) så att den inte klipps
        bottom: compact ? compact.bottom : 20,
        nodeWidth: compact ? 10 : 14,
        nodeGap: compact ? compact.nodeGap : stacked ? 24 : 16,
        nodeAlign: 'justify',
        layoutIterations: 0,
        draggable: false,
        silent: !interactive,
        emphasis: interactive ? { focus: 'adjacency' } : { disabled: true },
        lineStyle: { opacity: 0.3, curveness: 0.5 },
        data: nodes,
        links,
      },
    ],
  };
}

/** Diagramhöjd och minsta bredd för en layout (kompakt: höjd från geometrin, ingen minsta bredd). */
export function sankeySize(layout: SankeyLayout, narrow: boolean, wide = false, compact?: CompactGeometry) {
  if (compact) return { height: compact.height, minWidth: 0 };
  const stacked = narrow || (layout.hasGroups && !wide);
  return {
    height: Math.max(440, layout.maxColumn * (stacked ? 54 : 44) + 60),
    minWidth: layout.hasGroups ? 960 : 720,
  };
}
