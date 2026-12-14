import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { SocketProvider } from './context/SocketContext.jsx';
import AuthProfilePage from './pages/AuthProfilePage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import WarRoomPage from './pages/WarRoomPage.jsx';
import AdminVenueStudioPage from './pages/AdminVenueStudioPage.jsx';

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/auth" element={<AuthProfilePage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/trips/:tripId" element={<WarRoomPage />} />
            <Route path="/admin/venues" element={<AdminVenueStudioPage />} />
            <Route path="*" element={<Navigate to="/auth" replace />} />
          </Routes>
        </BrowserRouter>
      </SocketProvider>
    </AuthProvider>
  );
}