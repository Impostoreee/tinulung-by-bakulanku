// Kamus portal merchant — dipakai halaman app/merchant/** (Batch A
// T Merchant, 11 Des 2026). Kunci datar ber-prefix "mrc." supaya tidak
// bentrok dengan kamus lain, pola sama dengan app/lib/i18n/driver.js.
// JANGAN terjemahkan nama merek / layanan: Tinulung, Bakulanku,
// T-Food. Halaman client mengimpor kamus ini langsung (bukan lewat
// t() global) supaya portal merchant berfungsi tanpa mengubah
// app/lib/i18n/index.js.
// Ketentuan yang disebut di sini adalah keputusan Andrea: komisi
// merchant 10%, pencairan H+1, verifikasi manual oleh admin.
// JANGAN karang jumlah merchant/pelanggan/kota di kamus ini.
export const merchantDict = {
  id: {
    // Layar sambutan portal merchant (app/merchant/page.jsx —
    // Server Component, pola sambutan driver).
    "mrc.landing.welcome.title": "Jualan makananmu di T-Food",
    "mrc.landing.welcome.text":
      "Daftarkan warungmu jadi mitra merchant Tinulung by Bakulanku. Pendaftaran gratis — admin memeriksa data warungmu sebelum warung tampil ke pelanggan.",
    "mrc.landing.cta.login": "Masuk merchant",
    "mrc.landing.cta.register": "Daftar jadi merchant",
    "mrc.landing.registerNote":
      "Klik Daftar untuk mulai pendaftaran warungmu, lalu pantau status verifikasinya di dashboard merchant.",
    "mrc.landing.rights": "© 2026 Tinulung.",
    "mrc.landing.terms.title": "Ketentuan kemitraan",
    "mrc.landing.terms.commissionTitle": "Komisi 10%",
    "mrc.landing.terms.commissionText":
      "Dari setiap pesanan yang selesai, komisi Tinulung sebesar 10%. Sisanya hak warungmu.",
    "mrc.landing.terms.payoutTitle": "Pencairan H+1",
    "mrc.landing.terms.payoutText":
      "Hasil penjualan dicairkan ke rekening warungmu pada H+1.",
    "mrc.landing.terms.freeTitle": "Daftar gratis, verifikasi admin",
    "mrc.landing.terms.freeText":
      "Tidak ada biaya pendaftaran. Admin memeriksa data pemilik, warung, dan rekening secara manual sebelum warung diaktifkan.",
    "mrc.landing.requirements.title": "Yang perlu disiapkan",
    "mrc.landing.requirements.owner":
      "Data pemilik: nama lengkap, nomor HP aktif (diverifikasi kode OTP WhatsApp), email, dan kata sandi.",
    "mrc.landing.requirements.shop":
      "Data warung: nama warung dan alamat lengkap. Nomor telepon warung dan foto outlet boleh ditambahkan bila ada.",
    "mrc.landing.requirements.bank":
      "Data rekening pencairan: nama bank, nomor rekening, dan nama pemilik rekening.",

    // Pendaftaran merchant (app/merchant/daftar/page.jsx).
    "mrc.register.title": "Daftar jadi merchant",
    "mrc.register.lead":
      "Isi data pemilik, warung, dan rekening pencairan. Setelah terkirim, admin memeriksa pendaftaranmu — statusnya bisa kamu pantau di dashboard merchant.",
    "mrc.register.ownerTitle": "Data pemilik",
    "mrc.register.shopTitle": "Data warung",
    "mrc.register.bankTitle": "Rekening pencairan",
    "mrc.register.ownerName": "Nama lengkap pemilik",
    "mrc.register.ownerNamePh": "cth. Budi Santoso",
    "mrc.register.phone": "Nomor HP",
    "mrc.register.phoneHint": "Format +62… atau 08… — dipakai untuk masuk dan verifikasi OTP.",
    "mrc.register.email": "Email",
    "mrc.register.password": "Buat kata sandi",
    "mrc.register.passwordConfirm": "Konfirmasi kata sandi",
    "mrc.register.passwordHint":
      "Minimal 8 karakter. Dipakai untuk masuk dengan email/nomor HP + kata sandi.",
    "mrc.register.phoneVerify": "Verifikasi nomor HP",
    "mrc.register.sendOtp": "Kirim kode OTP",
    "mrc.register.verifyOtp": "Verifikasi nomor",
    "mrc.register.otpSent": "Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.",
    "mrc.register.errOtpCode": "Masukkan kode OTP 6 digit.",
    "mrc.register.phoneVerified": "Nomor HP terverifikasi.",
    "mrc.register.shopName": "Nama warung",
    "mrc.register.shopNamePh": "cth. Warung Bu Sari",
    "mrc.register.shopAddress": "Alamat warung",
    "mrc.register.shopAddressPh": "Jalan, nomor, kelurahan, kecamatan, kota/kabupaten",
    "mrc.register.shopPhone": "Telepon warung (opsional)",
    "mrc.register.shopPhonePh": "cth. 0812…",
    "mrc.register.shopPhoto": "Foto outlet (opsional)",
    "mrc.register.shopPhotoHint": "Foto tampak depan warung/outlet, JPG/PNG/WebP, maks 5 MB.",
    "mrc.register.shopPhotoChosen": "Dipilih: {name} ({kb} KB)",
    "mrc.register.bankName": "Nama bank",
    "mrc.register.bankNamePh": "Mis. BCA, BRI, DANA",
    "mrc.register.accountNumber": "Nomor rekening",
    "mrc.register.accountNumberPh": "Mis. 1234567890",
    "mrc.register.accountHolder": "Nama pemilik rekening",
    "mrc.register.accountHolderPh": "Nama sesuai rekening",
    "mrc.register.bankHint":
      "Hasil penjualan dicairkan ke rekening ini pada H+1, setelah komisi 10%.",
    "mrc.register.submit": "Kirim pendaftaran",
    "mrc.register.sending": "Mengirim…",
    "mrc.register.errRequired":
      "Lengkapi nama pemilik, nomor HP, email, nama warung, alamat warung, dan data rekening.",
    "mrc.register.errPhone": "Nomor HP tidak valid — pakai format +62… atau 08…",
    "mrc.register.errEmail": "Alamat email tidak valid.",
    "mrc.register.errPassword":
      "Kata sandi minimal 8 karakter dan harus sama dengan konfirmasi.",
    "mrc.register.errPhoneNotVerified":
      "Verifikasi nomor HP dulu dengan kode OTP sebelum mendaftar.",
    "mrc.register.errPhotoTooBig": "Foto outlet maksimal 5 MB.",
    "mrc.register.ok": "Pendaftaran terkirim! Membuka dashboard merchant…",
    "mrc.register.errUnavailable":
      "Pendaftaran belum bisa dikirim — layanan pendaftaran merchant belum aktif. Coba lagi nanti.",
    "mrc.register.errFailed": "Pendaftaran gagal: {error}",
    "mrc.register.back": "← Kembali ke info merchant",
    "mrc.register.alreadyRegistered": "Sudah terdaftar sebagai merchant?",
    "mrc.register.loginHere": "Masuk di sini",

    // Masuk merchant (app/merchant/masuk/page.jsx). Tanpa lupa kata
    // sandi — alur reset merchant belum ada, jadi tidak ditampilkan.
    "mrc.login.title": "Masuk merchant",
    "mrc.login.lead":
      "Masuk dengan nomor HP yang terdaftar sebagai merchant — kode OTP dikirim lewat WhatsApp, atau pakai kata sandi.",
    "mrc.login.modeOtp": "OTP WhatsApp",
    "mrc.login.modePassword": "Kata sandi",
    "mrc.login.phone": "Nomor HP / WhatsApp",
    "mrc.login.phonePh": "812xxxx",
    "mrc.login.sendCode": "Kirim kode OTP",
    "mrc.login.sending": "Mengirim…",
    "mrc.login.errPhoneEmpty": "Isi nomor HP dulu (contoh: 812xxxx).",
    "mrc.login.sent": "Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.",
    "mrc.login.codeLabel": "Kode OTP (6 digit, dikirim ke WhatsApp {phone})",
    "mrc.login.checking": "Memeriksa…",
    "mrc.login.submit": "Masuk",
    "mrc.login.changeNumber": "Ganti nomor / minta kode baru",
    "mrc.login.errCode": "Kode OTP 6 digit.",
    "mrc.login.errWrong": "Kode salah. Periksa lagi.",
    "mrc.login.errNotMerchant":
      "Nomor ini belum terdaftar sebagai merchant. Daftar dulu di halaman pendaftaran merchant.",
    "mrc.login.ok": "Masuk berhasil. Membuka dashboard merchant…",
    "mrc.login.errSend": "Kode OTP gagal dikirim. Coba lagi.",
    "mrc.login.identifier": "Email atau nomor HP",
    "mrc.login.identifierPh": "nama@email.com atau 0812…",
    "mrc.login.password": "Kata sandi",
    "mrc.login.passwordSubmit": "Masuk",
    "mrc.login.errCredentials": "Email/nomor HP atau kata sandi salah.",
    "mrc.login.errPasswordEmpty": "Isi email/nomor HP dan kata sandi.",
    "mrc.login.notRegistered": "Belum terdaftar sebagai merchant?",
    "mrc.login.registerHere": "Daftar di sini",
    "mrc.login.back": "← Kembali ke info merchant",

    // Dashboard merchant (app/merchant/dashboard/page.jsx) — Batch A:
    // status warung + ringkasan data saja. Menu, jam buka, saldo, dan
    // order menyusul di batch berikutnya dan belum ditampilkan.
    "mrc.dash.title": "Dashboard merchant",
    "mrc.dash.greeting": "Halo, {name}",
    "mrc.dash.greetingNoName": "Halo",
    "mrc.dash.loading": "Memuat dashboard…",
    "mrc.dash.loadError": "Data warung belum bisa dimuat: {error}",
    "mrc.dash.retry": "Coba lagi",
    "mrc.dash.noShop":
      "Akun ini belum punya warung terdaftar. Daftarkan warungmu untuk mulai jualan di T-Food.",
    "mrc.dash.registerShop": "Daftar jadi merchant",
    "mrc.dash.status.pending": "Menunggu verifikasi",
    "mrc.dash.status.pendingText":
      "Pendaftaran warungmu sedang diperiksa admin. Warung belum tampil ke pelanggan — pantau statusnya di halaman ini.",
    "mrc.dash.status.approved": "Aktif",
    "mrc.dash.status.approvedText":
      "Warungmu sudah terverifikasi dan aktif sebagai mitra merchant Tinulung.",
    "mrc.dash.status.rejected": "Ditolak",
    "mrc.dash.status.rejectedText":
      "Pendaftaran warungmu ditolak admin. Periksa alasan di bawah ini.",
    "mrc.dash.status.suspended": "Ditangguhkan",
    "mrc.dash.status.suspendedText":
      "Warungmu sedang ditangguhkan dan tidak menerima pesanan. Periksa alasan di bawah ini.",
    "mrc.dash.status.unknown": "Status: {status}",
    "mrc.dash.reason": "Alasan: {reason}",
    "mrc.dash.shopTitle": "Data warung",
    "mrc.dash.shopName": "Nama warung",
    "mrc.dash.shopAddress": "Alamat",
    "mrc.dash.shopPhone": "Telepon warung",
    "mrc.dash.bankAccount": "Rekening pencairan",
    "mrc.dash.commission": "Komisi",
    "mrc.dash.commissionValue": "{percent}% per pesanan selesai",
    "mrc.dash.registeredAt": "Terdaftar sejak",
    "mrc.dash.logout": "Keluar",
    "mrc.dash.loggingOut": "Keluar…",
  },
  en: {
    // Merchant portal welcome screen (app/merchant/page.jsx —
    // Server Component, driver welcome pattern).
    "mrc.landing.welcome.title": "Sell your food on T-Food",
    "mrc.landing.welcome.text":
      "Register your eatery as a Tinulung by Bakulanku merchant partner. Registration is free — admin reviews your eatery's details before it appears to customers.",
    "mrc.landing.cta.login": "Merchant sign in",
    "mrc.landing.cta.register": "Register as a merchant",
    "mrc.landing.registerNote":
      "Tap Register to start registering your eatery, then track its verification status in the merchant dashboard.",
    "mrc.landing.rights": "© 2026 Tinulung.",
    "mrc.landing.terms.title": "Partnership terms",
    "mrc.landing.terms.commissionTitle": "10% commission",
    "mrc.landing.terms.commissionText":
      "Of every completed order, Tinulung's commission is 10%. The rest belongs to your eatery.",
    "mrc.landing.terms.payoutTitle": "H+1 payout",
    "mrc.landing.terms.payoutText":
      "Sales proceeds are paid out to your eatery's bank account on H+1 (the next day).",
    "mrc.landing.terms.freeTitle": "Free registration, admin verification",
    "mrc.landing.terms.freeText":
      "There is no registration fee. Admin manually reviews the owner, eatery, and bank account details before the eatery is activated.",
    "mrc.landing.requirements.title": "What to prepare",
    "mrc.landing.requirements.owner":
      "Owner details: full name, an active phone number (verified with a WhatsApp OTP code), email, and a password.",
    "mrc.landing.requirements.shop":
      "Eatery details: eatery name and full address. An eatery phone number and outlet photo can be added if you have them.",
    "mrc.landing.requirements.bank":
      "Payout account details: bank name, account number, and account holder name.",

    // Merchant registration (app/merchant/daftar/page.jsx).
    "mrc.register.title": "Register as a merchant",
    "mrc.register.lead":
      "Fill in the owner, eatery, and payout account details. Once submitted, admin reviews your registration — you can track its status in the merchant dashboard.",
    "mrc.register.ownerTitle": "Owner details",
    "mrc.register.shopTitle": "Eatery details",
    "mrc.register.bankTitle": "Payout account",
    "mrc.register.ownerName": "Owner's full name",
    "mrc.register.ownerNamePh": "e.g. Budi Santoso",
    "mrc.register.phone": "Phone number",
    "mrc.register.phoneHint": "Format +62… or 08… — used for sign-in and OTP verification.",
    "mrc.register.email": "Email",
    "mrc.register.password": "Create a password",
    "mrc.register.passwordConfirm": "Confirm password",
    "mrc.register.passwordHint":
      "At least 8 characters. Used to sign in with email/phone + password.",
    "mrc.register.phoneVerify": "Verify your phone number",
    "mrc.register.sendOtp": "Send OTP code",
    "mrc.register.verifyOtp": "Verify number",
    "mrc.register.otpSent": "OTP code sent via WhatsApp — valid for 5 minutes.",
    "mrc.register.errOtpCode": "Enter the 6-digit OTP code.",
    "mrc.register.phoneVerified": "Phone number verified.",
    "mrc.register.shopName": "Eatery name",
    "mrc.register.shopNamePh": "e.g. Warung Bu Sari",
    "mrc.register.shopAddress": "Eatery address",
    "mrc.register.shopAddressPh": "Street, number, village, district, city/regency",
    "mrc.register.shopPhone": "Eatery phone (optional)",
    "mrc.register.shopPhonePh": "e.g. 0812…",
    "mrc.register.shopPhoto": "Outlet photo (optional)",
    "mrc.register.shopPhotoHint": "Front photo of the eatery/outlet, JPG/PNG/WebP, max 5 MB.",
    "mrc.register.shopPhotoChosen": "Chosen: {name} ({kb} KB)",
    "mrc.register.bankName": "Bank name",
    "mrc.register.bankNamePh": "E.g. BCA, BRI, DANA",
    "mrc.register.accountNumber": "Account number",
    "mrc.register.accountNumberPh": "E.g. 1234567890",
    "mrc.register.accountHolder": "Account holder name",
    "mrc.register.accountHolderPh": "Name as on the account",
    "mrc.register.bankHint":
      "Sales proceeds are paid out to this account on H+1, after the 10% commission.",
    "mrc.register.submit": "Submit registration",
    "mrc.register.sending": "Sending…",
    "mrc.register.errRequired":
      "Please fill in the owner name, phone number, email, eatery name, eatery address, and bank account details.",
    "mrc.register.errPhone": "Invalid phone number — use the +62… or 08… format.",
    "mrc.register.errEmail": "Invalid email address.",
    "mrc.register.errPassword":
      "Password must be at least 8 characters and match the confirmation.",
    "mrc.register.errPhoneNotVerified":
      "Verify your phone number with the OTP code before registering.",
    "mrc.register.errPhotoTooBig": "Outlet photo must be at most 5 MB.",
    "mrc.register.ok": "Registration submitted! Opening the merchant dashboard…",
    "mrc.register.errUnavailable":
      "Registration can't be sent yet — the merchant registration service isn't active. Please try again later.",
    "mrc.register.errFailed": "Registration failed: {error}",
    "mrc.register.back": "← Back to merchant info",
    "mrc.register.alreadyRegistered": "Already registered as a merchant?",
    "mrc.register.loginHere": "Sign in here",

    // Merchant sign-in (app/merchant/masuk/page.jsx). No forgot
    // password — there is no merchant reset flow yet, so none is shown.
    "mrc.login.title": "Merchant sign in",
    "mrc.login.lead":
      "Sign in with the phone number registered as a merchant — the OTP code is sent via WhatsApp, or use your password.",
    "mrc.login.modeOtp": "WhatsApp OTP",
    "mrc.login.modePassword": "Password",
    "mrc.login.phone": "Phone / WhatsApp number",
    "mrc.login.phonePh": "812xxxx",
    "mrc.login.sendCode": "Send OTP code",
    "mrc.login.sending": "Sending…",
    "mrc.login.errPhoneEmpty": "Enter your phone number first (e.g. 812xxxx).",
    "mrc.login.sent": "OTP code sent via WhatsApp — valid for 5 minutes.",
    "mrc.login.codeLabel": "OTP code (6 digits, sent to WhatsApp {phone})",
    "mrc.login.checking": "Checking…",
    "mrc.login.submit": "Sign in",
    "mrc.login.changeNumber": "Change number / request a new code",
    "mrc.login.errCode": "Enter the 6-digit OTP code.",
    "mrc.login.errWrong": "Wrong code. Please check again.",
    "mrc.login.errNotMerchant":
      "This number isn't registered as a merchant. Please register first on the merchant registration page.",
    "mrc.login.ok": "Signed in. Opening the merchant dashboard…",
    "mrc.login.errSend": "Failed to send the OTP code. Please try again.",
    "mrc.login.identifier": "Email or phone number",
    "mrc.login.identifierPh": "name@email.com or 0812…",
    "mrc.login.password": "Password",
    "mrc.login.passwordSubmit": "Sign in",
    "mrc.login.errCredentials": "Email/phone or password is wrong.",
    "mrc.login.errPasswordEmpty": "Enter your email/phone and password.",
    "mrc.login.notRegistered": "Not registered as a merchant yet?",
    "mrc.login.registerHere": "Register here",
    "mrc.login.back": "← Back to merchant info",

    // Merchant dashboard (app/merchant/dashboard/page.jsx) — Batch A:
    // eatery status + summary only. Menu, opening hours, balance, and
    // orders come in later batches and are not shown yet.
    "mrc.dash.title": "Merchant dashboard",
    "mrc.dash.greeting": "Hello, {name}",
    "mrc.dash.greetingNoName": "Hello",
    "mrc.dash.loading": "Loading dashboard…",
    "mrc.dash.loadError": "Eatery data can't be loaded yet: {error}",
    "mrc.dash.retry": "Try again",
    "mrc.dash.noShop":
      "This account has no registered eatery yet. Register your eatery to start selling on T-Food.",
    "mrc.dash.registerShop": "Register as a merchant",
    "mrc.dash.status.pending": "Awaiting verification",
    "mrc.dash.status.pendingText":
      "Your eatery registration is being reviewed by admin. The eatery isn't visible to customers yet — track its status on this page.",
    "mrc.dash.status.approved": "Active",
    "mrc.dash.status.approvedText":
      "Your eatery is verified and active as a Tinulung merchant partner.",
    "mrc.dash.status.rejected": "Rejected",
    "mrc.dash.status.rejectedText":
      "Your eatery registration was rejected by admin. See the reason below.",
    "mrc.dash.status.suspended": "Suspended",
    "mrc.dash.status.suspendedText":
      "Your eatery is suspended and isn't receiving orders. See the reason below.",
    "mrc.dash.status.unknown": "Status: {status}",
    "mrc.dash.reason": "Reason: {reason}",
    "mrc.dash.shopTitle": "Eatery details",
    "mrc.dash.shopName": "Eatery name",
    "mrc.dash.shopAddress": "Address",
    "mrc.dash.shopPhone": "Eatery phone",
    "mrc.dash.bankAccount": "Payout account",
    "mrc.dash.commission": "Commission",
    "mrc.dash.commissionValue": "{percent}% per completed order",
    "mrc.dash.registeredAt": "Registered since",
    "mrc.dash.logout": "Sign out",
    "mrc.dash.loggingOut": "Signing out…",
  },
};
