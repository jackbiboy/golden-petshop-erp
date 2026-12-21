import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { ToastProvider } from "@/components/ui/Toast";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { SocketProvider } from "@/contexts/SocketContext";
import { ErpLayout } from "@/components/layout/ErpLayout";
import { LoginPage } from "@/pages/LoginPage";
import { PosPage } from "@/pages/PosPage";
import { InventoryPage } from "@/pages/InventoryPage";
import { AttendancePage } from "@/pages/AttendancePage";
import { DashboardPage } from "@/pages/DashboardPage";
import { PayrollPage } from "@/pages/PayrollPage";
import { CustomersPage } from "@/pages/CustomersPage";
import SpaPage from "@/pages/SpaPage";
import HotelPage from "@/pages/HotelPage";
import { AuditLogsPage } from "@/pages/AuditLogsPage";

function ProtectedRoute() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-cream-50 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-amber-600" />
        <p className="text-sm text-espresso-500">
          Đang khôi phục phiên làm việc...
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <ErpLayout />;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <SocketProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<ProtectedRoute />}>
                <Route path="/pos" element={<PosPage />} />
                <Route path="/inventory" element={<InventoryPage />} />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/payroll" element={<PayrollPage />} />
                <Route path="/customers" element={<CustomersPage />} />
                <Route path="/spa" element={<SpaPage />} />
                <Route path="/hotel" element={<HotelPage />} />
                <Route path="/audit-logs" element={<AuditLogsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/pos" replace />} />
            </Routes>
          </BrowserRouter>
        </SocketProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
