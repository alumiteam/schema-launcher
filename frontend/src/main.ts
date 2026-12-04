import './roboto.css';
import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import './material.css';

const app = mount(App, { target: document.getElementById('app')! });
export default app;
