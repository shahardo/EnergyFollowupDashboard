import { Button, createTheme, Modal, Paper, Select, Slider, type MantineColorsTuple } from '@mantine/core';
import sliderClasses from '../components/controls/Slider.module.css';

/** The accent: a deep teal. Index 6 is the filled shade (#0f6e6e); the light shades are tints of it. */
const accent: MantineColorsTuple = [
  '#e4f1f0',
  '#cfe6e4',
  '#a6d0cd',
  '#78b8b4',
  '#52a39e',
  '#3a948e',
  '#0f6e6e',
  '#0b5757',
  '#094747',
  '#063838',
];

/** One soft elevation, used by cards only. */
const CARD_SHADOW = '0 1px 2px rgba(31, 42, 51, 0.05), 0 4px 16px rgba(31, 42, 51, 0.04)';

/** The Mantine theme ("Paper & Ink", see `tokens.css` for the matching CSS variables). */
export const theme = createTheme({
  fontFamily: '"Heebo Variable", system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  primaryColor: 'accent',
  primaryShade: { light: 6, dark: 5 },
  colors: { accent },
  defaultRadius: 'md',
  radius: { xs: '4px', sm: '6px', md: '8px', lg: '10px', xl: '16px' },
  shadows: { xs: CARD_SHADOW, sm: CARD_SHADOW, md: CARD_SHADOW },
  black: '#1f2a33',
  headings: { fontWeight: '600', sizes: { h1: { fontWeight: '600' } } },
  components: {
    // One style for all the sliders in the app.
    Slider: Slider.extend({ classNames: sliderClasses }),
    Paper: Paper.extend({
      styles: {
        root: {
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
        },
      },
    }),
    Button: Button.extend({ defaultProps: { fw: 500 } }),
    Select: Select.extend({ styles: { input: { borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)' } } }),
    Modal: Modal.extend({
      defaultProps: { radius: 'lg', overlayProps: { backgroundOpacity: 0.35, blur: 2 } },
      styles: { content: { backgroundColor: 'var(--surface)' }, header: { backgroundColor: 'var(--surface)' } },
    }),
  },
});
