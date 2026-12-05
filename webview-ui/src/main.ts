import { mount } from 'svelte';
import App from './App.svelte';
import './styles/global.css';
import { initLocaleFromDocument } from './lib/i18n/index.svelte';

initLocaleFromDocument();

const app = mount(App, { target: document.getElementById('app')! });

export default app;
