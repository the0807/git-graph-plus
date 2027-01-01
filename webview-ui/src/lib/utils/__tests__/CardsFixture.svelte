<script lang="ts">
  import { followCards } from '../diagram-motion.svelte';

  let { ids, measure }: { ids: string[]; measure: () => void } = $props();
  let box: HTMLElement | undefined = $state();
  followCards(() => box, () => ids, () => measure());
</script>

<div bind:this={box}>{#each ids as id (id)}<div data-card={id}></div>{/each}</div>
