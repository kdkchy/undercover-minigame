# SideQuest LAN Chat

Chat bergaya terminal untuk orang-orang di jaringan Wi-Fi/LAN yang sama. Masuk cukup nickname. Tidak perlu database, akun, internet, atau instalasi package. Memerlukan Node.js 20.3 atau lebih baru.

## Jalankan

```sh
cd lan-chat
npm start
```

Alamat server langsung tercetak; koleksi GIF yang belum tersedia diunduh di latar belakang agar chat/game tidak perlu menunggu. Di komputer server, buka `http://localhost:3000`. Terminal server akan mencetak alamat Wi-Fi, misalnya `http://192.168.1.10:3000`. Bagikan **alamat Wi-Fi tersebut** ke teman yang terhubung ke jaringan yang sama. Server mendengarkan di `0.0.0.0` agar dapat diakses dari LAN.

Jika ada beberapa alamat Wi-Fi, pilih alamat antarmuka yang digunakan jaringan bersama. Di macOS alamat Wi-Fi biasanya bisa dilihat lewat Pengaturan Sistem → Wi-Fi → Detail → TCP/IP. Jika firewall meminta izin, izinkan koneksi masuk untuk Node.js pada jaringan yang kamu gunakan. Guest Wi-Fi dengan client isolation dapat memblokir koneksi antarperangkat; gunakan jaringan yang mengizinkan koneksi LAN. Tidak perlu port forwarding router.

Port lain:

```sh
PORT=3001 npm start
```

`Ctrl+C` menghentikan server. Untuk membatasi akses hanya ke komputer sendiri: `HOST=127.0.0.1 npm start`.

## Akses publik lewat ngrok

Setelah ngrok terpasang dan akun/authtoken dikonfigurasi, jalankan di terminal terpisah:

```sh
ngrok http 3000
```

Salin URL HTTPS yang dicetak ngrok, lalu jalankan server dengan origin tersebut (ganti contoh di bawah dengan URL milikmu):

```sh
HOST=127.0.0.1 PUBLIC_ORIGIN=https://contoh.ngrok-free.app npm start
```

Jika server sudah berjalan, hentikan dengan `Ctrl+C` lalu jalankan ulang menggunakan perintah di atas. Buka dan bagikan URL HTTPS ngrok. `PUBLIC_ORIGIN` harus berisi origin lengkap, termasuk `https://`, tanpa path. Jika URL tunnel berubah, restart server dengan origin yang baru. Tanpa konfigurasi ini, login lewat HTTPS ditolak dengan pesan **Asal permintaan tidak diizinkan**. Cookie sesi untuk origin HTTPS diberi atribut `Secure`; akses HTTP LAN tetap bisa dipakai saat server memang diikat ke antarmuka LAN.

Laptop, server, dan ngrok harus tetap menyala. Siapa pun yang memiliki link dapat masuk dengan nickname; gunakan untuk grup yang dipercaya. Koneksi tunnel diteruskan dari proses lokal, sehingga batas jaringan lokal pada server tidak membatasi pengguna di balik tunnel. Restart menghapus chat dan game yang sedang berjalan. Cloudflare Quick Tunnel tidak cocok karena tidak mendukung SSE yang digunakan chat; Cloudflare Tunnel dengan domain sendiri adalah opsi untuk alamat tetap.

Setelah memperbarui kode server, hentikan proses lama dengan `Ctrl+C`, lalu jalankan `npm start` lagi dan muat ulang browser (`Cmd+Shift+R` di Mac atau `Ctrl+Shift+R` di Windows/Linux). Server membaca HTML dari disk, tetapi perubahan rute dan logika server memerlukan restart. Jika lobi menampilkan pesan **Server masih versi chat lama**, lakukan restart ini. Untuk pengembangan, `npm run dev` memulai server dengan restart otomatis saat kode server berubah; restart menghapus chat dan permainan yang sedang berjalan.

Antarmuka chat dan Undercover dimuat bersama dalam `public/app.js` dan `public/style.css`, sehingga tidak memerlukan rute aset game tambahan. Saat tersambung, browser juga memeriksa endpoint lobi dan menampilkan tindakan pemulihan jika server belum mendukung game.

## Perilaku

