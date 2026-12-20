import { isKnownFlowType } from '../../../src/git/flow-workflows';
import { t } from './i18n/index.svelte';

// The wording for a flow type: its own for the usual ones, and one that takes
// the name for a type the repository defines itself.

export function flowTypeName(type: string): string {
  return isKnownFlowType(type) ? t(`flow.init.${type}`) : type;
}

export function flowStartTitle(type: string): string {
  return isKnownFlowType(type) ? t(`flow.start.${type}.title`) : t('flow.start.other.title', { type });
}

export function flowStartDesc(type: string, base: string): string {
  return isKnownFlowType(type) ? t(`flow.start.${type}.desc`, { base }) : t('flow.start.other.desc', { type, base });
}

export function flowFinishTitle(type: string): string {
  // A support branch is never finished.
  return isKnownFlowType(type) && type !== 'support'
    ? t(`flow.finish.${type}.title`)
    : t('flow.finish.other.title', { type });
}
