# Integrasi autentikasi Codex dengan subscription ChatGPT

## Tujuan
Memungkinkan pengguna aplikasi Next.js untuk menghubungkan subscription ChatGPT/Codex melalui **device authorization flow** resmi: aplikasi menampilkan URL dan kode sekali pakai, lalu pengguna menyelesaikan otorisasi pada situs ChatGPT/OpenAI.

## Batasan keamanan
- Aplikasi tidak meminta, menyimpan, atau memproses password ChatGPT maupun cookie sesi browser.
- URL dan kode hanya boleh berasal dari mekanisme OAuth/device-authorization resmi milik OpenAI/Codex.
- Jangan meniru endpoint autentikasi privat atau melakukan scraping halaman ChatGPT.
- Token hasil otorisasi disimpan hanya server-side, terenkripsi, terikat pada user aplikasi, dan tidak pernah dikirim ke browser.

## Prasyarat yang perlu dipenuhi
1. Aplikasi telah diterima sebagai app yang berpartisipasi dalam **Sign in with ChatGPT** dan memiliki OAuth client ID serta redirect URI terdaftar. Dokumentasi OpenAI menyatakan penggunaan allowance ChatGPT/Codex di aplikasi pihak ketiga hanya tersedia bagi app yang berpartisipasi.
2. Aplikasi memiliki autentikasi user internal dan database/secret store untuk token terenkripsi.
3. Konfigurasi OAuth provider (issuer, authorization/token endpoint, client ID, redirect URI, scopes) disediakan melalui environment variables; client secret tidak boleh masuk ke repository.

> Status saat ini: prasyarat nomor 1 belum tersedia. Karena itu aplikasi tidak boleh membuat URL atau kode login ChatGPT sendiri, dan implementasi pertukaran token belum dapat dibuat maupun diuji secara nyata.

## Rancangan Next.js
- `GET /api/auth/chatgpt/start`: memulai redirect OAuth **hanya** memakai konfigurasi resmi yang terdaftar. Endpoint membuat dan memvalidasi `state`/PKCE; tidak membuat kode login lokal.
- `GET /api/auth/chatgpt/callback`: memvalidasi callback, menukar authorization code secara server-side, lalu menyimpan koneksi terenkripsi.
- `POST /api/auth/chatgpt/disconnect`: menghapus koneksi aplikasi dan mencabut token bila provider mendukungnya.
- UI `ChatGptConnectCard`: tombol **Continue with ChatGPT**, status koneksi, dan instruksi pendaftaran saat OAuth belum dikonfigurasi.
- Service server-side `codexAuthService`: pertukaran/polling token resmi dan penyimpanan terenkripsi.

## Ketentuan UX
- Tampilkan kode dan tautan sekali pakai, serta countdown masa berlaku.
- Jika auth berhasil, tampilkan akun/provider terhubung—bukan token.
- Batasi satu sesi aktif per user, rate-limit endpoint start/status, dan audit status tanpa mencatat kode/token.

## Verifikasi
- Sesi mengembalikan URL/kode dari provider resmi.
- User menyelesaikan auth di browser tanpa memasukkan credential di aplikasi.
- Status berubah menjadi authorized dan token tidak muncul pada network response/UI/log.
- Cancellation dan expiration ditangani dengan benar.
