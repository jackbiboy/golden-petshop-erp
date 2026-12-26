import { useEffect, useRef, useState, type FormEvent } from "react";
import { UserPlus, X, Loader2, Phone, User as UserIcon } from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import type { Customer, GenderTitle } from "@/types";

interface CustomerCreateModalProps {
  isOpen: boolean;
  initialPhone: string;
  onClose: () => void;
  onCreated: (customer: Customer) => void;
}

export function CustomerCreateModal(props: CustomerCreateModalProps) {
  if (!props.isOpen) return null;
  return <CustomerCreateModalContent key={props.initialPhone} {...props} />;
}

function CustomerCreateModalContent({
  initialPhone,
  onClose,
  onCreated,
}: CustomerCreateModalProps) {
  const [phone, setPhone] = useState(initialPhone);
  const [name, setName] = useState("");
  const [gender, setGender] = useState<GenderTitle>("ANH");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!phone.trim()) {
      setError("Vui lòng nhập số điện thoại");
      return;
    }
    if (name.trim().length < 2) {
      setError("Vui lòng nhập họ tên khách hàng");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post<ApiEnvelope<Customer>>("/customers", {
        phone: phone.trim(),
        name: name.trim(),
        gender,
      });
      const created = unwrap(data);
      onCreated(created);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tạo khách hàng mới"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
      <div className="w-full max-w-md bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-5 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-espresso-900">
              Thêm mới khách hàng
            </h3>
            <p className="text-xs text-espresso-500">
              Tích điểm tự động sau mỗi hóa đơn thanh toán
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-terracotta-50 border border-terracotta-600/20 text-terracotta-700 text-xs font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Option xưng hô Anh / Chị */}
          <div>
            <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
              Xưng hô
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { value: "ANH", label: "Anh" },
                  { value: "CHI", label: "Chị" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setGender(opt.value)}
                  className={`py-2.5 rounded-xl border text-sm font-bold transition cursor-pointer ${
                    gender === opt.value
                      ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                      : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
              Số điện thoại
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="090xxxxxxx"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm font-mono text-espresso-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
              Họ và tên khách hàng
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Nguyễn Minh Tuấn"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm text-espresso-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold text-sm cursor-pointer"
            >
              Hủy (Esc)
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Lưu khách hàng
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
