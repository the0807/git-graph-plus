<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { t } from '../../lib/i18n/index.svelte';
  import type { SignatureStatus } from '../../lib/types';

  // What a commit's signature turned out to be, in the graph and the details.
  // In circles, unlike the check mark of a pipeline. Where it stands sets its
  // size and place.

  interface Props {
    status: Exclude<SignatureStatus, 'none'>;
  }

  let { status }: Props = $props();

  const LOOKS = {
    good: { icon: 'pass', label: 'signature.verified' },
    unverified: { icon: 'question', label: 'signature.unverified' },
    bad: { icon: 'error', label: 'signature.bad' },
  } as const;

  const label = $derived(t(LOOKS[status].label));
</script>

<i class="codicon codicon-{LOOKS[status].icon} sig-icon sig-icon-{status}" in:arrivalFade role="img" aria-label={label} use:tooltip={label}></i>

<style>
  .sig-icon { flex-shrink: 0; }
  .sig-icon-good { color: var(--status-success); }
  .sig-icon-unverified { color: var(--status-warning); }
  .sig-icon-bad { color: var(--status-danger); }
</style>
