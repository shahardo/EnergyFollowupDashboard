import { useImperativeHandle, type Ref, type RefObject } from 'react';
import type ReactEChartsCore from 'echarts-for-react/lib/core';
import { activeLook, type Look } from '../../theme/look';

/** A common interface for the charts: PNG export. */
export interface ChartHandle {
  /** A PNG image of the chart, at double resolution and with an opaque background. */
  toPng: () => string | null;
}

/** The chart colours of each look and colour scheme (the values of the matching tokens in `theme/tokens.css`). */
const CHART_COLORS = {
  flat: {
    light: { text: '#6b7580', boxText: '#1f2a33', grid: '#edeae2', bg: '#ffffff', border: '#e6e2d9', track: '#e3dfd5' },
    dark: { text: '#9aa3ad', boxText: '#e8eaed', grid: '#33383e', bg: '#1f2226', border: '#33383e', track: '#353a40' },
  },
  violet: {
    light: { text: '#6f739a', boxText: '#2b2754', grid: '#e9eaf6', bg: '#ffffff', border: '#e4e6f5', track: '#e6e8f5' },
    dark: { text: '#a29fc9', boxText: '#ebe9ff', grid: '#322d58', bg: '#1e1a3c', border: '#322d58', track: '#302b55' },
  },
} as const;

/**
 * The chart colours by colour scheme (light / dark) and look (the one on `<html>` unless given). A change of look remounts the
 * page's charts (`App`), so they read it again.
 */
export function themeColors(dark: boolean, look: Look = activeLook()) {
  const c = CHART_COLORS[look][dark ? 'dark' : 'light'];
  return {
    /** Axis and legend text. */
    text: c.text,
    /** Text inside boxes. */
    boxText: c.boxText,
    /** Grid lines. */
    grid: c.grid,
    /** The card background (also the opaque background of the PNG, and the fill of the Gantt's boxes). */
    bg: c.bg,
    /** The hairline colour. */
    border: c.border,
    /** The tint of every other source's band in the Gantt. */
    band: look === 'violet' ? (dark ? 'rgba(255,255,255,0.07)' : 'rgba(106,76,224,0.05)') : dark ? 'rgba(255,255,255,0.07)' : 'rgba(31,42,51,0.045)',
    /** The empty part of a progress bar. */
    track: c.track,
  };
}

/** Tooltip chrome shared by the charts: card-coloured, hairline border, soft shadow (the content is each chart's own). */
export function tooltipStyle(dark: boolean, look: Look = activeLook()) {
  const c = themeColors(dark, look);
  return {
    backgroundColor: c.bg,
    borderColor: c.border,
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: c.boxText, fontSize: 12 },
    extraCssText:
      look === 'violet'
        ? 'box-shadow:0 8px 24px rgba(106,76,224,0.18);border-radius:12px;'
        : 'box-shadow:0 4px 16px rgba(31,42,51,0.12);border-radius:8px;',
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
