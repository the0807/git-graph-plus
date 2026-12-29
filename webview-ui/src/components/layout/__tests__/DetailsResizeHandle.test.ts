import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { BOTTOM_PANEL_DEFAULT_RATIO, uiStore } from '../../../lib/stores/ui.svelte';
import DetailsResizeHandle from '../DetailsResizeHandle.svelte';

describe('DetailsResizeHandle', () => {
  afterEach(() => { uiStore.bottomPanelRatio = BOTTOM_PANEL_DEFAULT_RATIO; });

  it('goes back to the default height on a double click', async () => {
    uiStore.bottomPanelRatio = 0.3;
    const { getByRole } = render(DetailsResizeHandle, { resizing: false });
    await fireEvent.dblClick(getByRole('separator'));
    expect(uiStore.bottomPanelRatio).toBe(BOTTOM_PANEL_DEFAULT_RATIO);
  });
});
