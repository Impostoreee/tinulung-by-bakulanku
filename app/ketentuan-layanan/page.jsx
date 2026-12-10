import Link from "next/link";
import ServiceIcon from "../components/ServiceIcon";

export const metadata = { title: "Ketentuan Layanan — Tinulung" };

// Halaman "Ketentuan Layanan" Tinulung (10 Des 2026). STRUKTUR
// (urutan 20 bagian + ringkasan "poin-poin penting" di awal)
// mengikuti halaman Syarat dan Ketentuan aplikasi ojek referensi
// (gojek.com/id-id/terms-and-condition/gojek) atas permintaan
// Andrea — teksnya ditulis BARU untuk Tinulung dengan fakta asli
// (layanan, wilayah, tarif, pembayaran, voucher, poin, kontak),
// BUKAN salinan kata per kata teks hukum referensi. Yang sengaja
// TIDAK ditulis: nama PT/CV, alamat usaha, nomor registrasi
// (tidak ada PT); batas usia (belum diputuskan); biaya layanan
// tambahan dan biaya pembatalan (belum diputuskan); klaim asuransi
// kecelakaan (Tinulung tidak punya); sub-bagian otentikasi
// perangkat sidik jari/wajah dan akun dorman/pentautan akun
// (fitur/kebijakan itu belum ada di Tinulung). Kebijakan Privasi
// rinci adalah halaman terpisah (langkah lanjutan).
export default function TermsPage() {
  return (
    <div className="kl-page">
      <div className="kl-head">
        <Link href="/tanya-jawab" className="kl-back" aria-label="Kembali ke Bantuan">
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="kl-title">Ketentuan Layanan</h1>
      </div>

      <p className="kl-date">Mulai dari Desember 2026</p>
      <p className="kl-intro">Salam dari Tinulung!</p>
      <p className="kl-intro">
        Seperti halnya penyedia layanan pada umumnya, Kami punya Ketentuan
        Layanan yang harus Anda setujui supaya Anda bisa memakai layanan
        Kami. Agar mudah dibaca, berikut Kami rangkum poin-poin pentingnya.
      </p>
      <ul className="kl-summary">
        <li>
          Ketentuan Layanan ini adalah perjanjian antara Anda selaku pengguna
          dan Tinulung by Bakulanku, untuk menghindari kesalahpahaman di masa
          depan.
        </li>
        <li>
          Tinulung adalah layanan ojek online dari Bakulanku yang melayani
          Karesidenan Madiun: T-Bike, T-Car, T-Delivere, T-Mart, dan T-Shop,
          dengan T-Food yang segera hadir.
        </li>
        <li>
          Untuk membuat akun dan memesan, Anda mendaftar dengan nama, alamat
          email, dan nomor HP, lalu memverifikasi nomor HP Anda dengan kode
          OTP yang dikirim lewat WhatsApp.
        </li>
        <li>
          Kode OTP bersifat rahasia. Jangan pernah membagikan kode OTP Anda
          kepada siapa pun, termasuk pihak yang mengaku dari Tinulung.
        </li>
        <li>
          Total tarif ditampilkan sebelum Anda memesan. Anda dapat membayar
          Tunai, QRIS, atau Saldo Bakulanku.
        </li>
        <li>
          Voucher dan poin tunduk pada syarat dan ketentuannya masing-masing.
          Voucher tidak dapat ditukar dengan uang tunai dan tidak dapat
          digabung.
        </li>
        <li>Selengkapnya soal Ketentuan Layanan dapat Anda baca di bawah ini.</li>
      </ul>

      <section className="kl-section">
        <h2>1. Ketentuan Umum</h2>
        <p>
          Harap baca seluruh Ketentuan Layanan ini sebelum mengakses atau
          menggunakan Website Tinulung.
        </p>
        <p>
          Ketentuan Layanan ini adalah perjanjian antara pengguna
          (&ldquo;Anda&rdquo;) dan Tinulung by Bakulanku (&ldquo;Kami&rdquo;),
          layanan ojek online dari Bakulanku. Ketentuan Layanan ini mengatur
          akses dan penggunaan Anda atas situs web Tinulung (selanjutnya
          disebut &ldquo;Website&rdquo;), serta pemesanan dan penggunaan
          layanan yang tersedia di Website (selanjutnya disebut
          &ldquo;Layanan&rdquo;).
        </p>
        <p>
          Dengan menyetujui Ketentuan Layanan ini, Anda juga menyetujui syarat
          dan ketentuan yang berlaku untuk masing-masing Layanan dan untuk
          setiap voucher yang Anda gunakan, yang merupakan bagian yang tidak
          terpisahkan dari Ketentuan Layanan ini.
        </p>
      </section>

      <section className="kl-section">
        <h2>2. Penggunaan Website dan Layanan</h2>
        <p>
          Akses dan penggunaan Website tunduk pada Ketentuan Layanan ini.
        </p>
        <p>
          Anda mempunyai kebebasan penuh untuk memilih menggunakan Website
          atau tidak, menggunakan Layanan yang tersedia di Website atau tidak,
          atau berhenti menggunakan Website.
        </p>
        <p>
          Tinulung menghubungkan Anda dengan Mitra Driver yang tersedia di
          sekitar lokasi Anda. Karena itu, beberapa Layanan tidak dapat
          digunakan bila Anda tidak mengaktifkan fitur penentuan lokasi di
          perangkat Anda.
        </p>
        <p>
          Bila Mitra Driver menerima pesanan Anda, Kami akan menginformasikan
          status pesanan Anda melalui Website.
        </p>
        <p>
          Selama perjalanan berlangsung, Anda dapat menghubungi driver lewat
          chat di detail order pada menu Aktivitas. Setelah perjalanan selesai,
          Anda dapat memberikan penilaian atas perjalanan tersebut.
        </p>
        <p>
          Dalam keadaan darurat, hubungi nomor darurat 112, 110, 118, atau
          119.
        </p>
        <p>
          Anda dapat membatalkan pesanan selama status pesanan masih
          memungkinkan pembatalan di Website.
        </p>
      </section>

      <section className="kl-section">
        <h2>3. Pembukaan dan Pengaksesan Akun</h2>
        <p>
          Sebelum menggunakan Website, Anda harus menyetujui Ketentuan Layanan
          ini dan mendaftarkan diri dengan memberikan informasi yang dibutuhkan
          oleh Kami. Saat melakukan pendaftaran, Kami akan meminta Anda untuk
          memberikan nama lengkap, alamat email, dan nomor HP pribadi Anda
          yang sah untuk membuat akun (&ldquo;Akun&rdquo;).
        </p>
        <p>
          Setelah melakukan pendaftaran, sistem Kami mengirim kode verifikasi
          (OTP) lewat WhatsApp ke nomor HP yang Anda berikan. Anda perlu
          memverifikasi nomor HP Anda dengan memasukkan kode tersebut.
        </p>
        <p>
          Satu nomor HP hanya dapat dipakai untuk satu Akun. Anda tidak dapat
          membuat Akun baru dengan nomor HP yang sudah terdaftar. Hal yang
          sama juga berlaku apabila di kemudian hari Anda mengubah nomor HP
          Anda pada pengaturan Akun.
        </p>
        <p>
          Dalam hal Anda telah keluar dari Akun Anda, Anda dapat masuk kembali
          dengan alamat email atau nomor HP terdaftar dan kata sandi Anda,
          dengan kode OTP yang dikirim ke nomor HP terdaftar Anda, atau dengan
          akun Google Anda.
        </p>
        <p>
          Kode OTP dihasilkan otomatis oleh sistem Kami. Kami tidak mengetahui
          dan tidak pernah meminta kode OTP Anda. Jangan pernah memberitahukan
          kode OTP Anda kepada siapa pun, bahkan kepada Kami atau pihak lain
          yang mengaku sebagai perwakilan Kami.
        </p>
        <p>
          Anda dapat mengubah nama dan nomor HP Anda di halaman Profil. Bila
          nomor HP berubah, nomor baru hanya tersimpan setelah Anda
          memverifikasinya dengan kode OTP yang dikirim ke nomor baru tersebut.
        </p>
      </section>

      <section className="kl-section">
        <h2>4. Layanan Tinulung</h2>
        <p>Layanan yang tersedia di Website adalah:</p>
        <ul>
          <li>
            <strong>T-Bike</strong> — perjalanan dengan motor, termasuk
            T-Bike Comfort untuk motor besar.
          </li>
          <li>
            <strong>T-Car</strong> — perjalanan dengan mobil, tersedia dalam
            varian Hemat dan XL.
          </li>
          <li>
            <strong>T-Delivere</strong> — pengiriman paket: Delivery Motor,
            Delivery Mobil, dan Hemat (Same Day).
          </li>
          <li>
            <strong>T-Mart</strong> — belanja di toko yang Anda tunjuk.
          </li>
          <li>
            <strong>T-Shop</strong> — personal shopper.
          </li>
          <li>
            <strong>T-Food</strong> — pemesanan makanan; saat ini berstatus
            &ldquo;Segera&rdquo; dan belum dapat dipesan.
          </li>
        </ul>
        <p>
          Wilayah layanan Mitra Driver mencakup Karesidenan Madiun: Kota
          Madiun, Kabupaten Madiun, Magetan, Ngawi, Ponorogo, dan Pacitan.
          Pesanan penumpang dapat dilakukan antarkota, bukan hanya di dalam
          kota.
        </p>
      </section>

      <section className="kl-section">
        <h2>5. Tarif dan Pembayaran</h2>
        <p>
          Total tarif ditampilkan di Website sebelum Anda memesan,
          berdasarkan jarak rute dan jenis Layanan yang Anda pilih. Tarif dapat
          berubah mengikuti jarak dan jenis Layanan.
        </p>
        <p>
          Anda dapat membayar dengan uang Tunai, QRIS, atau Saldo Bakulanku.
          Bila Anda membayar dengan Saldo Bakulanku, saldo Anda harus
          mencukupi total tarif pesanan.
        </p>
        <p>
          Kami berhak menolak atau menunda pembayaran Anda bila terdapat
          indikasi kecurangan, penipuan, atau pelanggaran Ketentuan Layanan
          ini.
        </p>
      </section>

      <section className="kl-section">
        <h2>6. Promosi, Voucher, dan Poin</h2>
        <p>
          Kami dapat memberikan penawaran atau promosi (&ldquo;Penawaran&rdquo;)
          berupa voucher atas penggunaan Layanan (&ldquo;Voucher&rdquo;).
          Penggunaan Voucher oleh Anda tunduk pada syarat dan ketentuan khusus
          masing-masing Voucher. Harap periksa dengan cermat sebelum
          menggunakan Voucher.
        </p>
        <p>Voucher yang tersedia saat ini:</p>
        <ul>
          <li>
            <strong>Diskon Rp5.000</strong> untuk T-Bike dan T-Car, berlaku
            bila total tarif minimal Rp15.000, satu kali per pelanggan per
            hari.
          </li>
          <li>
            <strong>Diskon 50% khusus pengguna baru</strong>, berlaku untuk
            semua Layanan yang dapat dipesan, bila total tarif minimal
            Rp17.000, dengan potongan maksimal Rp7.000, satu kali per
            pelanggan, khusus pelanggan yang belum pernah menyelesaikan satu
            pun order.
          </li>
        </ul>
        <p>
          Voucher tidak dapat ditukar dengan uang tunai, tidak dapat
          dikembalikan, dan tidak dapat dijual kembali atau dialihkan. Voucher
          tidak dapat digabung dengan voucher lain. Syarat dan ketentuan
          lengkap masing-masing voucher tercantum di halaman{" "}
          <Link href="/dashboard/promo">Promo &amp; Voucher</Link>.
        </p>
        <p>
          Poin Tinulung: Anda mendapat 100 poin saat mendaftar; setiap order
          yang selesai memberi 1 poin per Rp1.000 total tarif; 100 poin dapat
          ditukar dengan Rp1.000 Saldo Bakulanku.
        </p>
        <p>
          Anda setuju untuk memakai Penawaran sesuai dengan syarat, ketentuan,
          dan maksud pemberiannya, dan tidak menyalahgunakan, menggandakan,
          atau menguangkan Penawaran tersebut.
        </p>
      </section>

      <section className="kl-section">
        <h2>7. Informasi Pribadi</h2>
        <p>
          Informasi pribadi yang Anda berikan saat membuka Akun — seperti
          nama, alamat email, nomor HP, dan data lokasi — dipakai untuk
          menjalankan Layanan, termasuk pemesanan, pencocokan dengan Mitra
          Driver, dan pembayaran.
        </p>
        <p>
          Ketentuan rinci mengenai pengumpulan, penyimpanan, dan penggunaan
          data pribadi Anda akan diatur dalam Kebijakan Privasi Tinulung.
        </p>
      </section>

      <section className="kl-section">
        <h2>8. Akun Anda</h2>
        <p>
          Akun Anda hanya dapat digunakan oleh Anda dan tidak dapat dialihkan
          kepada orang lain dengan alasan apa pun. Kami berhak menolak
          memfasilitasi pesanan bila Kami mengetahui atau mempunyai alasan
          yang cukup untuk menduga bahwa Anda telah mengalihkan atau membiarkan
          Akun Anda digunakan oleh orang lain.
        </p>
        <p>
          Keamanan dan kerahasiaan Akun Anda, termasuk nama terdaftar, alamat
          email terdaftar, nomor HP terdaftar, dan kode OTP, sepenuhnya
          merupakan tanggung jawab pribadi Anda. Semua kerugian dan risiko
          akibat kelalaian Anda menjaga keamanan dan kerahasiaan tersebut
          ditanggung oleh Anda sendiri. Setiap penggunaan atau pesanan yang
          dilakukan melalui Akun Anda akan Kami anggap sebagai permintaan yang
          sah dari Anda.
        </p>
        <p>
          Segera beri tahu Kami bila Anda mengetahui atau menduga Akun Anda
          digunakan tanpa sepengetahuan dan persetujuan Anda, melalui halaman{" "}
          <Link href="/tanya-jawab">Bantuan &amp; Laporan</Link> atau email{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.
        </p>
      </section>

      <section className="kl-section">
        <h2>9. Pernyataan Anda</h2>
        <p>
          Anda menyatakan dan menjamin bahwa Anda menggunakan Website dan
          Layanan hanya untuk tujuan sebagaimana ditentukan dalam Ketentuan
          Layanan ini, dan tidak menyalahgunakannya untuk tujuan penipuan,
          menyebabkan ketidaknyamanan kepada orang lain, melakukan pemesanan
          palsu, atau tindakan lain yang dapat menimbulkan kerugian bagi pihak
          lain.
        </p>
        <p>
          Anda memahami bahwa risiko yang timbul dari penggunaan Website dan
          Layanan sepenuhnya menjadi tanggung jawab Anda, dan Anda melepaskan
          Kami dari segala tuntutan sehubungan dengan kerusakan atau gangguan
          yang disebabkan oleh akses tidak sah oleh pihak lain.
        </p>
        <p>Peta yang ditampilkan di Website memakai OpenStreetMap.</p>
        <p>
          Anda membebaskan Kami dari setiap kewajiban, kerugian, tuntutan,
          atau biaya yang timbul akibat pelanggaran Anda terhadap Ketentuan
          Layanan ini.
        </p>
      </section>

      <section className="kl-section">
        <h2>10. Tanggung Jawab Anda</h2>
        <p>
          Anda bertanggung jawab penuh atas keputusan yang Anda buat untuk
          menggunakan atau mengakses Website dan Layanan. Perlakukan Mitra
          Driver dengan hormat dan jangan terlibat dalam perilaku atau tindakan
          yang tidak sah, mengancam, atau melecehkan saat menggunakan Layanan.
        </p>
        <p>
          Anda bertanggung jawab penuh atas setiap kerugian atau klaim yang
          timbul dari penggunaan Website atau Layanan melalui Akun Anda, baik
          oleh Anda maupun pihak lain yang menggunakan Akun Anda, dengan cara
          yang bertentangan dengan Ketentuan Layanan ini atau peraturan
          perundang-undangan yang berlaku.
        </p>
      </section>

      <section className="kl-section">
        <h2>11. Kekayaan Intelektual</h2>
        <p>
          Website dan Layanan, termasuk nama, logo, desain, dan merek Tinulung
          dan Bakulanku, dilindungi oleh hak cipta, merek, dan hak kekayaan
          intelektual lainnya berdasarkan hukum Republik Indonesia.
        </p>
        <p>
          Kami memberikan Anda lisensi terbatas yang tidak eksklusif, dapat
          ditarik kembali, dan tidak dapat dialihkan untuk mengakses dan
          menggunakan Website hanya untuk keperluan pribadi terkait penggunaan
          Layanan.
        </p>
        <p>
          Anda tidak boleh menyalin, memodifikasi, mendistribusikan, menjual,
          atau mengeksploitasi Website atau Layanan, atau mengakses Website
          secara tidak sah dengan program otomatis, tanpa persetujuan tertulis
          terlebih dahulu dari Kami.
        </p>
      </section>

      <section className="kl-section">
        <h2>12. Penyelesaian Masalah</h2>
        <p>
          Bila Anda mengalami gangguan, mengetahui atau menduga Akun Anda
          diretas atau disalahgunakan, atau perangkat Anda hilang atau dicuri,
          segera laporkan kepada Kami melalui halaman{" "}
          <Link href="/tanya-jawab">Bantuan &amp; Laporan</Link> atau email{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a> agar
          Kami dapat mengambil tindakan yang diperlukan.
        </p>
        <p>
          Bila Anda mengalami kendala terkait Layanan atau pembayaran,
          sampaikan keluhan Anda melalui halaman Bantuan &amp; Laporan atau
          email di atas. Sertakan informasi yang cukup, seperti ringkasan
          kejadian, nomor pesanan, dan alamat email serta nomor HP terdaftar
          Anda.
        </p>
        <p>
          Kami akan memverifikasi laporan Anda dengan mencocokkan informasi
          yang Anda berikan dengan data Akun Anda. Kami dapat menolak
          menindaklanjuti laporan bila informasinya tidak cocok atau tidak
          didukung fakta yang cukup dan jelas.
        </p>
        <p>
          Terhadap laporan tertentu, Kami dapat memfasilitasi penyelesaian
          antara Anda dan Mitra Driver secara damai dan kekeluargaan. Bila Anda
          merasa perlu mengambil tindakan lain, termasuk tindakan hukum, Anda
          dapat melakukannya atas tanggung jawab pribadi Anda sepenuhnya.
        </p>
      </section>

      <section className="kl-section">
        <h2>13. Pembekuan Akun</h2>
        <p>
          Akun Anda dapat dibekukan untuk sementara waktu atau secara permanen,
          antara lain bila:
        </p>
        <ul>
          <li>
            Anda melaporkan Akun Anda digunakan atau diduga disalahgunakan oleh
            orang lain;
          </li>
          <li>
            Kami mempunyai alasan yang cukup untuk menduga Akun Anda telah
            dialihkan atau digunakan oleh orang lain;
          </li>
          <li>
            Kami menduga telah terjadi hal yang dapat merugikan Kami, Anda,
            Mitra Driver, atau pihak lain; atau
          </li>
          <li>
            Anda menggunakan Website atau Layanan dengan cara yang bertentangan
            dengan Ketentuan Layanan ini atau peraturan perundang-undangan yang
            berlaku.
          </li>
        </ul>
        <p>
          Bila Akun Anda dibekukan dan Anda mempunyai bukti yang jelas bahwa
          Akun Anda seharusnya tidak dibekukan, Anda dapat menyampaikan bukti
          tersebut melalui halaman{" "}
          <Link href="/tanya-jawab">Bantuan &amp; Laporan</Link> atau email{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.
          Setelah pemeriksaan lebih lanjut, Kami akan menentukan untuk
          mengakhiri atau melanjutkan pembekuan tersebut.
        </p>
        <p>
          Anda tetap bertanggung jawab untuk menyelesaikan kewajiban-kewajiban
          Anda yang telah timbul sebelum pembekuan Akun Anda.
        </p>
      </section>

      <section className="kl-section">
        <h2>14. Tindakan yang Kami Anggap Perlu</h2>
        <p>
          Bila Kami mengetahui atau mempunyai alasan yang cukup untuk menduga
          bahwa Anda telah melakukan tindakan yang bertentangan dengan
          Ketentuan Layanan ini atau peraturan perundang-undangan yang berlaku,
          Kami berhak membekukan Akun Anda untuk sementara atau permanen,
          menghentikan akses Anda terhadap Website, melakukan pemeriksaan,
          menuntut ganti kerugian, melaporkan kepada pihak berwenang, atau
          mengambil tindakan lain yang Kami anggap perlu, termasuk tindakan
          hukum pidana maupun perdata.
        </p>
        <p>
          Kami akan menindaklanjuti laporan adanya pelanggaran yang Anda
          lakukan, antara lain pelecehan atau kekerasan terhadap Mitra Driver
          dan tindakan penipuan. Ketentuan ini berlaku sebaliknya bila Anda
          mengalami perlakuan yang sama dari Mitra Driver — laporkan kepada
          Kami melalui halaman{" "}
          <Link href="/tanya-jawab">Bantuan &amp; Laporan</Link> atau email{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.
        </p>
      </section>

      <section className="kl-section">
        <h2>15. Batasan Tanggung Jawab Kami</h2>
        <p>
          Kami menyediakan Website sebagaimana adanya dan tidak menyatakan atau
          menjamin bahwa keandalan, ketepatan waktu, kualitas, ketersediaan,
          akurasi, atau keamanan Website akan selalu memenuhi harapan Anda.
          Layanan disediakan oleh Mitra Driver sebagai pihak ketiga yang
          independen.
        </p>
        <p>
          Kami tidak bertanggung jawab atas kerugian atau kerusakan yang
          disebabkan oleh kegagalan atau kesalahan Mitra Driver, atau oleh
          kegagalan Anda mematuhi Ketentuan Layanan ini.
        </p>
        <p>
          Website dapat mengalami keterbatasan, penundaan, dan masalah lain
          dalam penggunaan internet dan komunikasi elektronik, termasuk
          perangkat Anda tidak terhubung ke internet atau berada di luar
          jangkauan. Kami tidak bertanggung jawab atas keterlambatan atau
          kerugian yang diakibatkan oleh masalah tersebut.
        </p>
      </section>

      <section className="kl-section">
        <h2>16. Keadaan Kahar</h2>
        <p>
          Website dapat terganggu oleh kejadian di luar kewenangan atau kendali
          Kami (&ldquo;Keadaan Kahar&rdquo;), termasuk bencana alam, gangguan
          listrik, gangguan telekomunikasi, dan kebijakan pemerintah. Anda
          setuju untuk membebaskan Kami dari setiap tuntutan dan tanggung jawab
          bila Kami tidak dapat memfasilitasi Layanan, baik sebagian maupun
          seluruhnya, karena suatu Keadaan Kahar.
        </p>
      </section>

      <section className="kl-section">
        <h2>17. Hukum yang Mengatur</h2>
        <p>Ketentuan Layanan ini diatur berdasarkan hukum Republik Indonesia.</p>
      </section>

      <section className="kl-section">
        <h2>18. Sengketa</h2>
        <p>
          Setiap perselisihan yang timbul dari penggunaan Website atau Layanan
          diselesaikan terlebih dahulu secara musyawarah untuk mufakat antara
          Anda dan Kami.
        </p>
        <p>
          Bila musyawarah tidak mencapai kesepakatan, perselisihan diselesaikan
          melalui pengadilan yang berwenang berdasarkan hukum Republik
          Indonesia. Selama proses penyelesaian sengketa, Anda dan Kami harus
          tetap menjalankan kewajiban berdasarkan Ketentuan Layanan ini,
          kecuali ditetapkan dan disepakati sebaliknya.
        </p>
      </section>

      <section className="kl-section">
        <h2>19. Lain-lain</h2>
        <p>
          Anda mengerti dan setuju bahwa Ketentuan Layanan ini merupakan
          perjanjian dalam bentuk elektronik, dan tindakan Anda menekan tombol
          &ldquo;daftar&rdquo; saat membuka Akun atau tombol
          &ldquo;masuk&rdquo; saat mengakses Akun Anda merupakan persetujuan
          aktif Anda untuk mengikatkan diri dalam perjanjian dengan Kami,
          sehingga keberlakuan Ketentuan Layanan ini sah dan mengikat secara
          hukum.
        </p>
        <p>
          Anda tidak dapat mengalihkan hak Anda berdasarkan Ketentuan Layanan
          ini tanpa persetujuan tertulis sebelumnya dari Kami.
        </p>
        <p>
          Bila Anda melanggar ketentuan dalam Ketentuan Layanan ini dan Kami
          tidak mengambil tindakan secara langsung, bukan berarti Kami
          mengesampingkan hak Kami untuk mengambil tindakan yang diperlukan di
          kemudian hari.
        </p>
        <p>
          Ketentuan ini tetap berlaku bahkan setelah pembekuan Akun Anda atau
          setelah berakhirnya perjanjian ini antara Anda dan Kami.
        </p>
        <p>
          Bila salah satu ketentuan dalam Ketentuan Layanan ini tidak dapat
          diberlakukan, hal tersebut tidak akan memengaruhi ketentuan lainnya.
        </p>
        <p>
          Kami dapat memperbarui Ketentuan Layanan ini dari waktu ke waktu.
          Versi terbaru berlaku setelah dipublikasikan di halaman ini, dan
          tanggal berlakunya tercantum di bagian atas halaman.
        </p>
      </section>

      <section className="kl-section">
        <h2>20. Cara Menghubungi Kami</h2>
        <p>
          Anda dapat menghubungi Kami melalui halaman{" "}
          <Link href="/tanya-jawab">Bantuan &amp; Laporan</Link> di Website
          atau melalui email ke{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>. Semua
          korespondensi Anda akan direkam dan disimpan untuk arsip Kami.
        </p>
      </section>
    </div>
  );
}
