import { api, unwrap } from "../lib/api";

export interface PetProfile {
  id: string;
  customerId: string;
  name: string;
  species: string;
  breed: string | null;
  weight: number | null;
  birthDate: string | null;
  note: string | null;
}

export interface CustomerListItem {
  id: string;
  phone: string;
  name: string;
  gender: "ANH" | "CHI";
  points: number;
  tags: string[];
  note: string | null;
  createdAt: string;
  petsCount: number;
  ordersCount: number;
  totalSpent: number;
  pets: Array<{
    id: string;
    name: string;
    species: string;
    breed: string | null;
    weight: number | null;
  }>;
}

export interface CustomerDetail {
  id: string;
  phone: string;
  name: string;
  gender: "ANH" | "CHI";
  points: number;
  tags: string[];
  note: string | null;
  totalSpent: number;
  pets: PetProfile[];
  orders: Array<{
    id: string;
    orderCode?: string;
    totalAmount: number;
    paymentMethod: string;
    status: string;
    createdAt: string;
    branch?: { code: string; name: string };
    items: Array<{
      id: string;
      quantity: number;
      unitPrice: number;
      product?: { name: string; sku: string };
    }>;
  }>;
}

export interface DepositQrResponse {
  refCode: string;
  customerName: string;
  phone: string;
  amount: number;
  description: string;
  vietQrUrl: string;
}

export interface SpaOverdueReminder {
  petId: string;
  petName: string;
  species: string;
  breed: string | null;
  weight: number | null;
  customer: {
    id: string;
    name: string;
    phone: string;
    gender: "ANH" | "CHI";
    points: number;
    tags: string[];
  };
  branch: { id: string; code: string; name: string };
  lastServiceName: string;
  lastVisitAt: string;
  daysSinceLastVisit: number;
}

export interface SpaUpcomingReminder {
  id: string;
  code: string;
  scheduledAt: string;
  branch: { id: string; code: string; name: string };
  customer: {
    id: string;
    name: string;
    phone: string;
    gender: "ANH" | "CHI";
    points: number;
  };
  pet: {
    id: string;
    name: string;
    species: string;
    breed: string | null;
    weight: number | null;
  };
  service: { id: string; code: string; name: string };
}

export interface SpaRemindersResponse {
  daysSince: number;
  upcomingDays: number;
  overduePets: SpaOverdueReminder[];
  upcomingAppointments: SpaUpcomingReminder[];
}

export const customersCrmApi = {
  list: async (params: {
    search?: string;
    tag?: string;
    page?: number;
    limit?: number;
  }) => {
    const res = await api.get("/customers", { params });
    return unwrap<{
      items: CustomerListItem[];
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
      };
    }>(res.data);
  },

  createCustomer: async (payload: {
    phone: string;
    name: string;
    gender: "ANH" | "CHI";
  }) => {
    const res = await api.post("/customers", payload);
    return unwrap<CustomerListItem>(res.data);
  },

  getDetail: async (id: string) => {
    const res = await api.get(`/customers/${id}`);
    return unwrap<CustomerDetail>(res.data);
  },

  updateCustomer: async (
    id: string,
    payload: {
      name?: string;
      gender?: "ANH" | "CHI";
      tags?: string[];
      note?: string | null;
    },
  ) => {
    const res = await api.patch(`/customers/${id}`, payload);
    return unwrap<CustomerDetail>(res.data);
  },

  addPet: async (
    customerId: string,
    payload: {
      name: string;
      species: string;
      breed?: string;
      weight?: number;
      note?: string;
    },
  ) => {
    const res = await api.post(`/customers/${customerId}/pets`, payload);
    return unwrap<PetProfile>(res.data);
  },

  updatePet: async (
    petId: string,
    payload: {
      name?: string;
      species?: string;
      breed?: string | null;
      weight?: number | null;
      note?: string | null;
    },
  ) => {
    const res = await api.patch(`/customers/pets/${petId}`, payload);
    return unwrap<PetProfile>(res.data);
  },

  deletePet: async (petId: string) => {
    const res = await api.delete(`/customers/pets/${petId}`);
    return unwrap<{ deleted: boolean }>(res.data);
  },

  createDepositQr: async (
    customerId: string,
    payload: { amount: number; note?: string },
  ) => {
    const res = await api.post(`/customers/${customerId}/deposit-qr`, payload);
    return unwrap<DepositQrResponse>(res.data);
  },

  getSpaReminders: async (params?: {
    branchId?: string;
    daysSince?: number;
    upcomingDays?: number;
  }) => {
    const res = await api.get("/customers/spa-reminders", { params });
    return unwrap<SpaRemindersResponse>(res.data);
  },
};
