import { mount } from 'svelte';
// Before App, so a component's own rule wins over the shared one.
import './styles/icons.css';
import './styles/modal.css';
import App from './App.svelte';
import './styles/tokens.css';
import './styles/global.css';
import './styles/shared.css';
import './styles/motion.css';
import { initLocaleFromDocument } from './lib/i18n/index.svelte';
import { graphColorsStore } from './lib/stores/graph-colors.svelte';
import { followFontSize } from './lib/ui-scale.svelte';

initLocaleFromDocument();
followFontSize();
graphColorsStore.followTheme();

const app = mount(App, { target: document.getElementById('app')! });

export default app;
