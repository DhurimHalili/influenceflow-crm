// Why a deal ended, as you pick it when something is lost (shared by the app and the weekly report — no imports).
export const LOSS_REASONS = [
  { value: "pricing", label: "Pricing didn't work" },
  { value: "rejected_creators", label: "Rejected the creators" },
  { value: "no_match", label: "No matching creators" },
  { value: "too_slow", label: "Too slow" },
  { value: "low_pay", label: "Offer too low" },
  { value: "competitor", label: "Chose someone else" },
] as const;

export const lossReasonLabel = (value: string) =>
  LOSS_REASONS.find((r) => r.value === value)?.label || "No reason given";
