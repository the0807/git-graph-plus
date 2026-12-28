<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { TagClash, TagReplacement } from '../../../../src/git/types';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ALL_REMOTES, remoteOptionsWithAll } from '../../lib/remote-address';
  import { requestTagClashes } from '../../lib/fetch-flow';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { tagReplacements } from '../../lib/tag-clash';
  import TagClashList from './TagClashList.svelte';

  interface Props {
    remotes: Array<{ name: string }>;
    initialRemote: string;
    /** The tags of the only remote that differ, when that is already known. */
    initialClashes?: TagClash[];
    onClose: () => void;
    onFetch: (remote: string | undefined, clashes: TagClash[] | null, replaceTags: TagReplacement[]) => void;
  }

  let { remotes, initialRemote, initialClashes, onClose, onFetch }: Props = $props();
  let selected = $state(untrack(() => (remotes.length > 1 && defaultsStore.current.fetch.allRemotes ? ALL_REMOTES : initialRemote)));

  const target = $derived(selected === ALL_REMOTES ? undefined : selected);

  /** The tags that differ from the remote's; null when it couldn't be read,
   *  undefined while it is being asked. */
  let clashes = $state.raw<TagClash[] | null | undefined>(untrack(() => initialClashes));
  /** The remote whose tag each picked one becomes, by tag name. */
  const picked = new SvelteMap<string, string>();
  /** Fetch was pressed while the tags were being asked. */
  let waiting = $state(false);
  $effect(() => {
    if (initialClashes) return;
    clashes = undefined;
    waiting = false;
    picked.clear();
    const request = requestTagClashes(target);
    request.promise.then(answer => { show(answer.clashes); }, () => { show(null); });
    return request.cancel;
  });

  const replaceTags = $derived(tagReplacements(clashes ?? [], picked));

  /** Tags that differ are for the user to see first, also after Fetch. */
  function show(found: TagClash[] | null) {
    clashes = found;
    if (waiting && !found?.length) onFetch(target, found, []);
    waiting = false;
  }

  function submit() {
    if (clashes === undefined) waiting = true;
    else onFetch(target, clashes, replaceTags);
  }
</script>

<Modal title={t('fetch.title')} {onClose} wide={!!clashes?.length}>
  <p class="modal-desc">{t('fetch.desc')}</p>
  {#if remotes.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label" id="fetch-remote-label">{t('fetch.remote')}</div>
      <ColorSelect labelledby="fetch-remote-label"
        options={remoteOptionsWithAll(remotes.map(r => r.name))}
        value={selected}
        onChange={(v) => { selected = v; }}
        showDot={false}
      />
    </div>
  {/if}
  {#if clashes?.length}
    <TagClashList {clashes} {picked} />
  {/if}
  <div class="form-actions">
    <!-- The outer one stays, for screen readers to say what it comes to hold. -->
    <div class="modal-status" role="status">
      {#key clashes === undefined}
        <div class={['modal-status', clashes === undefined ? 'motion-wait' : 'motion-content']} class:is-warning={clashes?.length} class:is-success={clashes?.length === 0}>
          {#if clashes === undefined}
            <span class="spinner"></span>
            <span>{t('fetch.checkingTags')}</span>
          {:else if clashes === null}
            <i class="codicon codicon-question"></i>
            <span>{t('fetch.tagsUnknown')}</span>
          {:else if replaceTags.length > 0}
            <i class="codicon codicon-warning"></i>
            <span>{replaceTags.length === 1 ? t('fetch.tagsReplacedOne') : t('fetch.tagsReplaced', { count: String(replaceTags.length) })}</span>
          {:else if clashes.length > 0}
            <i class="codicon codicon-warning"></i>
            <span>{clashes.length === 1 ? t('fetch.tagsDifferOne') : t('fetch.tagsDiffer', { count: String(clashes.length) })}</span>
          {:else}
            <i class="codicon codicon-check modal-status-check"></i>
            <span>{t('fetch.tagsSame')}</span>
          {/if}
        </div>
      {/key}
    </div>
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class={replaceTags.length > 0 ? 'danger-btn' : 'primary'} disabled={waiting} onclick={submit}>{t('fetch.fetch')}</button>
  </div>
</Modal>
