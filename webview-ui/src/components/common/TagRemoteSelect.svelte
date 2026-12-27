<script lang="ts">
  import ColorSelect from './ColorSelect.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { remoteOptions, remoteOptionsWithAll } from '../../lib/remote-address';
  import type { TagRemoteChoice } from '../../lib/tag-remote-choice.svelte';

  interface Props {
    choice: TagRemoteChoice;
    /** Offer every remote at once. */
    all?: boolean;
  }

  let { choice, all = true }: Props = $props();
</script>

<!-- With a single remote there is nothing to pick. -->
{#if choice.names.length > 1}
  <div class="modal-form-group">
    <div class="modal-field-label" id="push-remote-label">{t('push.remote')}</div>
    <ColorSelect labelledby="push-remote-label"
      options={all ? remoteOptionsWithAll(choice.names) : remoteOptions(choice.names)}
      value={choice.value}
      onChange={(v) => { choice.pick(v); }}
      showDot={false}
    />
  </div>
{/if}
