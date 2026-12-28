'use client';
// Kolom PIN 6 angka (login, buat PIN, ganti PIN): hanya menerima angka, keypad angka di HP.
import { FIELD_LABEL, FIELD_LG } from '@/components/ui/styles';

export function PinInput({ id, label, value, onChange, autoComplete, pattern }: {
  id: string;
  label: string;
  value: string;
  onChange: (pin: string) => void;
  autoComplete?: string;
  pattern?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL}>{label}</label>
      <input
        id={id}
        type="password"
        inputMode="numeric"
        pattern={pattern}
        maxLength={6}
        required
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className={`${FIELD_LG} text-center font-mono text-title tracking-[0.4em]`}
      />
    </div>
  );
}
