export type Role = "ADMIN" | "ACCOUNTANT" | "MANAGER" | "STAFF";

export interface Branch {
  id: string;
  code: string;
  name: string;
}

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  branchId: string;
  branch: Branch;
}

export interface ProductBatch {
  batchId: string;
  batchCode: string;
  expiryDate: string | null;
  quantity: number;
}

export interface Product {
  id: string;
  sku: string;
  barcode?: string | null;
  name: string;
  category: string;
  unit: string;
  sellPrice: number;
  costPrice?: number;
  parentId?: string | null;
  conversionRate: number;
  minStock?: number;
  totalStock: number;
  batches: ProductBatch[];
}

export type GenderTitle = "ANH" | "CHI";

export interface CustomerPet {
  id: string;
  name: string;
  species: string;
  breed?: string | null;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  gender?: GenderTitle | null;
  points: number;
  pets?: CustomerPet[];
}

export type PaymentMethod = "CASH" | "VIETQR" | "BANK_TRANSFER" | "MPOS";
export type OrderStatus = "PENDING" | "PAID" | "CANCELLED";
export type OrderType = "RETAIL" | "SPA" | "HOTEL";

export interface Order {
  id: string;
  orderCode: string;
  orderType?: OrderType;
  totalAmount: number;
  discountAmount?: number;
  pointsUsed?: number;
  pointsEarned?: number;
  shippingFee: number;
  shippingProvider?: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: OrderStatus;
  vietQrUrl?: string | null;
  branchId: string;
  customerId?: string | null;
  customer?: { id: string; name: string; phone: string } | null;
  branch?: { id?: string; code: string; name: string };
  createdAt: string;
  paidAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  cancelledBy?: { id: string; fullName: string } | null;
  items?: Array<{
    id: string;
    quantity: number;
    unitPrice: number;
    costPrice?: number | null;
    product: { id?: string; name: string; sku: string; unit: string };
  }>;
  staff?: { id: string; fullName: string };
}

export type AttendanceType = "CHECK_IN" | "CHECK_OUT";

