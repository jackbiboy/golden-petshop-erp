export interface WeightPriceTier {
  species: string;
  minWeight: number;
  maxWeight: number;
  price: number;
}

/**
 * 1. Tính giá Spa theo loài và cân nặng thú cưng
 */
export function resolveSpaPriceByWeight(
  tiers: WeightPriceTier[],
  species: string,
  weight: number,
): number {
  if (tiers.length === 0) return 0;
  const speciesTiers = tiers.filter(
    (t) => t.species === species || t.species === "ALL",
  );
  const pool = speciesTiers.length > 0 ? speciesTiers : tiers;
  const sorted = [...pool].sort((a, b) => a.minWeight - b.minWeight);
  const matched = sorted.find(
    (t) => weight >= t.minWeight && weight <= t.maxWeight,
  );
  return matched ? matched.price : (sorted[sorted.length - 1]?.price ?? 0);
}

/**
 * 2. Kiểm tra trùng khoảng thời gian đặt phòng Pet Hotel
 * Trùng khi: existingStart < reqEnd AND existingEnd > reqStart
 */
export function hasHotelDateOverlap(
  existingCheckIn: Date,
  existingCheckOut: Date,
  reqCheckIn: Date,
  reqCheckOut: Date,
): boolean {
  return existingCheckIn < reqCheckOut && existingCheckOut > reqCheckIn;
}

/**
 * 3. Tính số tiền còn lại phải thu tại POS sau khi trừ tiền cọc đã đóng
 */
export function calculateRemainingAmount(
  totalAmount: number,
  depositAmount: number,
  depositPaid: boolean,
): number {
  const paid = depositPaid ? Math.max(0, depositAmount) : 0;
  return Math.max(0, totalAmount - paid);
}

/**
 * 4. Quy tắc bảo vệ hồ sơ thú cưng đang gửi dịch vụ / có lịch sử
 */
export function evaluatePetGuard(params: {
  activeSpaCount: number;
  activeHotelCount: number;
  totalSpaHistory: number;
  totalHotelHistory: number;
}) {
  const isInService = params.activeSpaCount > 0 || params.activeHotelCount > 0;
  const hasServiceHistory =
    params.totalSpaHistory > 0 || params.totalHotelHistory > 0;
  return {
    canRename: !isInService,
    canDelete: !isInService && !hasServiceHistory,
    isInService,
    hasServiceHistory,
  };
}
