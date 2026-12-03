import './styles/main.css';
import { startApp } from './app/app.js';

const root = document.getElementById('app');

startApp(root).catch((error) => {
  // Last-resort message: plain text only, no translations, since startup itself failed.
  root.textContent = `Failed to start the application: ${error.message}`;
  console.error(error);
});
