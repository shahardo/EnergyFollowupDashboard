import {
  Button,
  Combobox,
  createTheme,
  Menu,
  Modal,
  NumberInput,
  Paper,
  Popover,
  Select,
  Slider,
  type CSSVariablesResolver,
  type MantineColorsTuple,
  type MantineThemeOverride,
} from '@mantine/core';
import sliderClasses from '../components/controls/Slider.module.css';
import buttonClasses from './button.module.css';
import type { Look } from './look';

/** The flat accent: a deep teal. Index 6 is the filled shade (#0f6e6e); the light shades are tints of it. */
const flatAccent: MantineColorsTuple = [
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

/** The violet accent. Index 6 is the filled shade in the light scheme (#6a4ce0), 5 in the dark one (#9b7dff). */
const violetAccent: MantineColorsTuple = [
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

/** What the two looks share: font, primary colour, headings, and one style for all the sliders. */
const common = {
  fontFamily: '"Heebo Variable", system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  primaryColor: 'accent',
  primaryShade: { light: 6, dark: 5 },
  headings: { fontWeight: '600', sizes: { h1: { fontWeight: '600' } } },
} satisfies MantineThemeOverride;

/** The flat look's card elevation (cards only; the value lives in `tokens.css`, per colour scheme). */
const FLAT_CARD_SHADOW = '0 1px 2px rgba(31, 42, 51, 0.05), 0 4px 16px rgba(31, 42, 51, 0.04)';

/** The flat Mantine theme ("Paper & Ink"): a teal accent, small radii, one soft card shadow, plain buttons. */
const flatTheme = createTheme({
  ...common,
  colors: { accent: flatAccent },
  defaultRadius: 'md',
  radius: { xs: '4px', sm: '6px', md: '8px', lg: '10px', xl: '16px' },
  shadows: { xs: FLAT_CARD_SHADOW, sm: FLAT_CARD_SHADOW, md: FLAT_CARD_SHADOW },
  black: '#1f2a33',
  components: {
    Slider: Slider.extend({ classNames: sliderClasses }),
    NumberInput: NumberInput.extend({ styles: { input: { textAlign: 'right' } } }),
    Paper: Paper.extend({
      styles: { root: { backgroundColor: 'var(--surface)', borderColor: 'var(--hairline)' } },
    }),
    Button: Button.extend({ defaultProps: { fw: 500 } }),
    Select: Select.extend({ styles: { input: { borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)' } } }),
    Modal: Modal.extend({
      defaultProps: { radius: 'lg', overlayProps: { backgroundOpacity: 0.35, blur: 2 } },
      styles: { content: { backgroundColor: 'var(--surface)' }, header: { backgroundColor: 'var(--surface)' } },
    }),
  },
});

/** One soft raised elevation, used by the violet cards only (the value lives in `tokens.css`, per colour scheme). */
const CARD_SHADOW = 'var(--shadow-card)';

/** A popup's border and shadow (the same small shadow as the buttons). */
const popup = { dropdown: { boxShadow: 'var(--shadow-popup)', borderColor: 'var(--hairline)' } };

/** The violet Mantine theme ("Soft Violet"): a violet accent, round corners, raised cards, mint pill buttons, shadowed popups. */
const violetTheme = createTheme({
  ...common,
  colors: { accent: violetAccent },
  defaultRadius: 'sm',
  radius: { xs: '4px', sm: '10px', md: '16px', lg: '20px', xl: '24px' },
  shadows: { xs: CARD_SHADOW, sm: CARD_SHADOW, md: CARD_SHADOW },
  black: '#2b2754',
  components: {
    Slider: Slider.extend({ classNames: sliderClasses }),
    NumberInput: NumberInput.extend({ styles: { input: { textAlign: 'right' } } }),
    Paper: Paper.extend({
      styles: {
        root: { backgroundColor: 'var(--surface)', borderColor: 'var(--hairline)', boxShadow: 'var(--shadow-card)' },
      },
    }),
    Button: Button.extend({ defaultProps: { fw: 500, radius: 'xl' }, classNames: buttonClasses }),
    Select: Select.extend({
      styles: {
        input: { borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)', boxShadow: 'var(--shadow-button)' },
        ...popup,
      },
    }),
    Popover: Popover.extend({ styles: popup }),
    Menu: Menu.extend({ styles: popup }),
    Combobox: Combobox.extend({ styles: popup }),
    Modal: Modal.extend({
      defaultProps: { radius: 'xl', overlayProps: { backgroundOpacity: 0.35, blur: 2 } },
      styles: { content: { backgroundColor: 'var(--surface)' }, header: { backgroundColor: 'var(--surface)' } },
    }),
  },
});

/** The Mantine theme of a look. */
export const themeFor = (look: Look) => (look === 'violet' ? violetTheme : flatTheme);

/** Mantine's own variables (text, dimmed text, body, default-button colours) pointed at the tokens, for both colour schemes. */
const tokenVariables = {
  '--mantine-color-text': 'var(--ink)',
  '--mantine-color-dimmed': 'var(--ink-dimmed)',
  '--mantine-color-body': 'var(--surface)',
  '--mantine-color-default': 'var(--surface)',
  '--mantine-color-default-hover': 'var(--accent-tint)',
  '--mantine-color-default-border': 'var(--hairline)',
  '--mantine-color-default-color': 'var(--ink)',
};

/** The violet look points every Mantine component that reads those variables at the tokens; the flat look keeps Mantine's own. */
const violetResolver: CSSVariablesResolver = () => ({ variables: {}, light: tokenVariables, dark: tokenVariables });
const flatResolver: CSSVariablesResolver = () => ({ variables: {}, light: {}, dark: {} });

/** The CSS-variables resolver of a look, passed to `MantineProvider`. */
export const resolverFor = (look: Look): CSSVariablesResolver => (look === 'violet' ? violetResolver : flatResolver);
