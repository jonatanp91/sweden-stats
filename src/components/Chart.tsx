/**
 * Interaktivt diagram (React-ö). Tar ett helt Dataset och ritar det med ECharts.
 * Färger läses från CSS-variablerna i global.css så att ljust/mörkt läge följer sajtens tema.
 * Innehåller även tabellvy och CSV-nedladdning (tillgänglighet + öppenhet).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { colorKeys as allColorKeys, type Dataset, type ResolutionData } from '../lib/types';
import { url } from '../lib/url';
import { alignSeries, isStacked, periodAxis } from '../lib/series';
import { axisFormatter, formatHourDate, formatNumber, formatPeriod, stockholmHour } from '../lib/format';
import { autoHideTooltip, fetchJson, textWidth, tooltipStyle, useCoarsePointer, useTheme, type Theme } from './chart-shared';

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, SVGRenderer]);

/** Legendens radavstånd (px): textrad (~14) + itemGap (16) som ECharts även använder mellan rader. */
const LEGEND_ROW = 30;
/** Längsta legendtext (px) innan den kortas med "…" – så att en post alltid får plats på en rad. */
const legendTextMax = (width: number) => Math.max(80, width - 50);

/**
 * Antal rader som legenden radbryts på (ECharts radbryter själv men flyttar inte ritytan).
 * Bredd per post = ikon (12) + mellanrum (5) + uppmätt text (13 px, högst legendTextMax) + itemGap (16).
 * Legenden har 5 px utfyllnad på varje sida; en liten säkerhetsmarginal gör att vi hellre räknar en rad för
 * mycket än för lite (annars överlappar sista raden diagrammet).
 */
function legendRows(labels: string[], width: number): number {
  const avail = width - 10 - 4;
  let rows = 1;
  let x = 0;
  for (const l of labels) {
    const w = 12 + 5 + Math.ceil(Math.min(textWidth(l, 13), legendTextMax(width))) + 16;
    if (x > 0 && x + w - 16 > avail) {
      rows++;
      x = 0;
    }
    x += w;
  }
  return rows;
}

/** Avstånd från diagrammets överkant till ritytan: plats för legenden (alla rader) när det finns flera serier. */
function gridTop(ds: Dataset, width: number): number {
  if (ds.series.length <= 1) return 16;
  return Math.max(width < 560 ? 76 : 48, legendRows(ds.series.map((s) => s.label), width) * LEGEND_ROW + 14);
}

/**
 * Extra höjd på smal skärm när legenden tar många rader, så att ritytan inte krymper (76 px legend ingår i
 * grundhöjden).
 */
function legendExtraHeight(ds: Dataset, width: number): number {
  return width > 0 && width < 560 ? Math.max(0, gridTop(ds, width) - 76) : 0;
}

