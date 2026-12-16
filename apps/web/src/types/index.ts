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
  costPrice?: number; // Backend tuyệt đối không trả về nếu Role === 'STAFF'
  parentId?: string | null;
  conversionRate: number;
  totalStock: number;
  batches: ProductBatch[];
}

export type PaymentMethod = "CASH" | "VIETQR";
export type OrderStatus = "PENDING" | "PAID" | "CANCELLED";

export interface OrderItemInput {
  productId: string;
  quantity: number;
}

export interface Order {
  id: string;
  orderCode: string;
  totalAmount: number;
  shippingFee: number;
  shippingProvider?: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: OrderStatus;
  vietQrUrl?: string | null;
  branchId: string;
  branch?: { id?: string; code: string; name: string };
  createdAt: string;
  items?: Array<{
    id: string;
    quantity: number;
    unitPrice: number;
    product: { id?: string; name: string; sku: string; unit: string };
  }>;
  staff?: { id: string; fullName: string };
}

export interface AttendanceQrPayload {
  branchId: string;
  branchCode: string;
  branchName: string;
  qrToken: string;
  expiresInSeconds: number;
  expiresAt: string;
}

export interface AttendanceLog {
  id: string;
  userId: string;
  branchId: string;
  checkInTime: string;
  ipAddress: string;
  isValidIp: boolean;
  note?: string | null;
  user: {
    id: string;
    username: string;
    fullName: string;
    role: Role;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
}
