
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";

import { AuthProvider } from "./context/AuthProvider";
import { SidebarProvider } from "./context/SidebarProvider";

import Protected from "./components/Protected";
import Navbar from "./components/Navbar";
import AppLayout from "./components/AppLayout";

import Register from "./pages/Register";
import Security from "./pages/Security";
import VerifyEmail from "./pages/VerifyEmail";
import Login from "./pages/Login";
import Transfers from "./pages/Transfers";
import Admin from "./pages/Admin";
import { useAuth } from "./context/auth-context";

import "./App.css";

// Панель аналитика доступна только роли admin (на сервере — requireRole)
function AdminOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "admin") {
    return <Navigate to="/transfers" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
  <BrowserRouter>
    <AuthProvider>
    <SidebarProvider>
      <div className="site-container">
        <Navbar />

        <div className="site-content">
          <Routes>
            <Route
              path="/"
              element={<Navigate to="/register" replace />}
            />

            <Route
              path="/register"
              element={<Register />}
            />

            <Route
              path="/verify-email"
              element={<VerifyEmail />}
            />

            <Route
              path="/login"
              element={<Login />}
            />

            <Route
              path="/security"
              element={
                <Protected>
                  <AppLayout>
                    <Security />
                  </AppLayout>
                </Protected>
              }
            />

            <Route
              path="/transfers"
              element={
                <Protected>
                  <AppLayout>
                    <Transfers />
                  </AppLayout>
                </Protected>
              }
            />

            <Route
              path="/admin"
              element={
                <Protected>
                  <AdminOnly>
                    <AppLayout>
                      <Admin />
                    </AppLayout>
                  </AdminOnly>
                </Protected>
              }
            />

            <Route
              path="*"
              element={<Navigate to="/register" replace />}
            />
          </Routes>
        </div>
      </div>
    </SidebarProvider>
    </AuthProvider>
  </BrowserRouter>
);
}
