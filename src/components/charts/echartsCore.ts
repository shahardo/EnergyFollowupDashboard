import { useImperativeHandle, type Ref, type RefObject } from 'react';
import type ReactEChartsCore from 'echarts-for-react/lib/core';

/** A common interface for the charts: PNG export. */
export interface ChartHandle {
  /** A PNG image of the chart, at double resolution and with an opaque background. */
  toPng: () => string | null;
}

/** The chart colours by colour scheme (light / dark). */
export function themeColors(dark: boolean) {
  return {
    /** Axis and legend text. */
    text: dark ? '#a29fc9' : '#6f739a',
    /** Text inside boxes. */
    boxText: dark ? '#ebe9ff' : '#2b2754',
    /** Grid lines. */
    grid: dark ? '#322d58' : '#e9eaf6',
    /** The card background (also the opaque background of the PNG). */
    bg: dark ? '#1e1a3c' : '#ffffff',
  };
}

/** Tooltip chrome shared by the charts: card-coloured, hairline border, soft violet shadow (the content is each chart's own). */
export function tooltipStyle(dark: boolean) {
  return {
    backgroundColor: dark ? '#1e1a3c' : '#ffffff',
    borderColor: dark ? '#322d58' : '#e4e6f5',
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: dark ? '#ebe9ff' : '#2b2754', fontSize: 12 },
    extraCssText: 'box-shadow:0 8px 24px rgba(106,76,224,0.18);border-radius:12px;',
  } as const;
}

/** Base settings for every chart: a transparent background, a short animation, the page's font. */
export const BASE_OPTION = {
  backgroundColor: 'transparent',
  animationDuration: 300,
  animationDurationUpdate: 200,
  textStyle: { fontFamily: 'inherit' },
} as const;

let fontFamily: string | undefined;
/** The page's font (read once): also used for measuring, so the calculation matches the drawing. */
export function pageFont(): string {
  if (fontFamily === undefined) {
    fontFamily =
      typeof document !== 'undefined' ? getComputedStyle(document.body).fontFamily || 'sans-serif' : 'sans-serif';
  }
  return fontFamily;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Text width in pixels in the page's font (rounded up). Without a DOM: an estimate by the number of characters. */
export function textWidth(text: string, fontSize: number, weight = 400): number {
  if (measureCtx === undefined) {
    measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  }
  if (!measureCtx) return text.length * fontSize * 0.6;
  measureCtx.font = `${weight} ${fontSize}px ${pageFont()}`;
  return Math.ceil(measureCtx.measureText(text).width);
}

/**
 * Exposes toPng through the chart component's ref: a 2× PNG on the theme's opaque background. `showAxisName`: the
 * Y-axis name is transparent on screen (a menu covers it), so it is made visible just for the image.
 */
export function useChartPng(ref: Ref<ChartHandle>, chartRef: RefObject<ReactEChartsCore | null>, dark: boolean, showAxisName = false) {
  useImperativeHandle(
    ref,
    () => ({
      toPng: () => {
        const chart = chartRef.current?.getEchartsInstance();
        if (!chart) return null;
        const { text, bg } = themeColors(dark);
        const nameColor = (color: string) =>
          chart.setOption({ animation: false, yAxis: { nameTextStyle: { color } } }, { lazyUpdate: false });
        if (showAxisName) nameColor(text);
        const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: bg });
        if (showAxisName) {
          nameColor('transparent');
          chart.setOption({ animation: true });
        }
        return url;
      },
    }),
    [chartRef, dark, showAxisName],
  );
}
