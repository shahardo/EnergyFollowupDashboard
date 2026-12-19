import {
  Button,
  Combobox,
  createTheme,
  Menu,
  Modal,
  Paper,
  Popover,
  Select,
  Slider,
  type CSSVariablesResolver,
  type MantineColorsTuple,
} from '@mantine/core';
import sliderClasses from '../components/controls/Slider.module.css';
import buttonClasses from './button.module.css';

/** The accent: a violet. Index 6 is the filled shade in the light scheme (#6a4ce0), 5 in the dark one (#9b7dff). */
const accent: MantineColorsTuple = [
  '#ebe6fd',
  '#d9d0fb',
  '#bcaaf7',
  '#a086f2',
  '#9b7dff',
  '#8466f0',
  '#6a4ce0',
  '#5a3ccb',
  '#4a2fae',
  '#3a2390',
];

/** One soft raised elevation, used by cards only (the value lives in `tokens.css`, per colour scheme). */
const CARD_SHADOW = 'var(--shadow-card)';

/** The Mantine theme ("Soft Violet", see `tokens.css` for the matching CSS variables). */
export const theme = createTheme({
  fontFamily: '"Heebo Variable", system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  primaryColor: 'accent',
  primaryShade: { light: 6, dark: 5 },
  colors: { accent },
  defaultRadius: 'sm',
  radius: { xs: '4px', sm: '10px', md: '16px', lg: '20px', xl: '24px' },
  shadows: { xs: CARD_SHADOW, sm: CARD_SHADOW, md: CARD_SHADOW },
  black: '#2b2754',
  headings: { fontWeight: '600', sizes: { h1: { fontWeight: '600' } } },
  components: {
    // One style for all the sliders in the app.
    Slider: Slider.extend({ classNames: sliderClasses }),
    Paper: Paper.extend({
      styles: {
        root: {
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
          boxShadow: 'var(--shadow-card)',
        },
      },
    }),
    Button: Button.extend({ defaultProps: { fw: 500, radius: 'xl' }, classNames: buttonClasses }),
    Select: Select.extend({
      styles: {
        input: { borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)', boxShadow: 'var(--shadow-button)' }, dropdown: { boxShadow: 'var(--shadow-popup)', borderColor: 'var(--hairline)' } },
    }),
    // Popup menus carry the same small shadow as the buttons.
    Popover: Popover.extend({ styles: { dropdown: { boxShadow: 'var(--shadow-popup)', borderColor: 'var(--hairline)' } } }),
    Menu: Menu.extend({ styles: { dropdown: { boxShadow: 'var(--shadow-popup)', borderColor: 'var(--hairline)' } } }),
    Combobox: Combobox.extend({ styles: { dropdown: { boxShadow: 'var(--shadow-popup)', borderColor: 'var(--hairline)' } } }),
    Modal: Modal.extend({
      defaultProps: { radius: 'xl', overlayProps: { backgroundOpacity: 0.35, blur: 2 } },
      styles: { content: { backgroundColor: 'var(--surface)' }, header: { backgroundColor: 'var(--surface)' } },
    }),
  },
});

/**
 * Points Mantine's own variables (text, dimmed text, body, default-button colours) at the tokens, so every Mantine
 * component that reads them follows the violet look in both colour schemes.
 */
export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-text': 'var(--ink)',
    '--mantine-color-dimmed': 'var(--ink-dimmed)',
    '--mantine-color-body': 'var(--surface)',
    '--mantine-color-default': 'var(--surface)',
    '--mantine-color-default-hover': 'var(--accent-tint)',
    '--mantine-color-default-border': 'var(--hairline)',
    '--mantine-color-default-color': 'var(--ink)',
  },
  dark: {
    '--mantine-color-text': 'var(--ink)',
    '--mantine-color-dimmed': 'var(--ink-dimmed)',
    '--mantine-color-body': 'var(--surface)',
    '--mantine-color-default': 'var(--surface)',
    '--mantine-color-default-hover': 'var(--accent-tint)',
    '--mantine-color-default-border': 'var(--hairline)',
    '--mantine-color-default-color': 'var(--ink)',
  },
});
