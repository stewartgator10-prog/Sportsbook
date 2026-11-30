import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Room from './pages/Room.jsx';
import TV from './pages/TV.jsx';
import Rail from './pages/Rail.jsx';
import Profile from './pages/Profile.jsx';
import { ToastProvider } from './components/Toasts.jsx';
import { AuthProvider } from './lib/account.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ToastProvider>
      <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/me" element={<Profile />} />
          <Route path="/r/:code" element={<Room />} />
          <Route path="/r/:code/tv" element={<TV />} />
          <Route path="/r/:code/rail" element={<Rail />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  </React.StrictMode>,
);
