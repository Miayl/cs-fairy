import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

const target = document.getElementById('app');

if (!target) {
  throw new Error('App-Container #app wurde nicht gefunden.');
}

mount(App, { target });
