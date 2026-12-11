// Kamus Bantuan & Laporan + Ketentuan Layanan (i18n, 10 Des 2026).
// Satu kunci = satu string UI, prefix "help.". Tiap kunci HARUS
// ada di id dan en. Angka tarif, "Rp", nama layanan (Tinulung,
// Bakulanku, T-Bike, T-Car, T-Delivere, T-Mart, T-Shop, T-Food,
// Saldo Bakulanku, Poin Tinulung) dan alamat email
// cs@bakulanku.web.id TIDAK diterjemahkan — nilainya sama persis
// di kedua bahasa.

export const helpDict = {
  id: {
    // ---- Bantuan (HelpCenter) ----
    "help.back": "Kembali",
    "help.backToHelpList": "Kembali ke daftar Bantuan",
    "help.title": "Bantuan",
    "help.myReports": "Laporan saya",
    "help.history": "Riwayat transaksi",
    "help.searchTitle": "Cari masalah yang lagi kamu alami",
    "help.searchPlaceholder": "Ada masalah soal...",
    "help.clearSearch": "Hapus",
    "help.soon": "Segera",
    "help.noResultsPrefix": "Tidak ada hasil untuk",
    "help.noMatchPrefix": "Tidak ada pertanyaan yang cocok dengan",
    "help.noMatchSuffix": "di topik ini.",
    "help.noQuestions": "Belum ada pertanyaan di topik ini.",
    "help.stillNeedHelp": "Masih butuh bantuan? Hubungi kami di",
    "help.contactUs": "Hubungi kami",
    // ---- Metadata ----
    "help.meta.help": "Bantuan — Tinulung",
    "help.meta.reports": "Laporan saya — Tinulung",
    "help.meta.terms": "Ketentuan Layanan — Tinulung",
    // ---- Laporan saya ----
    "help.reports.back": "Kembali ke Bantuan",
    "help.reports.emptyTitle": "Belum ada laporan.",
    "help.reports.emptySub":
      "Laporan yang kamu buat akan tampil di sini, beserta status penanganannya.",
    // Form laporan (11 Des 2026) — tersimpan ke tinulung_customer_reports.
    "help.reports.formTitle": "Buat laporan",
    "help.reports.categoryLabel": "Kategori",
    "help.reports.catDriver": "Driver / layanan",
    "help.reports.catPayment": "Pembayaran / saldo",
    "help.reports.catApp": "Aplikasi / error",
    "help.reports.catOther": "Lainnya",
    "help.reports.orderLabel": "Order terkait (boleh kosong)",
    "help.reports.orderNone": "Tidak ada order terkait",
    "help.reports.messageLabel": "Ceritakan masalahnya",
    "help.reports.messagePlaceholder":
      "Tuliskan apa yang terjadi, kapan, dan order mana bila ada. Minimal 10 karakter.",
    "help.reports.submit": "Kirim laporan",
    "help.reports.sending": "Mengirim…",
    "help.reports.success": "Laporan terkirim. Kami akan menindaklanjutinya dan statusnya tampil di bawah.",
    "help.reports.failed": "Laporan gagal terkirim. Coba lagi.",
    "help.reports.needLogin": "Masuk dulu untuk membuat laporan.",
    "help.reports.needLoginBtn": "Masuk",
    "help.reports.listTitle": "Laporan saya",
    "help.reports.statusOpen": "Baru",
    "help.reports.statusProgress": "Diproses",
    "help.reports.statusResolved": "Selesai",
    "help.reports.statusRejected": "Ditolak",
    "help.reports.loadError": "Laporanmu gagal dimuat. Periksa koneksimu, lalu coba lagi.",
    "help.reports.retry": "Coba lagi",
    "help.reports.adminNote": "Balasan admin",
    "help.reports.loading": "Memuat…",
    // ---- Ketentuan Layanan: kepala + ringkasan ----
    "help.terms.title": "Ketentuan Layanan",
    "help.terms.back": "Kembali ke Bantuan",
    "help.terms.effective": "Mulai dari Desember 2026",
    "help.terms.greeting": "Salam dari Tinulung!",
    "help.terms.intro":
      "Seperti halnya penyedia layanan pada umumnya, Kami punya Ketentuan Layanan yang harus Anda setujui supaya Anda bisa memakai layanan Kami. Agar mudah dibaca, berikut Kami rangkum poin-poin pentingnya.",
    "help.terms.sum1":
      "Ketentuan Layanan ini adalah perjanjian antara Anda selaku pengguna dan Tinulung by Bakulanku, untuk menghindari kesalahpahaman di masa depan.",
    "help.terms.sum2":
      "Tinulung adalah layanan ojek online dari Bakulanku yang melayani Karesidenan Madiun: T-Bike, T-Car, T-Delivere, T-Mart, dan T-Shop, dengan T-Food yang segera hadir.",
    "help.terms.sum3":
      "Untuk membuat akun dan memesan, Anda mendaftar dengan nama, alamat email, dan nomor HP, lalu memverifikasi nomor HP Anda dengan kode OTP yang dikirim lewat WhatsApp.",
    "help.terms.sum4":
      "Kode OTP bersifat rahasia. Jangan pernah membagikan kode OTP Anda kepada siapa pun, termasuk pihak yang mengaku dari Tinulung.",
    "help.terms.sum5":
      "Total tarif ditampilkan sebelum Anda memesan. Anda dapat membayar Tunai, QRIS, atau Saldo Bakulanku.",
    "help.terms.sum6":
      "Voucher dan poin tunduk pada syarat dan ketentuannya masing-masing. Voucher tidak dapat ditukar dengan uang tunai dan tidak dapat digabung.",
    "help.terms.sum7":
      "Selengkapnya soal Ketentuan Layanan dapat Anda baca di bawah ini.",
    // ---- 1. Ketentuan Umum ----
    "help.terms.s1.title": "1. Ketentuan Umum",
    "help.terms.s1.p1":
      "Harap baca seluruh Ketentuan Layanan ini sebelum mengakses atau menggunakan Website Tinulung.",
    "help.terms.s1.p2":
      "Ketentuan Layanan ini adalah perjanjian antara pengguna (“Anda”) dan Tinulung by Bakulanku (“Kami”), layanan ojek online dari Bakulanku. Ketentuan Layanan ini mengatur akses dan penggunaan Anda atas situs web Tinulung (selanjutnya disebut “Website”), serta pemesanan dan penggunaan layanan yang tersedia di Website (selanjutnya disebut “Layanan”).",
    "help.terms.s1.p3":
      "Dengan menyetujui Ketentuan Layanan ini, Anda juga menyetujui syarat dan ketentuan yang berlaku untuk masing-masing Layanan dan untuk setiap voucher yang Anda gunakan, yang merupakan bagian yang tidak terpisahkan dari Ketentuan Layanan ini.",
    // ---- 2. Penggunaan Website dan Layanan ----
    "help.terms.s2.title": "2. Penggunaan Website dan Layanan",
    "help.terms.s2.p1":
      "Akses dan penggunaan Website tunduk pada Ketentuan Layanan ini.",
    "help.terms.s2.p2":
      "Anda mempunyai kebebasan penuh untuk memilih menggunakan Website atau tidak, menggunakan Layanan yang tersedia di Website atau tidak, atau berhenti menggunakan Website.",
    "help.terms.s2.p3":
      "Tinulung menghubungkan Anda dengan Mitra Driver yang tersedia di sekitar lokasi Anda. Karena itu, beberapa Layanan tidak dapat digunakan bila Anda tidak mengaktifkan fitur penentuan lokasi di perangkat Anda.",
    "help.terms.s2.p4":
      "Bila Mitra Driver menerima pesanan Anda, Kami akan menginformasikan status pesanan Anda melalui Website.",
    "help.terms.s2.p5":
      "Selama perjalanan berlangsung, Anda dapat menghubungi driver lewat chat di detail order pada menu Aktivitas. Setelah perjalanan selesai, Anda dapat memberikan penilaian atas perjalanan tersebut.",
    "help.terms.s2.p6":
      "Dalam keadaan darurat, hubungi nomor darurat 112, 110, 118, atau 119.",
    "help.terms.s2.p7":
      "Anda dapat membatalkan pesanan selama status pesanan masih memungkinkan pembatalan di Website.",
    // ---- 3. Pembukaan dan Pengaksesan Akun ----
    "help.terms.s3.title": "3. Pembukaan dan Pengaksesan Akun",
    "help.terms.s3.p1":
      "Sebelum menggunakan Website, Anda harus menyetujui Ketentuan Layanan ini dan mendaftarkan diri dengan memberikan informasi yang dibutuhkan oleh Kami. Saat melakukan pendaftaran, Kami akan meminta Anda untuk memberikan nama lengkap, alamat email, dan nomor HP pribadi Anda yang sah untuk membuat akun (“Akun”).",
    "help.terms.s3.p2":
      "Setelah melakukan pendaftaran, sistem Kami mengirim kode verifikasi (OTP) lewat WhatsApp ke nomor HP yang Anda berikan. Anda perlu memverifikasi nomor HP Anda dengan memasukkan kode tersebut.",
    "help.terms.s3.p3":
      "Satu nomor HP hanya dapat dipakai untuk satu Akun. Anda tidak dapat membuat Akun baru dengan nomor HP yang sudah terdaftar. Hal yang sama juga berlaku apabila di kemudian hari Anda mengubah nomor HP Anda pada pengaturan Akun.",
    "help.terms.s3.p4":
      "Dalam hal Anda telah keluar dari Akun Anda, Anda dapat masuk kembali dengan alamat email atau nomor HP terdaftar dan kata sandi Anda, dengan kode OTP yang dikirim ke nomor HP terdaftar Anda, atau dengan akun Google Anda.",
    "help.terms.s3.p5":
      "Kode OTP dihasilkan otomatis oleh sistem Kami. Kami tidak mengetahui dan tidak pernah meminta kode OTP Anda. Jangan pernah memberitahukan kode OTP Anda kepada siapa pun, bahkan kepada Kami atau pihak lain yang mengaku sebagai perwakilan Kami.",
    "help.terms.s3.p6":
      "Anda dapat mengubah nama dan nomor HP Anda di halaman Profil. Bila nomor HP berubah, nomor baru hanya tersimpan setelah Anda memverifikasinya dengan kode OTP yang dikirim ke nomor baru tersebut.",
    // ---- 4. Layanan Tinulung ----
    "help.terms.s4.title": "4. Layanan Tinulung",
    "help.terms.s4.p1": "Layanan yang tersedia di Website adalah:",
    "help.terms.s4.li1":
      "perjalanan dengan motor, termasuk T-Bike Comfort untuk motor besar.",
    "help.terms.s4.li2":
      "perjalanan dengan mobil, tersedia dalam varian Hemat dan XL.",
    "help.terms.s4.li3":
      "pengiriman paket: Delivery Motor, Delivery Mobil, dan Hemat (Same Day).",
    "help.terms.s4.li4": "belanja di toko yang Anda tunjuk.",
    "help.terms.s4.li5": "personal shopper.",
    "help.terms.s4.li6":
      "pemesanan makanan; saat ini berstatus “Segera” dan belum dapat dipesan.",
    "help.terms.s4.p2":
      "Wilayah layanan Mitra Driver mencakup Karesidenan Madiun: Kota Madiun, Kabupaten Madiun, Magetan, Ngawi, Ponorogo, dan Pacitan. Pesanan penumpang dapat dilakukan antarkota, bukan hanya di dalam kota.",
    // ---- 5. Tarif dan Pembayaran ----
    "help.terms.s5.title": "5. Tarif dan Pembayaran",
    "help.terms.s5.p1":
      "Total tarif ditampilkan di Website sebelum Anda memesan, berdasarkan jarak rute dan jenis Layanan yang Anda pilih. Tarif dapat berubah mengikuti jarak dan jenis Layanan.",
    "help.terms.s5.p2":
      "Anda dapat membayar dengan uang Tunai, QRIS, atau Saldo Bakulanku. Bila Anda membayar dengan Saldo Bakulanku, saldo Anda harus mencukupi total tarif pesanan.",
    "help.terms.s5.p3":
      "Kami berhak menolak atau menunda pembayaran Anda bila terdapat indikasi kecurangan, penipuan, atau pelanggaran Ketentuan Layanan ini.",
    // ---- 6. Promosi, Voucher, dan Poin ----
    "help.terms.s6.title": "6. Promosi, Voucher, dan Poin",
    "help.terms.s6.p1":
      "Kami dapat memberikan penawaran atau promosi (“Penawaran”) berupa voucher atas penggunaan Layanan (“Voucher”). Penggunaan Voucher oleh Anda tunduk pada syarat dan ketentuan khusus masing-masing Voucher. Harap periksa dengan cermat sebelum menggunakan Voucher.",
    "help.terms.s6.p2": "Voucher yang tersedia saat ini:",
    "help.terms.s6.li1a": "Diskon Rp5.000",
    "help.terms.s6.li1b":
      "untuk T-Bike dan T-Car, berlaku bila total tarif minimal Rp15.000, satu kali per pelanggan per hari.",
    "help.terms.s6.li2a": "Diskon 50% khusus pengguna baru",
    "help.terms.s6.li2b":
      ", berlaku untuk semua Layanan yang dapat dipesan, bila total tarif minimal Rp17.000, dengan potongan maksimal Rp7.000, satu kali per pelanggan, khusus pelanggan yang belum pernah menyelesaikan satu pun order.",
    "help.terms.s6.p3a":
      "Voucher tidak dapat ditukar dengan uang tunai, tidak dapat dikembalikan, dan tidak dapat dijual kembali atau dialihkan. Voucher tidak dapat digabung dengan voucher lain. Syarat dan ketentuan lengkap masing-masing voucher tercantum di halaman",
    "help.terms.s6.p3link": "Promo & Voucher",
    "help.terms.s6.p4":
      "Poin Tinulung: Anda mendapat 100 poin saat mendaftar; setiap order yang selesai memberi 1 poin per Rp1.000 total tarif; 100 poin dapat ditukar dengan Rp1.000 Saldo Bakulanku.",
    "help.terms.s6.p5":
      "Anda setuju untuk memakai Penawaran sesuai dengan syarat, ketentuan, dan maksud pemberiannya, dan tidak menyalahgunakan, menggandakan, atau menguangkan Penawaran tersebut.",
    // ---- 7. Informasi Pribadi ----
    "help.terms.s7.title": "7. Informasi Pribadi",
    "help.terms.s7.p1":
      "Informasi pribadi yang Anda berikan saat membuka Akun — seperti nama, alamat email, nomor HP, dan data lokasi — dipakai untuk menjalankan Layanan, termasuk pemesanan, pencocokan dengan Mitra Driver, dan pembayaran.",
    "help.terms.s7.p2":
      "Ketentuan rinci mengenai pengumpulan, penyimpanan, dan penggunaan data pribadi Anda akan diatur dalam Kebijakan Privasi Tinulung.",
    // ---- 8. Akun Anda ----
    "help.terms.s8.title": "8. Akun Anda",
    "help.terms.s8.p1":
      "Akun Anda hanya dapat digunakan oleh Anda dan tidak dapat dialihkan kepada orang lain dengan alasan apa pun. Kami berhak menolak memfasilitasi pesanan bila Kami mengetahui atau mempunyai alasan yang cukup untuk menduga bahwa Anda telah mengalihkan atau membiarkan Akun Anda digunakan oleh orang lain.",
    "help.terms.s8.p2":
      "Keamanan dan kerahasiaan Akun Anda, termasuk nama terdaftar, alamat email terdaftar, nomor HP terdaftar, dan kode OTP, sepenuhnya merupakan tanggung jawab pribadi Anda. Semua kerugian dan risiko akibat kelalaian Anda menjaga keamanan dan kerahasiaan tersebut ditanggung oleh Anda sendiri. Setiap penggunaan atau pesanan yang dilakukan melalui Akun Anda akan Kami anggap sebagai permintaan yang sah dari Anda.",
    "help.terms.s8.p3a":
      "Segera beri tahu Kami bila Anda mengetahui atau menduga Akun Anda digunakan tanpa sepengetahuan dan persetujuan Anda, melalui halaman",
    "help.terms.s8.p3link": "Bantuan & Laporan",
    "help.terms.s8.p3b": "atau email",
    // ---- 9. Pernyataan Anda ----
    "help.terms.s9.title": "9. Pernyataan Anda",
    "help.terms.s9.p1":
      "Anda menyatakan dan menjamin bahwa Anda menggunakan Website dan Layanan hanya untuk tujuan sebagaimana ditentukan dalam Ketentuan Layanan ini, dan tidak menyalahgunakannya untuk tujuan penipuan, menyebabkan ketidaknyamanan kepada orang lain, melakukan pemesanan palsu, atau tindakan lain yang dapat menimbulkan kerugian bagi pihak lain.",
    "help.terms.s9.p2":
      "Anda memahami bahwa risiko yang timbul dari penggunaan Website dan Layanan sepenuhnya menjadi tanggung jawab Anda, dan Anda melepaskan Kami dari segala tuntutan sehubungan dengan kerusakan atau gangguan yang disebabkan oleh akses tidak sah oleh pihak lain.",
    "help.terms.s9.p3": "Peta yang ditampilkan di Website memakai TomTom Maps.",
    "help.terms.s9.p4":
      "Anda membebaskan Kami dari setiap kewajiban, kerugian, tuntutan, atau biaya yang timbul akibat pelanggaran Anda terhadap Ketentuan Layanan ini.",
    // ---- 10. Tanggung Jawab Anda ----
    "help.terms.s10.title": "10. Tanggung Jawab Anda",
    "help.terms.s10.p1":
      "Anda bertanggung jawab penuh atas keputusan yang Anda buat untuk menggunakan atau mengakses Website dan Layanan. Perlakukan Mitra Driver dengan hormat dan jangan terlibat dalam perilaku atau tindakan yang tidak sah, mengancam, atau melecehkan saat menggunakan Layanan.",
    "help.terms.s10.p2":
      "Anda bertanggung jawab penuh atas setiap kerugian atau klaim yang timbul dari penggunaan Website atau Layanan melalui Akun Anda, baik oleh Anda maupun pihak lain yang menggunakan Akun Anda, dengan cara yang bertentangan dengan Ketentuan Layanan ini atau peraturan perundang-undangan yang berlaku.",
    // ---- 11. Kekayaan Intelektual ----
    "help.terms.s11.title": "11. Kekayaan Intelektual",
    "help.terms.s11.p1":
      "Website dan Layanan, termasuk nama, logo, desain, dan merek Tinulung dan Bakulanku, dilindungi oleh hak cipta, merek, dan hak kekayaan intelektual lainnya berdasarkan hukum Republik Indonesia.",
    "help.terms.s11.p2":
      "Kami memberikan Anda lisensi terbatas yang tidak eksklusif, dapat ditarik kembali, dan tidak dapat dialihkan untuk mengakses dan menggunakan Website hanya untuk keperluan pribadi terkait penggunaan Layanan.",
    "help.terms.s11.p3":
      "Anda tidak boleh menyalin, memodifikasi, mendistribusikan, menjual, atau mengeksploitasi Website atau Layanan, atau mengakses Website secara tidak sah dengan program otomatis, tanpa persetujuan tertulis terlebih dahulu dari Kami.",
    // ---- 12. Penyelesaian Masalah ----
    "help.terms.s12.title": "12. Penyelesaian Masalah",
    "help.terms.s12.p1a":
      "Bila Anda mengalami gangguan, mengetahui atau menduga Akun Anda diretas atau disalahgunakan, atau perangkat Anda hilang atau dicuri, segera laporkan kepada Kami melalui halaman",
    "help.terms.s12.p1link": "Bantuan & Laporan",
    "help.terms.s12.p1b": "atau email",
    "help.terms.s12.p1c":
      "agar Kami dapat mengambil tindakan yang diperlukan.",
    "help.terms.s12.p2":
      "Bila Anda mengalami kendala terkait Layanan atau pembayaran, sampaikan keluhan Anda melalui halaman Bantuan & Laporan atau email di atas. Sertakan informasi yang cukup, seperti ringkasan kejadian, nomor pesanan, dan alamat email serta nomor HP terdaftar Anda.",
    "help.terms.s12.p3":
      "Kami akan memverifikasi laporan Anda dengan mencocokkan informasi yang Anda berikan dengan data Akun Anda. Kami dapat menolak menindaklanjuti laporan bila informasinya tidak cocok atau tidak didukung fakta yang cukup dan jelas.",
    "help.terms.s12.p4":
      "Terhadap laporan tertentu, Kami dapat memfasilitasi penyelesaian antara Anda dan Mitra Driver secara damai dan kekeluargaan. Bila Anda merasa perlu mengambil tindakan lain, termasuk tindakan hukum, Anda dapat melakukannya atas tanggung jawab pribadi Anda sepenuhnya.",
    // ---- 13. Pembekuan Akun ----
    "help.terms.s13.title": "13. Pembekuan Akun",
    "help.terms.s13.p1":
      "Akun Anda dapat dibekukan untuk sementara waktu atau secara permanen, antara lain bila:",
    "help.terms.s13.li1":
      "Anda melaporkan Akun Anda digunakan atau diduga disalahgunakan oleh orang lain;",
    "help.terms.s13.li2":
      "Kami mempunyai alasan yang cukup untuk menduga Akun Anda telah dialihkan atau digunakan oleh orang lain;",
    "help.terms.s13.li3":
      "Kami menduga telah terjadi hal yang dapat merugikan Kami, Anda, Mitra Driver, atau pihak lain; atau",
    "help.terms.s13.li4":
      "Anda menggunakan Website atau Layanan dengan cara yang bertentangan dengan Ketentuan Layanan ini atau peraturan perundang-undangan yang berlaku.",
    "help.terms.s13.p2a":
      "Bila Akun Anda dibekukan dan Anda mempunyai bukti yang jelas bahwa Akun Anda seharusnya tidak dibekukan, Anda dapat menyampaikan bukti tersebut melalui halaman",
    "help.terms.s13.p2link": "Bantuan & Laporan",
    "help.terms.s13.p2b": "atau email",
    "help.terms.s13.p2c":
      "Setelah pemeriksaan lebih lanjut, Kami akan menentukan untuk mengakhiri atau melanjutkan pembekuan tersebut.",
    "help.terms.s13.p3":
      "Anda tetap bertanggung jawab untuk menyelesaikan kewajiban-kewajiban Anda yang telah timbul sebelum pembekuan Akun Anda.",
    // ---- 14. Tindakan yang Kami Anggap Perlu ----
    "help.terms.s14.title": "14. Tindakan yang Kami Anggap Perlu",
    "help.terms.s14.p1":
      "Bila Kami mengetahui atau mempunyai alasan yang cukup untuk menduga bahwa Anda telah melakukan tindakan yang bertentangan dengan Ketentuan Layanan ini atau peraturan perundang-undangan yang berlaku, Kami berhak membekukan Akun Anda untuk sementara atau permanen, menghentikan akses Anda terhadap Website, melakukan pemeriksaan, menuntut ganti kerugian, melaporkan kepada pihak berwenang, atau mengambil tindakan lain yang Kami anggap perlu, termasuk tindakan hukum pidana maupun perdata.",
    "help.terms.s14.p2a":
      "Kami akan menindaklanjuti laporan adanya pelanggaran yang Anda lakukan, antara lain pelecehan atau kekerasan terhadap Mitra Driver dan tindakan penipuan. Ketentuan ini berlaku sebaliknya bila Anda mengalami perlakuan yang sama dari Mitra Driver — laporkan kepada Kami melalui halaman",
    "help.terms.s14.p2link": "Bantuan & Laporan",
    "help.terms.s14.p2b": "atau email",
    // ---- 15. Batasan Tanggung Jawab Kami ----
    "help.terms.s15.title": "15. Batasan Tanggung Jawab Kami",
    "help.terms.s15.p1":
      "Kami menyediakan Website sebagaimana adanya dan tidak menyatakan atau menjamin bahwa keandalan, ketepatan waktu, kualitas, ketersediaan, akurasi, atau keamanan Website akan selalu memenuhi harapan Anda. Layanan disediakan oleh Mitra Driver sebagai pihak ketiga yang independen.",
    "help.terms.s15.p2":
      "Kami tidak bertanggung jawab atas kerugian atau kerusakan yang disebabkan oleh kegagalan atau kesalahan Mitra Driver, atau oleh kegagalan Anda mematuhi Ketentuan Layanan ini.",
    "help.terms.s15.p3":
      "Website dapat mengalami keterbatasan, penundaan, dan masalah lain dalam penggunaan internet dan komunikasi elektronik, termasuk perangkat Anda tidak terhubung ke internet atau berada di luar jangkauan. Kami tidak bertanggung jawab atas keterlambatan atau kerugian yang diakibatkan oleh masalah tersebut.",
    // ---- 16. Keadaan Kahar ----
    "help.terms.s16.title": "16. Keadaan Kahar",
    "help.terms.s16.p1":
      "Website dapat terganggu oleh kejadian di luar kewenangan atau kendali Kami (“Keadaan Kahar”), termasuk bencana alam, gangguan listrik, gangguan telekomunikasi, dan kebijakan pemerintah. Anda setuju untuk membebaskan Kami dari setiap tuntutan dan tanggung jawab bila Kami tidak dapat memfasilitasi Layanan, baik sebagian maupun seluruhnya, karena suatu Keadaan Kahar.",
    // ---- 17. Hukum yang Mengatur ----
    "help.terms.s17.title": "17. Hukum yang Mengatur",
    "help.terms.s17.p1":
      "Ketentuan Layanan ini diatur berdasarkan hukum Republik Indonesia.",
    // ---- 18. Sengketa ----
    "help.terms.s18.title": "18. Sengketa",
    "help.terms.s18.p1":
      "Setiap perselisihan yang timbul dari penggunaan Website atau Layanan diselesaikan terlebih dahulu secara musyawarah untuk mufakat antara Anda dan Kami.",
    "help.terms.s18.p2":
      "Bila musyawarah tidak mencapai kesepakatan, perselisihan diselesaikan melalui pengadilan yang berwenang berdasarkan hukum Republik Indonesia. Selama proses penyelesaian sengketa, Anda dan Kami harus tetap menjalankan kewajiban berdasarkan Ketentuan Layanan ini, kecuali ditetapkan dan disepakati sebaliknya.",
    // ---- 19. Lain-lain ----
    "help.terms.s19.title": "19. Lain-lain",
    "help.terms.s19.p1":
      "Anda mengerti dan setuju bahwa Ketentuan Layanan ini merupakan perjanjian dalam bentuk elektronik, dan tindakan Anda menekan tombol “daftar” saat membuka Akun atau tombol “masuk” saat mengakses Akun Anda merupakan persetujuan aktif Anda untuk mengikatkan diri dalam perjanjian dengan Kami, sehingga keberlakuan Ketentuan Layanan ini sah dan mengikat secara hukum.",
    "help.terms.s19.p2":
      "Anda tidak dapat mengalihkan hak Anda berdasarkan Ketentuan Layanan ini tanpa persetujuan tertulis sebelumnya dari Kami.",
    "help.terms.s19.p3":
      "Bila Anda melanggar ketentuan dalam Ketentuan Layanan ini dan Kami tidak mengambil tindakan secara langsung, bukan berarti Kami mengesampingkan hak Kami untuk mengambil tindakan yang diperlukan di kemudian hari.",
    "help.terms.s19.p4":
      "Ketentuan ini tetap berlaku bahkan setelah pembekuan Akun Anda atau setelah berakhirnya perjanjian ini antara Anda dan Kami.",
    "help.terms.s19.p5":
      "Bila salah satu ketentuan dalam Ketentuan Layanan ini tidak dapat diberlakukan, hal tersebut tidak akan memengaruhi ketentuan lainnya.",
    "help.terms.s19.p6":
      "Kami dapat memperbarui Ketentuan Layanan ini dari waktu ke waktu. Versi terbaru berlaku setelah dipublikasikan di halaman ini, dan tanggal berlakunya tercantum di bagian atas halaman.",
    // ---- 20. Cara Menghubungi Kami ----
    "help.terms.s20.title": "20. Cara Menghubungi Kami",
    "help.terms.s20.p1a": "Anda dapat menghubungi Kami melalui halaman",
    "help.terms.s20.p1link": "Bantuan & Laporan",
    "help.terms.s20.p1b": "di Website atau melalui email ke",
    "help.terms.s20.p1c":
      "Semua korespondensi Anda akan direkam dan disimpan untuk arsip Kami.",
    // ---- Kebijakan Privasi (11 Des 2026) ----
    // Ditulis dari praktik nyata Tinulung saja: data yang memang
    // dikumpulkan, pihak yang memang menerima data, dan pengamanan
    // yang memang dipakai. Tidak ada nama badan usaha / alamat kantor
    // (belum ada PT) dan tidak ada klaim praktik yang belum ada.
    "help.meta.privacy": "Kebijakan Privasi — Tinulung",
    "help.privacy.title": "Kebijakan Privasi",
    "help.privacy.back": "Kembali ke Bantuan",
    "help.privacy.effective": "Mulai dari Desember 2026",
    "help.privacy.intro":
      "Kebijakan ini menjelaskan data apa yang Tinulung kumpulkan saat Anda memakai layanan, untuk apa data itu dipakai, kepada siapa data dibagikan, dan hak Anda atas data tersebut.",
    "help.privacy.s1.title": "1. Data yang kami kumpulkan",
    "help.privacy.s1.p1":
      "Saat Anda mendaftar dan memesan, kami mengumpulkan nama, nomor HP, dan alamat email bila Anda mendaftar atau masuk lewat email atau akun Google (nama dan email dari akun Google Anda).",
    "help.privacy.s1.p2":
      "Saat memesan, kami mengumpulkan alamat jemput, alamat tujuan, dan pemberhentian bila ada, alamat yang Anda simpan, serta lokasi GPS: lokasi Anda saat memesan dan lokasi driver selama perjalanan, supaya Anda bisa melihat posisi driver di peta.",
    "help.privacy.s1.p3":
      "Kami juga menyimpan isi chat per order, rating dan ulasan yang Anda berikan, foto bukti layanan antar yang diambil driver, riwayat order, serta saldo dan poin Anda.",
    "help.privacy.s2.title": "2. Cara data dipakai",
    "help.privacy.s2.p1":
      "Data dipakai untuk mencarikan driver terdekat, menampilkan posisi driver saat perjalanan, memproses pembayaran, mengirim kode OTP untuk masuk dan verifikasi, serta memberi dukungan pelanggan bila Anda menghubungi kami.",
    "help.privacy.s2.p2":
      "Data juga dipakai untuk menjaga keamanan akun, misalnya memastikan hanya Anda yang bisa mengganti kata sandi atau nomor HP Anda.",
    "help.privacy.s3.title": "3. Data yang dibagikan ke pihak lain",
    "help.privacy.s3.p1":
      "Driver yang ditugaskan menerima nama Anda serta titik jemput dan tujuan order — hanya itu yang ia perlukan untuk menjemput Anda.",
    "help.privacy.s3.p2":
      "Pembayaran diproses oleh penyedia pembayaran (Duitku dan DANA). Tinulung tidak menyimpan nomor kartu atau nomor rekening Anda; data pembayaran ditangani langsung oleh penyedia tersebut.",
    "help.privacy.s3.p3":
      "Kode OTP dikirim lewat WhatsApp oleh penyedia pesan kami (MessageCentral), peta dan rute memakai TomTom, dan kode verifikasi email dikirim lewat Resend. Data Anda tidak dijual kepada siapa pun.",
    "help.privacy.s4.title": "4. Penyimpanan dan keamanan",
    "help.privacy.s4.p1":
      "Kata sandi Anda disimpan sebagai hash yang tidak bisa dibaca kembali. Kode OTP dan kode verifikasi email juga disimpan sebagai hash dan hanya berlaku sebentar; token sekali pakai kedaluwarsa setelah dipakai atau lewat waktunya.",
    "help.privacy.s4.p2":
      "Bila Anda mengganti kata sandi, semua sesi masuk Anda di perangkat lain dicabut sehingga Anda harus masuk ulang.",
    "help.privacy.s5.title": "5. Cookie dan data di perangkat",
    "help.privacy.s5.p1":
      "Pilihan bahasa, tema terang atau malam, dan sesi masuk Anda disimpan di perangkat Anda supaya Anda tidak perlu mengaturnya ulang setiap kali berkunjung.",
    "help.privacy.s6.title": "6. Hak Anda",
    "help.privacy.s6.p1":
      "Anda bisa melihat dan mengubah profil Anda, mengganti nomor HP dengan verifikasi OTP, menghapus alamat yang tersimpan, dan menukar poin Anda menjadi saldo.",
    "help.privacy.s6.p2":
      "Bila Anda ingin akun Anda dihapus, hubungi kami lewat email di bawah — kami akan menghapus data akun Anda setelah memastikan permintaan itu benar dari Anda.",
    "help.privacy.s7.title": "7. Perubahan dan kontak",
    "help.privacy.s7.p1":
      "Bila kebijakan ini berubah, versi terbaru diumumkan di halaman ini. Pertanyaan soal data Anda bisa dikirim lewat email di bawah ini.",
  },
  en: {
    // ---- Help (HelpCenter) ----
    "help.back": "Back",
    "help.backToHelpList": "Back to the Help list",
    "help.title": "Help",
    "help.myReports": "My reports",
    "help.history": "Transaction history",
    "help.searchTitle": "Search for an issue you're having",
    "help.searchPlaceholder": "Something about...",
    "help.clearSearch": "Clear",
    "help.soon": "Coming soon",
    "help.noResultsPrefix": "No results for",
    "help.noMatchPrefix": "No questions matching",
    "help.noMatchSuffix": "in this topic.",
    "help.noQuestions": "No questions in this topic yet.",
    "help.stillNeedHelp": "Still need help? Contact us at",
    "help.contactUs": "Contact us",
    // ---- Metadata ----
    "help.meta.help": "Help — Tinulung",
    "help.meta.reports": "My reports — Tinulung",
    "help.meta.terms": "Terms of Service — Tinulung",
    // ---- My reports ----
    "help.reports.back": "Back to Help",
    "help.reports.emptyTitle": "No reports yet.",
    "help.reports.emptySub":
      "Reports you create will appear here, along with their handling status.",
    // Report form (11 Dec 2026) — saved to tinulung_customer_reports.
    "help.reports.formTitle": "Create a report",
    "help.reports.categoryLabel": "Category",
    "help.reports.catDriver": "Driver / service",
    "help.reports.catPayment": "Payment / balance",
    "help.reports.catApp": "App / error",
    "help.reports.catOther": "Other",
    "help.reports.orderLabel": "Related order (optional)",
    "help.reports.orderNone": "No related order",
    "help.reports.messageLabel": "Tell us what happened",
    "help.reports.messagePlaceholder":
      "Describe what happened, when, and which order if any. At least 10 characters.",
    "help.reports.submit": "Send report",
    "help.reports.sending": "Sending…",
    "help.reports.success": "Report sent. We will follow up on it and its status will show below.",
    "help.reports.failed": "Report failed to send. Please try again.",
    "help.reports.needLogin": "Sign in first to create a report.",
    "help.reports.needLoginBtn": "Sign in",
    "help.reports.listTitle": "My reports",
    "help.reports.statusOpen": "New",
    "help.reports.statusProgress": "In progress",
    "help.reports.statusResolved": "Resolved",
    "help.reports.statusRejected": "Rejected",
    "help.reports.loadError": "Your reports could not be loaded. Check your connection, then try again.",
    "help.reports.retry": "Try again",
    "help.reports.adminNote": "Admin reply",
    "help.reports.loading": "Loading…",
    // ---- Terms of Service: header + summary ----
    "help.terms.title": "Terms of Service",
    "help.terms.back": "Back to Help",
    "help.terms.effective": "Effective from December 2026",
    "help.terms.greeting": "Greetings from Tinulung!",
    "help.terms.intro":
      "Like most service providers, We have Terms of Service that You must agree to before You can use Our services. To make them easy to read, here is a summary of the key points.",
    "help.terms.sum1":
      "These Terms of Service are an agreement between You as the user and Tinulung by Bakulanku, to avoid misunderstandings in the future.",
    "help.terms.sum2":
      "Tinulung is an online ride-hailing service from Bakulanku serving the Madiun Residency: T-Bike, T-Car, T-Delivere, T-Mart, and T-Shop, with T-Food coming soon.",
    "help.terms.sum3":
      "To create an account and place orders, You register with Your name, email address, and phone number, then verify Your phone number with the OTP code sent via WhatsApp.",
    "help.terms.sum4":
      "The OTP code is confidential. Never share Your OTP code with anyone, including anyone claiming to be from Tinulung.",
    "help.terms.sum5":
      "The total fare is shown before You order. You can pay with Cash, QRIS, or Saldo Bakulanku.",
    "help.terms.sum6":
      "Vouchers and points are subject to their respective terms and conditions. Vouchers cannot be exchanged for cash and cannot be combined.",
    "help.terms.sum7": "You can read the full Terms of Service below.",
    // ---- 1. General Provisions ----
    "help.terms.s1.title": "1. General Provisions",
    "help.terms.s1.p1":
      "Please read all of these Terms of Service before accessing or using the Tinulung Website.",
    "help.terms.s1.p2":
      "These Terms of Service are an agreement between the user (“You”) and Tinulung by Bakulanku (“We”), an online ride-hailing service from Bakulanku. These Terms of Service govern Your access to and use of the Tinulung website (hereinafter referred to as the “Website”), as well as the ordering and use of the services available on the Website (hereinafter referred to as the “Services”).",
    "help.terms.s1.p3":
      "By agreeing to these Terms of Service, You also agree to the terms and conditions applicable to each Service and to every voucher You use, which form an inseparable part of these Terms of Service.",
    // ---- 2. Use of the Website and Services ----
    "help.terms.s2.title": "2. Use of the Website and Services",
    "help.terms.s2.p1":
      "Access to and use of the Website are subject to these Terms of Service.",
    "help.terms.s2.p2":
      "You are entirely free to choose whether or not to use the Website, whether or not to use the Services available on the Website, or to stop using the Website.",
    "help.terms.s2.p3":
      "Tinulung connects You with Driver Partners available around Your location. Therefore, some Services cannot be used if You have not enabled the location feature on Your device.",
    "help.terms.s2.p4":
      "When a Driver Partner accepts Your order, We will inform You of Your order status through the Website.",
    "help.terms.s2.p5":
      "While a trip is in progress, You can contact the driver via chat in the order detail in the Activity menu. After the trip is complete, You can rate the trip.",
    "help.terms.s2.p6":
      "In an emergency, call the emergency numbers 112, 110, 118, or 119.",
    "help.terms.s2.p7":
      "You can cancel an order while the order status still allows cancellation on the Website.",
    // ---- 3. Opening and Accessing Your Account ----
    "help.terms.s3.title": "3. Opening and Accessing Your Account",
    "help.terms.s3.p1":
      "Before using the Website, You must agree to these Terms of Service and register by providing the information We require. When registering, We will ask You to provide Your full name, email address, and Your own valid personal phone number to create an account (“Account”).",
    "help.terms.s3.p2":
      "After registration, Our system sends a verification code (OTP) via WhatsApp to the phone number You provided. You need to verify Your phone number by entering that code.",
    "help.terms.s3.p3":
      "One phone number can only be used for one Account. You cannot create a new Account with a phone number that is already registered. The same applies if You later change Your phone number in the Account settings.",
    "help.terms.s3.p4":
      "If You have signed out of Your Account, You can sign back in with Your registered email address or phone number and Your password, with the OTP code sent to Your registered phone number, or with Your Google account.",
    "help.terms.s3.p5":
      "The OTP code is generated automatically by Our system. We do not know and will never ask for Your OTP code. Never tell Your OTP code to anyone, not even to Us or to anyone else claiming to be Our representative.",
    "help.terms.s3.p6":
      "You can change Your name and phone number on the Profile page. If Your phone number changes, the new number is only saved after You verify it with the OTP code sent to that new number.",
    // ---- 4. Tinulung Services ----
    "help.terms.s4.title": "4. Tinulung Services",
    "help.terms.s4.p1": "The services available on the Website are:",
    "help.terms.s4.li1":
      "rides by motorbike, including T-Bike Comfort for larger motorbikes.",
    "help.terms.s4.li2":
      "rides by car, available in Hemat and XL variants.",
    "help.terms.s4.li3":
      "package delivery: Delivery Motor, Delivery Mobil, and Hemat (Same Day).",
    "help.terms.s4.li4": "shopping at a store You choose.",
    "help.terms.s4.li5": "personal shopper.",
    "help.terms.s4.li6":
      "food ordering; currently “Coming soon” and not yet bookable.",
    "help.terms.s4.p2":
      "The Driver Partner service area covers the Madiun Residency: Madiun City, Madiun Regency, Magetan, Ngawi, Ponorogo, and Pacitan. Passenger orders can be intercity, not only within the city.",
    // ---- 5. Fares and Payment ----
    "help.terms.s5.title": "5. Fares and Payment",
    "help.terms.s5.p1":
      "The total fare is shown on the Website before You order, based on the route distance and the type of Service You choose. Fares may change according to distance and Service type.",
    "help.terms.s5.p2":
      "You can pay with Cash, QRIS, or Saldo Bakulanku. If You pay with Saldo Bakulanku, Your balance must cover the total fare of the order.",
    "help.terms.s5.p3":
      "We reserve the right to refuse or delay Your payment if there are indications of fraud, deception, or a violation of these Terms of Service.",
    // ---- 6. Promotions, Vouchers, and Points ----
    "help.terms.s6.title": "6. Promotions, Vouchers, and Points",
    "help.terms.s6.p1":
      "We may offer deals or promotions (“Offers”) in the form of vouchers for the use of the Services (“Vouchers”). Your use of a Voucher is subject to the specific terms and conditions of that Voucher. Please check them carefully before using a Voucher.",
    "help.terms.s6.p2": "The vouchers currently available are:",
    "help.terms.s6.li1a": "Rp5.000 discount",
    "help.terms.s6.li1b":
      "for T-Bike and T-Car, valid when the total fare is at least Rp15.000, once per customer per day.",
    "help.terms.s6.li2a": "50% discount for new users only",
    "help.terms.s6.li2b":
      ", valid for all bookable Services, when the total fare is at least Rp17.000, with a maximum discount of Rp7.000, once per customer, only for customers who have never completed a single order.",
    "help.terms.s6.p3a":
      "Vouchers cannot be exchanged for cash, cannot be refunded, and cannot be resold or transferred. Vouchers cannot be combined with other vouchers. The full terms and conditions of each voucher are listed on the",
    "help.terms.s6.p3link": "Promo & Voucher",
    "help.terms.s6.p4":
      "Poin Tinulung: You receive 100 points when You register; every completed order gives 1 point per Rp1.000 of total fare; 100 points can be exchanged for Rp1.000 of Saldo Bakulanku.",
    "help.terms.s6.p5":
      "You agree to use Offers in accordance with their terms, conditions, and intended purpose, and not to misuse, duplicate, or cash out such Offers.",
    // ---- 7. Personal Information ----
    "help.terms.s7.title": "7. Personal Information",
    "help.terms.s7.p1":
      "The personal information You provide when opening an Account — such as Your name, email address, phone number, and location data — is used to operate the Services, including ordering, matching with Driver Partners, and payment.",
    "help.terms.s7.p2":
      "Detailed provisions regarding the collection, storage, and use of Your personal data will be governed by the Tinulung Privacy Notice.",
    // ---- 8. Your Account ----
    "help.terms.s8.title": "8. Your Account",
    "help.terms.s8.p1":
      "Your Account may only be used by You and cannot be transferred to anyone else for any reason. We reserve the right to refuse to facilitate orders if We know or have sufficient reason to suspect that You have transferred or allowed Your Account to be used by someone else.",
    "help.terms.s8.p2":
      "The security and confidentiality of Your Account, including Your registered name, registered email address, registered phone number, and OTP code, are entirely Your personal responsibility. All losses and risks arising from Your failure to safeguard their security and confidentiality are borne by You alone. Any use or order made through Your Account will be regarded by Us as a legitimate request from You.",
    "help.terms.s8.p3a":
      "Notify Us immediately if You know or suspect that Your Account is being used without Your knowledge and consent, via the",
    "help.terms.s8.p3link": "Help & Reports",
    "help.terms.s8.p3b": "page or by email at",
    // ---- 9. Your Representations ----
    "help.terms.s9.title": "9. Your Representations",
    "help.terms.s9.p1":
      "You represent and warrant that You use the Website and Services only for the purposes set out in these Terms of Service, and do not misuse them for fraudulent purposes, causing inconvenience to others, placing fake orders, or any other act that may cause loss to another party.",
    "help.terms.s9.p2":
      "You understand that the risks arising from the use of the Website and Services are entirely Your responsibility, and You release Us from any claims in connection with damage or disruption caused by unauthorized access by another party.",
    "help.terms.s9.p3": "The maps displayed on the Website use TomTom Maps.",
    "help.terms.s9.p4":
      "You indemnify Us against any liability, loss, claim, or cost arising from Your violation of these Terms of Service.",
    // ---- 10. Your Responsibilities ----
    "help.terms.s10.title": "10. Your Responsibilities",
    "help.terms.s10.p1":
      "You are fully responsible for the decisions You make to use or access the Website and Services. Treat Driver Partners with respect and do not engage in unlawful, threatening, or harassing behaviour or actions while using the Services.",
    "help.terms.s10.p2":
      "You are fully responsible for any loss or claim arising from the use of the Website or Services through Your Account, whether by You or by another party using Your Account, in a manner contrary to these Terms of Service or applicable laws and regulations.",
    // ---- 11. Intellectual Property ----
    "help.terms.s11.title": "11. Intellectual Property",
    "help.terms.s11.p1":
      "The Website and Services, including the names, logos, designs, and trademarks of Tinulung and Bakulanku, are protected by copyright, trademark, and other intellectual property rights under the laws of the Republic of Indonesia.",
    "help.terms.s11.p2":
      "We grant You a limited, non-exclusive, revocable, and non-transferable licence to access and use the Website solely for personal purposes related to the use of the Services.",
    "help.terms.s11.p3":
      "You must not copy, modify, distribute, sell, or exploit the Website or Services, or access the Website unlawfully using automated programs, without Our prior written consent.",
    // ---- 12. Resolving Issues ----
    "help.terms.s12.title": "12. Resolving Issues",
    "help.terms.s12.p1a":
      "If You experience a disruption, know or suspect that Your Account has been hacked or misused, or Your device is lost or stolen, report it to Us immediately via the",
    "help.terms.s12.p1link": "Help & Reports",
    "help.terms.s12.p1b": "page or by email at",
    "help.terms.s12.p1c": "so that We can take the necessary action.",
    "help.terms.s12.p2":
      "If You experience an issue related to the Services or payment, submit Your complaint via the Help & Reports page or the email above. Include sufficient information, such as a summary of the incident, the order number, and Your registered email address and phone number.",
    "help.terms.s12.p3":
      "We will verify Your report by matching the information You provide with Your Account data. We may refuse to follow up on a report if the information does not match or is not supported by sufficient and clear facts.",
    "help.terms.s12.p4":
      "For certain reports, We may facilitate an amicable, family-style settlement between You and the Driver Partner. If You feel the need to take other action, including legal action, You may do so entirely at Your own personal responsibility.",
    // ---- 13. Account Suspension ----
    "help.terms.s13.title": "13. Account Suspension",
    "help.terms.s13.p1":
      "Your Account may be suspended temporarily or permanently, including if:",
    "help.terms.s13.li1":
      "You report that Your Account is being used or is suspected of being misused by someone else;",
    "help.terms.s13.li2":
      "We have sufficient reason to suspect that Your Account has been transferred or used by someone else;",
    "help.terms.s13.li3":
      "We suspect that something has occurred that may harm Us, You, a Driver Partner, or another party; or",
    "help.terms.s13.li4":
      "You use the Website or Services in a manner contrary to these Terms of Service or applicable laws and regulations.",
    "help.terms.s13.p2a":
      "If Your Account is suspended and You have clear evidence that Your Account should not have been suspended, You may submit that evidence via the",
    "help.terms.s13.p2link": "Help & Reports",
    "help.terms.s13.p2b": "page or by email at",
    "help.terms.s13.p2c":
      "After further review, We will decide whether to end or continue the suspension.",
    "help.terms.s13.p3":
      "You remain responsible for fulfilling Your obligations that arose before the suspension of Your Account.",
    // ---- 14. Actions We Deem Necessary ----
    "help.terms.s14.title": "14. Actions We Deem Necessary",
    "help.terms.s14.p1":
      "If We know or have sufficient reason to suspect that You have taken action contrary to these Terms of Service or applicable laws and regulations, We reserve the right to suspend Your Account temporarily or permanently, terminate Your access to the Website, conduct an investigation, claim compensation, report to the authorities, or take any other action We deem necessary, including criminal or civil legal action.",
    "help.terms.s14.p2a":
      "We will follow up on reports of violations You commit, including harassment or violence against Driver Partners and acts of fraud. This provision applies in reverse if You experience the same treatment from a Driver Partner — report it to Us via the",
    "help.terms.s14.p2link": "Help & Reports",
    "help.terms.s14.p2b": "page or by email at",
    // ---- 15. Limitation of Our Liability ----
    "help.terms.s15.title": "15. Limitation of Our Liability",
    "help.terms.s15.p1":
      "We provide the Website as is and do not represent or warrant that the reliability, timeliness, quality, availability, accuracy, or security of the Website will always meet Your expectations. The Services are provided by Driver Partners as independent third parties.",
    "help.terms.s15.p2":
      "We are not responsible for any loss or damage caused by the failure or fault of a Driver Partner, or by Your failure to comply with these Terms of Service.",
    "help.terms.s15.p3":
      "The Website may experience limitations, delays, and other issues in the use of the internet and electronic communications, including Your device not being connected to the internet or being out of range. We are not responsible for delays or losses caused by such issues.",
    // ---- 16. Force Majeure ----
    "help.terms.s16.title": "16. Force Majeure",
    "help.terms.s16.p1":
      "The Website may be disrupted by events beyond Our authority or control (“Force Majeure”), including natural disasters, power outages, telecommunication disruptions, and government policies. You agree to release Us from any claims and liability if We are unable to facilitate the Services, in whole or in part, due to a Force Majeure event.",
    // ---- 17. Governing Law ----
    "help.terms.s17.title": "17. Governing Law",
    "help.terms.s17.p1":
      "These Terms of Service are governed by the laws of the Republic of Indonesia.",
    // ---- 18. Disputes ----
    "help.terms.s18.title": "18. Disputes",
    "help.terms.s18.p1":
      "Any dispute arising from the use of the Website or Services shall first be resolved through deliberation to reach a consensus between You and Us.",
    "help.terms.s18.p2":
      "If deliberation does not reach an agreement, the dispute shall be resolved through the competent court under the laws of the Republic of Indonesia. During the dispute resolution process, You and We must continue to fulfil Our obligations under these Terms of Service, unless otherwise determined and agreed.",
    // ---- 19. Miscellaneous ----
    "help.terms.s19.title": "19. Miscellaneous",
    "help.terms.s19.p1":
      "You understand and agree that these Terms of Service constitute an agreement in electronic form, and Your act of pressing the “register” button when opening an Account or the “sign in” button when accessing Your Account constitutes Your active consent to be bound by the agreement with Us, so that these Terms of Service are legally valid and binding.",
    "help.terms.s19.p2":
      "You may not assign Your rights under these Terms of Service without Our prior written consent.",
    "help.terms.s19.p3":
      "If You violate any provision of these Terms of Service and We do not take action immediately, this does not mean that We waive Our right to take the necessary action at a later time.",
    "help.terms.s19.p4":
      "These provisions remain in effect even after the suspension of Your Account or after the termination of this agreement between You and Us.",
    "help.terms.s19.p5":
      "If any provision of these Terms of Service cannot be enforced, this will not affect the other provisions.",
    "help.terms.s19.p6":
      "We may update these Terms of Service from time to time. The latest version takes effect after it is published on this page, and its effective date is stated at the top of the page.",
    // ---- 20. How to Contact Us ----
    "help.terms.s20.title": "20. How to Contact Us",
    "help.terms.s20.p1a": "You can contact Us via the",
    "help.terms.s20.p1link": "Help & Reports",
    "help.terms.s20.p1b": "page on the Website or by email to",
    "help.terms.s20.p1c":
      "All of Your correspondence will be recorded and kept for Our records.",
    // ---- Privacy Policy (11 Dec 2026) ----
    "help.meta.privacy": "Privacy Policy — Tinulung",
    "help.privacy.title": "Privacy Policy",
    "help.privacy.back": "Back to Help",
    "help.privacy.effective": "Effective December 2026",
    "help.privacy.intro":
      "This policy explains what data Tinulung collects when you use the service, what it is used for, who it is shared with, and your rights over that data.",
    "help.privacy.s1.title": "1. Data we collect",
    "help.privacy.s1.p1":
      "When you sign up and order, we collect your name, phone number, and email address if you sign up or sign in with email or a Google account (name and email from your Google account).",
    "help.privacy.s1.p2":
      "When you order, we collect your pickup address, destination address, and stops if any, addresses you have saved, and GPS location: your location when ordering and the driver's location during the trip, so you can see the driver's position on the map.",
    "help.privacy.s1.p3":
      "We also store your per-order chat messages, ratings and reviews you leave, delivery proof photos taken by the driver, your order history, and your balance and points.",
    "help.privacy.s2.title": "2. How data is used",
    "help.privacy.s2.p1":
      "Data is used to find the nearest driver, show the driver's position during the trip, process payments, send OTP codes for sign-in and verification, and provide customer support when you contact us.",
    "help.privacy.s2.p2":
      "Data is also used to keep your account secure, for example making sure only you can change your password or phone number.",
    "help.privacy.s3.title": "3. Data shared with other parties",
    "help.privacy.s3.p1":
      "The assigned driver receives your name and the order's pickup point and destination — only what they need to pick you up.",
    "help.privacy.s3.p2":
      "Payments are processed by payment providers (Duitku and DANA). Tinulung does not store your card number or bank account number; payment data is handled directly by those providers.",
    "help.privacy.s3.p3":
      "OTP codes are sent via WhatsApp by our messaging provider (MessageCentral), maps and routes use TomTom, and email verification codes are sent via Resend. Your data is never sold to anyone.",
    "help.privacy.s4.title": "4. Storage and security",
    "help.privacy.s4.p1":
      "Your password is stored as a hash that cannot be read back. OTP codes and email verification codes are also stored as hashes and are only valid briefly; one-time tokens expire after use or after their time runs out.",
    "help.privacy.s4.p2":
      "If you change your password, all of your sign-in sessions on other devices are revoked, so you must sign in again.",
    "help.privacy.s5.title": "5. Cookies and on-device data",
    "help.privacy.s5.p1":
      "Your language choice, light or dark theme, and sign-in session are stored on your device so you do not have to set them again on every visit.",
    "help.privacy.s6.title": "6. Your rights",
    "help.privacy.s6.p1":
      "You can view and edit your profile, change your phone number with OTP verification, delete saved addresses, and redeem your points for balance.",
    "help.privacy.s6.p2":
      "If you want your account deleted, contact us at the email below — we will delete your account data after confirming the request really comes from you.",
    "help.privacy.s7.title": "7. Changes and contact",
    "help.privacy.s7.p1":
      "If this policy changes, the latest version is announced on this page. Questions about your data can be sent to the email below.",
  },
};