- Satu ruang chat bersama dengan pesan langsung lewat Server-Sent Events.
- Daftar pengguna mengikuti koneksi browser; koneksi terputus akan dicoba ulang otomatis.
- Nickname 2–20 karakter: huruf, angka, `_`, atau `-`. Nama aktif tidak bisa dipakai bersamaan (tidak membedakan huruf besar/kecil).
- Nickname tersimpan di browser agar mudah masuk lagi; token sesi berupa cookie HttpOnly.
- Beberapa tab browser dengan sesi sama menggunakan nickname yang sama, maksimum lima tab streaming.
- Maksimum 100 sesi, 1.000 karakter per pesan, jeda 600 ms per pengiriman.
- Menyimpan 200 pesan terakhir dalam RAM, terlihat oleh pengguna yang bergabung. **Semua pesan hilang ketika server restart.** Nama tanpa koneksi tersedia kembali setelah sekitar 45–55 detik atau langsung setelah `/leave`.
- Koneksi langsung dibatasi ke alamat loopback, IPv4 privat/link-local, dan IPv6 lokal/link-local; alamat sumber publik ditolak. Untuk akses lewat tunnel lokal, ikuti konfigurasi `PUBLIC_ORIGIN` di atas. Semua orang di jaringan yang dapat membuka alamat server dapat masuk. Nickname bukan verifikasi identitas. Gunakan untuk grup yang dipercaya; akses LAN memakai HTTP lokal, sedangkan URL publik ngrok memakai HTTPS.
- Tidak ada akses shell atau eksekusi perintah di komputer server.

Perintah chat: `/help`, `/who`, `/clear` (layar sendiri), `/nick nama_baru`, `/leave`.

## 100 GIF reaksi lokal

Koleksi menargetkan **100 GIF meme/orang/hewan**, bukan emoji animasi. Tekan **GIF**, cari reaksi seperti **ketawa**, **curiga**, **bingung**, **menang**, **kalah**, atau **bye**, lalu klik untuk mengirim. Tombol **Tutup** atau Escape menutup pemilih dan draft teks tetap tersimpan. Tidak ada upload pengguna atau pencarian ke API GIF pihak ketiga saat bermain.

### Persiapan sekali

`npm start` langsung membuka server dan menyiapkan GIF yang belum tersedia di latar belakang. Komputer host memerlukan internet untuk unduhan awal. Sumber adalah koleksi reaksi publik `matthew-gerstman/slack-emoji-pack` (README menyebut personal/team use), dengan cadangan `milsyobtaf/gifs`. File disimpan di `.data/gifs/`; setiap sumber dan revisi GitHub dicatat dalam `catalog.json` dan `SOURCES.txt`. Atribusi dapat dibuka melalui **Sumber koleksi** di aplikasi. Koleksi ditujukan untuk grup LAN pribadi, tanpa klaim lisensi umum atas seluruh meme.

Pengunduh hanya menerima GIF dengan struktur lengkap dan setidaknya dua frame. File rusak, gambar statis, file terlalu besar, dan duplikat isi dilewati. Targetnya 100 file unik, maksimal 8 MB per GIF dan total 160 MB. Proses menyimpan kemajuan setelah setiap file dan dapat dilanjutkan:

```sh
npm run gifs:download
```

Jika unduhan gagal, chat/game tetap dapat berjalan. Pemilih hanya menampilkan file yang sudah tersedia, beserta jumlahnya; tidak menampilkan 100 pilihan palsu. Sambungkan internet, ulangi perintah unduhan, lalu buka lagi pemilih GIF; server membaca koleksi terbaru tanpa perlu menghentikan permainan. Unduhan latar belakang juga memberi notifikasi ke pemilih GIF saat selesai.

Setelah 100 file lengkap, startup berikutnya hanya memeriksa file lokal dan **tidak menghubungi internet**. Pencarian dan gambar seluruh pemain dilayani host lewat LAN. GIF tetap tersimpan setelah restart; riwayat chat dan permainan tetap sementara. Agar bisa dipindahkan ke komputer lain secara offline, salin folder aplikasi beserta `.data/gifs/` yang sudah lengkap.

Katalog lokal tidak di-commit ke Git (`.data/` diabaikan). Di lingkungan agen, unduhan asli gagal karena akses jaringan/DNS dibatasi; belum ada koleksi asli yang terpasang. Jalur unduh, validasi, deduplikasi, resume, pemuatan lokal, dan operasi offline diuji memakai file sintetis khusus tes. Ukuran dan kualitas 100 GIF asli baru dapat dinilai setelah unduhan berhasil di komputer host.

## Mini Undercover

