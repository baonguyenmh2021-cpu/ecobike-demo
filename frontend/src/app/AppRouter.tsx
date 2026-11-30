import { BrowserRouter, Route, Routes } from 'react-router-dom';
import SystemCheckPage from '../features/health/SystemCheckPage';
import LoginPage from '../features/auth/LoginPage';
import AccountPage from '../features/auth/AccountPage';
import ChangePasswordPage from '../features/auth/ChangePasswordPage';

export default function AppRouter() {
  return <BrowserRouter>
    <Routes>
      <Route path="/" element={<SystemCheckPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
    </Routes>
  </BrowserRouter>;
}
