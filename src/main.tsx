import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { attachRomMLibraryProvider } from './nimi/library-provider';
import './index.css';

attachRomMLibraryProvider();

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