Setelah masuk dengan nickname, game dan **Chat bersama** langsung tampil dalam satu layar. Pada layar lebar keduanya berdampingan; di HP game berada di atas chat, dengan input chat tetap di bawah area chat. Setiap orang menekan **Gabung game**; orang pertama menjadi host. Butuh **4–12 pemain**. Gunakan perangkat atau profil browser yang berbeda untuk setiap orang; tab dari browser/profil yang sama berbagi satu sesi dan satu pemain.

1. Host menekan **Mulai game** setelah semua peserta terhubung.
2. Tekan **Lihat kata** untuk melihat kata pribadi. Ada satu Undercover, satu Mr. White, dan sisanya Villager. Villager mendapat kata sama, Undercover kata mirip; keduanya tidak mengetahui label perannya. Mr. White tidak mendapat kata dan mengetahui dirinya Mr. White. Kata tidak ditaruh di chat, localStorage, atau snapshot pemain lain. Kata otomatis disembunyikan saat berpindah tab browser.
3. Beri petunjuk singkat saat giliranmu. Jangan menyebut kata sendiri. Mr. White tidak mendapat giliran pertama. Riwayat petunjuk terlihat bersama.
4. Setelah semua memberi petunjuk, diskusi di **Chat bersama** yang tetap terlihat, lalu **Vote** pemain lain langsung di area game. Satu suara per pemain aktif; pilihan suara disembunyikan. Suara terbanyak tereliminasi dan perannya diumumkan. Jika seri, lanjut ronde petunjuk baru tanpa eliminasi.
5. Mr. White yang tereliminasi mendapat label **Mr. White** di daftar pemain dan pemberitahuan giliran menebak untuk seluruh ruangan. Dia mendapat satu tebakan kata Villager. Jika benar (tanpa membedakan kapital atau spasi luar), dia langsung menang sendiri. Jika salah, game berlanjut atau kemenangan Villager ditetapkan.
6. Dalam aturan mini ini, Villager menang jika seluruh penyusup tereliminasi. Undercover/Mr. White menang sebagai tim penyusup jika masih ada penyusup saat tersisa paling banyak dua pemain. Setelah game selesai, tabel **Peran semua pemain** menampilkan nama, peran, kata masing-masing, dan status bertahan/gugur. Mr. White ditandai **Tanpa kata**. Kata pemain lain tetap tersembunyi sebelum game selesai.
7. Host menekan **Main lagi / buka lobi** untuk mengacak permainan baru. Host dapat **Batalkan game** saat permainan berlangsung; ada konfirmasi sebelum pembatalan.

Keluar game berarti gugur sampai lobi berikutnya, sementara chat tetap dapat dipakai. Reconnect dengan cookie yang sama mempertahankan kata dan kursi selama masa tenggang sekitar 45 detik. Setelah sesi kedaluwarsa, pemain gugur; host otomatis berpindah jika diperlukan. Host dapat melewati giliran petunjuk/tebakan pemain offline setelah konfirmasi. Saat voting, tunggu pemain reconnect atau masa tenggang berakhir. Pemain baru saat game berjalan menjadi penonton dan dapat bergabung pada lobi berikutnya.

Game berjalan di memori tanpa database. Restart server menghapus permainan. Ini varian mini yang disederhanakan; ikuti aturan di atas dan bagian **Cara main** yang selalu terbuka di bawah area game.

Chat juga memuat catatan game dalam teks miring: pemain bergabung/keluar, awal ronde, petunjuk, pembukaan voting, hasil jumlah suara, eliminasi beserta peran yang terungkap, kesempatan/hasil tebakan Mr. White, pemenang, dan reveal peran saat game selesai. Hasil voting muncul setelah semua suara masuk; pilihan masing-masing pemilih tetap rahasia. Catatan ini dibagikan server dan mengikuti riwayat 200 pesan terakhir, termasuk setelah refresh/reconnect. Catatan game lama tetap terlihat ketika lobi berikutnya dibuka, sampai keluar dari batas riwayat atau server restart.

## Verifikasi

```sh
npm test
```

Tes integrasi menjalankan handler HTTP asli dan stream SSE di dalam proses, memeriksa sesi terpisah, penyiaran pesan, batas tab, nickname, validasi, pembatasan jaringan, asal permintaan, dan logout. Tes game memeriksa kata privat, izin host, giliran, suara ganda, seri, kemenangan, tebakan Mr. White, disconnect, reconnect, serta penonton. Tes ini tidak membuka port atau menjalankan browser.
