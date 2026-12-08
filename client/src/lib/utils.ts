import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

// wa.me needs the full international number, digits only. Customers often
// type a local 8-digit Mauritius number, so add the 230 country code then.
export function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 8 ? `230${digits}` : digits;
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
