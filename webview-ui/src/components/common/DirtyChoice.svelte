<script lang="ts">
  import ModalWarning from './ModalWarning.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import type { LocalChangesChoice } from '../../../../src/utils/modal-defaults';

  interface Props {
    value: LocalChangesChoice;
    onChange: (v: LocalChangesChoice) => void;
    name: string;
    /** Offer carrying the changes over (`checkout --merge`) too: a checkout
     *  can, a rebase or reset can't. */
    allowKeep?: boolean;
  }

  let { value, onChange, name, allowKeep = false }: Props = $props();
</script>

<div class="modal-form-group">
  <div class="modal-field-label">{t('checkout.localChanges')}</div>
  {#if allowKeep}
    <label class="modal-radio">
      <input type="radio" {name} value="keep" checked={value === 'keep'} onchange={() => onChange('keep')} />
      <span>{t('checkout.keepChanges')}</span>
    </label>
  {/if}
  <label class="modal-radio">
    <input type="radio" {name} value="stash" checked={value === 'stash'} onchange={() => onChange('stash')} />
    <span>{t('checkout.stash')}</span>
  </label>
  <label class="modal-radio">
    <input type="radio" {name} value="discard" checked={value === 'discard'} onchange={() => onChange('discard')} />
    <span>{t('checkout.discardAll')}</span>
  </label>
</div>
{#if value === 'discard'}
  <ModalWarning html={tHtml('checkout.discardWarning')} />
{/if}
