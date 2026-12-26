import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { ToastProvider } from "@/components/ui/Toast";
import { AuthProvider } from "@/contexts/AuthContext";
import { useAuth } from "@/contexts/auth-context";
import { SocketProvider } from "@/contexts/SocketContext";
import { ErpLayout } from "@/components/layout/ErpLayout";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { API_REST_BASE } from "@/lib/api";
import { startKeepAliveHeartbeat } from "@/lib/serverWakeup";
import { ServerWakeupOverlay } from "@/components/ui/ServerWakeupOverlay";

const LoginPage = lazy(() =>
  import("@/pages/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const PosPage = lazy(() =>
  import("@/pages/PosPage").then((m) => ({ default: m.PosPage })),
);
const InventoryPage = lazy(() =>
  import("@/pages/InventoryPage").then((m) => ({ default: m.InventoryPage })),
);
const AttendancePage = lazy(() =>
  import("@/pages/AttendancePage").then((m) => ({ default: m.AttendancePage })),
);
const DashboardPage = lazy(() =>
  import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const PayrollPage = lazy(() =>
  import("@/pages/PayrollPage").then((m) => ({ default: m.PayrollPage })),
);
const CustomersPage = lazy(() =>
  import("@/pages/CustomersPage").then((m) => ({ default: m.CustomersPage })),
);
const SpaPage = lazy(() => import("@/pages/SpaPage"));
const HotelPage = lazy(() => import("@/pages/HotelPage"));
const AuditLogsPage = lazy(() =>
  import("@/pages/AuditLogsPage").then((m) => ({ default: m.AuditLogsPage })),
);
const AdminPage = lazy(() =>
  import("@/pages/AdminPage").then((m) => ({ default: m.AdminPage })),
);
const ShiftsPage = lazy(() =>
  import("@/pages/ShiftsPage").then((m) => ({ default: m.ShiftsPage })),
);
const OrdersPage = lazy(() =>
  import("@/pages/OrdersPage").then((m) => ({ default: m.OrdersPage })),
);
function RouteLoadingFallback() {
  return (
    <div className="min-h-[60vh] bg-cream-50 flex flex-col items-center justify-center gap-3">
      <Loader2 className="w-7 h-7 animate-spin text-amber-600" />
      <p className="text-xs font-medium text-espresso-500">
        Đang tải phân hệ...
      </p>
    </div>
  );
}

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
  useEffect(() => {
    return startKeepAliveHeartbeat(API_REST_BASE);
  }, []);

  return (
    <ToastProvider>
      <ErrorBoundary>
        <AuthProvider>
          <SocketProvider>
            <BrowserRouter>
              <Suspense fallback={<RouteLoadingFallback />}>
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
                    <Route path="/admin" element={<AdminPage />} />
                    <Route path="/shifts" element={<ShiftsPage />} />
                    <Route path="/orders" element={<OrdersPage />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/pos" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
            <ServerWakeupOverlay />
          </SocketProvider>
        </AuthProvider>
      </ErrorBoundary>
    </ToastProvider>
  );
}

export default App;
