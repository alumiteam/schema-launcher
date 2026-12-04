import './roboto.css';
import './app.css';
import './material.css';
import { mount } from 'svelte';
import WidgetStudioWindow from './lib/WidgetStudioWindow.svelte';

const app = mount(WidgetStudioWindow, {
  target: document.getElementById('app')!,
});

export default app;