export interface AttendanceLog {
  id: string;
  userId: string;
  branchId: string;
  type: AttendanceType;
  checkInTime: string;
  ipAddress: string;
  isValidIp: boolean;
  deviceName?: string | null;
  note?: string | null;
  user: {
    id: string;
    username: string;
    fullName: string;
    role: Role;
    trustedDeviceName?: string | null;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
}

export type ExpirySeverity = "EXPIRED" | "CRITICAL_30" | "WARNING_60";

export interface ExpiryAlertItem {
  inventoryId: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  batchId: string;
  batchCode: string;
  expiryDate: string;
  daysRemaining: number;
  severity: ExpirySeverity;
  quantity: number;
  productId: string;
  sku: string;
  productName: string;
  category: string;
  unit: string;
}

export interface LowStockAlertItem {
  productId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  totalStock: number;
  minStock: number;
  shortageQty: number;
  severity: "OUT_OF_STOCK" | "LOW_STOCK";
}

export interface InventoryAlertsResponse {
  branchId: string | null;
  horizonDays: number;
  summary: {
    expiredCount: number;
    within30Count: number;
    within60Count: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  expiryAlerts: ExpiryAlertItem[];
  lowStockAlerts: LowStockAlertItem[];
}

export interface StocktakeCandidateBatch {
  batchId: string;
  batchCode: string;
  expiryDate: string | null;
  systemQty: number;
  product: {
    id: string;
    sku: string;
    name: string;
    category: string;
    unit: string;
  };
}

export interface StocktakeBatchesResponse {
  branchId: string;
  branches: Branch[];
  batches: StocktakeCandidateBatch[];
}

export interface StocktakeItemRecord {
  id: string;
  productId: string;
  batchId: string;
  systemQty: number;
  actualQty: number;
  diffQty: number;
  reason: string;
  product: {
    id: string;
    sku: string;
    name: string;
    unit: string;
  };
  batch: {
    id: string;
    batchCode: string;
    expiryDate: string | null;
  };
}

export interface StocktakeRecord {
  id: string;
  code: string;
  branchId: string;
  note: string;
  createdAt: string;
  branch: Branch;
  staff: {
    id: string;
    fullName: string;
    role: Role;
  };
  items: StocktakeItemRecord[];
}

// ==========================================
// PHASE 3: NHẬP KHO, ĐỔI/TRẢ HÀNG & AUDIT LOG
// ==========================================

export interface StockReceiptItemRecord {
  id: string;
  productId: string;
  batchId: string;
  batchCode: string;
  expiryDate: string | null;
  quantity: number;
  unitCost: number;
  product: {
    id: string;
    sku: string;
    name: string;
    unit: string;
  };
  batch: {
    id: string;
    batchCode: string;
    expiryDate: string | null;
  };
}

export interface StockReceiptRecord {
  id: string;
  code: string;
  branchId: string;
  supplierName?: string | null;
  note?: string | null;
  totalCost: number;
  createdAt: string;
  branch: Branch;
  staff: {
    id: string;
    fullName: string;
    role: Role;
  };
  items: StockReceiptItemRecord[];
}

export interface OrderReturnBatchOption {
  batchId: string;
  batchCode: string;
  expiryDate: string | null;
  currentBranchQty: number;
  wasDeductedInOrder: boolean;
}

export interface OrderReturnLookupItem {
  orderItemId: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  purchasedQty: number;
  returnedQty: number;
  returnableQty: number;
  unitPrice: number;
  suggestedBatchId: string | null;
  availableBatches: OrderReturnBatchOption[];
}

export interface OrderReturnLookupResponse {
  orderId: string;
  orderCode: string;
  createdAt: string;
  branch: Branch;
  staff: {
    id: string;
    fullName: string;
  };
  customer: {
    id: string;
    name: string;
    phone: string;
    points: number;
  } | null;
  paymentMethod: PaymentMethod;
  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  pointsUsed: number;
  pointsEarned: number;
  alreadyDiscountAllocated: number;
  alreadyRefundedAmount: number;
  alreadyPointsRefunded: number;
  alreadyPointsDeducted: number;
  items: OrderReturnLookupItem[];
  previousReturnsCount: number;
}

export interface OrderReturnItemRecord {
  id: string;
  productId: string;
  batchId: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  product: {
    id: string;
    sku: string;
    name: string;
    unit: string;
  };
  batch: {
    id: string;
    batchCode: string;
    expiryDate: string | null;
  };
}

export interface OrderReturnRecord {
  id: string;
  code: string;
  orderId: string;
  branchId: string;
  reason: string;
  refundMethod: PaymentMethod;
  grossAmount: number;
  discountAllocated: number;
  refundAmount: number;
  pointsRefunded: number;
  pointsDeducted: number;
  createdAt: string;
  order: {
    id: string;
    orderCode: string;
  };
  branch: Branch;
  staff: {
    id: string;
    fullName: string;
    role: Role;
  };
  approvedBy: {
    id: string;
    fullName: string;
    role: Role;
  };
  items: OrderReturnItemRecord[];
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  action: string;
  entity: string;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  user: {
    id: string;
    username: string;
    fullName: string;
    role: Role;
    branch?: {
      code: string;
      name: string;
    } | null;
  };
}

export interface AuditLogListResponse {
  items: AuditLogRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  filters: {
    actions: string[];
    entities: string[];
    users: Array<{
      id: string;
      username: string;
      fullName: string;
      role: Role;
    }>;
  };
}

// ==========================================
// PHASE 4: QUẢN TRỊ NHÂN SỰ & CHI NHÁNH
// ==========================================

export interface AdminBranch {
  id: string;
  code: string;
  name: string;
  address: string;
  allowedPublicIp: string | null;
  createdAt: string;
  _count: {
    users: number;
  };
}

export interface AdminUser {
  id: string;
  username: string;
  fullName: string;
  phone: string | null;
  role: Role;
  baseSalary: number;
  branchId: string | null;
  trustedDeviceId: string | null;
  trustedDeviceName: string | null;
  createdAt: string;
  branch: Branch | null;
}
