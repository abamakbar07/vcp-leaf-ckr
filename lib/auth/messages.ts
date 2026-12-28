// Pesan API login / profil berbahasa Inggris (dipakai juga di log & tes API); di layar ditampilkan dalam bahasa Indonesia.
const TEXT: Record<string, string> = {
  'Please enter a valid User ID and 6-digit numeric PIN.': 'Isi User ID dan PIN 6 angka.',
  'Invalid User ID or PIN.': 'User ID atau PIN salah.',
  'Authentication service error.': 'Layanan login sedang bermasalah. Coba lagi.',
  'Authentication required.': 'Sesi habis. Masuk lagi.',
  'Invalid request body.': 'Data tidak lengkap. Coba lagi.',
  'PINs must be exactly 6 numeric digits.': 'PIN harus 6 angka.',
  'New PIN must be different from your current PIN.': 'PIN baru harus berbeda dari PIN sekarang.',
  'Choose a stronger PIN (avoid sequential or repeated digits like 123456 or 111111).': 'PIN terlalu mudah ditebak. Hindari angka berurutan atau berulang seperti 123456 atau 111111.',
  'Current PIN is incorrect.': 'PIN sekarang salah.',
  'Full Name must be 2–80 characters.': 'Nama harus 2 sampai 80 huruf.',
  'Invalid profile action.': 'Permintaan tidak dikenal.',
};
const MINUTES: [RegExp, (n: string) => string][] = [
  [/^Too many failed attempts from this device\. Try again in (\d+) minute/, n => `Terlalu banyak percobaan gagal dari perangkat ini. Coba lagi dalam ${n} menit.`],
  [/^Account temporarily locked due to repeated failed attempts\. Try again in (\d+) minute/, n => `Akun terkunci sementara karena PIN salah berkali-kali. Coba lagi dalam ${n} menit.`],
  [/^Too many failed attempts\. Account locked for (\d+) minute/, n => `PIN salah berkali-kali. Akun terkunci ${n} menit.`],
];

/** Terjemahan pesan auth; pesan yang tidak dikenal ditampilkan apa adanya supaya penyebabnya tidak hilang */
export function authMessage(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw) return fallback;
  if (TEXT[raw]) return TEXT[raw];
  for (const [re, text] of MINUTES) {
    const m = re.exec(raw);
    if (m) return text(m[1]);
  }
  return raw;
}
