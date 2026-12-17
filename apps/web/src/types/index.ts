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
  customerId?: string | null;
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
