// CookieBoard theme: Cookie design system (CookieRunner base), dark only.
// Token reference: CLAUDE.md and src/styles/global.css (--cb-* variables).
import {
    ActionIcon,
    Autocomplete,
    Badge,
    Button,
    Card,
    Checkbox,
    type CSSVariablesResolver,
    createTheme,
    Input,
    type MantineColorsTuple,
    Menu,
    Modal,
    Paper,
    Popover,
    SegmentedControl,
    Tabs,
    Textarea,
    TextInput,
    Tooltip,
    v8CssVariablesResolver,
} from "@mantine/core";

export const cookie = {
    background: "#0C0D11",
    backgroundElevated: "#101116",
    surface: "#15161B",
    surfaceHigh: "#1D1E24",
    hover: "#24252B",
    divider: "#29282A",
    caramel: "#DCA574",
    caramelDeep: "#A96E3F",
    caramelLight: "#F1C99D",
    text: "#F7F2EC",
    textSecondary: "#BDB5AB",
    textMuted: "#77736E",
    success: "#7FC79A",
    warning: "#E5AD63",
    error: "#E5484D",
} as const;

/** 10 shades around #DCA574 (index 5 is the brand caramel). */
export const caramel: MantineColorsTuple = [
    "#FBF3EA",
    "#F5E3CF",
    "#F1C99D",
    "#EBBA89",
    "#E3AE7E",
    "#DCA574",
    "#C68D5B",
    "#A96E3F",
    "#8A5630",
    "#6B4023",
];

/**
 * Mantine reads the dark palette by index: 0 text, 2 dimmed, 3 placeholder,
 * 4 borders, 5 hover, 6 default/inputs, 7 body. Body is remapped to the
 * Cookie background below.
 */
const dark: MantineColorsTuple = [
    cookie.text,
    "#DAD3CA",
    cookie.textSecondary,
    cookie.textMuted,
    cookie.divider,
    cookie.hover,
    cookie.surfaceHigh,
    cookie.surface,
    cookie.backgroundElevated,
    cookie.background,
];

export const cookieCssVariablesResolver: CSSVariablesResolver = (theme) => {
    const base = v8CssVariablesResolver(theme);
    return {
        ...base,
        dark: {
            ...base.dark,
            "--mantine-color-body": cookie.background,
            "--mantine-color-default": cookie.surfaceHigh,
            "--mantine-color-default-hover": cookie.hover,
            "--mantine-color-default-color": cookie.text,
            "--mantine-color-default-border": cookie.divider,
            "--mantine-color-bright": cookie.text,
            "--mantine-color-error": cookie.error,
            "--mantine-color-success": cookie.success,
            "--mantine-color-anchor": "var(--mantine-primary-color-4)",
        },
    };
};

const rem = (px: number) => `${px / 16}rem`;

export function createCookieTheme({
    primaryColor,
    spellCheck,
}: {
    primaryColor: string;
    spellCheck: boolean;
}) {
    return createTheme({
        primaryColor,
        primaryShade: { light: 6, dark: 5 },
        autoContrast: true,
        luminanceThreshold: 0.35,
        black: cookie.background,
        colors: { caramel, dark },
        fontFamily:
            "Outfit, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        headings: { fontFamily: "Outfit, sans-serif", fontWeight: "700" },
        defaultRadius: "xs",
        radius: {
            xs: rem(10),
            sm: rem(14),
            md: rem(20),
            lg: rem(28),
            xl: rem(999),
        },
        spacing: {
            xs: rem(8),
            sm: rem(12),
            md: rem(16),
            lg: rem(24),
            xl: rem(32),
        },
        shadows: {
            xs: "0 1px 2px rgba(5, 3, 2, 0.30)",
            sm: "0 4px 10px rgba(5, 3, 2, 0.28)",
            md: "0 12px 20px rgba(5, 3, 2, 0.34)",
            lg: "0 16px 32px rgba(5, 3, 2, 0.38)",
            xl: "0 24px 48px rgba(5, 3, 2, 0.42)",
        },
        components: {
            ActionIcon: ActionIcon.extend({
                defaultProps: { variant: "transparent", color: "gray" },
            }),
            Button: Button.extend({
                defaultProps: { radius: "xl" },
                styles: { label: { fontWeight: 600 } },
            }),
            Badge: Badge.extend({ defaultProps: { radius: "xl" } }),
            Card: Card.extend({
                defaultProps: { radius: "md", withBorder: true },
                styles: {
                    root: {
                        backgroundColor: "var(--cb-surface)",
                        borderColor: "var(--cb-divider)",
                    },
                },
            }),
            Paper: Paper.extend({ defaultProps: { radius: "md" } }),
            Checkbox: Checkbox.extend({ defaultProps: { radius: rem(6) } }),
            Input: Input.extend({
                defaultProps: {
                    radius: "sm",
                    // @ts-expect-error - Solve mantine input type check
                    spellCheck,
                },
            }),
            TextInput: TextInput.extend({ defaultProps: { spellCheck, radius: "sm" } }),
            Autocomplete: Autocomplete.extend({ defaultProps: { spellCheck, radius: "sm" } }),
            Textarea: Textarea.extend({ defaultProps: { spellCheck, radius: "sm" } }),
            SegmentedControl: SegmentedControl.extend({
                defaultProps: { radius: "xl" },
                styles: { root: { backgroundColor: "var(--cb-surface-high)" } },
            }),
            Tabs: Tabs.extend({ defaultProps: { radius: "xs" } }),
            Menu: Menu.extend({ defaultProps: { radius: "sm", shadow: "md" } }),
            Popover: Popover.extend({ defaultProps: { radius: "sm", shadow: "md" } }),
            Modal: Modal.extend({ defaultProps: { radius: "lg" } }),
            Tooltip: Tooltip.extend({
                defaultProps: { radius: "xs" },
                styles: {
                    tooltip: {
                        backgroundColor: "var(--cb-surface-high)",
                        color: "var(--cb-text)",
                        border: "1px solid var(--cb-divider)",
                    },
                },
            }),
        },
    });
}
