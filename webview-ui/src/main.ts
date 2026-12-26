import { mount } from 'svelte';
// Before App, so a component's own rule wins over the shared one.
import './styles/modal.css';
import App from './App.svelte';
import './styles/global.css';
import './styles/shared.css';
import './styles/motion.css';
import { initLocaleFromDocument } from './lib/i18n/index.svelte';

initLocaleFromDocument();

const app = mount(App, { target: document.getElementById('app')! });

export default app;
