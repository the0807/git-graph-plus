import { i18n } from '../i18n/index.svelte';

/** A number as the language of the UI writes it (1,240). */
export const fmtCount = (n: number): string => n.toLocaleString(i18n.locale);