function buildOption(
  ds: Dataset,
  axis: string[],
  theme: Theme,
  width: number,
  coarse = false,
  colorKeys: string[] = allColorKeys(ds),
): EChartsCoreOption {
  const { type } = ds.chart;
  const stacked = isStacked(ds);
  const bar = type === 'bar' || type === 'stacked-bar';
  const decimals = ds.chart.decimals ?? 0;
  const yFromZero = ds.chart.yFromZero ?? (bar || stacked || type === 'area');
  const multi = ds.series.length > 1;
  const long = axis.length > 60;
  const isMonthly = ds.frequency === 'month';
  const isHourly = ds.frequency === 'hour';
  const isDaily = ds.frequency === 'day';

  // Kategoriska färger i fast ordning efter serienyckel (aldrig cyklat): samma kraftslag får samma färg i alla
  // varianter (t.ex. elområden), även om en variant saknar någon serie.
  const colors = ds.series.map((s) => (s.role === 'muted' ? theme.muted : theme.series[Math.max(0, colorKeys.indexOf(s.colorKey ?? s.key)) % 8]!));
  const lastIndex = ds.series.length - 1;

  const series = ds.series.map((s, i) => {
    const data = alignSeries(s, axis);
    const color = colors[i]!;
    if (bar) {
      return {
        type: 'bar',
        name: s.label,
        data,
        stack: stacked ? 'total' : undefined,
        barMaxWidth: 24,
        itemStyle: {
          color,
          // 1px kant i ytfärg på varje sida → 2px mellanrum mellan staplade segment och intilliggande staplar
          borderColor: theme.surface,
          borderWidth: axis.length > 50 ? 0.5 : 1,
          // 4px rundning endast på stapelns topp (översta segmentet), rak mot baslinjen
          borderRadius: !stacked || i === lastIndex ? [4, 4, 0, 0] : 0,
        },
        // Pekskärm: ingen seriemarkering (omritningen vid varje fingerrörelse gör att sidan scrollar trögt)
        emphasis: coarse ? { disabled: true } : { focus: 'series' },
      };
    }
    const muted = s.role === 'muted';
    return {
      type: 'line',
      name: s.label,
      data,
      stack: stacked ? 'total' : undefined,
      showSymbol: false,
      symbolSize: 8,
      connectNulls: false,
      lineStyle: {
        width: stacked ? 1 : muted ? 1.25 : 2,
        color: stacked ? theme.surface : color,
        cap: 'round',
        join: 'round',
      },
      itemStyle: { color, borderColor: theme.surface, borderWidth: 2 },
      areaStyle:
        type === 'area' ? { color, opacity: 0.1 } : stacked ? { color, opacity: 0.85 } : undefined,
      emphasis: coarse ? { disabled: true } : { focus: stacked ? 'series' : 'none' },
      z: muted ? 1 : 2,
    };
  });

  // Största absoluta värde på axeln (staplat: största summan per period) styr axelns talformat
  const alignedAll = ds.series.map((s) => alignSeries(s, axis));
  const maxAbs = Math.max(
    0,
    ...axis.map((_, i) =>
      stacked
        ? alignedAll.reduce((a, col) => a + Math.abs(col[i] ?? 0), 0)
        : Math.max(0, ...alignedAll.map((col) => Math.abs(col[i] ?? 0))),
    ),
  );

  const fmtValue = (v: number | null) => (v === null || v === undefined ? '–' : formatNumber(v, decimals));

  return {
    animationDuration: 400,
    textStyle: { fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    color: colors,
    grid: {
      left: 8,
      right: 16,
      top: gridTop(ds, width),
      bottom: long ? 64 : 8,
      containLabel: true,
    },
    legend: multi
      ? {
          type: 'plain',
          top: 0,
          left: 0,
          icon: 'roundRect',
          itemWidth: 12,
          itemHeight: 12,
          itemGap: 16,
          textStyle: { color: theme.textSecondary, fontSize: 13, width: legendTextMax(width), overflow: 'truncate' },
        }
      : undefined,
    tooltip: {
      trigger: 'axis',

      axisPointer: { type: bar ? 'shadow' : 'line', lineStyle: { color: theme.baseline }, shadowStyle: { color: theme.grid, opacity: 0.4 } },
      ...tooltipStyle(theme),
      formatter: (params: unknown) => {
        const ps = (Array.isArray(params) ? params : [params]) as {
          axisValue: string;
          seriesName: string;
          value: number | null;
          color: string;
        }[];
        if (!ps.length) return '';
        const head = `<div style="font-weight:600;margin-bottom:4px">${formatPeriod(ps[0]!.axisValue)}</div>`;
        // Staplade serier listas uppifrån och ned som i diagrammet
        const ordered = stacked ? [...ps].reverse() : ps;
        const rows = ordered
          .map(
            (p) =>
              `<div style="display:flex;gap:12px;justify-content:space-between;align-items:center">` +
              `<span style="display:inline-flex;align-items:center;gap:6px;color:${theme.textSecondary}">` +
              `<span style="width:10px;height:10px;border-radius:3px;background:${p.color};flex:none"></span>${p.seriesName}</span>` +
              `<span style="font-variant-numeric:tabular-nums;font-weight:500">${fmtValue(p.value)}</span></div>`,
          )
          .join('');
        const total =
          stacked && ps.length > 1
            ? `<div style="display:flex;justify-content:space-between;gap:12px;border-top:1px solid ${theme.grid};margin-top:4px;padding-top:4px;font-weight:600">` +
              `<span>Totalt</span><span style="font-variant-numeric:tabular-nums">${fmtValue(
                ps.reduce((a, p) => a + (p.value ?? 0), 0),
              )}</span></div>`
            : '';
        return `${head}${rows}${total}<div style="color:${theme.axisLabel};font-size:12px;margin-top:4px">${ds.unit}</div>`;
      },
    },
    xAxis: {
      type: 'category',
      data: axis,
      boundaryGap: bar,
      axisLine: { lineStyle: { color: theme.baseline } },
      axisTick: { show: false },
      axisLabel: {
        color: theme.axisLabel,
        fontSize: 12,
        hideOverlap: true,
        formatter: (t: string) =>
          isMonthly ? t.slice(0, 4) : isHourly ? formatHourDate(t) : isDaily ? formatPeriod(t.slice(0, 7)) : formatPeriod(t),
        ...(isMonthly ? { interval: (_i: number, t: string) => t.endsWith('-01') } : {}),
        // Dagdata: en etikett per månad (den första)
        ...(isDaily ? { interval: (_i: number, t: string) => t.endsWith('-01') } : {}),
        // Timdata: en etikett per dygn (midnatt svensk tid)
        ...(isHourly ? { interval: (_i: number, t: string) => stockholmHour(t).hour === 0 } : {}),
      },
    },
    yAxis: {
      type: 'value',
      scale: !yFromZero,
      splitNumber: 4,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      axisLabel: {
        color: theme.axisLabel,
        fontSize: 12,
        formatter: axisFormatter(maxAbs, Math.max(decimals, 1)),
      },
    },
    dataZoom: long
      ? [
          // Pekskärm: ingen zoom/panorering med fingret (den fångar svepet så att sidan inte scrollar) – reglaget räcker
          ...(coarse ? [] : [{ type: 'inside', zoomOnMouseWheel: 'shift', moveOnMouseMove: true }]),
          {
            type: 'slider',
            height: 24,
            bottom: 8,
            borderColor: theme.grid,
            backgroundColor: 'transparent',
            fillerColor: 'rgba(128,128,128,0.12)',
            dataBackground: { lineStyle: { color: theme.baseline }, areaStyle: { color: theme.grid } },
            selectedDataBackground: { lineStyle: { color: theme.axisLabel }, areaStyle: { color: theme.grid } },
            handleStyle: { color: theme.surface, borderColor: theme.axisLabel },
            moveHandleStyle: { color: theme.baseline },
            textStyle: { color: theme.axisLabel },
            labelFormatter: (_: number, t: string) => formatPeriod(t),
            brushSelect: false,
          },
        ]
      : undefined,
    series,
  };
}

function toCsv(ds: Dataset, axis: string[]): string {
  const esc = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const cols = ds.series.map((s) => alignSeries(s, axis));
  const header = ['Period', ...ds.series.map((s) => `${s.label} (${ds.unit})`)].map(esc).join(';');
  const lines = axis.map((t, i) =>
    [t, ...cols.map((c) => (c[i] === null ? '' : String(c[i]).replace('.', ',')))].join(';'),
  );
  const meta = `# Källa: ${ds.source.org} – ${ds.source.name} (${ds.source.url}); hämtad ${ds.fetchedAt}; licens: ${ds.source.license}`;
  return `﻿${meta}\n${header}\n${lines.join('\n')}\n`;
}

export default function Chart({ dataset: base, height = 360 }: { dataset: Dataset; height?: number }) {
  // Vald tidsupplösning ('' = datasetets egen, inbäddad) – övriga hämtas från public/ första gången de väljs
  const [resKey, setResKey] = useState('');
  const [loaded, setLoaded] = useState<Record<string, ResolutionData>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const resolution = base.resolutions?.options.find((o) => o.key === resKey);
  useEffect(() => {
    if (!resolution || loaded[resolution.key]) return;
    let alive = true;
    setLoadError(null);
    fetchJson<ResolutionData>(url(resolution.dataPath))
      .then((d) => alive && setLoaded((c) => ({ ...c, [resolution.key]: d })))
      .catch((e) => alive && setLoadError(String(e)));
    return () => {
      alive = false;
    };
  }, [resolution, loaded]);
  const loading = Boolean(resolution && !loaded[resolution.key]);
  // Vyn för vald upplösning. Medan en upplösning hämtas visas den föregående vyn.
  const lastView = useRef<Dataset>(base);
  const view = useMemo(() => {
    if (!resolution) return base;
    const d = loaded[resolution.key];
    if (!d) return lastView.current;
    return {
      ...base,
      frequency: resolution.frequency,
      unit: resolution.unit,
      chart: { ...base.chart, decimals: resolution.decimals ?? base.chart.decimals },
      series: d.series,
      variants: d.variants,
    };
  }, [base, resolution, loaded]);
  lastView.current = view;

  // Vald variant (t.ex. elområde); '' = standardvalet. Resten av komponenten arbetar mot `dataset`.
  const [variantKey, setVariantKey] = useState('');
  const variant = view.variants?.options.find((o) => o.key === variantKey);
  // I en variant döljs serier utan något värde skilt från noll (t.ex. kärnkraft i SE1), så att legenden bara visar
  // det som ritas. Färgerna påverkas inte – de följer serienyckeln.
  const dataset = useMemo(
    () => (variant ? { ...view, series: variant.series.filter((s) => s.points.some((p) => p.v)) } : view),
    [view, variant],
  );
  const keys = useMemo(() => allColorKeys(view), [view]);
  // Elområdets not ersätter upplösningens (som beskriver hela Sverige) när ett område är valt
  const note = variant?.note ?? (resolution ? resolution.note : base.resolutions?.defaultNote) ?? '';
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const theme = useTheme();
  const axis = useMemo(() => periodAxis(dataset.series), [dataset]);
  const [showTable, setShowTable] = useState(false);
  const coarse = useCoarsePointer();
  // Bredden styr legendens radantal och därmed diagrammets höjd på smal skärm
  const [width, setWidth] = useState(0);
  const chartHeight = height + legendExtraHeight(dataset, width);

  useEffect(() => {
    if (!ref.current || !theme) return;
    const chart = chartRef.current ?? echarts.init(ref.current, undefined, { renderer: 'svg' });
    chartRef.current = chart;
    // Rita om när bredden ändrar layouten (smal skärm eller antal legendrader)
    const layoutKey = (w: number) => `${w < 560}|${legendRows(dataset.series.map((s) => s.label), w)}`;
    const render = () => chart.setOption(buildOption(dataset, axis, theme, ref.current!.clientWidth, coarse, keys), true);
    render();
    let lastKey = layoutKey(ref.current.clientWidth);
    setWidth(ref.current.clientWidth);
    const ro = new ResizeObserver(() => {
      chart.resize();
      setWidth(ref.current?.clientWidth ?? 0);
      const key = layoutKey(ref.current?.clientWidth ?? 0);
      if (key !== lastKey) {
        lastKey = key;
        render();
      }
    });
    ro.observe(ref.current);
    const unhide = autoHideTooltip(chart, ref.current);

    return () => {
      ro.disconnect();
      unhide();
    };
  }, [dataset, axis, theme, coarse, keys]);

  useEffect(() => () => chartRef.current?.dispose(), []);

  const download = () => {
    const blob = new Blob([toCsv(dataset, axis)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${dataset.id}${resolution ? `-${resolution.key}` : ''}${variant ? `-${variant.key}` : ''}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const decimals = dataset.chart.decimals ?? 0;
  const tableRows = useMemo(() => {
    const cols = dataset.series.map((s) => alignSeries(s, axis));
    return axis
      .map((t, i) => ({ t, vals: cols.map((c) => c[i] ?? null) }))
      .filter((r) => r.vals.some((v) => v !== null))
      .reverse();
  }, [dataset, axis]);

  return (
    <div className="chart">
      {(base.resolutions || view.variants) && (
        <div className="viz-controls">
          {base.resolutions && (
            <label>
              {base.resolutions.label}
              <select value={resKey} onChange={(e) => setResKey(e.target.value)}>
                <option value="">{base.resolutions.defaultLabel}</option>
                {base.resolutions.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {view.variants && (
            <label>
              {view.variants.label}
              <select value={variant ? variantKey : ''} onChange={(e) => setVariantKey(e.target.value)}>
                <option value="">{view.variants.defaultLabel}</option>
                {view.variants.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(note || base.resolutions) && (
            <p className="chart__variant-note">
              {base.resolutions && <strong>Enhet: {dataset.unit}. </strong>}
              {loading ? 'Hämtar data …' : note}
              {loadError && ` Kunde inte hämta data: ${loadError}`}
            </p>
          )}
        </div>
      )}
      <div
        ref={ref}
        style={{ height: chartHeight, width: '100%', touchAction: coarse ? 'pan-y' : undefined }}
        role="img"
        aria-label={`Diagram: ${dataset.title}. ${dataset.description} Visa tabellen för exakta värden.`}
      />
      <div className="chart__actions">
        <button type="button" className="btn" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)}>
          {showTable ? 'Dölj tabell' : 'Visa som tabell'}
        </button>
        <button type="button" className="btn" onClick={download}>
          Ladda ner CSV
        </button>
      </div>
      {showTable && (
        <div className="chart__table">
          <table>
            <caption className="visually-hidden">
              {dataset.title}
              {variant ? `, ${variant.label}` : ''} ({dataset.unit})
            </caption>
            <thead>
              <tr>
                <th scope="col">Period</th>
                {dataset.series.map((s) => (
                  <th scope="col" key={s.key}>
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((r) => (
                <tr key={r.t}>
                  <th scope="row">{formatPeriod(r.t)}</th>
                  {r.vals.map((v, i) => (
                    <td key={i}>{v === null ? '–' : formatNumber(v, decimals)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
