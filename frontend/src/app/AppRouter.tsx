import { BrowserRouter, Route, Routes } from 'react-router-dom';
import SystemCheckPage from '../features/health/SystemCheckPage';
import LoginPage from '../features/auth/LoginPage';
import AccountPage from '../features/auth/AccountPage';
import ChangePasswordPage from '../features/auth/ChangePasswordPage';
import ProductListPage from '../features/products/ProductListPage';
import ProductDetailPage from '../features/products/ProductDetailPage';
import StoreHomePage from '../features/products/StoreHomePage';

export default function AppRouter() {
  return <BrowserRouter>
    <Routes>
      <Route path="/" element={<StoreHomePage />} />
      <Route path="/system-check" element={<SystemCheckPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/products" element={<ProductListPage />} />
      <Route path="/products/:sku" element={<ProductDetailPage />} />
    </Routes>
  </BrowserRouter>;
}
