export type SpaStatus =
  | "BOOKED"
  | "CHECKED_IN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "PAID"
  | "CANCELLED";

export type HotelRoomType =
  | "STANDARD_DOG"
  | "VIP_DOG"
  | "STANDARD_CAT"
  | "VIP_CAT";

export type HotelBookingStatus =
  | "RESERVED"
  | "CHECKED_IN"
  | "CHECKED_OUT"
  | "CANCELLED";

export type HotelCareLogType =
  | "FEEDING"
  | "POTTY"
  | "PLAY"
  | "HEALTH_CHECK"
  | "MEDICATION";

export type PaymentMethod = "CASH" | "VIETQR" | "BANK_TRANSFER" | "MPOS";

export interface BranchItem {
  id: string;
  code: string;
  name: string;
}

export interface GroomerItem {
  id: string;
  fullName: string;
  username: string;
  role: string;
  branchId: string | null;
}

export interface PetSummary {
  id: string;
  name: string;
  species: string;
  breed?: string | null;
  weight?: number | null;
  note?: string | null;
}

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  gender: string;
  points?: number;
  pets?: PetSummary[];
}

export interface SpaServiceTier {
  id: string;
  species: string;
  minWeight: number;
  maxWeight: number;
  price: number;
}

export interface SpaServiceItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  durationMinutes: number;
  tiers: SpaServiceTier[];
}

export interface SpaAppointmentItem {
  id: string;
  code: string;
  branchId: string;
  customerId: string;
  petId: string;
  serviceId: string;
  groomerId?: string | null;
  scheduledAt: string;
  checkedInAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  petWeightSnapshot: number;
  servicePrice: number;
  extraFee: number;
  discountAmount: number;
  depositAmount: number;
  depositPaid: boolean;
  totalAmount: number;
  status: SpaStatus;
  note?: string | null;
  branch: BranchItem;
  customer: CustomerSummary;
  pet: PetSummary;
  service: {
    id: string;
    code: string;
    name: string;
    durationMinutes: number;
  };
  groomer?: { id: string; fullName: string } | null;
  order?: {
    id: string;
    orderCode: string;
    paymentStatus: string;
    paymentMethod: PaymentMethod;
  } | null;
}

export interface SpaMetaResponse {
  services: SpaServiceItem[];
  branches: BranchItem[];
  groomers: GroomerItem[];
}

export interface SpaAvailabilityResponse {
  available: boolean;
  overlappingCount: number;
  maxSlots: number;
  busyGroomerIds: string[];
  estimatedPrice: number | null;
}

export interface HotelCareLogItem {
  id: string;
  bookingId: string;
  logType: HotelCareLogType;
  content: string;
  loggedAt: string;
  staff: { id: string; fullName: string };
}

export interface HotelBookingItem {
  id: string;
  code: string;
  branchId: string;
  roomId: string;
  customerId: string;
  petId: string;
  checkInDate: string;
  expectedCheckOutDate: string;
  actualCheckOutDate?: string | null;
  pricePerNightSnapshot: number;
  depositAmount: number;
  depositPaid: boolean;
  extraFee: number;
  totalAmount: number;
  status: HotelBookingStatus;
  feedingInstruction?: string | null;
  belongings?: string | null;
  note?: string | null;
  customer: CustomerSummary;
  pet: PetSummary;
  staff?: { id: string; fullName: string } | null;
  careLogs: HotelCareLogItem[];
}

export interface HotelRoomItem {
  id: string;
  branchId: string;
  code: string;
  name: string;
  roomType: HotelRoomType;
  species: string;
  maxWeight: number;
  pricePerNight: number;
  occupancyState: "AVAILABLE" | "OCCUPIED" | "DUE_CHECKOUT" | "RESERVED";
  activeBooking: HotelBookingItem | null;
  upcomingBookingsCount: number;
  branch: BranchItem;
}

export interface HotelAvailabilityItem {
  id: string;
  code: string;
  name: string;
  roomType: HotelRoomType;
  species: string;
  maxWeight: number;
  pricePerNight: number;
  isAvailable: boolean;
  estimatedNights: number;
  estimatedTotal: number;
}
